"""D3 F3: a tail check must not clear a confirmed break that lies before its window."""

import pytest

from tests.api.conftest import Api
from tracex_api import audit
from tracex_api.main import check_chain


def _anchor_count(api: Api) -> int:
    path = api.settings.audit_anchor_path
    return len(path.read_text(encoding="utf-8").splitlines())


def test_f3_a_passing_tail_check_keeps_the_gate_closed_over_an_earlier_break(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("asha", "meena", "hari"):
        api.login(name)
    with api.owner() as conn:
        audit.write_anchor(conn, api.settings.audit_anchor_path)
        head = audit.verify_checked(conn, api.settings.audit_anchor_path)
    assert head.ok
    with api.superuser() as conn:
        conn.execute("ALTER TABLE audit_log DISABLE TRIGGER ALL")
        conn.execute("UPDATE audit_log SET outcome = 'DENIED' WHERE seq = 2")
    verify = api.post("meena", "/audit/verify")
    assert verify.json() == {"result": "BROKEN", "first_bad_seq": 2}
    state = api.client.app.state.tracex  # type: ignore[attr-defined]
    assert state.chain_ok is False
    anchors = _anchor_count(api)

    tail_only = audit.VerifyResult(True, None, head.head_seq, head.head_hash, scope_from=5)
    monkeypatch.setattr("tracex_api.main.audit.verify_checked", lambda *a, **k: tail_only)
    assert check_chain(state, anchor=True) is False
    assert state.chain_ok is False
    assert _anchor_count(api) == anchors
    assert api.client.get("/cases", headers=api.h("asha")).status_code == 503


def test_f3_a_pass_that_covers_the_break_clears_it(api: Api) -> None:
    for name in ("asha", "meena"):
        api.login(name)
    state = api.client.app.state.tracex  # type: ignore[attr-defined]
    broken = audit.VerifyResult(False, 3, 2, b"\0" * 32, scope_from=1)
    from tracex_api.main import record_chain

    assert record_chain(state, False, broken) is False
    covering = audit.VerifyResult(True, None, 9, b"\0" * 32, scope_from=3)
    assert record_chain(state, True, covering) is True
    assert state.chain_break_seq is None
