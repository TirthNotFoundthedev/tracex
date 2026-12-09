"""Committed decisions reach the engine in order, are retried while the API lives, and a failed
delivery never turns a committed decision into a failed answer (D3 F6, R2-C-BACK-codex X8,
R2-C-FRONT-codex X8)."""

import time

import pytest
from fastapi.testclient import TestClient
from psycopg import errors as pg_errors

from tests.api.conftest import World
from tests.api.test_startup import confirm_while_engine_is_down, wait_ready
from tracex_api.db import many, one
from tracex_api.main import create_app
from tracex_engine.matching import LinkState


def _unacked(world: World) -> int:
    with world.api.owner() as conn:
        row = one(conn, "SELECT count(*) AS n FROM decision_outbox WHERE acked_at IS NULL")
    assert row is not None
    return int(row["n"])


def test_a_later_decision_waits_for_the_earlier_one_on_its_link(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """CONFIRM could not be delivered. UNDO is committed after it and must not reach the engine
    first: the engine would refuse it (the edge is still AUTO) and then accept CONFIRM, leaving
    the graph CONFIRMED while Postgres audits UNDONE."""
    api = world.api
    link_id = world.links["L-2"]
    restore = confirm_while_engine_is_down(world, monkeypatch)
    restore()
    undo = api.post("meena", f"/links/{link_id}/undo", {"reason": "entered in error, checked"})
    assert undo.status_code == 200, undo.text
    assert undo.json()["state"] == "UNDONE"
    edge = api.engine.links.get(link_id)
    assert edge is not None and edge.state is LinkState.UNDONE
    assert [(h.from_state, h.to_state) for h in edge.history if h.decision_id] == [
        (LinkState.AUTO, LinkState.CONFIRMED),
        (LinkState.CONFIRMED, LinkState.UNDONE),
    ]
    assert _unacked(world) == 0


def test_a_run_refused_for_an_undelivered_decision_says_so_not_run_in_progress(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """R2-C-BACK-sonnet X3: a stuck outbox row is not a running job (nothing to poll)."""
    confirm_while_engine_is_down(world, monkeypatch)  # the engine stays down
    answer = world.api.post("hari", "/matching/runs", {})
    assert answer.status_code == 409, answer.text
    assert answer.json()["code"] == "DECISIONS_NOT_DELIVERED"


def test_a_failed_first_delivery_keeps_every_later_decision_for_the_link_waiting(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    link_id = world.links["L-2"]
    confirm_while_engine_is_down(world, monkeypatch)  # the engine stays down
    undo = api.post("meena", f"/links/{link_id}/undo", {"reason": "entered in error, checked"})
    assert undo.status_code == 200, undo.text
    assert _unacked(world) == 2
    edge = api.engine.links.get(link_id)
    assert edge is not None and edge.state is LinkState.AUTO


def test_the_retry_worker_delivers_after_the_graph_comes_back(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    link_id = world.links["L-2"]
    restore = confirm_while_engine_is_down(world, monkeypatch)
    monkeypatch.setattr("tracex_api.main.OUTBOX_RETRY_SECONDS", 0.2)
    with TestClient(create_app(api.settings, api.engine, api.clock)) as client:
        assert wait_ready(client) == 200
        assert _unacked(world) == 1  # the startup sweep tried once and the graph was down
        restore()
        deadline = time.monotonic() + 30
        while _unacked(world) and time.monotonic() < deadline:
            time.sleep(0.2)
    assert _unacked(world) == 0
    edge = api.engine.links.get(link_id)
    assert edge is not None and edge.state is LinkState.CONFIRMED


def test_a_lock_error_after_the_commit_still_answers_the_committed_decision(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api
    link_id = world.links["L-2"]

    def locked(*_: object, **__: object) -> None:
        raise pg_errors.LockNotAvailable("the outbox row is locked")

    monkeypatch.setattr("tracex_api.routers.links.send_decision", locked)
    response = api.post("bharat", f"/links/{link_id}/confirm", {})
    assert response.status_code == 200, response.text
    assert response.json()["state"] == "CONFIRMED"
    with api.owner() as conn:
        states = many(conn, "SELECT state FROM links WHERE link_id = %s", (link_id,))
    assert states == [{"state": "CONFIRMED"}]
    assert _unacked(world) == 1  # left for the retry worker
