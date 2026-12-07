"""D3 F2: an approval must serialize with a link closure (and with other request decisions)."""

import threading
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

from tests.api.conftest import World
from tests.api.test_access import doc_id, request_access
from tracex_api.db import many, one
from tracex_api.views import _far_case


def _approve_in_thread(world: World, request_id: str, out: dict[str, Any]) -> threading.Thread:
    def run() -> None:
        out["response"] = world.api.post(
            "farid", f"/access-requests/{request_id}/approve", {"duration_days": 30}
        )

    thread = threading.Thread(target=run)
    thread.start()
    return thread


def test_f2_approval_waits_for_a_link_closure_and_leaves_no_grant(world: World) -> None:
    api = world.api
    created = request_access(api, world)
    link_id = world.links["L-1"]
    api.h("farid")  # log in first so the race is only about the approval
    out: dict[str, Any] = {}
    with api.owner() as closer:
        closer.execute("SELECT 1 FROM links WHERE link_id = %s FOR UPDATE", (link_id,))
        thread = _approve_in_thread(world, created["request_id"], out)
        thread.join(timeout=2)
        assert thread.is_alive(), "approval did not wait for the link row"
        closer.execute("UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (link_id,))
        closer.commit()
    thread.join(timeout=10)
    assert out["response"].status_code == 409, out["response"].text
    with api.owner() as conn:
        assert many(conn, "SELECT id FROM access_grants WHERE link_id = %s", (link_id,)) == []


def test_f2_a_denied_request_cannot_be_approved_by_a_stale_read(world: World) -> None:
    api = world.api
    created = request_access(api, world)
    api.h("farid")
    out: dict[str, Any] = {}
    with api.owner() as denier:
        denier.execute(
            "SELECT 1 FROM access_requests WHERE id = %s FOR UPDATE", (created["request_id"],)
        )
        thread = _approve_in_thread(world, created["request_id"], out)
        thread.join(timeout=2)
        assert thread.is_alive(), "approval did not wait for the request row"
        denier.execute(
            "UPDATE access_requests SET state = 'DENIED' WHERE id = %s", (created["request_id"],)
        )
        denier.commit()
    thread.join(timeout=10)
    assert out["response"].status_code == 409, out["response"].text
    with api.owner() as conn:
        assert many(conn, "SELECT id FROM access_grants") == []


def test_f2_a_grant_on_a_closed_link_is_not_honoured(world: World) -> None:
    api = world.api
    created = request_access(api, world)
    assert (
        api.post(
            "farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30}
        ).status_code
        == 200
    )
    assert api.get("bharat", f"/links/{world.links['L-1']}").status_code == 200
    with api.owner() as conn:
        conn.execute(
            "UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (world.links["L-1"],)
        )
        conn.commit()
        grant = one(conn, "SELECT state FROM access_grants")
    assert grant is not None and grant["state"] == "ACTIVE"
    assert api.get("bharat", f"/links/{world.links['L-1']}").status_code == 404


def test_f2_source_lines_through_a_grant_stop_when_the_link_closes(world: World) -> None:
    api = world.api
    created = request_access(api, world)
    api.post("farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30})
    far = doc_id(api, "C-201")
    with api.owner() as conn:
        rng = one(
            conn,
            "SELECT line_from, line_to FROM grant_line_ranges WHERE document_id = %s LIMIT 1",
            (far,),
        )
    assert rng is not None
    params = {"line_from": rng["line_from"], "line_to": rng["line_from"]}
    assert api.get("bharat", f"/documents/{far}/lines", **params).status_code == 200
    with api.owner() as conn:
        conn.execute(
            "UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (world.links["L-1"],)
        )
        conn.commit()
    assert api.get("bharat", f"/documents/{far}/lines", **params).status_code == 404


def test_f2_far_case_reads_no_grant_on_a_closed_link(world: World) -> None:
    api = world.api
    created = request_access(api, world)
    api.post("farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30})
    link_id = world.links["L-1"]
    with api.owner() as conn:
        holder = one(conn, "SELECT holder_id FROM access_grants")
        assert holder is not None
        ctx: Any = SimpleNamespace(
            conn=conn,
            me=SimpleNamespace(user_id=str(holder["holder_id"])),
            now=lambda: datetime.now(UTC),
        )
        facts: Any = SimpleNamespace(row={"link_id": link_id})
        assert _far_case(ctx, facts) is not None
        conn.execute("UPDATE links SET state = 'REJECTED' WHERE link_id = %s", (link_id,))
        conn.commit()
        assert _far_case(ctx, facts) is None
