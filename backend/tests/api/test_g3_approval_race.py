"""D3 F7: change approvals take turns, so two seniors cannot disable each other."""

import threading
from typing import Any

from tests.api.conftest import World
from tracex_api.db import many, one
from tracex_api.routers.changes import APPROVAL_LOCK_KEY


def _two_all_state_seniors(world: World) -> dict[str, str]:
    with world.api.owner() as conn:
        users = {r["username"]: str(r["id"]) for r in many(conn, "SELECT id, username FROM users")}
        conn.execute("DELETE FROM user_coverage WHERE user_id = %s", (users["deepak"],))
        conn.execute(
            "INSERT INTO user_coverage (user_id, all_states) VALUES (%s, true)", (users["deepak"],)
        )
        conn.commit()
    return users


def test_f7_two_seniors_cannot_approve_the_disabling_of_each_other(world: World) -> None:
    api = world.api
    users = _two_all_state_seniors(world)
    ids: dict[str, str] = {}
    for target in ("deepak", "meena"):
        response = api.post(
            "hari", "/pending-changes", {"kind": "USER_DISABLE", "subject_user_id": users[target]}
        )
        assert response.status_code == 201, response.text
        ids[target] = response.json()["change_id"]
    hashes = {
        t: api.get("meena" if t == "deepak" else "deepak", f"/pending-changes/{ids[t]}").json()[
            "change_hash"
        ]
        for t in ids
    }
    api.h("meena"), api.h("deepak")
    out: dict[str, Any] = {}

    def approve(actor: str, target: str) -> None:
        out[actor] = api.post(
            actor, f"/pending-changes/{ids[target]}/approve", {"change_hash": hashes[target]}
        )

    with api.owner() as holder:
        holder.execute("SELECT pg_advisory_xact_lock(%s)", (APPROVAL_LOCK_KEY,))
        threads = [
            threading.Thread(target=approve, args=("meena", "deepak")),
            threading.Thread(target=approve, args=("deepak", "meena")),
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=2)
        assert all(t.is_alive() for t in threads), "approvals did not wait for their turn"
        holder.rollback()
    for t in threads:
        t.join(timeout=20)
    with api.owner() as conn:
        active = many(conn, "SELECT username FROM users WHERE role = 'SENIOR' AND active")
        done = one(conn, "SELECT count(*) AS n FROM pending_changes WHERE state = 'APPROVED'")
    assert done is not None and done["n"] == 1, {k: v.text for k, v in out.items()}
    assert len(active) == 1
