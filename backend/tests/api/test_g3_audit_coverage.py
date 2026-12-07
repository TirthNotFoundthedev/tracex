"""D3 F10: audit rule 7(d) also covers the districts a change names inside `coverage`."""

import json
from typing import Any

import pytest

from tests.api.conftest import World
from tests.api.test_audit_read import read_all
from tracex_api.db import one


def _promote_asha(world: World, coverage: dict[str, Any]) -> str:
    api = world.api
    with api.owner() as conn:
        asha = str(one(conn, "SELECT id FROM users WHERE username = 'asha'")["id"])  # type: ignore[index]
    response = api.post(
        "hari",
        "/pending-changes",
        {
            "kind": "USER_ROLE",
            "subject_user_id": asha,
            "new_value": {"role": "SENIOR", "coverage": coverage},
        },
    )
    assert response.status_code == 201, response.text
    return str(response.json()["change_id"])


def _jurisdiction_ids(world: World) -> tuple[dict[str, str], dict[str, str]]:
    items = world.api.get("hari", "/jurisdictions").json()["items"]
    states = {s["name"]: s["state_id"] for s in items}
    districts = {d["name"]: d["district_id"] for s in items for d in s["districts"]}
    return states, districts


@pytest.mark.parametrize("by", ["district", "state"])
def test_f10_a_senior_outside_the_named_coverage_does_not_see_the_proposal_row(
    world: World, by: str
) -> None:
    api = world.api
    states, districts = _jurisdiction_ids(world)
    coverage = (
        {"district_ids": [districts["Lakeside"]]}
        if by == "district"
        else {"state_ids": [states["Eastmark"]]}
    )
    change_id = _promote_asha(world, coverage)
    seen_by_deepak = read_all(api, "deepak")  # Northvale only
    assert change_id not in json.dumps(seen_by_deepak)
    assert change_id in json.dumps(read_all(api, "meena"))  # all states


def test_f10_a_senior_whose_coverage_holds_every_named_district_still_sees_it(
    world: World,
) -> None:
    api = world.api
    _, districts = _jurisdiction_ids(world)
    change_id = _promote_asha(world, {"district_ids": [districts["Hillcrest"]]})
    assert change_id in json.dumps(read_all(api, "deepak"))
