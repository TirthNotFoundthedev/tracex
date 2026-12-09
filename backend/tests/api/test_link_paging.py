"""D4 F4, R2-C-FRONT-codex X4 and R2-C-FRONT-sonnet X9: one visible-link set for the entity read and
the link list, and a list cursor that stays put when a row changes between two pages."""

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
