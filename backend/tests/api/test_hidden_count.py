"""Hidden matches collapse into one restricted marker, so no response reveals their number (TIR-100)."""

import json
from collections import Counter
from typing import Any

from tests.api.conftest import IRFAN, World, case_notes, upload_case


def add_hidden_cases(world: World) -> None:
    """Two more cases with the same phone in other areas: E-1 now has three hidden links."""
    api = world.api
    upload_case(api, "C-202", "Hillcrest", case_notes("C-202", IRFAN))
    upload_case(api, "C-302", "Lakeside", case_notes("C-302", IRFAN))
    assert api.post("hari", "/matching/runs", {}).status_code == 202


def stubs_in(node: Any) -> list[dict[str, Any]]:
    """Every restricted marker anywhere in a response."""
    found: list[dict[str, Any]] = []
    if isinstance(node, dict):
        if node.get("redacted") is True and "stub_id" in node:
            found.append(node)
        for value in node.values():
            found += stubs_in(value)
    elif isinstance(node, list):
        for value in node:
            found += stubs_in(value)
    return found


def responses(world: World, user: str, entity: str) -> dict[str, Any]:
    api = world.api
    out: dict[str, Any] = {}
    out["entity"] = api.get(user, f"/entities/{entity}").json()
    out["links"] = api.get(user, "/links", entity_id=entity, limit=100).json()
    out["all_links"] = api.get(user, "/links", limit=100).json()
    out["graph"] = api.get(user, f"/entities/{entity}/graph", depth=3).json()
    out["cluster"] = api.get(user, f"/entities/{entity}/cluster").json()
    out["paths"] = api.get(user, f"/entities/{entity}/paths", max_hops=4).json()
    out["case"] = api.get(user, f"/cases/{out['entity']['case_id']}/entities", limit=100).json()
    out["cases"] = api.get(user, "/cases").json()
    for name, body in out.items():
        assert "code" not in body, (name, body)
    return out


def test_an_entity_has_one_stub_however_many_hidden_links(world: World) -> None:
    api = world.api
    e1 = world.entities["E-1"]
    before = api.get("bharat", f"/entities/{e1}").json()
    add_hidden_cases(world)
    after = api.get("bharat", f"/entities/{e1}").json()
    assert len(before["stubs"]) == 1 and len(after["stubs"]) == 1
    assert after["link_count"] == before["link_count"] == 1
    assert after["has_hidden_connection"] is True
    assert after["stubs"][0]["near_entity_id"] == e1


def test_no_response_holds_two_markers_for_one_entity(world: World) -> None:
    add_hidden_cases(world)
    for user in ("bharat", "charu"):
        got = responses(world, user, world.entities["E-1"])
        for name in ("entity", "links", "all_links", "graph", "cluster"):
            near = Counter(s["near_entity_id"] for s in got[name]["stubs"])
            assert all(n == 1 for n in near.values()), (user, name, near)
        # A path ends at its first hidden segment: one terminal marker per visible prefix.
        prefixes = Counter(
            json.dumps(
                [seg["link"]["link_id"] for seg in p["segments"] if seg["kind"] == "VISIBLE"]
            )
            for p in got["paths"]["paths"]
            if p["segments"][-1]["kind"] == "STUB"
        )
        assert all(n == 1 for n in prefixes.values()), (user, prefixes)


def shape(body: Any) -> Any:
    """A response with every random id and timestamp blanked, to compare two worlds."""
    if isinstance(body, dict):
        return {
            k: shape(v) for k, v in body.items() if not k.endswith("_id") and k != "requested_at"
        }
    if isinstance(body, list):
        return [shape(v) for v in body]
    return body


def test_the_marker_counts_do_not_change_with_the_number_of_hidden_cases(world: World) -> None:
    e1 = world.entities["E-1"]
    before = responses(world, "bharat", e1)
    add_hidden_cases(world)
    after = responses(world, "bharat", e1)
    for name in ("entity", "links", "graph", "cluster"):
        assert len(stubs_in(before[name])) == len(stubs_in(after[name])), name
        assert before[name].get("total") == after[name].get("total"), name
    assert after["entity"]["link_count"] == before["entity"]["link_count"]
    assert shape(after["entity"]["stubs"]) == shape(before["entity"]["stubs"])
    assert after["cases"]["items"] == before["cases"]["items"]
    assert len(stubs_in(before["paths"])) == len(stubs_in(after["paths"]))
    assert len(before["paths"]["paths"]) == len(after["paths"]["paths"])


def test_hidden_cases_and_missing_cases_look_the_same(world: World) -> None:
    """D43: a hidden case and a case that does not exist answer alike, and so do their entities."""
    add_hidden_cases(world)
    api = world.api
    with api.owner() as conn:
        rows = conn.execute("SELECT id, case_number FROM cases").fetchall()
    hidden = [str(r["id"]) for r in rows if r["case_number"] in ("C-202", "C-302", "C-301")]
    missing = "00000000-0000-4000-8000-000000000001"
    answers = {api.get("bharat", f"/cases/{c}/entities").text for c in [*hidden, missing]}
    assert len(answers) == 1
    for number in ("C-202", "C-302", "C-301", "Hillcrest", "Lakeside"):
        for name, body in responses(world, "bharat", world.entities["E-1"]).items():
            assert number not in json.dumps(body), (name, number)


def test_a_grant_shows_the_next_hidden_link_as_the_next_marker(world: World) -> None:
    api = world.api
    e1 = world.entities["E-1"]
    add_hidden_cases(world)
    stub = api.get("bharat", f"/entities/{e1}").json()["stubs"][0]
    created = api.post(
        "bharat", "/access-requests", {"stub_id": stub["stub_id"], "reason": "Same phone number"}
    )
    assert created.status_code == 201, created.text
    request_id = created.json()["request_id"]
    mid = api.get("bharat", f"/entities/{e1}").json()
    assert len(mid["stubs"]) == 1
    assert mid["stubs"][0]["access_request"]["status"] == "PENDING"
    farid = api.post("farid", f"/access-requests/{request_id}/approve", {"duration_days": 30})
    deepak = api.post("deepak", f"/access-requests/{request_id}/approve", {"duration_days": 30})
    assert 200 in (farid.status_code, deepak.status_code), (farid.text, deepak.text)
    after = api.get("bharat", f"/entities/{e1}").json()
    assert after["link_count"] == 2 or len(after["links"]) == 2
    assert len(after["stubs"]) <= 1
    assert all(s["stub_id"] != stub["stub_id"] for s in after["stubs"])
