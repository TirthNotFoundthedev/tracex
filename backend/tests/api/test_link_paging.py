"""D4 F4, R2-C-FRONT-codex X4 and R2-C-FRONT-sonnet X9: one visible-link set for the entity read and
the link list, and a list cursor that stays put when a row changes between two pages."""

from datetime import timedelta
from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.test_access import request_access
from tests.api.test_hidden_count import add_hidden_cases
from tracex_api.routers import cases


def test_x4_a_grant_only_entity_lists_its_one_granted_link(world: World) -> None:
    """The entity read shows the granted link; the documented list route must show the same one."""
    api = world.api
    created = request_access(api, world)
    api.post("farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30})
    e2 = world.entities["E-2"]
    detail = api.get("bharat", f"/entities/{e2}").json()
    listed = api.get("bharat", "/links", entity_id=e2, limit=100)
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert [i["link_id"] for i in body["items"]] == [i["link_id"] for i in detail["links"]]
    assert body["stubs"] == [] and body["total"] == 1 and body["next_cursor"] is None


def test_x4_the_list_route_still_refuses_an_entity_the_reader_cannot_see(world: World) -> None:
    api = world.api
    assert api.get("bharat", "/links", entity_id=world.entities["E-2"]).status_code == 404


def test_x9_rejected_links_do_not_use_up_the_entity_read_cap(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The newest link is rejected; with room for one link the read still shows a visible one."""
    add_hidden_cases(world)
    api = world.api
    e1 = world.entities["E-1"]
    newest = api.get("meena", "/links", entity_id=e1, limit=1).json()["items"][0]["link_id"]
    with api.owner() as conn:
        conn.execute("UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (newest,))
    monkeypatch.setattr(cases, "ENTITY_LINK_CAP", 1)
    detail = api.get("meena", f"/entities/{e1}").json()
    assert len(detail["links"]) == 1
    assert detail["links"][0]["state"] in ("AUTO", "SUGGESTED", "CONFIRMED")
    assert detail["link_count"] == 3  # more than the one shown: the app pages the list route


def test_x4_the_next_page_starts_at_the_first_unseen_row_when_a_row_is_decided(
    world: World,
) -> None:
    api = world.api
    add_hidden_cases(world)
    e1 = world.entities["E-1"]
    everything = [
        i["link_id"] for i in api.get("meena", "/links", entity_id=e1, limit=100).json()["items"]
    ]
    assert len(everything) >= 3
    first = api.get("meena", "/links", entity_id=e1, limit=1).json()
    assert [i["link_id"] for i in first["items"]] == everything[:1]
    with api.owner() as conn:
        conn.execute("UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (everything[0],))
    second = api.get("meena", "/links", entity_id=e1, limit=1, cursor=first["next_cursor"])
    assert second.status_code == 200, second.text
    assert [i["link_id"] for i in second.json()["items"]] == everything[1:2]


def _first_page_cursor(world: World, user: str = "meena", **query: str) -> str:
    page = world.api.get(user, "/links", limit=1, **query).json()
    assert page["next_cursor"] is not None
    cursor: str = page["next_cursor"]
    return cursor


def _is_invalid_cursor(response: Any) -> bool:
    return response.status_code == 422 and "invalid_cursor" in response.text


def test_x4_a_cursor_from_another_reader_is_refused(world: World) -> None:
    add_hidden_cases(world)
    cursor = _first_page_cursor(world, "meena")
    assert _is_invalid_cursor(world.api.get("farid", "/links", limit=1, cursor=cursor))


def test_x4_a_cursor_used_with_other_filters_is_refused(world: World) -> None:
    add_hidden_cases(world)
    e1 = world.entities["E-1"]
    cursor = _first_page_cursor(world, entity_id=e1)
    api = world.api
    assert _is_invalid_cursor(
        api.get("meena", "/links", entity_id=e1, state="CONFIRMED", cursor=cursor)
    )
    assert _is_invalid_cursor(api.get("meena", "/links", limit=1, cursor=cursor))


@pytest.mark.parametrize("cursor", ["garbage", "AAAA", "x" * 300])
def test_x4_a_garbage_cursor_is_refused(world: World, cursor: str) -> None:
    assert _is_invalid_cursor(world.api.get("meena", "/links", limit=1, cursor=cursor))


def _grant_bharat(world: World) -> str:
    api = world.api
    created = request_access(api, world)
    approved = api.post(
        "farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30}
    )
    return str(approved.json()["grant"]["grant_id"])


def _granted_link_ids(world: World) -> set[str]:
    e2 = world.entities["E-2"]
    return {i["link_id"] for i in world.api.get("bharat", f"/entities/{e2}").json()["links"]}


def test_x4_a_revoked_grant_stops_showing_its_link_on_the_next_page(world: World) -> None:
    api = world.api
    grant_id = _grant_bharat(world)
    granted = _granted_link_ids(world)
    assert granted
    before = api.get("bharat", "/links", limit=100).json()["items"]
    assert granted <= {i["link_id"] for i in before}  # the grant does open it, so the test can fail
    first = api.get("bharat", "/links", limit=1).json()
    assert first["next_cursor"] is not None
    assert api.post("farid", f"/grants/{grant_id}/revoke").status_code == 200
    second = api.get("bharat", "/links", limit=100, cursor=first["next_cursor"])
    assert second.status_code == 200, second.text
    assert not granted & {i["link_id"] for i in second.json()["items"]}
    assert api.get("bharat", "/links", entity_id=world.entities["E-2"]).status_code == 404


def test_x4_an_expired_grant_stops_showing_its_link_on_the_next_page(world: World) -> None:
    api = world.api
    _grant_bharat(world)
    granted = _granted_link_ids(world)
    before = api.get("bharat", "/links", limit=100).json()["items"]
    assert granted <= {i["link_id"] for i in before}
    first = api.get("bharat", "/links", limit=1).json()
    assert first["next_cursor"] is not None
    # A grant lasts at least 7 days and a cursor 15 minutes, so the grant is cut short here: it
    # ends 5 minutes from now, and the clock moves 10 minutes, inside the cursor's life.
    with api.owner() as conn:
        conn.execute(
            "UPDATE access_grants SET expires_at = %s", (api.clock.at + timedelta(minutes=5),)
        )
    api.clock.advance(minutes=10)
    api.login("bharat")
    second = api.get("bharat", "/links", limit=100, cursor=first["next_cursor"])
    assert second.status_code == 200, second.text
    assert not granted & {i["link_id"] for i in second.json()["items"]}
    assert api.get("bharat", "/links", entity_id=world.entities["E-2"]).status_code == 404


def test_x4_a_rejected_state_filter_on_a_grant_only_entity_shows_nothing(world: World) -> None:
    api = world.api
    _grant_bharat(world)
    e2 = world.entities["E-2"]
    assert api.get("bharat", f"/entities/{e2}").json()["links"]
    listed = api.get("bharat", "/links", entity_id=e2, state="REJECTED")
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert body["items"] == [] and body["stubs"] == [] and body["next_cursor"] is None


def test_x4_known_limit_an_unseen_row_decided_between_pages_is_skipped(world: World) -> None:
    """Known and accepted: a decision sets `updated_at` to now, so a row not shown yet that is
    decided between two pages moves in front of the cursor and the next page misses it. The
    reader loses sight of one link until the list is read again; no wrong link is shown."""
    api = world.api
    add_hidden_cases(world)
    e1 = world.entities["E-1"]
    everything = [
        i["link_id"] for i in api.get("meena", "/links", entity_id=e1, limit=100).json()["items"]
    ]
    assert len(everything) >= 3
    first = api.get("meena", "/links", entity_id=e1, limit=1).json()
    unseen = everything[-1]
    with api.owner() as conn:
        conn.execute(
            "UPDATE links SET state = 'CONFIRMED', updated_at = now() + interval '1 hour' "
            "WHERE link_id = %s",
            (unseen,),
        )
    second = api.get("meena", "/links", entity_id=e1, limit=100, cursor=first["next_cursor"])
    assert second.status_code == 200, second.text
    assert unseen not in [i["link_id"] for i in second.json()["items"]]
    fresh = api.get("meena", "/links", entity_id=e1, limit=100).json()["items"]
    assert fresh[0]["link_id"] == unseen
