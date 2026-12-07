"""D3 sessions (R2-C-FRONT X1 API side, X2, X3): refresh and logout in a pause, logout after the
access token expired, and a request that names the user it was built for."""

from datetime import timedelta
from typing import Any

from tests.api.conftest import Api, World
from tests.api.test_audit_anchor_gate import break_anchor, restore_anchor
from tracex_api.db import one


def _user_id(api: Api, username: str) -> str:
    user: dict[str, Any] = api.client.get("/me", headers=api.h(username)).json()
    return str(user["user_id"])


def test_x3_refresh_and_logout_still_work_during_the_safety_pause(api: Api) -> None:
    for name in ("asha", "meena"):
        api.login(name)
    break_anchor(api, "missing")
    assert api.post("meena", "/audit/verify").json()["result"] == "BROKEN"
    assert api.client.get("/cases", headers=api.h("asha")).status_code == 503
    refreshed = api.client.post(
        "/auth/refresh", json={"refresh_token": api.tokens["meena"]["refresh_token"]}
    )
    assert refreshed.status_code == 200, refreshed.text
    token = {"Authorization": f"Bearer {refreshed.json()['access_token']}"}
    assert api.client.post("/audit/verify", headers=token).status_code == 200
    assert api.client.post("/auth/logout", headers=api.h("asha")).status_code == 204


def test_x2_logout_after_the_access_token_expired_ends_the_session(api: Api) -> None:
    api.login("asha")
    old = api.h("asha")
    refresh = api.tokens["asha"]["refresh_token"]
    api.clock.advance(minutes=20)
    assert api.client.get("/me", headers=old).status_code == 401
    bare = api.client.post("/auth/logout", headers=old)
    assert bare.status_code == 401
    out = api.client.post("/auth/logout", headers=old, json={"refresh_token": refresh})
    assert out.status_code == 204, out.text
    assert api.client.post("/auth/refresh", json={"refresh_token": refresh}).status_code == 401
    assert len(api.audit_rows("AUTH_LOGOUT")) == 1


def test_x2_a_refresh_token_does_not_end_a_session_that_is_already_dead(api: Api) -> None:
    api.login("asha")
    refresh = api.tokens["asha"]["refresh_token"]
    assert api.client.post("/auth/logout", headers=api.h("asha")).status_code == 204
    again = api.client.post("/auth/logout", json={"refresh_token": refresh})
    assert again.status_code == 401
    assert len(api.audit_rows("AUTH_LOGOUT")) == 1


def test_x1_a_request_built_for_another_user_is_refused_and_applies_nothing(world: World) -> None:
    api = world.api
    api.login("meena")
    api.login("asha")
    link = world.links["P-1"]
    before = api.get("meena", f"/links/{link}").json()["state"]
    confirmed_before = len(api.audit_rows("LINK_CONFIRMED"))
    wrong = {**api.h("meena"), "X-Acting-User": _user_id(api, "asha")}
    refused = api.client.post(f"/links/{link}/confirm", headers=wrong, json={})
    assert refused.status_code == 409 and refused.json()["code"] == "ACTOR_MISMATCH"
    assert api.get("meena", f"/links/{link}").json()["state"] == before
    assert len(api.audit_rows("LINK_CONFIRMED")) == confirmed_before
    right = {**api.h("meena"), "X-Acting-User": _user_id(api, "meena").upper()}
    assert api.client.get("/me", headers=right).status_code == 200


def test_x3_during_the_pause_only_a_senior_can_sign_in_and_end_it(api: Api) -> None:
    from tests.api.conftest import password_of

    api.login("meena")
    break_anchor(api, "missing")
    assert api.post("meena", "/audit/verify").json()["result"] == "BROKEN"
    api.clock.advance(hours=9)  # every session has lapsed
    for name in ("asha", "farid"):
        refused = api.client.post(
            "/auth/login", json={"username": name, "password": password_of(name)}
        )
        assert refused.status_code == 401 and refused.json()["code"] == "UNAUTHENTICATED", name
    wrong = api.client.post("/auth/login", json={"username": "asha", "password": "not-it"})
    assert wrong.status_code == 401
    with api.owner() as conn:
        sessions = one(
            conn,
            "SELECT count(*) AS n FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE u.username IN ('asha', 'farid') AND s.created_at > %s",
            (api.clock.at - timedelta(hours=1),),
        )
    assert sessions is not None and sessions["n"] == 0
    signed_in = api.client.post(
        "/auth/login", json={"username": "meena", "password": password_of("meena")}
    )
    assert signed_in.status_code == 200, signed_in.text
    token = {"Authorization": f"Bearer {signed_in.json()['access_token']}"}
    assert api.client.get("/cases", headers=token).status_code == 503
    restore_anchor(api)
    assert api.client.post("/audit/verify", headers=token).json()["result"] == "OK"
    assert (
        api.client.post(
            "/auth/login", json={"username": "asha", "password": password_of("asha")}
        ).status_code
        == 200
    )


def test_x3_a_refused_sign_in_in_a_pause_looks_like_any_failed_sign_in(api: Api) -> None:
    from tests.api.conftest import password_of

    api.login("meena")
    break_anchor(api, "missing")
    assert api.post("meena", "/audit/verify").json()["result"] == "BROKEN"
    api.clock.advance(hours=9)
    before = len(api.audit_rows("AUTH_LOGIN_FAILED"))
    right = api.client.post(
        "/auth/login", json={"username": "asha", "password": password_of("asha")}
    )
    wrong = api.client.post("/auth/login", json={"username": "asha", "password": "not-it"})
    assert (right.status_code, right.json()) == (wrong.status_code, wrong.json())
    assert right.status_code == 401
    rows = api.audit_rows("AUTH_LOGIN_FAILED")
    assert len(rows) == before + 2
    assert rows[-1]["detail"] == rows[-2]["detail"]
    # both count toward the throttle: 2 so far, 3 more reach the limit of 5, then it answers 429
    for _ in range(3):
        api.client.post("/auth/login", json={"username": "asha", "password": password_of("asha")})
    throttled = api.client.post(
        "/auth/login", json={"username": "asha", "password": password_of("asha")}
    )
    assert throttled.status_code == 429
