"""T-020, D115: a person link carries a NAMES check, shown and never counted.

The kit's planted trap TR-03 links two people with different names (score 56.5, Possible).
The check tells the officer whether the names agree, differ, or could not be compared. It
changes no score, band, state or link.
"""

import pytest

from tests.engine.matching.support import build, person
from tests.engine.matching.test_tier3 import callers_of, case, edges_between, matcher, numbers
from tracex_engine.graph import CaseGraph, Entity, EntityType
from tracex_engine.matching import LinkState, Matcher
from tracex_engine.matching.checks import names_check
from tracex_engine.matching.corpus import Corpus
from tracex_engine.matching.evidence import Context

PHONE = "9000035562"


def trap_tr03(name_a: str = "Vikram Chauhan", name_b: str = "Kamla Devi") -> Matcher:
    common = numbers(4)
    return matcher(
        case("C-110", [(name_a, PHONE)], callers_of(PHONE, common)),
        case(
            "C-111",
            accounts=[(name_b, "5010000012345", common)],
            registered=[(name_b, PHONE)],
        ),
        fixture={
            frozenset({("C-110", name_a.lower()), ("C-111", name_b.lower())}): [
                ("PER_LOCALITY", "0.4")
            ]
        },
    )


def test_the_tr03_link_has_a_names_check_that_differs_and_keeps_its_score() -> None:
    m = trap_tr03()
    m.run_matching(triggered_by="u-hari")

    [edge] = edges_between(m, "C-110", "C-111")
    [found] = [c for c in edge.evidence["checks"] if c["check"] == "NAMES"]
    assert (found["outcome"], found["template_key"]) == ("DIFFER", "match.check.names.differ")
    assert (edge.state, str(edge.score)) == (LinkState.SUGGESTED, "56.5")
    assert edge.evidence["against"] == []


def test_the_names_check_adds_no_item_and_no_link_to_a_run() -> None:
    m = trap_tr03()
    m.run_matching(triggered_by="u-hari")

    kinds = sorted(
        i["kind"] for e in m.links.edges() for t in e.evidence["support"] for i in t["items"]
    )
    assert "NAMES" not in kinds
    assert not [k for k in kinds if k.startswith("NAME")]
    assert len(edges_between(m, "C-110", "C-111")) == 1


Who = tuple[str, tuple[str, ...]]  # (name, aliases)


def persons(first: Who, second: Who) -> tuple[Context, Entity, Entity]:
    graphs: list[CaseGraph] = [
        build("C-101", persons=[person(first[0], aliases=first[1])]),
        build("C-201", persons=[person(second[0], aliases=second[1])]),
    ]
    corpus = Corpus(graphs)
    people = [e for e in corpus.entities.values() if e.type is EntityType.PERSON]
    return Context.for_corpus(corpus), people[0], people[1]


@pytest.mark.parametrize(
    ("first", "second", "outcome"),
    [
        (("Vikram Chauhan", ()), ("Kamla Devi", ()), "DIFFER"),
        (("Girish Bhatt", ()), ("Tanvi Oberoi", ()), "DIFFER"),
        (("Irfan Qureshi", ()), ("Irfan Qureshi", ()), "AGREE"),
        (("Mohd Irfan", ()), ("Irfan Qureshi", ()), "PARTIAL"),
        (("Mohammed Rafi", ()), ("Muhammad Rafi", ()), "AGREE"),
        (("Priya Kumar", ()), ("Priya Kumari", ()), "AGREE"),
        (("Sunita Devi", ()), ("Sunitha Devi", ()), "AGREE"),
        (("Vikram Chauhan", ()), ("Vikram Chouhan", ()), "AGREE"),
        (("Kamla Devi", ()), ("Kamal Devi", ()), "AGREE"),
        (("Pooja Singh", ()), ("Puja Singh", ()), "AGREE"),
        (("Sheikh Abdul", ()), ("Shaikh Abdul", ()), "AGREE"),
        (("Shri Anil Kapoor", ()), ("Anil Kapur", ()), "AGREE"),
        (("Pooja Verma", ()), ("Pooja Varma", ()), "AGREE"),
        (("Kamal Singh", ()), ("Kamla Singh", ()), "AGREE"),
        (("Ramesh Yadav", ()), ("Suresh Yadav", ()), "PARTIAL"),
        (("Anil Kumar", ()), ("Sunil Kumar", ()), "PARTIAL"),
        (("Rahul Kumar", ()), ("Rohit Kumar", ()), "PARTIAL"),
        (("Kamla Devi", ()), ("Sunita Devi", ()), "PARTIAL"),
        (("Amit Kumar Singh", ()), ("Rajesh Kumar Singh", ()), "PARTIAL"),
        (("Vikram Chauhan", ()), ("Bikram Chauhan", ()), "PARTIAL"),
        (("रमेश यादव", ()), ("सुरेश यादव", ()), "PARTIAL"),
        (("Sharma", ()), ("Priya Sharma", ()), "PARTIAL"),
        (("Kumar", ()), ("Anil Kumar", ()), "PARTIAL"),
        (("Singh", ()), ("Amit Singh", ()), "PARTIAL"),
        (("Devi", ()), ("Kamla Devi", ()), "PARTIAL"),
        (("Mohammed", ()), ("Mohammed Rafi", ()), "PARTIAL"),
        (("Ramesh", ()), ("Ramesh Sharma", ()), "PARTIAL"),
        (("Sharma", ()), ("Ramesh Sharma", ()), "PARTIAL"),
        (("Sharma", ()), ("Sharma", ()), "PARTIAL"),
        (("Dr Singh", ()), ("Dr Singh", ()), "PARTIAL"),
        (("Mrs Devi", ()), ("Mrs Devi", ()), "PARTIAL"),
        (("Late Kumar", ()), ("Late Kumar", ()), "PARTIAL"),
        (("Miss Devi", ()), ("Miss Devi", ()), "PARTIAL"),
        (("Sri Kumar", ()), ("Sri Kumar", ()), "PARTIAL"),
        (("Prof Sharma", ()), ("Prof Sharma", ()), "PARTIAL"),
        (("R Kumar", ()), ("R. Kumar", ()), "PARTIAL"),
        (("A. Sharma", ()), ("A Sharma", ()), "PARTIAL"),
        (("N/A", ()), ("N/A", ()), "NO_DATA"),
        (("Anil Kumar", ()), ("N/A", ()), "NO_DATA"),
        (("डॉ सिंह", ()), ("डॉ सिंह", ()), "PARTIAL"),
        (("स्वर्गीय कुमार", ()), ("स्वर्गीय कुमार", ()), "PARTIAL"),
        (("श्री कुमार", ()), ("श्री कुमार", ()), "PARTIAL"),
        (("Dr Anil Kumar", ()), ("Anil Kumar", ()), "AGREE"),
        (("Mohd Rafi", ()), ("Mohammad Rafi", ()), "AGREE"),
        (("Md Rafi", ()), ("Mohammed Rafi", ()), "AGREE"),
        (("Raj Kumar", ()), ("Kumar Raj", ()), "AGREE"),
        (("राम कुमार", ()), ("Ram Kumar", ()), "AGREE"),
        (("Anil Kumar", ()), ("Anil Kumar Verma", ()), "PARTIAL"),
        (("Anil Kumar", ()), ("Anil Kumar Singh", ()), "PARTIAL"),
        (("Mohammed Khan", ()), ("Mohammed Ali Khan", ()), "AGREE"),
        (("Ram Singh", ()), ("Ram Kumar Singh", ()), "AGREE"),
        (("Mohammed Yusuf Ansari", ()), ("Yusuf Ansari", ()), "AGREE"),
        (("Sharma", ("Priya Sharma",)), ("Priya Sharma", ()), "AGREE"),
        (("Sharma", ("Devi",)), ("Kamla Devi", ()), "PARTIAL"),
        (("Vikram Chauhan", ("Kamla Devi",)), ("Kamla Devi", ()), "AGREE"),
        (("Vikram Chauhan", ("Vicky",)), ("Kamla Devi", ("Kamlesh",)), "DIFFER"),
        (("name not known", ()), ("Kamla Devi", ()), "NO_DATA"),
        (("Vikram Chauhan", ()), ("unknown", ()), "NO_DATA"),
    ],
)
def test_names_check_outcome_for_two_people(first: Who, second: Who, outcome: str) -> None:
    ctx, a, b = persons(first, second)

    found = names_check(ctx, a, b)

    assert found["check"] == "NAMES"
    assert found["outcome"] == outcome
    assert found["template_key"] == f"match.check.names.{outcome.lower()}"
