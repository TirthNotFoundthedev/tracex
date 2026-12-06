from collections.abc import Mapping, Sequence
from decimal import Decimal
from typing import Any

import pytest
from psycopg.types.json import Jsonb

from tests.api.conftest import World
from tracex_api.db import many, one
from tracex_api.routers.changes import canonical_hash
from tracex_engine.matching import Matcher, RunResult


@pytest.mark.parametrize("high, medium", [(85.91, 45), (85.9, 45.01)])
def test_proposal_rejects_thresholds_that_postgres_would_round(
    world: World, high: float, medium: float
) -> None:
    response = world.api.post(
        "hari",
        "/pending-changes",
        {"kind": "THRESHOLDS", "new_value": {"high_min": high, "medium_min": medium}},
    )
    assert response.status_code == 422, response.text


def test_approved_fractional_thresholds_reach_the_matcher_and_read_endpoint(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    proposed = api.post(
        "hari",
        "/pending-changes",
        {"kind": "THRESHOLDS", "new_value": {"high_min": 85.9, "medium_min": 45.1}},
    )
    assert proposed.status_code == 201, proposed.text
    change = proposed.json()
    approved = api.post(
        "meena",
        f"/pending-changes/{change['change_id']}/approve",
        {"change_hash": change["change_hash"]},
    )
    assert approved.status_code == 200, approved.text

    captured: list[Mapping[str, int | Decimal] | None] = []
    original = Matcher.run_matching

    def record(
        self: Matcher,
        case_ids: Sequence[str],
        triggered_by: str,
        version: int,
        thresholds: Mapping[str, int | Decimal] | None,
    ) -> RunResult:
        captured.append(thresholds)
        return original(self, case_ids, triggered_by, version, thresholds)

    monkeypatch.setattr(Matcher, "run_matching", record)
    run = api.post("hari", "/matching/runs", {})
    assert run.status_code == 202, run.text
    assert captured == [{"high_min": Decimal("85.9"), "medium_min": Decimal("45.1")}]
    limits = api.get("hari", "/thresholds").json()
    assert (limits["high_min"], limits["medium_min"]) == (85.9, 45.1)
    assert limits["thresholds_version"] == run.json()["thresholds_version"]


def _propose_thresholds(world: World, high: float, medium: float) -> dict[str, Any]:
    proposed = world.api.post(
        "hari",
        "/pending-changes",
        {"kind": "THRESHOLDS", "new_value": {"high_min": high, "medium_min": medium}},
    )
    assert proposed.status_code == 201, proposed.text
    body: dict[str, Any] = proposed.json()
    return body


def _approve(world: World, change: dict[str, Any]) -> Any:
    return world.api.post(
        "meena",
        f"/pending-changes/{change['change_id']}/approve",
        {"change_hash": change["change_hash"]},
    )


def test_approval_rejects_a_pending_change_proposed_with_a_finer_threshold(world: World) -> None:
    """A change proposed before proposals were validated can hold 85.91; approval must refuse it."""
    change = _propose_thresholds(world, 85.9, 45.1)
    with world.api.owner() as conn:
        row = one(conn, "SELECT kind, subject_user_id, old_value FROM pending_changes")
        assert row is not None
        stale = {"high_min": 85.91, "medium_min": 45.1}
        digest = canonical_hash("THRESHOLDS", None, row["old_value"], stale)
        conn.execute(
            "UPDATE pending_changes SET new_value = %s, change_hash = %s WHERE id = %s",
            (Jsonb(stale), digest, change["change_id"]),
        )
        conn.commit()
    approved = world.api.post(
        "meena",
        f"/pending-changes/{change['change_id']}/approve",
        {"change_hash": digest.hex()},
    )
    assert approved.status_code == 422, approved.text
    with world.api.owner() as conn:
        assert one(conn, "SELECT 1 AS x FROM threshold_versions WHERE high_min > 85") is None
        state = one(conn, "SELECT state FROM pending_changes WHERE id = %s", (change["change_id"],))
        assert state is not None and state["state"] == "PENDING"


def test_a_score_below_a_fractional_high_cutoff_is_not_auto(world: World) -> None:
    """Phone links score 95.0. With the approved cutoff at 95.1 they must drop from AUTO.

    Truncating 95.1 to 95 would keep them AUTO, which is the wrong link the product rule forbids.
    The stored link and its explanation carry the real cutoffs."""
    assert _approve(world, _propose_thresholds(world, 95.1, 45.1)).status_code == 200
    assert world.api.post("hari", "/matching/runs", {}).status_code == 202
    with world.api.owner() as conn:
        phones = many(conn, "SELECT link_id, state, score FROM links WHERE entity_type = 'PHONE'")
    assert phones and all(row["score"] == Decimal("95.0") for row in phones)
    assert {row["state"] for row in phones} == {"SUGGESTED"}
    for row in phones:
        body = world.api.get("meena", f"/links/{row['link_id']}/explanation").json()
        assert body["thresholds"]["high_min"] == 95.1
        assert body["thresholds"]["medium_min"] == 45.1
