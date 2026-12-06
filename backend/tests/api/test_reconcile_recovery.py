"""Startup recovery of engine changes to links Postgres already has (D3 F4, R2-C-BACK-sonnet X3)."""

import uuid
from decimal import Decimal

from tests.api.conftest import World
from tests.api.helpers import ctx_for
from tracex_api.db import many, one
from tracex_api.engine_bridge import reconcile
from tracex_engine.matching import HistoryEntry, LinkState

AT = "2026-11-21T10:00:00.000Z"


def _sweep(world: World) -> dict[str, int]:
    with world.api.api_role() as conn:
        ctx = ctx_for(world.api, conn)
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
