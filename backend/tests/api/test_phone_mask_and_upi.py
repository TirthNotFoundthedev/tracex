"""One phone mask everywhere, and UPI IDs as their own group (TIR-107)."""

from typing import Any

import pytest

from tests.api.conftest import World, case_notes, upload_case
from tracex_api.policy import mask_value
from tracex_api.views import mask_text

FORMS = [
    "9876501234",
    "98765 01234",
    "98765-01234",
    "+919876501234",
    "+91 98765 01234",
    "+91-98765-01234",
    "919876501234",
    "09876501234",
]


@pytest.mark.parametrize("written", FORMS)
def test_a_phone_masks_to_one_text_however_it_was_written(written: str) -> None:
    assert mask_value("PHONE", written) == "98xxxx1234"


@pytest.mark.parametrize("written", FORMS)
def test_free_text_masks_a_phone_to_the_same_text(written: str) -> None:
    masked = mask_text(f"Mobile {written} seen")
    assert masked == "Mobile 98xxxx1234 seen", masked


def test_a_upi_id_is_masked_like_the_phone_and_keeps_its_handle() -> None:
    assert mask_value("PHONE", "9876501234@upi") == "98xxxx1234@upi"
    assert mask_text("Paid to 9876501234@upi today") == "Paid to 98xxxx1234@upi today"


def test_an_account_mask_is_unchanged() -> None:
    assert mask_value("ACCOUNT", "5010000019082") == "xxxxxxxx9082"
    assert mask_text("a/c 5010000019082 seen") == "a/c xxxxxxxx9082 seen"


def by_group(items: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        out.setdefault(item["group"], []).append(item)
    return out


def upi_case(world: World) -> str:
    api = world.api
    upload_case(
        api,
        "C-410",
        "Rivergate",
        case_notes("C-410", "Mobile 91000 00002 was used.", "Paid to 9100000003@upi."),
    )
    assert api.post("hari", "/matching/runs", {}).status_code == 202
    with api.owner() as conn:
        row = conn.execute("SELECT id FROM cases WHERE case_number = 'C-410'").fetchone()
    assert row is not None
    return str(row["id"])


def test_a_upi_id_is_its_own_group_and_not_counted_as_a_phone(world: World) -> None:
    case = upi_case(world)
    page = world.api.get("isha", f"/cases/{case}/entities", limit=100).json()
    groups = by_group(page["items"])
    assert [i["display_value"] for i in groups["UPI"]] == ["91xxxx0003@upi"]
    assert [i["type"] for i in groups["UPI"]] == ["PHONE"]
    phones = [i["display_value"] for i in groups["PHONE"]]
    assert phones and all("@" not in p and p.startswith("91xxxx") for p in phones)
    assert page["counts_by_group"]["UPI"] == 1
    assert page["counts_by_group"]["PHONE"] == len(phones)
    assert page["counts_by_type"]["PHONE"] == len(phones) + 1  # unchanged: by engine type


def test_every_entity_has_the_group_of_its_type_otherwise(world: World) -> None:
    api = world.api
    page = api.get("bharat", f"/cases/{world.cases['C-101']}/entities", limit=100).json()
    for item in page["items"]:
        assert item["group"] == item["type"], item
    detail = api.get("bharat", f"/entities/{world.entities['E-1']}").json()
    assert detail["group"] == "PHONE"


def test_the_same_phone_is_masked_alike_in_every_view(world: World) -> None:
    api = world.api
    shown = api.get("isha", f"/entities/{world.entities['E-1']}").json()["display_value"]
    listed = api.get("isha", f"/cases/{world.cases['C-101']}/entities", limit=100).json()["items"]
    assert shown == "91xxxx0001"
    assert {i["display_value"] for i in listed if i["entity_id"] == world.entities["E-1"]} == {
        shown
    }
    explanation = api.get("isha", f"/links/{world.links['L-2']}/explanation").text
    assert "9100000001" not in explanation
    assert "91xxxx0001" in explanation or "xxxx0001" in explanation
