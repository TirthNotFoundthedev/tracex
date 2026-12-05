"""TIR-123 and TIR-124: a link reason names a case by the number the officer sees, never by the
engine's internal case id.

The engine writes `case_a` and `case_b` into the evidence params of shared-number and
same-owner items. Its case ids are `C-<district code><serial>`, so the id of C-201 in the test
world is C-203. That id looks like a case number, is not one, and in a live stack it named a
different case that the officer owns (TIR-124) or one in no list the officer can open (TIR-123).
"""

import json
from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.helpers import body_text, person_link
from tests.api.test_access import request_access
from tracex_api.db import many

CASE_PARAMS = ("case_a", "case_b")


def engine_ids(world: World) -> dict[str, str]:
    """Engine case id by case number, for the cases whose engine id is not their number."""
    with world.api.owner() as conn:
        rows = many(conn, "SELECT case_number, engine_case_id FROM cases")
    return {
        r["case_number"]: r["engine_case_id"]
        for r in rows
        if r["case_number"] != r["engine_case_id"]
    }


def case_params(items: list[dict[str, Any]]) -> list[tuple[str, dict[str, Any]]]:
    return [
        (item["kind"], item["params"])
        for item in items
        if any(name in item.get("params", {}) for name in CASE_PARAMS)
    ]


def support_items(payload: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for tier in payload["support"] for item in tier["items"]]


def test_the_world_has_a_case_whose_engine_id_differs_from_its_number(world: World) -> None:
    """Guards the other tests: they only mean something while C-201 has another engine id."""
    assert engine_ids(world) == {"C-201": "C-203", "C-301": "C-304"}


def test_explanation_params_name_cases_by_number(world: World) -> None:
    """P-2 joins C-101 and C-201; the reason must say C-201, not the engine id C-203."""
    api = world.api
    link = person_link(world, "C-101", "C-201")

    payload = api.get("meena", f"/links/{link}/explanation").json()

    found = case_params(support_items(payload))
    assert {kind for kind, _ in found} == {"SHARED_PHONE"}
    for _, params in found:
        assert {params["case_a"], params["case_b"]} == {"C-101", "C-201"}
    assert "C-203" not in json.dumps(payload)


def test_main_reason_names_cases_by_number_in_every_list(world: World) -> None:
    """The one-line reason on a link summary: detail, list, queue and the entity graph."""
    api = world.api
    link = person_link(world, "C-101", "C-201")

    detail = api.get("meena", f"/links/{link}").json()
    listed = next(i for i in api.get("meena", "/links").json()["items"] if i["link_id"] == link)
    queued = next(
        i for i in api.get("meena", "/review-queue").json()["items"] if i["link_id"] == link
    )

    for summary in (detail, listed, queued):
        params = summary["main_reason"]["params"]
        assert {params["case_a"], params["case_b"]} == {"C-101", "C-201"}


@pytest.mark.parametrize(
    "path",
    ["/links", "/review-queue", "/links/{link}", "/links/{link}/explanation"],
)
def test_no_engine_case_id_in_any_link_response(world: World, path: str) -> None:
    api = world.api
    link = person_link(world, "C-101", "C-201")
    text = body_text(api.get("meena", path.format(link=link)))
    for engine_id in engine_ids(world).values():
        assert engine_id not in text, (path, engine_id)


def test_no_engine_case_id_in_the_graph_views(world: World) -> None:
    api = world.api
    entity = world.entities["E-1"]
    for suffix in ("graph", "cluster"):
        text = body_text(api.get("meena", f"/entities/{entity}/{suffix}"))
        for engine_id in engine_ids(world).values():
            assert engine_id not in text, (suffix, engine_id)


def test_a_grant_holder_reads_case_numbers_and_never_the_far_engine_id(world: World) -> None:
    """bharat sees C-101 only and reads L-1 to C-201 under a grant. The ID_SAME_OWNER item says
    which cases the two stated users are in: the same numbers `ends` and `sources` already show
    this reader, and never the far case's engine id."""
    api = world.api
    created = request_access(api, world)
    api.post("farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30})
    link = world.links["L-1"]

    payload = api.get("bharat", f"/links/{link}/explanation").json()

    [(kind, params)] = case_params(support_items(payload))
    assert kind == "ID_SAME_OWNER"
    assert {params["case_a"], params["case_b"]} == {"C-101", "C-201"}
    for path in (f"/links/{link}", f"/links/{link}/explanation", "/links", "/review-queue"):
        assert "C-203" not in body_text(api.get("bharat", path)), path


def test_a_viewer_with_no_grant_never_gets_the_far_engine_id(world: World) -> None:
    """Before the request is approved bharat sees a stub for L-1 and nothing from C-201."""
    api = world.api
    for path in ("/links", "/review-queue", f"/entities/{world.entities['E-1']}"):
        text = body_text(api.get("bharat", path))
        assert "C-203" not in text and "C-201" not in text, path
