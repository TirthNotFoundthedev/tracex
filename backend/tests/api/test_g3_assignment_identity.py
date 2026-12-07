"""D3 F8: a case number used in two districts must never be bound to an arbitrary one."""

from tests.api.conftest import World, case_notes, upload_case
from tracex_api.db import one


def _ids(world: World) -> tuple[str, dict[str, str]]:
    api = world.api
    with api.owner() as conn:
        gita = str(one(conn, "SELECT id FROM users WHERE username = 'gita'")["id"])  # type: ignore[index]
    items = api.get("hari", "/jurisdictions").json()["items"]
    return gita, {d["name"]: d["district_id"] for s in items for d in s["districts"]}


def test_f8_an_ambiguous_case_number_is_refused_until_a_district_is_named(world: World) -> None:
    api = world.api
    gita, districts = _ids(world)
    for district in ("Rivergate", "Hillcrest"):
        upload_case(api, "C-900", district, case_notes("C-900", "Accused Ravi, mobile 9100000777."))
    ask = {"kind": "ASSIGNMENT_ADD", "subject_user_id": gita}
    refused = api.post("hari", "/pending-changes", {**ask, "new_value": {"case_number": "C-900"}})
    assert refused.status_code == 422, refused.text
    assert refused.json()["field_errors"] == [{"field": "case_number", "code": "ambiguous"}]
    named = api.post(
        "hari",
        "/pending-changes",
        {**ask, "new_value": {"case_number": "C-900", "district_id": districts["Hillcrest"]}},
    )
    assert named.status_code == 201, named.text
    assert named.json()["new_value"]["case_district_id"] == districts["Hillcrest"]
    with api.owner() as conn:
        stored = one(conn, "SELECT new_value FROM pending_changes")
    assert stored is not None
    case = one(
        api.owner(),
        "SELECT district_id FROM cases WHERE id = %s",
        (stored["new_value"]["case_id"],),
    )
    assert case is not None and str(case["district_id"]) == districts["Hillcrest"]


def test_f8_a_number_that_exists_once_or_in_the_subjects_district_still_resolves(
    world: World,
) -> None:
    api = world.api
    gita, _ = _ids(world)
    unique = api.post(
        "hari",
        "/pending-changes",
        {"kind": "ASSIGNMENT_ADD", "subject_user_id": gita, "new_value": {"case_number": "C-101"}},
    )
    assert unique.status_code == 201, unique.text
