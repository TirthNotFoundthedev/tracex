"""The stub a viewer holds stays the same, and any other stub of the entity is a 404 (TIR-100)."""

import uuid
from typing import Any

from tests.api.conftest import World
from tests.api.test_hidden_count import add_hidden_cases


def current_stub(world: World, user: str, entity: str) -> dict[str, Any]:
    stubs = world.api.get(user, f"/entities/{entity}").json()["stubs"]
    assert len(stubs) == 1
    out: dict[str, Any] = stubs[0]
    return out


def hidden_links_of(world: World, entity: str) -> list[str]:
    with world.api.owner() as conn:
        rows = conn.execute(
            "SELECT link_id FROM links WHERE (entity_a_id = %s OR entity_b_id = %s) "
            "AND state <> 'WITHDRAWN'",
            (entity, entity),
        ).fetchall()
    return [str(r["link_id"]) for r in rows]


def add_legacy_stubs(world: World, user: str, entity: str, keep: str) -> list[str]:
    """Stub rows for the other hidden links of an entity, as an earlier build left them."""
    api = world.api
    ids: list[str] = []
    with api.superuser() as conn:
        holder = conn.execute("SELECT id FROM users WHERE username = %s", (user,)).fetchone()
        assert holder is not None
        for link in hidden_links_of(world, entity):
            row = conn.execute(
                "SELECT stub_id FROM stubs WHERE holder_user_id = %s AND link_id = %s",
                (holder[0], link),
            ).fetchone()
            if row is not None:
                if str(row[0]) != keep:
                    ids.append(str(row[0]))
                continue
            made = conn.execute(
                "INSERT INTO stubs (holder_user_id, link_id, near_entity_id) "
                "SELECT %s, l.link_id, %s FROM links l WHERE l.link_id = %s "
                "AND NOT EXISTS (SELECT 1 FROM links v WHERE v.link_id = l.link_id "
                "AND v.state = 'WITHDRAWN') RETURNING stub_id",
                (holder[0], entity, link),
            ).fetchone()
            if made is not None:
                ids.append(str(made[0]))
    return ids


def test_the_stub_and_its_waiting_request_survive_new_hidden_cases(world: World) -> None:
    api = world.api
    e1 = world.entities["E-1"]
    first = current_stub(world, "bharat", e1)
    created = api.post(
        "bharat", "/access-requests", {"stub_id": first["stub_id"], "reason": "Same phone number"}
    )
    assert created.status_code == 201, created.text
    add_hidden_cases(world)
    after = current_stub(world, "bharat", e1)
    assert after["stub_id"] == first["stub_id"]
    assert after["access_request"]["status"] == "PENDING"
    assert api.get("bharat", f"/stubs/{first['stub_id']}").status_code == 200
    again = api.post(
        "bharat", "/access-requests", {"stub_id": first["stub_id"], "reason": "Asking twice"}
    )
    assert again.status_code == 409, again.text
    assert again.json()["code"] == "REQUEST_LIMIT"


def test_the_stub_does_not_change_when_new_hidden_cases_arrive(world: World) -> None:
    e1 = world.entities["E-1"]
    first = current_stub(world, "bharat", e1)
    add_hidden_cases(world)
    assert current_stub(world, "bharat", e1)["stub_id"] == first["stub_id"]
    assert current_stub(world, "bharat", e1)["access_request"]["status"] == "NONE"


def test_any_other_stub_of_the_entity_is_a_404_like_a_random_id(world: World) -> None:
    api = world.api
    e1 = world.entities["E-1"]
    add_hidden_cases(world)
    mine = current_stub(world, "bharat", e1)
    stale = add_legacy_stubs(world, "bharat", e1, keep=mine["stub_id"])
    assert stale, "the scenario holds more than one hidden link"
    random_get = api.get("bharat", f"/stubs/{uuid.uuid4()}")
    random_post = api.post(
        "bharat", "/access-requests", {"stub_id": str(uuid.uuid4()), "reason": "Same phone number"}
    )
    for old in stale:
        got = api.get("bharat", f"/stubs/{old}")
        assert (got.status_code, got.json()) == (404, random_get.json())
        made = api.post(
            "bharat", "/access-requests", {"stub_id": old, "reason": "Same phone number"}
        )
        assert (made.status_code, made.json()) == (404, random_post.json())
    assert current_stub(world, "bharat", e1)["stub_id"] == mine["stub_id"]
    assert api.get("bharat", f"/stubs/{mine['stub_id']}").status_code == 200


def test_the_oldest_stub_a_viewer_holds_is_kept(world: World) -> None:
    """Rows left by an earlier build: the viewer's oldest stub for the entity stays current."""
    api = world.api
    e1 = world.entities["E-1"]
    first = current_stub(world, "bharat", e1)
    add_hidden_cases(world)
    add_legacy_stubs(world, "bharat", e1, keep=first["stub_id"])
    assert current_stub(world, "bharat", e1)["stub_id"] == first["stub_id"]
    assert api.get("bharat", f"/stubs/{first['stub_id']}").status_code == 200
