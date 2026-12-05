"""TIR-125: an access request refuses a reason that holds a phone or account number, and a second
request for an item that already has an open one answers with its own code.

The screen says "Do not write names or phone numbers" (spec section 5: no personal data). The
API is the check that counts, so it uses the same detection as the free-text mask in `views`.
"""

from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.helpers import audit_count, rows
from tests.api.test_stub_stability import current_stub
from tracex_api.routers import access

CLEAN = "The same phone is in my case"


def _stub(world: World) -> str:
    return str(current_stub(world, "bharat", world.entities["E-1"])["stub_id"])


def _request_rows(world: World) -> int:
    return len(rows(world.api, "SELECT id FROM access_requests"))


def _send(world: World, reason: str, stub: str | None = None) -> Any:
    return world.api.post(
        "bharat", "/access-requests", {"stub_id": stub or _stub(world), "reason": reason}
    )


@pytest.mark.parametrize(
    ("reason", "code"),
    [
        ("Call me on 9876543210 about it", "contains_phone_number"),
        ("Number is 98765 43210, please check", "contains_phone_number"),
        ("Number is 98765-43210, please check", "contains_phone_number"),
        ("Number is +91 98765 43210, please check", "contains_phone_number"),
        ("Number is 09876543210, please check", "contains_phone_number"),
        ("Account 123456789012 is the same", "contains_account_number"),
    ],
)
def test_a_reason_with_a_phone_or_account_number_is_refused(
    world: World, reason: str, code: str
) -> None:
    before = _request_rows(world)
    created = audit_count(world.api, "ACCESS_REQUEST_CREATED")

    response = _send(world, reason)

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "VALIDATION_FAILED"
    assert body["field_errors"] == [{"field": "reason", "code": code}]
    assert reason not in response.text
    assert _request_rows(world) == before
    assert audit_count(world.api, "ACCESS_REQUEST_CREATED") == created


@pytest.mark.parametrize(
    "reason",
    [
        CLEAN,
        "Case 2025/118 dated 12-12-2025 names the same person",
        "FIR 4521 and FIR 4522 refer to one vehicle",
    ],
)
def test_a_reason_with_dates_and_serial_numbers_is_accepted(world: World, reason: str) -> None:
    response = _send(world, reason)
    assert response.status_code == 201, response.text


def test_the_number_check_runs_after_the_stub_check(world: World) -> None:
    """A made-up stub answers 404 whatever the reason holds: no new oracle."""
    import uuid

    response = _send(world, "Call me on 9876543210 about it", stub=str(uuid.uuid4()))
    assert response.status_code == 404, response.text


def test_a_second_request_for_the_same_item_has_its_own_code_and_makes_no_row(
    world: World,
) -> None:
    first = _send(world, CLEAN)
    assert first.status_code == 201, first.text
    before = _request_rows(world)

    again = _send(world, "Asking a second time for it")

    assert again.status_code == 409, again.text
    assert again.json()["code"] == "REQUEST_ALREADY_OPEN"
    assert _request_rows(world) == before


def test_the_waiting_limit_keeps_its_own_code(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The duplicate code does not replace REQUEST_LIMIT: at the limit the answer is still limit."""
    monkeypatch.setattr(access, "MAX_PENDING", 0)

    response = _send(world, CLEAN)

    assert response.status_code == 409
    assert response.json()["code"] == "REQUEST_LIMIT"
