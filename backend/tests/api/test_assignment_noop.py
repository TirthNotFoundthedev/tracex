"""A change that would change nothing is refused when proposed (TIR-109)."""

from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.test_change_allowlist import Ids, pending_count


def body(ids: Ids, who: str, case: str, kind: str) -> dict[str, Any]:
    return {
        "kind": kind,
        "subject_user_id": ids.users[who],
        "new_value": {"case_number": case},
    }


@pytest.mark.parametrize(
    ("who", "case"), [("bharat", "C-101"), ("bharat", "C-102"), ("esha", "C-201")]
)
def test_adding_a_case_the_user_already_has_is_refused(world: World, who: str, case: str) -> None:
    ids = Ids(world.api)
    response = world.api.post("hari", "/pending-changes", body(ids, who, case, "ASSIGNMENT_ADD"))
    assert response.status_code == 422, response.text
    assert response.json()["field_errors"][0] == {"field": "kind", "code": "no_change"}
    assert pending_count(world.api) == 0
    assert len(world.api.audit_rows("CHANGE_PROPOSED")) == 0


@pytest.mark.parametrize(("who", "case"), [("isha", "C-101"), ("bharat", "C-201")])
def test_removing_a_case_the_user_does_not_have_is_refused(
    world: World, who: str, case: str
) -> None:
    ids = Ids(world.api)
    response = world.api.post("hari", "/pending-changes", body(ids, who, case, "ASSIGNMENT_REMOVE"))
    assert response.status_code == 422, response.text
    assert response.json()["field_errors"][0] == {"field": "kind", "code": "no_change"}
    assert pending_count(world.api) == 0


def test_a_real_change_is_still_accepted_and_applies(world: World) -> None:
    api = world.api
    ids = Ids(api)
    add = api.post("hari", "/pending-changes", body(ids, "isha", "C-101", "ASSIGNMENT_ADD"))
    assert add.status_code == 201, add.text
    shown = api.get("meena", f"/pending-changes/{add.json()['change_id']}").json()
    done = api.post(
        "meena",
        f"/pending-changes/{add.json()['change_id']}/approve",
        {"change_hash": shown["change_hash"]},
    )
    assert done.status_code == 200, done.text
    # Now the user has it: adding again is a no-op, removing is real.
    again = api.post("hari", "/pending-changes", body(ids, "isha", "C-101", "ASSIGNMENT_ADD"))
    assert again.status_code == 422
    remove = api.post("hari", "/pending-changes", body(ids, "isha", "C-101", "ASSIGNMENT_REMOVE"))
    assert remove.status_code == 201, remove.text
