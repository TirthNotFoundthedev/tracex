"""Stale-district approval, request time limits and the retryable lock answer (TIR-88)."""

import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import psycopg
import pytest

from tests.api.conftest import World
from tests.api.test_change_allowlist import Ids, pending_count
from tracex_api import db
from tracex_api.db import one


def approve(world: World, change_id: str, who: str = "meena") -> Any:
    shown = world.api.get(who, f"/pending-changes/{change_id}").json()
    return world.api.post(
        who, f"/pending-changes/{change_id}/approve", {"change_hash": shown["change_hash"]}
    )


def other_district_of(world: World, ids: Ids, who: str) -> str:
    with world.api.owner() as conn:
        row = one(conn, "SELECT district_id FROM users WHERE id = %s", (ids.users[who],))
    assert row is not None
    return ids.other_district if str(row["district_id"]) == ids.district else ids.district


# F1: the old value covers what decides who may approve.


def test_a_role_change_records_the_district_and_a_jurisdiction_change_the_role(
    world: World,
) -> None:
    api = world.api
    ids = Ids(api)
    role = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["bharat"],
            "new_value": {"role": "SUPERVISOR"},
        },
    )
    assert role.status_code == 201, role.text
    old = role.json()["old_value"]
    with api.owner() as conn:
        row = one(conn, "SELECT role, district_id FROM users WHERE id = %s", (ids.users["bharat"],))
    assert row is not None
    assert old == {"role": row["role"], "district_id": str(row["district_id"])}
    area = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_JURISDICTION",
            "subject_user_id": ids.users["charu"],
            "new_value": {"district_id": other_district_of(world, ids, "charu")},
        },
    )
    assert area.status_code == 201, area.text
    assert area.json()["old_value"]["role"] == "SUPERVISOR"


def test_a_role_change_is_refused_after_the_user_moved_district(world: World) -> None:
    api = world.api
    ids = Ids(api)
    role = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["bharat"],
            "new_value": {"role": "SUPERVISOR"},
        },
    )
    move = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_JURISDICTION",
            "subject_user_id": ids.users["bharat"],
            "new_value": {"district_id": other_district_of(world, ids, "bharat")},
        },
    )
    assert role.status_code == 201 and move.status_code == 201
    assert approve(world, move.json()["change_id"]).status_code == 200
    stale = approve(world, role.json()["change_id"])
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"
    with api.owner() as conn:
        user = one(conn, "SELECT role FROM users WHERE id = %s", (ids.users["bharat"],))
    assert user is not None and user["role"] != "SUPERVISOR"


def test_a_coverage_change_is_refused_after_the_user_changed_role(world: World) -> None:
    api = world.api
    ids = Ids(api)
    cover = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_JURISDICTION",
            "subject_user_id": ids.users["deepak"],
            "new_value": {"coverage": {"state_ids": [ids.state], "district_ids": []}},
        },
    )
    admin = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["deepak"],
            "new_value": {"role": "ADMIN"},
        },
    )
    assert cover.status_code == 201 and admin.status_code == 201, (cover.text, admin.text)
    assert approve(world, admin.json()["change_id"]).status_code == 200
    stale = approve(world, cover.json()["change_id"])
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"
    assert pending_count(api) >= 1


def test_an_unmoved_user_still_gets_the_role_change(world: World) -> None:
    api = world.api
    ids = Ids(api)
    role = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["bharat"],
            "new_value": {"role": "SUPERVISOR"},
        },
    )
    assert role.status_code == 201, role.text
    assert approve(world, role.json()["change_id"]).status_code == 200


# F2: every API connection has time limits.


def settings_of(url: str, **limits: Any) -> dict[str, str]:
    with db.connect(url, **limits) as conn:
        out = {}
        for name in ("lock_timeout", "statement_timeout", "idle_in_transaction_session_timeout"):
            row = one(conn, f"SHOW {name}")
            assert row is not None
            out[name] = str(row[name])
        return out


def test_a_request_connection_has_three_limits(world: World) -> None:
    got = settings_of(world.api.settings.database_url, limits=True)
    assert got == {
        "lock_timeout": "5s",
        "statement_timeout": "30s",
        "idle_in_transaction_session_timeout": "1min",
    }


def test_a_slow_statement_is_cut_off(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(db, "STATEMENT_TIMEOUT_MS", 300)
    url = world.api.settings.database_url
    with db.connect(url, limits=True) as conn, pytest.raises(psycopg.errors.QueryCanceled):
        conn.execute("SELECT pg_sleep(3)")


def test_a_session_idle_in_a_transaction_is_ended(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(db, "IDLE_IN_TRANSACTION_TIMEOUT_MS", 300)
    conn = db.connect(world.api.settings.database_url, limits=True)
    try:
        conn.execute("SELECT 1")
        time.sleep(1.5)
        with pytest.raises(psycopg.Error):
            conn.execute("SELECT 1")
    finally:
        conn.close()


def test_the_denial_audit_append_is_bounded_too(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tracex_api import context

    calls: list[dict[str, Any]] = []
    real = db.connect

    def spy(url: str, *args: Any, **kwargs: Any) -> Any:
        calls.append(kwargs)
        return real(url, *args, **kwargs)

    monkeypatch.setattr(context, "connect", spy, raising=True)
    context._append_independent(world.api.client.app.state.tracex, [])  # type: ignore[attr-defined]
    assert calls == [{"limits": True, "wait_for_locks": True}]


# F3: a lock wait answers a retryable 409 BUSY, not a 500.


def test_a_decision_blocked_by_a_lock_answers_busy_and_can_be_retried(world: World) -> None:
    api = world.api
    ids = Ids(api)
    proposed = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["bharat"],
            "new_value": {"role": "ADMIN"},
        },
    )
    assert proposed.status_code == 201, proposed.text
    change = proposed.json()
    shown = api.get("meena", f"/pending-changes/{change['change_id']}").json()
    body = {"change_hash": shown["change_hash"]}
    path = f"/pending-changes/{change['change_id']}/approve"
    before = len(api.audit_rows("CHANGE_APPROVED"))
    holder = api.owner()
    pool = ThreadPoolExecutor(1)
    try:
        holder.execute(
            "SELECT 1 FROM pending_changes WHERE id = %s FOR UPDATE", (change["change_id"],)
        )
        started = time.monotonic()
        blocked = pool.submit(api.post, "meena", path, body)
        response = blocked.result(timeout=30)
        waited = time.monotonic() - started
    finally:
        holder.rollback()
        holder.close()
        pool.shutdown(wait=True)
    assert response.status_code == 409, response.text
    assert response.json() == {"code": "BUSY", "message_key": "error.busy"}
    assert int(response.headers["Retry-After"]) >= 1
    assert waited < 15, waited
    assert len(api.audit_rows("CHANGE_APPROVED")) == before
    retried = api.post("meena", path, body)
    assert retried.status_code == 200, retried.text
