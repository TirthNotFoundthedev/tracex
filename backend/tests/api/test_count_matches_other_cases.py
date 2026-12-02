"""T-001: the "Also in N cases" count on the case page equals what the other-cases list shows.

The count (`link_count` of a case item) and the case list's `linked_item_count` are read from the
same links the other-cases list (`GET /entities/{id}` links, `GET /links?entity_id=`) returns for
that reader. A hidden case adds to none of them; it only ever adds the one restricted marker.
"""

from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.test_hidden_count import add_hidden_cases

READERS = ("asha", "bharat", "esha", "gita", "meena")


def case_items(world: World, user: str, case_id: str) -> list[dict[str, Any]]:
    body = world.api.get(user, f"/cases/{case_id}/entities", limit=100).json()
    assert "code" not in body, body
    items: list[dict[str, Any]] = body["items"]
    return items


def other_case_ids(links: list[dict[str, Any]], own_case: str) -> set[str]:
    """The cases a list of links points to: the far end of each link."""
    return {
        end["case"]["case_id"]
        for link in links
        for end in link["ends"]
        if end["case"]["case_id"] != own_case
    }


def check_every_count(world: World) -> int:
    """Each count equals the other-cases list, for every reader, case and item. Returns how many."""
    api = world.api
    checked = 0
    for user in READERS:
        cases = api.get(user, "/cases").json()["items"]
        for case in cases:
            items = case_items(world, user, case["case_id"])
            for item in items:
                entity = api.get(user, f"/entities/{item['entity_id']}").json()
                listed = api.get(user, "/links", entity_id=item["entity_id"], limit=100).json()
                shown = other_case_ids(entity["links"], case["case_id"])
                assert item["link_count"] == entity["link_count"], (user, item["display_value"])
                assert item["link_count"] == len(entity["links"]) == len(listed["items"]), (
                    user,
                    case["case_number"],
                    item["display_value"],
                )
                assert item["link_count"] == len(shown), (user, item["display_value"])
                checked += 1
    return checked


def test_t001_each_count_equals_the_other_cases_list_for_every_reader(world: World) -> None:
    assert check_every_count(world) >= 8


def test_t001_the_count_still_equals_the_list_after_hidden_cases_are_added(world: World) -> None:
    """Two more hidden cases hold the same phone: no count or list for bharat gets longer."""
    e1 = world.entities["E-1"]
    api = world.api
    before = {u: case_items(world, u, world.cases["C-101"]) for u in ("bharat", "asha")}
    add_hidden_cases(world)
    assert check_every_count(world) >= 8
    for user, was in before.items():
        now = case_items(world, user, world.cases["C-101"])
        assert [(i["entity_id"], i["link_count"]) for i in now] == [
            (i["entity_id"], i["link_count"]) for i in was
        ], user
    # The hidden cases exist for the all-state reader, and only for that reader.
    seen = api.get("meena", f"/entities/{e1}").json()
    assert seen["link_count"] == 4 and len(other_case_ids(seen["links"], world.cases["C-101"])) == 4
    assert api.get("bharat", f"/entities/{e1}").json()["link_count"] == 1


@pytest.mark.parametrize("user", ["bharat", "asha"])
def test_t001_a_hidden_match_is_marked_not_counted(world: World, user: str) -> None:
    """The phone of C-101 is also in the hidden C-201: the count says 1 or 0, never 2."""
    add_hidden_cases(world)
    entity = world.api.get(user, f"/entities/{world.entities['E-1']}").json()
    visible_far = other_case_ids(entity["links"], world.cases["C-101"])
    assert entity["link_count"] == len(visible_far)
    assert entity["has_hidden_connection"] is True and len(entity["stubs"]) == 1
    assert world.cases["C-201"] not in visible_far


@pytest.mark.xfail(
    strict=True,
    reason=(
        "REAL BUG (T-001, found 2026-12-02): GET /cases `linked_item_count` counts the visible "
        "links that touch the case (both ends), but the officer case list words it as "
        "'N items appear in other cases'. For a reader who sees all cases, C-101 says 9 while the "
        "case page has 3 items with a link. It must count items of the case that have a link."
    ),
)
def test_t001_the_case_list_badge_equals_the_items_the_case_page_marks(world: World) -> None:
    api = world.api
    for user in READERS:
        for case in api.get(user, "/cases").json()["items"]:
            items = case_items(world, user, case["case_id"])
            assert case["linked_item_count"] == sum(i["link_count"] > 0 for i in items), (
                user,
                case["case_number"],
            )
