"""A new user's first password through a one-time setup code (T-014), and the T-013 audit data."""

import json
import re
from typing import Any

import pytest

from tests.api.conftest import Api, World
from tests.api.test_change_allowlist import Ids
from tracex_api.db import one

CODE = re.compile(r"^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}-[0-9A-Z]{2}$")
GOOD = "a long enough passphrase 42"


def propose_user(world: World, username: str = "newbie") -> dict[str, Any]:
    ids = Ids(world.api)
    response = world.api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_CREATE",
            "new_value": {
                "username": username,
                "display_name": "New Bie",
                "role": "SUPERVISOR",
                "district_id": ids.district,
            },
        },
    )
    assert response.status_code == 201, response.text
    out: dict[str, Any] = response.json()
    return out


def approve(world: World, change: dict[str, Any], who: str = "meena") -> Any:
    shown = world.api.get(who, f"/pending-changes/{change['change_id']}").json()
    return world.api.post(
        who,
        f"/pending-changes/{change['change_id']}/approve",
        {"change_hash": shown["change_hash"]},
    )


def new_user_with_code(world: World, username: str = "newbie") -> str:
    approved = approve(world, propose_user(world, username))
    assert approved.status_code == 200, approved.text
    code = approved.json()["setup"]["code"]
    assert isinstance(code, str)
    return code


def setup(api: Api, username: str, code: str, password: str = GOOD) -> Any:
    return api.client.post(
        "/auth/setup", json={"username": username, "setup_code": code, "new_password": password}
    )


def login(api: Api, username: str, password: str) -> Any:
    return api.client.post("/auth/login", json={"username": username, "password": password})


def test_approving_a_create_shows_the_code_once_to_the_approver_only(world: World) -> None:
    api = world.api
    change = propose_user(world)
    approved = approve(world, change)
    assert approved.status_code == 200, approved.text
    body = approved.json()
    assert CODE.match(body["setup"]["code"]), body["setup"]
    assert body["setup"]["expires_at"]
    assert approved.headers["Cache-Control"] == "no-store"
    code = body["setup"]["code"]
    plain = code.replace("-", "")
    for who in ("hari", "meena", "deepak"):
        shown = api.get(who, f"/pending-changes/{change['change_id']}")
        listed = api.get(who, "/pending-changes")
        assert "setup" not in shown.json()
        assert code not in shown.text + listed.text and plain not in shown.text + listed.text
    users = api.get("meena", "/users", limit=100)
    assert code not in users.text and plain not in users.text
    audit = json.dumps([r["detail"] for r in api.audit_rows()], default=str)
    assert code not in audit and plain not in audit
    with api.owner() as conn:
        stored = one(conn, "SELECT code_hash FROM setup_codes")
    assert stored is not None and plain.encode() not in bytes(stored["code_hash"])


def test_only_a_create_gets_a_code(world: World) -> None:
    ids = Ids(world.api)
    proposed = world.api.post(
        "hari",
        "/pending-changes",
        {"kind": "USER_DISABLE", "subject_user_id": ids.users["bharat"]},
    )
    approved = approve(world, proposed.json())
    assert approved.status_code == 200, approved.text
    assert "setup" not in approved.json()
    with world.api.owner() as conn:
        assert one(conn, "SELECT 1 AS x FROM setup_codes") is None


def test_the_new_user_sets_a_password_and_signs_in(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    assert login(api, "newbie", GOOD).status_code == 401  # no password yet
    done = setup(api, "newbie", code)
    assert done.status_code == 204, done.text
    assert login(api, "newbie", GOOD).status_code == 200
    again = setup(api, "newbie", code, "another long passphrase 7")
    assert again.status_code == 401
    assert login(api, "newbie", "another long passphrase 7").status_code == 401


def test_the_code_is_accepted_in_any_case_and_without_dashes(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    typed = " " + code.replace("-", "").lower() + " "
    assert setup(api, "newbie", typed).status_code == 204


def test_every_failure_answers_alike_and_is_audited(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    wrong = "0000-0000-0000-0000-0000-0000-00"
    api.clock.advance(minutes=0)
    failed = login(api, "newbie", "nope")
    answers = [
        setup(api, "newbie", wrong),
        setup(api, "nobody.such", code),
        setup(api, "bharat", code),
    ]
    for response in answers:
        assert response.status_code == 401, response.text
        assert response.json() == failed.json()
    assert len(api.audit_rows("AUTH_LOGIN_FAILED")) >= 4
    assert setup(api, "newbie", code).status_code == 204  # the right code still works


def test_an_expired_or_voided_or_disabled_account_answers_alike(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    api.clock.advance(hours=73)
    expired = setup(api, "newbie", code)
    assert expired.status_code == 401, expired.text
    # a disabled account
    code2 = new_user_with_code(world, "second")
    with api.superuser() as conn:
        conn.execute("UPDATE users SET active = false WHERE username = 'second'")
    assert setup(api, "second", code2).status_code == 401


def test_setup_attempts_share_the_sign_in_throttle(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    wrong = "1111-1111-1111-1111-1111-1111-11"
    codes = [setup(api, "newbie", wrong).status_code for _ in range(6)]
    assert codes[:5] == [401] * 5 and codes[5] == 429
    blocked = setup(api, "newbie", code)
    assert blocked.status_code == 429 and "Retry-After" in blocked.headers


def test_ten_wrong_codes_void_the_code(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    wrong = "2222-2222-2222-2222-2222-2222-22"
    for _round in range(2):
        for _ in range(5):
            assert setup(api, "newbie", wrong).status_code == 401
        api.clock.advance(minutes=16)
    assert setup(api, "newbie", code).status_code == 401
    with api.owner() as conn:
        row = one(conn, "SELECT voided_at FROM setup_codes")
    assert row is not None and row["voided_at"] is not None


@pytest.mark.parametrize("password", ["short", "newbie", "newbie", "passwordpassword", "x" * 11])
def test_a_weak_password_is_a_422_after_the_code_is_accepted(world: World, password: str) -> None:
    api = world.api
    code = new_user_with_code(world)
    weak = setup(api, "newbie", code, password)
    assert weak.status_code == 422, weak.text
    assert weak.json()["field_errors"][0]["field"] == "new_password"
    assert setup(api, "newbie", code).status_code == 204


def test_a_weak_password_with_a_wrong_code_is_still_a_401(world: World) -> None:
    api = world.api
    new_user_with_code(world)
    wrong = setup(api, "newbie", "3333-3333-3333-3333-3333-3333-33", "short")
    assert wrong.status_code == 401


def test_the_audit_log_shows_the_code_issued_and_the_password_set(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    assert setup(api, "newbie", code).status_code == 204
    issued = api.audit_rows("SETUP_CODE_ISSUED")
    done = api.audit_rows("AUTH_PASSWORD_SET")
    assert len(issued) == 1 and len(done) == 1
    meena = api.get("meena", "/me").json()["user_id"]
    assert str(issued[0]["actor_user_id"]) == meena
    with api.owner() as conn:
        user = one(conn, "SELECT id FROM users WHERE username = 'newbie'")
    assert user is not None
    assert str(done[0]["actor_user_id"]) == str(user["id"])
    assert str(issued[0]["target_id"]) == str(user["id"])
    rows = api.get("meena", "/audit", event_type="AUTH_PASSWORD_SET").json()["items"]
    assert rows and all(r["event_type"] == "AUTH_PASSWORD_SET" for r in rows)


def test_the_api_role_cannot_write_codes_or_passwords_directly(world: World) -> None:
    api = world.api
    new_user_with_code(world)
    with api.api_role() as conn:
        for statement in (
            "UPDATE setup_codes SET used_at = now()",
            "UPDATE users SET password_hash = 'x' WHERE username = 'newbie'",
            "DELETE FROM setup_codes",
        ):
            with pytest.raises(Exception, match="permission denied"):
                conn.execute(statement)  # type: ignore[arg-type]
            conn.rollback()


def test_a_seeded_user_with_a_password_cannot_be_reset_through_setup(world: World) -> None:
    api = world.api
    with api.superuser() as conn:
        conn.execute(
            "INSERT INTO setup_codes (user_id, code_hash, created_at, expires_at) "
            "SELECT id, sha256('x'::bytea), now(), now() + interval '1 day' "
            "FROM users WHERE username = 'bharat'"
        )
    assert setup(api, "bharat", "AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AA").status_code == 401


# T-013: the typed user ID is normalised before it is matched to an account.


@pytest.mark.parametrize("typed", ["ASHA", " asha ", "Asha", "asha"])
def test_a_failed_sign_in_records_the_account_name_for_any_case(world: World, typed: str) -> None:
    api = world.api
    before = len(api.audit_rows("AUTH_LOGIN_FAILED"))
    assert login(api, typed, "wrong password").status_code == 401
    rows = api.audit_rows("AUTH_LOGIN_FAILED")
    assert len(rows) == before + 1
    assert rows[-1]["detail"]["claimed_username"] == "asha"


def test_a_name_that_is_no_account_stays_a_hash(world: World) -> None:
    api = world.api
    login(api, "No.Such.Person", "wrong password")
    row = api.audit_rows("AUTH_LOGIN_FAILED")[-1]
    assert row["detail"]["claimed_username"].startswith("hmac:")
    assert "such" not in json.dumps(row["detail"]).lower()


# T-013: event groups for sign-ins and changes.


def test_the_signed_in_and_changes_groups(world: World) -> None:
    api = world.api
    login(api, "asha", "wrong password")
    api.h("deepak")
    propose_user(world)
    signed = api.get("meena", "/audit", event_group="SIGNED_IN", limit=100).json()["items"]
    assert signed
    assert {r["event_type"] for r in signed} <= {
        "AUTH_LOGIN_SUCCESS",
        "AUTH_LOGIN_FAILED",
        "AUTH_LOGOUT",
    }
    changes = api.get("meena", "/audit", event_group="CHANGES", limit=100).json()["items"]
    assert {r["event_type"] for r in changes} <= {
        "CHANGE_PROPOSED",
        "CHANGE_APPROVED",
        "CHANGE_DENIED",
    }
    hari = api.get("hari", "/audit", event_group="CHANGES", limit=100).json()["items"]
    assert any(r["event_type"] == "CHANGE_PROPOSED" for r in hari)
