"""A run that moves one link twice is persisted step by step (R2-C-BACK-codex X3)."""

import uuid

import pytest

from tests.api.conftest import World
from tests.api.helpers import ctx_for
from tracex_api.db import many, one
from tracex_api.engine_bridge import persist_result
from tracex_engine.matching import LinkState, RunRecord, RunResult, RunStatus, TransitionRecord

T1 = "2026-11-21T10:00:00.000Z"
T2 = "2026-11-21T10:00:01.000Z"


def _run_row(world: World) -> str:
    run_id = str(uuid.uuid4())
    with world.api.owner() as conn:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, ruleset_version, thresholds_version, status) "
            "VALUES (%s, now(), 'engine-matching/1.1', 1, 'SUCCEEDED')",
            (uuid.UUID(run_id),),
        )
        conn.commit()
    return run_id


def _persist(world: World, run_id: str, records: tuple[TransitionRecord, ...]) -> None:
    api = world.api
    run = RunRecord(
        run_id, T1, None, "u", (), "engine-matching/1.1", 1, {}, {}, 0, RunStatus.SUCCEEDED
    )
    with api.api_role() as conn:
        ctx = ctx_for(api, conn)
        persist_result(ctx, RunResult(run, records), run_id)
        ctx.commit()


def test_an_auto_link_that_falls_to_low_is_demoted_then_withdrawn_in_postgres(
    world: World,
) -> None:
    """The engine reports AUTO to SUGGESTED to withdrawn and has already deleted the edge."""
    api = world.api
    link_id = world.links["L-2"]
    assert api.engine.links.get(link_id) is not None
    api.engine.links.remove(link_id)
    run_id = _run_row(world)
    demoted = TransitionRecord(
        link_id, LinkState.AUTO, LinkState.SUGGESTED, "engine", run_id, None, "DEMOTED", T1
    )
    gone = TransitionRecord(
        link_id, LinkState.SUGGESTED, None, "engine", run_id, None, "WITHDRAWN", T2
    )
    reverted = len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))
    demotions = len(api.audit_rows("LINK_DEMOTED"))
    withdrawals = len(api.audit_rows("LINK_WITHDRAWN"))

    _persist(world, run_id, (demoted, gone))

    with api.owner() as conn:
        assert one(conn, "SELECT state FROM links WHERE link_id = %s", (link_id,)) == {
            "state": "WITHDRAWN"
        }
        steps = many(
            conn,
            "SELECT from_state, to_state FROM link_history WHERE match_run_id = %s ORDER BY id",
            (uuid.UUID(run_id),),
        )
    assert steps == [
        {"from_state": "AUTO", "to_state": "SUGGESTED"},
        {"from_state": "SUGGESTED", "to_state": None},
    ]
    assert len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted
    assert len(api.audit_rows("LINK_DEMOTED")) == demotions + 1
    assert len(api.audit_rows("LINK_WITHDRAWN")) == withdrawals + 1


def test_a_chain_that_does_not_follow_the_stored_state_is_still_rejected(world: World) -> None:
    api = world.api
    link_id = world.links["L-2"]  # AUTO in Postgres
    run_id = _run_row(world)
    skipped = TransitionRecord(
        link_id, LinkState.SUGGESTED, None, "engine", run_id, None, "WITHDRAWN", T1
    )
    reverted = len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))

    _persist(world, run_id, (skipped,))

    with api.owner() as conn:
        assert one(conn, "SELECT state FROM links WHERE link_id = %s", (link_id,)) == {
            "state": "AUTO"
        }
    assert len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted + 1


def test_a_run_that_fails_to_persist_is_closed_with_its_completion_audit_row(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = world.api

    def broken(*_: object, **__: object) -> None:
        raise RuntimeError("the mirror write failed")

    monkeypatch.setattr("tracex_api.routers.admin.persist_result", broken)
    completed = len(api.audit_rows("MATCHING_RUN_COMPLETED"))

    assert api.post("hari", "/matching/runs", {}).status_code == 500

    rows = api.audit_rows("MATCHING_RUN_COMPLETED")
    assert len(rows) == completed + 1
    assert rows[-1]["outcome"] == "FAILED"
    with api.owner() as conn:
        run = one(conn, "SELECT status, error_code FROM match_runs ORDER BY started_at DESC")
    assert run == {"status": "FAILED", "error_code": "PERSIST_ERROR"}
