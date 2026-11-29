"""Dutta's gate on #88: stale scope for every change kind, and denial rows never lost (TIR-88)."""

import threading
import time
import uuid
from typing import Any

import psycopg
import pytest

from tests.api.conftest import World
from tests.api.test_change_allowlist import Ids
from tests.api.test_hardening import approve
from tracex_api.db import one

AUDIT_LOCK_KEY = 7_204_001


def district_named(world: World, name: str) -> str:
    with world.api.owner() as conn:
        row = one(conn, "SELECT id FROM districts WHERE name = %s", (name,))
    assert row is not None
    return str(row["id"])


def propose(world: World, body: dict[str, Any]) -> dict[str, Any]:
    response = world.api.post("hari", "/pending-changes", body)
    assert response.status_code == 201, response.text
    out: dict[str, Any] = response.json()
    return out


def move_to_lakeside(world: World, who: str) -> None:
    ids = Ids(world.api)
    move = propose(
        world,
        {
            "kind": "USER_JURISDICTION",
            "subject_user_id": ids.users[who],
            "new_value": {"district_id": district_named(world, "Lakeside")},
        },
    )
    assert approve(world, move["change_id"]).status_code == 200


def active_of(world: World, who: str) -> bool:
    ids = Ids(world.api)
    with world.api.owner() as conn:
        user = one(conn, "SELECT active FROM users WHERE id = %s", (ids.users[who],))
    assert user is not None
    return bool(user["active"])


# Every change kind with a subject goes stale when the subject moves or changes role.


def test_an_enable_is_refused_after_the_user_moved_outside_the_approvers_cover(
    world: World,
) -> None:
    ids = Ids(world.api)
    # omkar is in Hillcrest, which deepak covers; Lakeside he does not.
    enable = propose(world, {"kind": "USER_ENABLE", "subject_user_id": ids.users["omkar"]})
    move_to_lakeside(world, "omkar")
    stale = approve(world, enable["change_id"], who="deepak")
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"
    assert active_of(world, "omkar") is False


def test_an_enable_is_refused_after_the_user_became_an_all_state_senior(world: World) -> None:
    ids = Ids(world.api)
    enable = propose(world, {"kind": "USER_ENABLE", "subject_user_id": ids.users["omkar"]})
    promote = propose(
        world,
        {
            "kind": "USER_ROLE",
            "subject_user_id": ids.users["omkar"],
            "new_value": {"role": "SENIOR", "coverage": {"all_states": True}},
        },
    )
    assert approve(world, promote["change_id"]).status_code == 200
    stale = approve(world, enable["change_id"], who="deepak")
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"
    assert active_of(world, "omkar") is False


def test_an_assignment_is_refused_after_the_user_moved(world: World) -> None:
    ids = Ids(world.api)
    assign = propose(
        world,
        {
            "kind": "ASSIGNMENT_ADD",
            "subject_user_id": ids.users["isha"],
            "new_value": {"case_number": "C-101"},
        },
    )
    move_to_lakeside(world, "isha")
    stale = approve(world, assign["change_id"], who="deepak")
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"


def test_every_change_with_a_subject_records_the_subjects_scope(world: World) -> None:
    ids = Ids(world.api)
    bodies: list[dict[str, Any]] = [
        {"kind": "USER_DISABLE", "subject_user_id": ids.users["bharat"]},
        {"kind": "USER_ENABLE", "subject_user_id": ids.users["omkar"]},
        {
            "kind": "ASSIGNMENT_ADD",
            "subject_user_id": ids.users["isha"],
            "new_value": {"case_number": "C-101"},
        },
    ]
    for body in bodies:
        old = propose(world, body)["old_value"]
        assert "role" in old and "district_id" in old, (body["kind"], old)


def test_an_unmoved_user_still_gets_the_enable(world: World) -> None:
    ids = Ids(world.api)
    enable = propose(world, {"kind": "USER_ENABLE", "subject_user_id": ids.users["omkar"]})
    assert approve(world, enable["change_id"], who="deepak").status_code == 200
    assert active_of(world, "omkar") is True


# Denial rows are never lost to the lock limit.


def hold_audit_lock(url: str, seconds: float) -> threading.Thread:
    """A session that holds the audit advisory lock, as a long business transaction does."""
    ready = threading.Event()

    def hold() -> None:
        with psycopg.connect(url) as conn:
            conn.execute("SELECT pg_advisory_xact_lock(%s)", (AUDIT_LOCK_KEY,))
            ready.set()
            time.sleep(seconds)
            conn.rollback()

    thread = threading.Thread(target=hold, daemon=True)
    thread.start()
    assert ready.wait(timeout=20)
    return thread


def test_a_denial_row_is_written_even_when_the_audit_lock_is_busy(world: World) -> None:
    api = world.api
    api.h("bharat")  # sign in before the lock is held
    before = len(api.audit_rows("ACCESS_DENIED"))
    holder = hold_audit_lock(api.migrator_url, 6.5)
    try:
        response = api.get("bharat", f"/links/{uuid.uuid4()}")
    finally:
        holder.join(timeout=30)
    assert response.status_code == 404, response.text
    assert len(api.audit_rows("ACCESS_DENIED")) == before + 1


def test_a_failed_login_row_is_written_even_when_the_audit_lock_is_busy(world: World) -> None:
    api = world.api
    before = len(api.audit_rows("AUTH_LOGIN_FAILED"))
    holder = hold_audit_lock(api.migrator_url, 6.5)
    try:
        response = api.client.post("/auth/login", json={"username": "bharat", "password": "bad"})
    finally:
        holder.join(timeout=30)
    assert response.status_code == 401, response.text
    assert len(api.audit_rows("AUTH_LOGIN_FAILED")) == before + 1


def test_a_denial_row_that_cannot_be_written_answers_500_not_busy(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tracex_api import audit

    def refuse(*args: Any, **kwargs: Any) -> None:
        raise psycopg.errors.LockNotAvailable("simulated")

    world.api.h("bharat")
    monkeypatch.setattr(audit, "append", refuse)
    response = world.api.get("bharat", f"/links/{uuid.uuid4()}")
    assert response.status_code == 500, response.text
    assert response.json()["code"] == "INTERNAL"
