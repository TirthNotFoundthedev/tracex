"""Startup recovery of engine changes to links Postgres already has (D3 F4, R2-C-BACK-sonnet X3)."""

import uuid
from decimal import Decimal

from tests.api.conftest import World
from tests.api.helpers import ctx_for
from tracex_api.db import many, one
from tracex_api.engine_bridge import reconcile
from tracex_engine.matching import HistoryEntry, LinkState

AT = "2026-11-21T10:00:00.000Z"


def _sweep(world: World, *, first_sweep_done: bool = False) -> dict[str, int]:
    with world.api.api_role() as conn:
        ctx = ctx_for(world.api, conn)
        ctx.state.stale_runs_handled = first_sweep_done  # a RUNNING row later is a live run
        return reconcile(ctx)


def _demote_in_the_engine_only(world: World, link_id: str) -> str:
    """What a crash after the engine commit leaves: the edge is SUGGESTED at a new score under a
    run Postgres never heard of, and Postgres still says AUTO."""
    engine = world.api.engine
    edge = engine.links.get(link_id)
    assert edge is not None
    run_id = str(uuid.uuid4())
    step = HistoryEntry(LinkState.AUTO, LinkState.SUGGESTED, "engine", AT, "DEMOTED", None, None)
    engine.links.put(
        edge.with_changes(
            state=LinkState.SUGGESTED,
            score=Decimal("49.5"),
            match_run_id=run_id,
            updated_at=AT,
            history=(*edge.history, step),
        )
    )
    return run_id


def test_a_healthy_store_needs_no_recovery(world: World) -> None:
    reverted = len(world.api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))
    counts = _sweep(world)
    assert counts["recovered"] == 0 and counts["reverted"] == 0
    assert len(world.api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted


def test_an_engine_demotion_that_never_reached_postgres_is_recovered_once(world: World) -> None:
    api = world.api
    link_id = world.links["L-2"]
    run_id = _demote_in_the_engine_only(world, link_id)
    demotions = len(api.audit_rows("LINK_DEMOTED"))

    assert _sweep(world)["recovered"] == 1

    with api.owner() as conn:
        row = one(
            conn, "SELECT state, score, match_run_id FROM links WHERE link_id = %s", (link_id,)
        )
        steps = many(
            conn,
            "SELECT from_state, to_state FROM link_history WHERE link_id = %s AND "
            "actor_kind = 'ENGINE' ORDER BY id",
            (link_id,),
        )
    assert row is not None
    assert (row["state"], row["score"], str(row["match_run_id"])) == (
        "SUGGESTED",
        Decimal("49.5"),
        run_id,
    )
    assert steps[-1] == {"from_state": "AUTO", "to_state": "SUGGESTED"}
    assert len(api.audit_rows("LINK_DEMOTED")) == demotions + 1
    assert _sweep(world)["recovered"] == 0
    assert len(api.audit_rows("LINK_DEMOTED")) == demotions + 1


def test_a_human_decision_made_on_the_stale_state_wins_and_the_edge_is_put_back(
    world: World,
) -> None:
    """Postgres says CONFIRMED (an officer confirmed the AUTO link the engine had already
    demoted, so the engine answered STATE_MISMATCH). Sweeping settles it for good."""
    api = world.api
    link_id = world.links["L-2"]
    _demote_in_the_engine_only(world, link_id)
    decision = uuid.uuid4()
    with api.owner() as conn:
        user = one(conn, "SELECT id FROM users WHERE username = 'bharat'")
        assert user is not None
        conn.execute("UPDATE links SET state = 'CONFIRMED' WHERE link_id = %s", (link_id,))
        conn.execute(
            "INSERT INTO link_history (link_id, from_state, to_state, actor_kind, actor_user_id, "
            "at, decision_id) VALUES (%s, 'AUTO', 'CONFIRMED', 'USER', %s, now(), %s)",
            (link_id, user["id"], decision),
        )
        conn.execute(
            "INSERT INTO decision_outbox (decision_id, link_id, expected_from, to_state, "
            "actor_user_id) VALUES (%s, %s, 'AUTO', 'CONFIRMED', %s)",
            (decision, link_id, user["id"]),
        )
        conn.commit()
    reverted = len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))

    counts = _sweep(world)

    assert counts["recovered"] == 1 and counts["replayed"] == 1
    edge = api.engine.links.get(link_id)
    assert edge is not None and edge.state is LinkState.CONFIRMED
    assert len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted + 1
    with api.owner() as conn:
        assert one(conn, "SELECT state FROM links WHERE link_id = %s", (link_id,)) == {
            "state": "CONFIRMED"
        }
        pending = one(conn, "SELECT count(*) AS n FROM decision_outbox WHERE acked_at IS NULL")
    assert pending is not None and pending["n"] == 0
    assert _sweep(world)["recovered"] == 0


def test_nothing_is_recovered_while_a_run_is_running(world: World) -> None:
    """PR review item 1: a RUNNING row with a live owner and an engine edge the run has demoted
    but not persisted yet. The sweep must not write that edge into Postgres: the run's own
    persist would then see `from=AUTO` against a stored SUGGESTED and revert a good edge."""
    api = world.api
    link_id = world.links["L-2"]
    _demote_in_the_engine_only(world, link_id)
    with api.owner() as conn:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, ruleset_version, thresholds_version, status) "
            "VALUES (%s, now(), 'engine-matching/1.1', 1, 'RUNNING')",
            (uuid.uuid4(),),
        )
        conn.commit()
    demotions = len(api.audit_rows("LINK_DEMOTED"))
    reverted = len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))

    counts = _sweep(world, first_sweep_done=True)

    assert counts["recovered"] == 0 and counts["reverted"] == 0
    with api.owner() as conn:
        assert one(conn, "SELECT state FROM links WHERE link_id = %s", (link_id,)) == {
            "state": "AUTO"
        }
    assert len(api.audit_rows("LINK_DEMOTED")) == demotions
    assert len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted
    edge = api.engine.links.get(link_id)
    assert edge is not None and edge.state is LinkState.SUGGESTED


def test_recovered_steps_name_the_run_that_made_them_or_none(world: World) -> None:
    """PR review item 2: two steps from two different runs, neither persisted. Each step keeps
    its own run id (found by time span); a step no run covers gets a null, never the latest run."""
    api = world.api
    link_id = world.links["L-2"]
    edge = api.engine.links.get(link_id)
    assert edge is not None
    old_run, new_run = str(uuid.uuid4()), str(uuid.uuid4())
    t_old, t_new, t_unknown = (
        "2026-11-20T10:00:00.500Z",
        "2026-11-21T10:00:00.000Z",
        "2026-11-19T10:00:00.000Z",
    )
    with api.owner() as conn:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, finished_at, ruleset_version, "
            "thresholds_version, status) VALUES (%s, '2026-11-20T10:00:00Z', "
            "'2026-11-20T10:00:01Z', 'engine-matching/1.1', 1, 'SUCCEEDED')",
            (uuid.UUID(old_run),),
        )
        conn.commit()
    steps = (
        HistoryEntry(
            LinkState.AUTO, LinkState.SUGGESTED, "engine", t_unknown, "DEMOTED", None, None
        ),
        HistoryEntry(LinkState.SUGGESTED, LinkState.AUTO, "engine", t_old, "PROMOTED", None, None),
        HistoryEntry(LinkState.AUTO, LinkState.SUGGESTED, "engine", t_new, "DEMOTED", None, None),
    )
    api.engine.links.put(
        edge.with_changes(
            state=LinkState.SUGGESTED,
            score=Decimal("49.5"),
            match_run_id=new_run,
            updated_at=t_new,
            history=(*edge.history, *steps),
        )
    )

    assert _sweep(world)["recovered"] == 1

    with api.owner() as conn:
        rows = many(
            conn,
            "SELECT reason_code, match_run_id FROM link_history WHERE link_id = %s AND "
            "actor_kind = 'ENGINE' AND reason_code IN ('DEMOTED', 'PROMOTED') ORDER BY id",
            (link_id,),
        )
    assert [
        (r["reason_code"], str(r["match_run_id"]) if r["match_run_id"] else None) for r in rows
    ][-3:] == [("DEMOTED", None), ("PROMOTED", old_run), ("DEMOTED", new_run)]


def test_a_link_with_no_engine_history_in_postgres_is_not_reverted(world: World) -> None:
    """PR review item 3: a seed, an import or a pre-history link has no ENGINE rows in Postgres,
    so the engine's creation step looks missing. It must not be read as a divergence."""
    api = world.api
    with api.superuser() as conn:
        conn.execute("ALTER TABLE link_history DISABLE TRIGGER ALL")
        conn.execute("DELETE FROM link_history WHERE actor_kind = 'ENGINE'")
        conn.execute("ALTER TABLE link_history ENABLE TRIGGER ALL")
    before = {e.link_id: (e.state, e.score) for e in api.engine.links.edges()}
    reverted = len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED"))

    counts = _sweep(world)

    assert counts["reverted"] == 0
    assert len(api.audit_rows("ENGINE_DIVERGENCE_REVERTED")) == reverted
    assert {e.link_id: (e.state, e.score) for e in api.engine.links.edges()} == before
    assert _sweep(world)["reverted"] == 0
