"""D4 F2 and R2-C-FRONT-sonnet X7: a decision is refused when the evidence the officer saw changed.

The detail and the explanation of a link carry the same `updated_at`; a decision may name it as
`expected_updated_at`. A matching run that re-scores a link and keeps its state moves `updated_at`,
so a decision made on the old evidence gets 409 STATE_MISMATCH and changes nothing.
"""

from tests.api.conftest import World
from tests.api.helpers import history_count, link_state, person_link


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
