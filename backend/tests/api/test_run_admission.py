"""One admission path into the engine (D3 F5, R2-C-BACK-codex X4, R2-C-BACK-sonnet X6)."""

import time
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from tests.api.conftest import World
from tests.api.test_startup import wait_ready
from tracex_api.db import many, one
from tracex_api.engine_bridge import ADMISSION_LOCK_KEY, RUN_LOCK_CLASS
from tracex_api.main import create_app


def test_a_decision_and_a_run_wait_for_the_same_admission_lock(world: World) -> None:
    """Both paths take `lock_admission` before they check the other side. While one holder has
    it, a run and a decision each answer a retryable BUSY and change nothing."""
    api = world.api
    link = world.links["L-2"]
    confirmed = len(api.audit_rows("LINK_CONFIRMED"))
    holder = api.owner()
    pool = ThreadPoolExecutor(2)
    try:
        holder.execute("SELECT pg_advisory_xact_lock(%s)", (ADMISSION_LOCK_KEY,))
        run = pool.submit(api.post, "hari", "/matching/runs", {})
        decision = pool.submit(api.post, "bharat", f"/links/{link}/confirm", {})
        answers = [run.result(timeout=30), decision.result(timeout=30)]
    finally:
        holder.rollback()
        holder.close()
        pool.shutdown(wait=True)
    assert [(a.status_code, a.json()["code"]) for a in answers] == [(409, "BUSY")] * 2
    with api.owner() as conn:
        assert one(conn, "SELECT 1 AS x FROM decision_outbox WHERE link_id = %s", (link,)) is None
        assert len(api.audit_rows("LINK_CONFIRMED")) == confirmed


def test_a_second_worker_starting_does_not_interrupt_a_run_that_is_alive(world: World) -> None:
    api = world.api
    run_id = str(uuid.uuid4())
    with api.owner() as conn:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, ruleset_version, thresholds_version, status) "
            "VALUES (%s, now(), 'engine-matching/1.1', 1, 'RUNNING')",
            (uuid.UUID(run_id),),
        )
        conn.commit()
    live = api.owner()  # the connection of the worker that is running the match
    live.execute("SELECT pg_advisory_lock(%s, hashtext(%s))", (RUN_LOCK_CLASS, run_id))
    try:
        with TestClient(create_app(api.settings, api.engine, api.clock)) as client:
            state = client.app.state.tracex  # type: ignore[attr-defined]
            deadline = time.monotonic() + 30
            while not state.withdrawals_deferred and time.monotonic() < deadline:
                time.sleep(0.2)  # the sweep saw a live run and held back
            assert state.withdrawals_deferred
        with api.owner() as conn:
            row = one(conn, "SELECT status FROM match_runs WHERE id = %s", (run_id,))
        assert row == {"status": "RUNNING"}
        assert api.post("hari", "/matching/runs", {}).status_code == 409
    finally:
        live.close()  # the owner dies: its session lock goes with it
    with TestClient(create_app(api.settings, api.engine, api.clock)) as client:
        assert wait_ready(client) == 200
    with api.owner() as conn:
        row = one(conn, "SELECT status, error_code FROM match_runs WHERE id = %s", (run_id,))
    assert row == {"status": "FAILED", "error_code": "INTERRUPTED"}


def test_a_run_with_nothing_new_records_that_it_covered_every_case(world: World) -> None:
    api = world.api
    run = api.post("hari", "/matching/runs", {})
    assert run.status_code == 202, run.text
    assert run.json()["input_batch_count"] == 0
    with api.owner() as conn:
        stored = one(
            conn,
            "SELECT input_case_ids FROM match_runs WHERE id = %s",
            (run.json()["run_id"],),
        )
        cases = many(conn, "SELECT id FROM cases")
    assert stored is not None
    assert {str(c) for c in stored["input_case_ids"]} == {str(c["id"]) for c in cases}
