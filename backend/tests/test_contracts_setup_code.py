"""R2-C-FRONT-codex X12: the contract holds the setup code to one response, the approval."""

import copy
from typing import Any

import jsonschema
import pytest

from tests.api.contract import validate

CHANGE: dict[str, Any] = {
    "change_id": "00000000-0000-4000-8000-000000000001",
    "kind": "USER_CREATE",
    "state": "APPROVED",
    "subject": None,
    "old_value": None,
    "new_value": {"username": "newperson"},
    "proposer": {
        "user_id": "00000000-0000-4000-8000-000000000002",
        "display_name": "H",
        "role": "ADMIN",
    },
    "decider": {
        "user_id": "00000000-0000-4000-8000-000000000003",
        "display_name": "M",
        "role": "SENIOR",
    },
    "change_hash": "a" * 64,
    "proposed_at": "2026-01-01T00:00:00Z",
    "decided_at": "2026-01-01T00:01:00Z",
}
SETUP: dict[str, Any] = {
    "code": "K7QM-2XPD-9TVA-HC4R-ZJ8N-6B",
    "expires_at": "2026-01-02T00:00:00Z",
}


def test_an_issuing_approval_must_carry_the_setup_code() -> None:
    with pytest.raises(jsonschema.ValidationError):
        validate("ApprovedChange", CHANGE)
    for kind in ("USER_CREATE", "SETUP_REISSUE"):
        validate("ApprovedChange", {**copy.deepcopy(CHANGE), "kind": kind, "setup": SETUP})


def test_other_approvals_and_every_read_must_not_carry_it() -> None:
    other = {**CHANGE, "kind": "USER_DISABLE"}
    validate("ApprovedChange", other)
    with pytest.raises(jsonschema.ValidationError):
        validate("ApprovedChange", {**other, "setup": SETUP})
    validate("PendingChange", other)
    with pytest.raises(jsonschema.ValidationError):
        validate("PendingChange", {**CHANGE, "setup": SETUP})
