"""D4 F2 and R2-C-FRONT-sonnet X7: a decision is refused when the evidence the officer saw changed.

The detail and the explanation of a link carry the same `updated_at`; a decision may name it as
`expected_updated_at`. A matching run that re-scores a link and keeps its state moves `updated_at`,
so a decision made on the old evidence gets 409 STATE_MISMATCH and changes nothing.
"""

import pytest

from tests.api.conftest import World
from tests.api.helpers import history_count, link_state, person_link
from tracex_api.db import Conn
from tracex_api.routers import links as links_router


def test_the_explanation_carries_the_same_revision_as_the_detail(world: World) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    detail = api.get("bharat", f"/links/{pair}").json()
    explanation = api.get("bharat", f"/links/{pair}/explanation").json()
    assert explanation["updated_at"] == detail["updated_at"]


def test_a_decision_on_evidence_that_moved_on_is_refused_and_changes_nothing(
    world: World,
) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    seen = api.get("bharat", f"/links/{pair}").json()
    assert seen["state"] == "SUGGESTED"
    before = history_count(api, pair)
    with api.owner() as conn:  # a matching run re-scored the link and kept it SUGGESTED
        conn.execute(
            "UPDATE links SET updated_at = updated_at + interval '5 seconds' WHERE link_id = %s",
            (pair,),
        )
    response = api.post(
        "bharat",
        f"/links/{pair}/confirm",
        {"expected_state": "SUGGESTED", "expected_updated_at": seen["updated_at"]},
    )
    assert (response.status_code, response.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, pair) == "SUGGESTED" and history_count(api, pair) == before


def test_a_decision_on_the_evidence_that_was_shown_goes_through(world: World) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    seen = api.get("bharat", f"/links/{pair}").json()
    response = api.post(
        "bharat",
        f"/links/{pair}/reject",
        {
            "reason": "Checked against the case file",
            "expected_state": "SUGGESTED",
            "expected_updated_at": seen["updated_at"],
        },
    )
    assert response.status_code == 200, response.text
    assert link_state(api, pair) == "REJECTED"


def test_an_unreadable_revision_is_refused_not_ignored(world: World) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    response = api.post("bharat", f"/links/{pair}/confirm", {"expected_updated_at": "yesterday"})
    assert (response.status_code, response.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, pair) == "SUGGESTED"


def test_undo_and_reopen_refuse_stale_evidence_and_accept_fresh(world: World) -> None:
    api = world.api
    l2 = world.links["L-2"]  # AUTO
    reason = {"reason": "Checked against the case file"}
    seen = api.get("charu", f"/links/{l2}").json()
    before = history_count(api, l2)
    with api.owner() as conn:
        conn.execute(
            "UPDATE links SET updated_at = updated_at + interval '5 seconds' WHERE link_id = %s",
            (l2,),
        )
        conn.commit()
    stale = api.post(
        "charu", f"/links/{l2}/undo", {**reason, "expected_updated_at": seen["updated_at"]}
    )
    assert (stale.status_code, stale.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, l2) == "AUTO" and history_count(api, l2) == before
    seen = api.get("charu", f"/links/{l2}").json()
    undone = api.post(
        "charu", f"/links/{l2}/undo", {**reason, "expected_updated_at": seen["updated_at"]}
    )
    assert undone.status_code == 200, undone.text
    assert link_state(api, l2) == "UNDONE"
    seen = api.get("charu", f"/links/{l2}").json()
    with api.owner() as conn:
        conn.execute(
            "UPDATE links SET updated_at = updated_at + interval '5 seconds' WHERE link_id = %s",
            (l2,),
        )
        conn.commit()
    before = history_count(api, l2)
    stale = api.post(
        "charu", f"/links/{l2}/reopen", {**reason, "expected_updated_at": seen["updated_at"]}
    )
    assert (stale.status_code, stale.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, l2) == "UNDONE" and history_count(api, l2) == before
    seen = api.get("charu", f"/links/{l2}").json()
    reopened = api.post(
        "charu", f"/links/{l2}/reopen", {**reason, "expected_updated_at": seen["updated_at"]}
    )
    assert reopened.status_code == 200, reopened.text
    assert link_state(api, l2) == "SUGGESTED"


def _change_row_before_the_lock(
    world: World, monkeypatch: pytest.MonkeyPatch, link: str, sql: str
) -> None:
    """Run `sql` on a second connection after the early checks and before the row lock."""
    real = links_router.lock_admission  # type: ignore[attr-defined]

    def lock_after_a_rival_write(conn: Conn) -> None:
        with world.api.owner() as rival:
            rival.execute(sql, (link,))
            rival.commit()
        real(conn)

    monkeypatch.setattr(links_router, "lock_admission", lock_after_a_rival_write)


def test_the_revision_is_checked_again_under_the_row_lock(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    seen = api.get("bharat", f"/links/{pair}").json()
    before = history_count(api, pair)
    _change_row_before_the_lock(
        world,
        monkeypatch,
        pair,
        "UPDATE links SET updated_at = updated_at + interval '5 seconds' WHERE link_id = %s",
    )
    response = api.post(
        "bharat", f"/links/{pair}/confirm", {"expected_updated_at": seen["updated_at"]}
    )
    assert (response.status_code, response.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, pair) == "SUGGESTED" and history_count(api, pair) == before


def test_the_state_is_checked_again_under_the_row_lock(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    pair = person_link(world, "C-101", "C-102")
    before = history_count(api, pair)
    _change_row_before_the_lock(
        world, monkeypatch, pair, "UPDATE links SET state = 'REJECTED' WHERE link_id = %s"
    )
    response = api.post("bharat", f"/links/{pair}/confirm", {})
    assert (response.status_code, response.json()["code"]) == (409, "STATE_MISMATCH")
    assert link_state(api, pair) == "REJECTED" and history_count(api, pair) == before
