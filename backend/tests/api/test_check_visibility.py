"""D43 for the ruleset 1.2 `checks` list (TIR-101): a check never shows a name, value or line
from a case the viewer cannot see. For a hidden side the check says nothing about that side."""

from types import SimpleNamespace
from typing import Any

from tests.api.conftest import World
from tests.api.test_access import request_access
from tests.engine.matching.support import build, owns, person, phone, store_of
from tracex_api.policy import CaseFact
from tracex_api.views import visible_checks

VISIBLE, HIDDEN = CaseFact("case-near", "d-near"), CaseFact("case-far", "d-far")
RECORD_CASES = ["case-near", "case-far"]


def _ctx(*visible: str) -> Any:
    me = SimpleNamespace(can_view_case=lambda case_id, district_id: case_id in visible)
    return SimpleNamespace(me=me)


def _facts() -> Any:
    return SimpleNamespace(a=VISIBLE, b=HIDDEN)


def _side(record: int, *values: str) -> dict[str, Any]:
    line = {"case_id": ("case-near", "case-far")[record], "document_id": "notes.txt", "line": 3}
    return {"record": record, "values": list(values), "sources": [line] if values else []}


CHECKS: list[dict[str, Any]] = [
    {"check": "OWNER_NAMES", "outcome": "DIFFER", "template_key": "match.check.owner_names.differ",
     "sides": [_side(0, "girish bhatt"), _side(1, "tanvi oberoi")]},
    {"check": "OWNER_NAMES", "outcome": "AGREE", "template_key": "match.check.owner_names.agree",
     "sides": [_side(0, "irfan khan"), _side(1, "irfan khan")]},
    {"check": "LEGIBLE", "outcome": "FOUND", "template_key": "match.check.legible.found",
     "sides": [{"record": 1, "values": [], "sources": []}]},
    {"check": "DOB", "outcome": "NO_DATA", "template_key": "match.check.dob.no_data",
     "sides": [{"record": 1, "values": [], "sources": []}]},
    {"check": "TRAP_IDENTIFIER", "outcome": "NONE",
     "template_key": "match.check.trap_identifier.none", "sides": []},
    {"check": "CLUSTER", "outcome": "NONE", "template_key": "match.check.cluster.none",
     "sides": []},
]  # fmt: skip


def test_a_viewer_who_sees_both_cases_gets_every_check_unchanged() -> None:
    assert visible_checks(_ctx("case-near", "case-far"), _facts(), CHECKS, RECORD_CASES) == CHECKS


def test_a_hidden_side_is_removed_and_outcomes_about_it_are_dropped() -> None:
    shown = visible_checks(_ctx("case-near"), _facts(), CHECKS, RECORD_CASES)

    assert [(c["check"], c["outcome"]) for c in shown] == [
        ("OWNER_NAMES", "AGREE"),  # already shown by the ID_SAME_OWNER item
        ("LEGIBLE", "FOUND"),  # already shown by the failed G5 gate
        ("TRAP_IDENTIFIER", "NONE"),
        ("CLUSTER", "NONE"),
    ]
    text = repr(shown)
    assert "tanvi oberoi" not in text and "case-far" not in text
    assert all(side["record"] == 0 for c in shown for side in c["sides"])


def _transposed_pair_checks() -> list[dict[str, Any]]:
    from tracex_engine.matching import InMemoryLinkStore, Matcher
    from tracex_engine.matching.tier2 import Tier2Provider

    def graph(case: str, number: str) -> Any:
        mention = owns(person("Irfan Qureshi", 12, "fir.txt"), phone(number, 12, "fir.txt"))
        return build(case, attributions=[mention])

    matcher = Matcher(
        store_of(graph("C-401", "9000081914"), graph("C-402", "9000081194")),
        InMemoryLinkStore(),
        providers=(Tier2Provider(),),
        clock=lambda: "2026-11-20T10:00:00Z",
        new_id=lambda: "00000000-0000-4000-8000-000000000001",
    )
    matcher.run_matching(input_case_ids=(), triggered_by="u-admin")
    [edge] = matcher.links.edges()
    return list(edge.evidence["checks"])


def test_a_transposed_pair_shows_no_owner_names_to_either_viewer() -> None:
    """Review of PR 90: owners that agree on a transposed pair have no item behind them, so
    neither the full viewer nor the grant holder gets an OWNER_NAMES check."""
    checks = _transposed_pair_checks()

    full = visible_checks(_ctx("case-near", "case-far"), _facts(), checks, RECORD_CASES)
    grant = visible_checks(_ctx("case-near"), _facts(), checks, RECORD_CASES)

    for shown in (full, grant):
        assert "OWNER_NAMES" not in [c["check"] for c in shown]
        assert "irfan qureshi" not in repr(shown)


def test_a_grant_holder_never_sees_the_far_case_in_the_checks(world: World) -> None:
    """bharat sees C-101 and reads link L-1 to C-201 under a grant."""
    api = world.api
    created = request_access(api, world)
    api.post("farid", f"/access-requests/{created['request_id']}/approve", {"duration_days": 30})

    payload = api.get("bharat", f"/links/{world.links['L-1']}/explanation").json()

    assert payload["checks"], "ruleset 1.2 payloads list their checks"
    far = next(
        i for i, r in enumerate(payload["records"]) if r["source"].get("case_number") == "C-201"
    )
    far_case = payload["records"][far]["case_id"]
    for check in payload["checks"]:
        assert all(side["record"] != far for side in check["sides"]), check
        for side in check["sides"]:
            assert all(s["case_id"] != far_case for s in side["sources"]), check
        if check["check"] in ("OWNER_NAMES", "BANK", "DOB", "AGE", "GENDER", "RELATIVE_NAME"):
            assert check["outcome"] in ("FOUND", "AGREE"), check
    assert "C-201" not in repr(payload["checks"])
    [owners] = [c for c in payload["checks"] if c["check"] == "OWNER_NAMES"]
    assert owners["outcome"] == "AGREE"  # Irfan Khan in both cases: shown by ID_SAME_OWNER
    assert [side["record"] for side in owners["sides"]] == [1 - far]  # the near side stays


def _names(outcome: str) -> dict[str, Any]:
    return {
        "check": "NAMES",
        "outcome": outcome,
        "template_key": f"match.check.names.{outcome.lower()}",
        "sides": [],
    }


def test_a_viewer_with_both_cases_gets_the_names_check_unchanged() -> None:
    checks = [_names("DIFFER")]

    assert visible_checks(_ctx("case-near", "case-far"), _facts(), checks, RECORD_CASES) == checks


def test_a_viewer_without_one_case_never_learns_if_the_names_are_alike_or_differ() -> None:
    """T-020 D115: NAMES is side dependent. Every outcome becomes `could not compare`, so the
    viewer cannot tell alike from different, and the page never reads as a clean bill."""
    for outcome in ("AGREE", "PARTIAL", "DIFFER", "NO_DATA"):
        shown = visible_checks(_ctx("case-near"), _facts(), [_names(outcome)], RECORD_CASES)

        assert shown == [
            {
                "check": "NAMES",
                "outcome": "NO_DATA",
                "template_key": "match.check.names.no_data",
                "sides": [],
            }
        ]
