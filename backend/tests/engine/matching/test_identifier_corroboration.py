"""Ruleset 1.2 (TIR-101): one identical identifier alone is not a Strong match.

ID_EXACT is 65 and Tier 1 of an identifier pair is capped at 65, below every allowed high_min;
the second signal ID_SAME_OWNER (Tier 2, up to 30) needs each case to tie the identifier to a
party whose names agree. G3 (two kinds of check) now applies to identifier pairs. The explanation
lists the checks that ran, and a failed G5 names the unclear record.
"""

import uuid
from decimal import Decimal
from itertools import count
from typing import Any

from tests.engine.matching.support import (
    AttributionCode,
    build,
    clock,
    owns,
    person,
    phone,
    store_of,
    vehicle,
)
from tracex_engine.graph import CaseGraph
from tracex_engine.matching import InMemoryLinkStore, LinkState, Matcher, SameAsEdge
from tracex_engine.matching.explanation import build_explanation
from tracex_engine.matching.tier2 import Tier2Provider
from tracex_engine.scoring import Band

_IDS = count(1)
NUMBER = "9000014471"


def run(*graphs: CaseGraph, links: InMemoryLinkStore | None = None) -> Matcher:
    m = Matcher(
        store_of(*graphs),
        links or InMemoryLinkStore(),
        providers=(Tier2Provider(),),
        clock=clock(),
        new_id=lambda: str(uuid.UUID(int=next(_IDS), version=4)),
    )
    m.run_matching(input_case_ids=(), triggered_by="u-admin")
    return m


def of_type(m: Matcher, type_: str) -> list[SameAsEdge]:
    return [e for e in m.links.edges() if e.entity_type.value == type_]


def the_phone(m: Matcher) -> SameAsEdge:
    [edge] = of_type(m, "PHONE")
    return edge


def items(edge: SameAsEdge) -> dict[str, dict[str, Any]]:
    return {i["kind"]: i for t in edge.evidence["support"] for i in t["items"]}


def check(edge: SameAsEdge, code: str) -> dict[str, Any]:
    found: list[dict[str, Any]] = [c for c in edge.evidence["checks"] if c["check"] == code]
    assert len(found) == 1, code
    return found[0]


def owned(
    case: str, name: str, code: AttributionCode = AttributionCode.OWNS, **facts: Any
) -> CaseGraph:
    file = "sdr.csv" if code is AttributionCode.REGISTERED_TO else "fir.txt"
    line = 2 if code is AttributionCode.REGISTERED_TO else 12
    return build(
        case,
        attributions=[owns(person(name, line, file, **facts), phone(NUMBER, line, file), code)],
    )


def test_ac28_one_shared_number_alone_is_a_possible_match_with_its_checks_listed() -> None:
    """T-004: the number is in both cases, but only one case names its user."""
    m = run(
        owned("C-101", "Mohd. Irfan"), build("C-102", identifiers=[phone(NUMBER, 33, "cdr.csv")])
    )

    edge = the_phone(m)
    assert (edge.state, edge.score, edge.band) == (LinkState.SUGGESTED, Decimal(65), Band.MEDIUM)
    assert [(g.gate, g.template_key) for g in edge.gates_failed] == [
        ("G1", "match.gate.below_high"),
        ("G3", "match.gate.id_single_signal"),
    ]
    assert [(c["check"], c["outcome"]) for c in edge.evidence["checks"]] == [
        ("OWNER_NAMES", "NO_DATA"),
        ("TRAP_IDENTIFIER", "NONE"),
        ("LEGIBLE", "NONE"),
        ("CLUSTER", "NONE"),
    ]
    assert check(edge, "OWNER_NAMES")["sides"] == [{"record": 1, "values": [], "sources": []}]
    assert check(edge, "OWNER_NAMES")["template_key"] == "match.check.owner_names.no_data"


def test_ac30_the_same_stated_user_in_both_cases_is_the_second_signal() -> None:
    m = run(owned("C-101", "Irfan Qureshi"), owned("C-201", "Irfan Qureshi"))

    edge = the_phone(m)
    assert (edge.state, edge.score, edge.gates_failed) == (LinkState.AUTO, Decimal("95.0"), ())
    same = items(edge)["ID_SAME_OWNER"]
    assert same["params"] == {
        "id_label": "PHONE",
        "name_a": "irfan qureshi",
        "how_a": "OWNS",
        "case_a": "C-101",
        "name_b": "irfan qureshi",
        "how_b": "OWNS",
        "case_b": "C-201",
    }
    assert {s["case_id"] for s in same["sources"]} == {"C-101", "C-201"}
    owner = check(edge, "OWNER_NAMES")
    assert owner["outcome"] == "AGREE"
    assert [s["values"] for s in owner["sides"]] == [["irfan qureshi"], ["irfan qureshi"]]


def test_a_sim_registered_in_the_same_name_counts_at_half_strength() -> None:
    """Stated user in one case, SIM subscriber in the other: 65 + 30 x 0.5 = 80, AUTO."""
    m = run(
        owned("C-101", "Kamla Devi Rawat"),
        owned("C-111", "Kamla Devi Rawat", AttributionCode.REGISTERED_TO),
    )

    edge = the_phone(m)
    assert (edge.state, edge.score) == (LinkState.AUTO, Decimal("80.0"))


def test_ac29_a_recycled_number_shows_both_names_and_keeps_its_score() -> None:
    """Different users of one number: the check says so; name difference never subtracts."""
    m = run(owned("C-136", "Girish Bhatt"), owned("C-218", "Tanvi Oberoi"))

    edge = the_phone(m)
    assert (edge.state, edge.score, edge.evidence["against"]) == (
        LinkState.SUGGESTED,
        Decimal(65),
        [],
    )
    owner = check(edge, "OWNER_NAMES")
    assert owner["outcome"] == "DIFFER"
    assert [(s["record"], s["values"]) for s in owner["sides"]] == [
        (0, ["girish bhatt"]),
        (1, ["tanvi oberoi"]),
    ]
    assert [{x["case_id"] for x in s["sources"]} for s in owner["sides"]] == [{"C-136"}, {"C-218"}]


def test_names_alike_only_by_sound_or_on_common_tokens_never_agree() -> None:
    for left, right in (("Kamal Singh", "Kamla Singh"), ("Ramesh Yadav", "Suresh Yadav")):
        edge = the_phone(run(owned("C-301", left), owned("C-302", right)))
        assert "ID_SAME_OWNER" not in items(edge), (left, right)
        assert check(edge, "OWNER_NAMES")["outcome"] == "DIFFER"


def test_owners_with_a_hard_conflict_do_not_agree() -> None:
    """Planted trap SF-06: two Pooja Vermas, recorded as different genders."""
    m = run(
        owned("C-133", "Pooja Verma", gender="female"),
        owned("C-217", "Pooja Verma", gender="male"),
    )

    edge = the_phone(m)
    assert (edge.state, edge.score) == (LinkState.SUGGESTED, Decimal(65))
    assert check(edge, "OWNER_NAMES")["outcome"] == "CONFLICT"


def test_ac31_a_family_phone_counts_for_less_even_when_one_owner_agrees() -> None:
    """SHARED (two stated users in one case): 65 + 30 x 0.2 = 71, SUGGESTED, trap modifier."""
    family = build(
        "C-109",
        attributions=[
            owns(person("Ramesh Yadav", 3, "notes.txt"), phone(NUMBER, 3, "notes.txt")),
            owns(person("Sunita Yadav", 4, "notes.txt"), phone(NUMBER, 4, "notes.txt")),
        ],
    )
    m = run(family, owned("C-204", "Ramesh Yadav"))

    edge = the_phone(m)
    assert (edge.state, edge.score) == (LinkState.SUGGESTED, Decimal("71.0"))
    assert "SHARED" in [x["code"] for x in items(edge)["ID_SAME_OWNER"]["modifiers"]]
    assert check(edge, "TRAP_IDENTIFIER")["outcome"] == "FOUND"


def owned_number(case: str, name: str, number: str) -> CaseGraph:
    return build(
        case,
        attributions=[owns(person(name, 12, "fir.txt"), phone(number, 12, "fir.txt"))],
    )


def test_a_transposed_pair_has_no_owner_names_check_because_no_item_backs_it() -> None:
    """Review of PR 90: only identical values can carry ID_SAME_OWNER, so a transposed pair
    shows no "names agree" next to the single-signal text, and a grant holder cannot learn it."""
    m = run(
        owned_number("C-401", "Irfan Qureshi", "9000081914"),
        owned_number("C-402", "Irfan Qureshi", "9000081194"),
    )

    edge = the_phone(m)
    assert "ID_SAME_OWNER" not in items(edge)
    assert "PHONE_TRANSPOSED" in items(edge)
    assert "OWNER_NAMES" not in [c["check"] for c in edge.evidence["checks"]]
    assert ("G3", "match.gate.id_single_signal") in [
        (g.gate, g.template_key) for g in edge.gates_failed
    ]


def test_the_trap_check_reads_only_the_items_of_this_link_not_other_cases() -> None:
    """Review of PR 90: a third case makes the number SHARED, but on a link where no item was
    cut by the trap modifier the check says NONE; it never leaks facts of another case."""
    family = build(
        "C-109",
        attributions=[
            owns(person("Ramesh Yadav", 3, "notes.txt"), phone(NUMBER, 3, "notes.txt")),
            owns(person("Sunita Yadav", 4, "notes.txt"), phone(NUMBER, 4, "notes.txt")),
        ],
    )
    m = run(
        family,
        build("C-501", identifiers=[phone(NUMBER, 33, "cdr.csv")]),
        build("C-502", identifiers=[phone(NUMBER, 34, "cdr.csv")]),
    )

    edges = of_type(m, "PHONE")
    assert len(edges) == 3
    for edge in edges:
        assert "ID_SAME_OWNER" not in items(edge)
        assert check(edge, "TRAP_IDENTIFIER")["outcome"] == "NONE"


def test_ac19_the_unclear_record_is_named_by_its_index() -> None:
    """T-011: G5 says which record was written as unclear or unverified."""
    m = run(
        build("C-121", identifiers=[vehicle("UP32CD9021")]),
        build("C-211", identifiers=[vehicle("UP32CD9021", 3, "notes.txt", confidence=0.5)]),
    )

    [edge] = of_type(m, "VEHICLE")
    payload = build_explanation(edge)
    assert payload["gates"]["failed"][-1] == {
        "gate": "G5",
        "template_key": "match.gate.low_extraction",
        "records": [1],
    }
    assert payload["records"][1]["case_id"] == "C-211"
    assert check(edge, "LEGIBLE") == {
        "check": "LEGIBLE",
        "outcome": "FOUND",
        "template_key": "match.check.legible.found",
        "sides": [{"record": 1, "values": [], "sources": []}],
    }


def test_an_unreadable_number_gives_the_people_nothing() -> None:
    """Section 4 rule 2: only an identifier link failing nothing but G1 and G3 feeds persons."""
    unclear = phone(NUMBER, 12, "fir.txt")
    unclear = type(unclear)(unclear.kind, unclear.raw_text, unclear.normalized, unclear.source, 0.5)
    m = run(
        build("C-101", attributions=[owns(person("Irfan Qureshi"), unclear)]),
        owned("C-201", "Irfan Qureshi"),
    )

    assert [g.gate for g in the_phone(m).gates_failed] == ["G1", "G3", "G5"]
    for edge in of_type(m, "PERSON"):
        assert "SHARED_PHONE" not in items(edge)


def test_person_pairs_list_the_fact_checks_and_what_could_not_be_checked() -> None:
    m = run(
        owned("C-101", "Irfan Qureshi", dob="1990-04-12"),
        owned("C-201", "Irfan Qureshi"),
    )

    [edge] = of_type(m, "PERSON")
    outcomes = {c["check"]: (c["outcome"], c["sides"]) for c in edge.evidence["checks"]}
    assert outcomes["DOB"] == ("NO_DATA", [{"record": 1, "values": [], "sources": []}])
    assert outcomes["GENDER"][0] == "NO_DATA"
    assert outcomes["TRAP_IDENTIFIER"] == ("NONE", [])
    assert outcomes["CLUSTER"] == ("NONE", [])
    assert outcomes["NAMES"][0] == "AGREE"
    assert set(outcomes) == {
        "NAMES",
        "DOB",
        "AGE",
        "GENDER",
        "RELATIVE_NAME",
        "TRAP_IDENTIFIER",
        "LEGIBLE",
        "CLUSTER",
    }


def test_every_check_source_is_a_line_of_its_own_record_case() -> None:
    m = run(owned("C-136", "Girish Bhatt"), owned("C-218", "Tanvi Oberoi"))

    for edge in m.links.edges():
        cases = (edge.case_a, edge.case_b)
        for c in edge.evidence["checks"]:
            for side in c["sides"]:
                assert {s["case_id"] for s in side["sources"]} <= {cases[side["record"]]}


def test_ac31_rerun_of_a_ruleset_1_1_store_demotes_the_uncorroborated_link() -> None:
    """An identifier edge stored AUTO under 1.1 is DEMOTED with a transition record."""
    graphs = (
        owned("C-101", "Mohd. Irfan"),
        build("C-102", identifiers=[phone(NUMBER, 33, "cdr.csv")]),
    )
    first = run(*graphs)
    stored = the_phone(first)
    links = InMemoryLinkStore()
    links.put(stored.with_changes(state=LinkState.AUTO, gates_failed=()))

    m = Matcher(
        store_of(*graphs),
        links,
        providers=(Tier2Provider(),),
        clock=clock(),
        new_id=lambda: str(uuid.UUID(int=next(_IDS), version=4)),
    )
    result = m.run_matching(input_case_ids=(), triggered_by="u-admin")

    assert [(r.from_state, r.to_state, r.reason_code) for r in result.transitions] == [
        (LinkState.AUTO, LinkState.SUGGESTED, "DEMOTED")
    ]
