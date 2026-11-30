"""One phone mask everywhere, and UPI IDs as their own group (TIR-107)."""

import time
from types import SimpleNamespace
from typing import Any, cast

import pytest

from tests.api.conftest import World, case_notes, upload_case
from tracex_api import views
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


# Phones written with any grouping of spaces or dashes (TIR-114).
ODD_GROUPINGS = [
    "987-650-1234",
    "98 76 50 12 34",
    "98 7650 1234",
    "9876-501234",
    "98-76-50-12-34",
    "+91-987-650-1234",
    "+91 987 650 1234",
    "+91 98 76 50 12 34",
    "91 98765 01234",
    "91-987-650-1234",
    "0 98765 01234",
    "098765-01234",
]


@pytest.mark.parametrize("written", FORMS + ODD_GROUPINGS)
def test_a_phone_masks_to_one_text_however_it_was_written(written: str) -> None:
    assert mask_value("PHONE", written) == "98xxxx1234"


@pytest.mark.parametrize("written", FORMS + ODD_GROUPINGS)
def test_free_text_masks_a_phone_to_the_same_text(written: str) -> None:
    masked = mask_text(f"Mobile {written} seen")
    assert masked == "Mobile 98xxxx1234 seen", masked


@pytest.mark.parametrize("written", ODD_GROUPINGS)
def test_a_phone_at_the_end_of_a_sentence_or_in_brackets_is_masked(written: str) -> None:
    assert mask_text(f"Call {written}.") == "Call 98xxxx1234."
    assert mask_text(f"Seen ({written}), twice") == "Seen (98xxxx1234), twice"


def test_two_phones_in_one_line_are_both_masked() -> None:
    masked = mask_text("From 987-650-1234 to 91 98765 43210 and 98 76 50 12 35")
    assert masked == "From 98xxxx1234 to 98xxxx3210 and 98xxxx1235"


@pytest.mark.parametrize(
    "text",
    [
        "Ref 12-34-56 on 2026-11-30 12:00",
        "Dated 2026-11-30, case 2026 4471",
        "Amount 1 23 45 67 89 01 paid",
        "Room 91 and bay 40",
        "Pin 560 001",
    ],
)
def test_text_without_a_phone_is_left_alone(text: str) -> None:
    assert mask_text(text) == text


def test_an_account_number_next_to_spaced_digits_is_still_an_account() -> None:
    assert mask_text("a/c 5010000019082 seen") == "a/c xxxxxxxx9082 seen"
    assert mask_text("a/c 6010000019082 and 987-650-1234") == "a/c xxxxxxxx9082 and 98xxxx1234"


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


# Separator forms from the security review of PR #111 (TIR-114, M2).
SEPARATOR_FORMS = [
    "98765  01234",
    "98765   01234",
    "98765 - 01234",
    "+91 98765 - 01234",
    "98765\r\n01234",
    "98765\n01234",
    "98765\t01234",
    "98765 – 01234",
    "98765–01234",
    "98765 — 01234",
    "98765—01234",
    "+91  98765  01234",
    "91 -  98765 01234",
]


@pytest.mark.parametrize("written", SEPARATOR_FORMS)
def test_free_text_masks_a_phone_split_by_a_run_of_separators(written: str) -> None:
    assert mask_text(f"Mobile {written} seen") == "Mobile 98xxxx1234 seen"


@pytest.mark.parametrize(
    "text",
    [
        "Dated 2026-11-30 and 2026 – 11 – 30",
        "Ref 12 - 34 - 56",
        "Seen   twice   or   more",
    ],
)
def test_wider_separators_do_not_touch_text_without_a_phone(text: str) -> None:
    assert mask_text(text) == text


@pytest.mark.parametrize(
    "unit",
    ["9 ", "9   ", " ", "91---", "9-", "91 ", "+91 ", "9\r\n", "9 – "],
)
def test_masking_a_very_long_line_stays_fast(unit: str) -> None:
    text = unit * 50_000
    started = time.perf_counter()
    mask_text(text)
    assert time.perf_counter() - started < 1.0


class _End:
    def __init__(self, case_id: str) -> None:
        self.case_id = case_id
        self.district_id = f"district-{case_id}"


def _facts(entity_type: str, params: dict[str, Any]) -> Any:
    explanation = {
        "support": [
            {
                "items": [
                    {"template_key": "match.evidence.shared", "contribution": 0.9, "params": params}
                ]
            }
        ]
    }
    return SimpleNamespace(
        row={"entity_type": entity_type, "explanation": explanation, "link_id": "L-1"},
        a=_End("C-1"),
        b=_End("C-2"),
        access=None,
        via_grant=False,
    )


@pytest.fixture
def viewer_sees_masked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(views, "has_full_values", lambda *args, **kwargs: False)


@pytest.mark.parametrize("entity_type", ["PHONE", "ACCOUNT", "PERSON", "ORG", "VEHICLE"])
def test_every_link_type_is_masked_for_a_viewer_who_must_see_masked_values(
    viewer_sees_masked: None, entity_type: str
) -> None:
    assert views.needs_masking(cast(Any, None), _facts(entity_type, {})) is True


def test_an_org_link_hides_the_shared_phone_in_evidence_and_main_reason(
    viewer_sees_masked: None,
) -> None:
    ctx: Any = None
    facts = _facts("ORG", {"value": "9876501234", "how_a": "OWNS", "how_b": "OWNS"})
    payload: dict[str, Any] = {"records": [], "support": facts.row["explanation"]["support"]}
    assert views.mask_payload(ctx, facts, payload) is True
    shown = payload["support"][0]["items"][0]["params"]["value"]
    assert shown == "98xxxx1234"
    reason = views.main_reason(ctx, facts)
    assert reason["params"]["value"] == "98xxxx1234" and reason["masked"] is True
    assert "9876501234" not in repr(payload) + repr(reason)


def test_an_org_link_keeps_its_values_for_a_viewer_who_sees_full_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(views, "has_full_values", lambda *args, **kwargs: True)
    facts = _facts("ORG", {"value": "9876501234"})
    assert views.needs_masking(cast(Any, None), facts) is False
    assert views.main_reason(cast(Any, None), facts)["params"]["value"] == "9876501234"
