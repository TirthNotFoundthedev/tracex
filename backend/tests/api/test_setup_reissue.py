"""Reissue of a lost or voided setup code, a four-eyes change (TIR-112), and the setup route
mark on failed attempts in the audit log."""

import json
from typing import Any

from tests.api.conftest import World
from tests.api.test_user_setup import (
    GOOD,
    approve,
    login,
    new_user_with_code,
    setup,
)
from tracex_api.db import one


def propose_reissue(world: World, username: str = "newbie", who: str = "hari") -> Any:
    with world.api.owner() as conn:
        user = one(conn, "SELECT id FROM users WHERE username = %s", (username,))
    assert user is not None
    return world.api.post(
        who, "/pending-changes", {"kind": "SETUP_REISSUE", "subject_user_id": str(user["id"])}
    )


def test_a_reissue_voids_the_old_code_and_shows_the_new_one_only_to_the_approver(
    world: World,
) -> None:
    api = world.api
    old = new_user_with_code(world)
    proposed = propose_reissue(world)
    assert proposed.status_code == 201, proposed.text
    change = proposed.json()
    assert change["kind"] == "SETUP_REISSUE" and change["new_value"] == {}
    assert change["old_value"]["password_set"] is False
    assert "setup" not in change
    approved = approve(world, change)
    assert approved.status_code == 200, approved.text
    new = approved.json()["setup"]["code"]
    assert approved.headers["Cache-Control"] == "no-store"
    assert new != old
    assert setup(api, "newbie", old).status_code == 401
    assert setup(api, "newbie", new).status_code == 204
    assert login(api, "newbie", GOOD).status_code == 200


def test_the_proposer_and_every_later_read_never_see_the_new_code(world: World) -> None:
    api = world.api
    new_user_with_code(world)
    change = propose_reissue(world).json()
    approved = approve(world, change)
    code = approved.json()["setup"]["code"]
    plain = code.replace("-", "")
    for who in ("hari", "meena", "deepak"):
        shown = api.get(who, f"/pending-changes/{change['change_id']}")
        listed = api.get(who, "/pending-changes")
        for text in (shown.text, listed.text):
            assert code not in text and plain not in text
        assert "setup" not in shown.json()
    denied = api.post("hari", f"/pending-changes/{change['change_id']}/approve", {})
    assert denied.status_code in (403, 404)
    audit = json.dumps([r["detail"] for r in api.audit_rows()], default=str)
    assert code not in audit and plain not in audit


def test_each_reissue_is_audited_with_the_approver_as_actor(world: World) -> None:
    api = world.api
    new_user_with_code(world)
    approve(world, propose_reissue(world).json())
    issued = api.audit_rows("SETUP_CODE_ISSUED")
    assert len(issued) == 2
    meena = api.get("meena", "/me").json()["user_id"]
    assert {str(r["actor_user_id"]) for r in issued} == {meena}
    assert len({str(r["target_id"]) for r in issued}) == 1
    assert all(r["detail"] == {} for r in issued)


def test_a_reissue_works_after_ten_wrong_codes_void_the_code(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    wrong = "2222-2222-2222-2222-2222-2222-22"
    for _round in range(2):
        for _ in range(5):
            assert setup(api, "newbie", wrong).status_code == 401
        api.clock.advance(minutes=16)
        api.tokens.clear()
    assert setup(api, "newbie", code).status_code == 401
    approved = approve(world, propose_reissue(world).json())
    assert setup(api, "newbie", approved.json()["setup"]["code"]).status_code == 204


def test_a_reissue_works_after_the_code_has_expired(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    api.clock.advance(hours=73)
    api.tokens.clear()
    assert setup(api, "newbie", code).status_code == 401
    approved = approve(world, propose_reissue(world).json())
    assert setup(api, "newbie", approved.json()["setup"]["code"]).status_code == 204


def test_a_user_who_already_has_a_password_cannot_be_reissued(world: World) -> None:
    refused = propose_reissue(world, "bharat")
    assert refused.status_code == 422, refused.text
    assert refused.json()["code"] == "VALIDATION_FAILED"
    with world.api.owner() as conn:
        assert one(conn, "SELECT 1 AS x FROM pending_changes") is None
    assert world.api.audit_rows("CHANGE_PROPOSED") == []


def test_a_disabled_account_cannot_be_reissued(world: World) -> None:
    new_user_with_code(world)
    with world.api.superuser() as conn:
        conn.execute("UPDATE users SET active = false WHERE username = 'newbie'")
    assert propose_reissue(world).status_code == 422


def test_a_reissue_goes_stale_when_the_password_is_set_while_it_waits(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    change = propose_reissue(world).json()
    assert setup(api, "newbie", code).status_code == 204
    stale = approve(world, change)
    assert stale.status_code == 409, stale.text
    assert stale.json()["code"] == "OLD_VALUE_CHANGED"
    assert len(api.audit_rows("SETUP_CODE_ISSUED")) == 1


def test_only_one_reissue_waits_for_a_user(world: World) -> None:
    new_user_with_code(world)
    assert propose_reissue(world).status_code == 201
    again = propose_reissue(world)
    assert again.status_code == 409 and again.json()["code"] == "PENDING_EXISTS"


def test_a_reissue_accepts_no_other_keys(world: World) -> None:
    new_user_with_code(world)
    with world.api.owner() as conn:
        user = one(conn, "SELECT id FROM users WHERE username = 'newbie'")
    assert user is not None
    extra = world.api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "SETUP_REISSUE",
            "subject_user_id": str(user["id"]),
            "new_value": {"code": "AAAA"},
        },
    )
    assert extra.status_code == 422 and extra.json()["code"] == "VALIDATION_FAILED"


def test_a_senior_outside_the_users_district_cannot_see_or_approve_it(world: World) -> None:
    api = world.api
    with api.owner() as conn:
        outside = one(
            conn,
            "SELECT d.id FROM districts d WHERE NOT EXISTS (SELECT 1 FROM user_coverage c "
            "JOIN users u ON u.id = c.user_id WHERE u.username = 'deepak' "
            "AND (c.district_id = d.id OR c.state_id = d.state_id OR c.all_states)) LIMIT 1",
        )
    assert outside is not None
    created = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_CREATE",
            "new_value": {
                "username": "faraway",
                "display_name": "Far Away",
                "role": "SUPERVISOR",
                "district_id": str(outside["id"]),
            },
        },
    )
    assert created.status_code == 201, created.text
    created = created.json()
    shown = api.get("meena", f"/pending-changes/{created['change_id']}").json()
    approved = api.post(
        "meena",
        f"/pending-changes/{created['change_id']}/approve",
        {"change_hash": shown["change_hash"]},
    )
    assert approved.status_code == 200, approved.text
    change = propose_reissue(world, "faraway").json()
    assert api.get("meena", f"/pending-changes/{change['change_id']}").status_code == 200
    assert api.get("deepak", f"/pending-changes/{change['change_id']}").status_code == 404
    hidden = api.post(
        "deepak",
        f"/pending-changes/{change['change_id']}/approve",
        {"change_hash": change["change_hash"]},
    )
    assert hidden.status_code == 404


def test_a_failed_setup_is_marked_and_a_failed_sign_in_is_not(world: World) -> None:
    api = world.api
    code = new_user_with_code(world)
    wrong = "3333-3333-3333-3333-3333-3333-33"
    assert setup(api, "newbie", wrong).status_code == 401
    assert setup(api, "nobody.such", code).status_code == 401
    assert login(api, "newbie", "nope").status_code == 401
    rows = api.audit_rows("AUTH_LOGIN_FAILED")
    routes = [r["detail"].get("route") for r in rows]
    assert routes.count("setup") == 2 and routes.count(None) == 1
    shown = api.get("meena", "/audit", event_type="AUTH_LOGIN_FAILED").json()["items"]
    assert {r["detail"].get("route") for r in shown} <= {"setup", None}
