"""T-012 and T-013 on the API side: a person finds their own action in the audit log.

The admin app marks "your own rows" by comparing `actor.user_id` of a row with the user ID of
`GET /me`, names the person from `GET /users`, and finds a confirm among the many "viewed" rows
with the action group filter. These tests hold the API to that: the row names who did what, to
which link and in which cases, to the second, and the filters take other people's rows out.
"""

import re
from typing import Any

from tests.api.conftest import World
from tests.api.test_audit_read import read_all

SECOND = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$")


def who(world: World, user: str) -> dict[str, Any]:
    me: dict[str, Any] = world.api.get(user, "/me").json()
    assert me["username"] == user
    return me


def confirm_as(world: World, user: str, link: str) -> None:
    done = world.api.post(user, f"/links/{link}/confirm", {})
    assert done.status_code == 200, done.text


def busy_session(world: World, user: str) -> None:
    """The noise of a real session: every page view adds a row (T-012 counted about 40)."""
    api = world.api
    for _ in range(3):
        api.get(user, "/cases")
        api.get(user, f"/entities/{world.entities['E-1']}")
        api.get(user, f"/links/{world.links['L-1']}")


def test_t012_the_confirm_row_names_who_did_what_to_which_link_and_cases(world: World) -> None:
    api = world.api
    meena = who(world, "meena")
    busy_session(world, "meena")
    confirm_as(world, "meena", world.links["P-1"])

    rows = read_all(api, "meena", event_group="CONFIRMED", actor_user_id=meena["user_id"])

    [row] = [r for r in rows if r["target_id"] == world.links["P-1"]]
    assert row["event_type"] == "LINK_CONFIRMED" and row["outcome"] == "SUCCESS"
    assert row["actor"]["user_id"] == meena["user_id"] and row["actor"]["role"] == "SENIOR"
    assert row["target_type"] == "LINK"
    assert SECOND.match(row["occurred_at"]), row["occurred_at"]  # to the second, not the minute
    link = next(
        i for i in api.get("meena", "/links", limit=100).json()["items"]
        if i["link_id"] == world.links["P-1"]
    )  # fmt: skip
    cases = {end["case"]["case_number"] for end in link["ends"]}
    assert {ref["case_number"] for ref in row["refs"]} == cases  # "case, case", never "-"
    assert len(cases) == 2


def test_t012_the_person_behind_each_row_has_a_name_the_admin_can_show(world: World) -> None:
    """A row carries a user ID. Own rows are named from `GET /me`, other people's from
    `GET /users`: a display name, not the role word ("Senior officer")."""
    api = world.api
    meena = who(world, "meena")
    bharat = who(world, "bharat")
    confirm_as(world, "meena", world.links["P-1"])
    busy_session(world, "bharat")

    rows = read_all(api, "meena", event_group="VIEWED", actor_user_id=bharat["user_id"])
    users = {u["user_id"]: u for u in api.get("meena", "/users", limit=100).json()["items"]}

    assert rows and {r["actor"]["user_id"] for r in rows} == {bharat["user_id"]}
    assert users[bharat["user_id"]]["display_name"] == "Bharat"
    assert rows[0]["actor"]["role"] == "INVESTIGATOR"
    assert meena["display_name"] == "Meena" and meena["role"] == "SENIOR"
    assert meena["display_name"].upper() != meena["role"]


def test_t012_a_filter_on_my_id_returns_only_my_rows_and_not_another_persons(
    world: World,
) -> None:
    meena, bharat = who(world, "meena"), who(world, "bharat")
    confirm_as(world, "meena", world.links["P-1"])
    busy_session(world, "meena")
    busy_session(world, "bharat")

    mine = read_all(world.api, "meena", actor_user_id=meena["user_id"])
    theirs = read_all(world.api, "meena", actor_user_id=bharat["user_id"])

    assert mine and theirs
    assert {r["actor"]["user_id"] for r in mine} == {meena["user_id"]}
    assert {r["actor"]["user_id"] for r in theirs} == {bharat["user_id"]}
    assert world.links["P-1"] in {
        r["target_id"] for r in mine if r["event_type"] == "LINK_CONFIRMED"
    }
    assert "LINK_CONFIRMED" not in {r["event_type"] for r in theirs}
    assert any(r["event_type"] == "LINK_VIEWED" for r in mine)  # the noise is in the full log


def test_t012_the_confirmed_group_leaves_the_view_rows_out(world: World) -> None:
    """One confirm among many views: the group filter finds it and nothing else."""
    meena = who(world, "meena")
    busy_session(world, "meena")
    confirm_as(world, "meena", world.links["P-1"])
    busy_session(world, "meena")

    everything = read_all(world.api, "meena", actor_user_id=meena["user_id"])
    confirms = read_all(world.api, "meena", event_group="CONFIRMED", actor_user_id=meena["user_id"])

    assert sum(r["event_type"] == "LINK_VIEWED" for r in everything) >= 6
    assert {r["event_type"] for r in confirms} == {"LINK_CONFIRMED"}
    assert world.links["P-1"] in {r["target_id"] for r in confirms}


def test_t012_a_reader_below_senior_cannot_read_anyones_rows(world: World) -> None:
    """Own rows are found with the filter for the roles allowed to read the log; others refused."""
    confirm_as(world, "meena", world.links["P-1"])
    for user in ("asha", "bharat"):
        response = world.api.get(user, "/audit", event_group="CONFIRMED")
        assert response.status_code == 403, (user, response.text)
