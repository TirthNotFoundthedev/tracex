from collections.abc import Mapping, Sequence
from decimal import Decimal

import pytest

from tests.api.conftest import World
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
