"""P5 review fixes, group G5 (D2 F2 to F5, R2-C-BACK X1 and X11): evidence a pair is scored on
must be evidence the pair really has, and every scored fact cites the line it came from.

Every fix here only ever lowers a score, adds a gate or drops a link, except F5, which adds a
candidate pair that still needs a CONFIRMED transposed-phone link before it scores anything.
"""

import uuid
from decimal import Decimal
from itertools import count

import pytest

from tests.engine.matching.support import (
    AttributionCode,
    account,
    attribute,
    build,
    clock,
    org,
    owns,
    person,
    phone,
    store_of,
)
from tracex_engine.graph import CaseGraph, Entity, EntityType
from tracex_engine.matching import InMemoryLinkStore, LinkState, Matcher
from tracex_engine.matching.blocking import party_candidates
from tracex_engine.matching.checks import owner_names_check
from tracex_engine.matching.corpus import Corpus
from tracex_engine.matching.evidence import Context, shared_identifier_items
from tracex_engine.matching.flags import frequent_keys, identifier_flags
from tracex_engine.matching.owners import names_agree_somewhere, owner_match
from tracex_engine.matching.tier2 import Tier2Provider
from tracex_engine.matching.tier3 import _Prepared
from tracex_engine.normalize.phonetic import phonetic_key

_IDS = count(1)


def first(graph: CaseGraph, type_: EntityType) -> Entity:
    return next(e for e in graph.entities if e.type is type_)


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


def kinds(edge_items: object) -> set[str]:
    return {i["kind"] for t in edge_items["support"] for i in t["items"]}  # type: ignore[index]


# --- F2: a confirmed transposition is not a shared phone ------------------------------------


def _transposed_owners() -> tuple[Corpus, Entity, Entity]:
    a = build("C-101", attributions=[owns(person("Irfan Qureshi"), phone("9000081914"))])
    b = build("C-102", attributions=[owns(person("Irfan Qureshi"), phone("9000081194"))])
    return Corpus((a, b)), first(a, EntityType.PERSON), first(b, EntityType.PERSON)


def test_f2_a_transposed_phone_pair_gives_no_shared_phone_anchor() -> None:
    corpus, pa, pb = _transposed_owners()
    ctx = Context(
        corpus, identifier_flags(corpus, frequent=frozenset()), lambda x, y: True, lambda x, y: True
    )

    assert shared_identifier_items(ctx, pa, pb) == []
    near = Tier2Provider().items(ctx, pa, pb)
    assert [i.kind for i in near if i.kind in ("PER_NEAR_PHONE", "SHARED_PHONE")] == [
        "PER_NEAR_PHONE"
    ]


# --- F3: names that are frequent in the corpus never confirm a shared identifier ---------------


def _two_rajesh() -> tuple[Corpus, Entity, Entity, Entity, Entity]:
    a = build("C-101", attributions=[owns(person("Rajesh Yadav"), phone("9000012345"))])
    b = build("C-102", attributions=[owns(person("Rajesh Yadav"), phone("9000012345"))])
    corpus = Corpus((a, b))
    return (
        corpus,
        first(a, EntityType.PHONE),
        first(b, EntityType.PHONE),
        first(a, EntityType.PERSON),
        first(b, EntityType.PERSON),
    )


def test_f3_a_frequent_first_name_flags_a_phone_two_people_own() -> None:
    corpus, *_ = _two_rajesh()
    frequent = frozenset({phonetic_key("rajesh")})

    assert "MULTI_USER" not in identifier_flags(corpus, frequent=frozenset()).get(
        (EntityType.PHONE, "9000012345"), frozenset()
    )
    flagged = identifier_flags(corpus, frequent=frequent)[(EntityType.PHONE, "9000012345")]
    assert "MULTI_USER" in flagged


def test_f3_owner_agreement_and_the_owner_check_use_the_same_frequent_keys() -> None:
    corpus, pa, pb, _, _ = _two_rajesh()
    frequent = frozenset({phonetic_key("rajesh")})

    assert names_agree_somewhere(corpus, pa, pb, frozenset())
    assert not names_agree_somewhere(corpus, pa, pb, frequent)
    assert owner_match(corpus, pa, pb, frequent) is None


def test_f3_tier3_flags_a_phone_with_corpus_common_owners(monkeypatch: pytest.MonkeyPatch) -> None:
    corpus, *_ = _two_rajesh()
    monkeypatch.setattr(
        "tracex_engine.matching.tier3.frequent_keys", lambda _: frozenset({phonetic_key("rajesh")})
    )

    assert "MULTI_USER" in _Prepared(corpus).flags[(EntityType.PHONE, "9000012345")]


def test_f3_owner_check_does_not_agree_on_corpus_common_names() -> None:
    corpus, pa, pb, _, _ = _two_rajesh()
    frequent = frozenset({phonetic_key("rajesh")})
    ctx = Context(
        corpus, identifier_flags(corpus, frequent=frequent), lambda x, y: False, frequent=frequent
    )

    assert owner_names_check(ctx, pa, pb)["outcome"] == "DIFFER"


def test_f3_a_run_with_a_frequent_first_name_gives_no_second_signal() -> None:
    fillers = [
        build(f"C-9{i:02d}", persons=[person(f"Rajesh {name}")])
        for i, name in enumerate(
            [
                "Aggarwal",
                "Bansal",
                "Chopra",
                "Dhawan",
                "Ghosh",
                "Joshi",
                "Khanna",
                "Lamba",
                "Malhotra",
                "Nanda",
                "Oberoi",
                "Pandey",
                "Qadri",
                "Rastogi",
                "Sethi",
                "Tandon",
                "Uppal",
                "Vohra",
                "Wadhwa",
                "Zutshi",
                "Anand",
                "Batra",
            ]
        )
    ]
    a = build("C-101", attributions=[owns(person("Rajesh Yadav"), phone("9000012345"))])
    b = build("C-102", attributions=[owns(person("Rajesh Yadav"), phone("9000012345"))])
    assert frozenset({phonetic_key("rajesh")}) <= frequent_keys(Corpus((a, b, *fillers)))

    m = run(a, b, *fillers)

    [edge] = [e for e in m.links.edges() if e.entity_type is EntityType.PHONE]
    assert "ID_SAME_OWNER" not in kinds(edge.evidence)
    assert edge.state is LinkState.SUGGESTED


# --- F4 and X11: a scored fact cites the lines that state it ------------------------------------


def test_f4_a_shared_alias_is_cited_with_the_ownership_lines() -> None:
    a = build(
        "C-101",
        attributions=[owns(person("Ramesh Kasana", 12), phone("9000012345", 12))],
        persons=[person("Ramesh Kasana", 3, "notes.txt", aliases=("Kalu",))],
    )
    b = build("C-102", attributions=[owns(person("Kalu", 20), phone("9000012345", 20))])

    m = run(a, b)

    [edge] = [e for e in m.links.edges() if e.entity_type is EntityType.PHONE]
    [item] = [
        i for t in edge.evidence["support"] for i in t["items"] if i["kind"] == "ID_SAME_OWNER"
    ]
    cited = {(s["case_id"], s["document_id"], s["line"]) for s in item["sources"]}
    assert ("C-101", "notes.txt", 3) in cited
    assert ("C-101", "fir.txt", 12) in cited and ("C-102", "fir.txt", 20) in cited


def test_f4_the_age_item_cites_the_mentions_whose_ages_it_compared() -> None:
    a = build(
        "C-101",
        persons=[
            person("Ravi Verma", 3, "notes.txt", age="30"),
            person("Ravi Verma", 5, "notes.txt", age="32"),
        ],
    )
    b = build("C-102", persons=[person("Ravi Verma", 9, "fir.txt", age="32")])
    corpus = Corpus((a, b))
    ctx = Context.for_corpus(corpus)

    items = {
        i.kind: i
        for i in Tier2Provider().items(
            ctx, first(a, EntityType.PERSON), first(b, EntityType.PERSON)
        )
    }

    age = items["PER_AGE_CLOSE"]
    assert age.params == {"age_a": 32, "age_b": 32}
    lines = {(s.case_id, s.document_id, s.line) for s in age.sources}
    assert lines == {("C-101", "notes.txt", 5), ("C-102", "fir.txt", 9)}


# --- F5: the owners of confirmed transposed phones are compared -----------------------------


def test_f5_owners_of_confirmed_transposed_phones_become_a_candidate_pair() -> None:
    a = build(
        "C-101",
        attributions=[
            owns(person("Ram Kumar", age="30", locality="Kherapur"), phone("9000081914"))
        ],
    )
    b = build(
        "C-102",
        attributions=[
            owns(person("Ram Kumar", age="30", locality="Kherapur"), phone("9000081194"))
        ],
    )
    m = run(a, b)
    [link] = [e for e in m.links.edges() if e.entity_type is EntityType.PHONE]
    assert [e for e in m.links.edges() if e.entity_type is EntityType.PERSON] == []

    m.apply_decision(
        link.link_id, LinkState.SUGGESTED, LinkState.CONFIRMED, "u-1", "d-1", None, None
    )
    m.run_matching(input_case_ids=(), triggered_by="u-admin")

    [edge] = [e for e in m.links.edges() if e.entity_type is EntityType.PERSON]
    assert "PER_NEAR_PHONE" in kinds(edge.evidence)
    assert "SHARED_PHONE" not in kinds(edge.evidence)
    assert edge.score >= Decimal("47")


def test_f5_unconfirmed_transposed_phones_add_no_party_pair() -> None:
    a = build("C-101", attributions=[owns(person("Ram Kumar"), phone("9000081914"))])
    b = build("C-102", attributions=[owns(person("Ram Kumar"), phone("9000081194"))])
    corpus = Corpus((a, b))

    found = party_candidates(corpus, frozenset(corpus.case_ids), frozenset())

    assert found.pairs == set()


# --- X1: ownership from different banks never combines -------------------------------------------


def test_x1_ownership_at_different_banks_is_not_one_anchor() -> None:
    def case(case_id: str, owned_ifsc: str, other_ifsc: str) -> CaseGraph:
        who = person("Anil Mehra", 12)
        return build(
            case_id,
            attributions=[
                owns(who, account("5010000019082", 12, ifsc=owned_ifsc)),
                attribute(
                    who,
                    account("5010000019082", 15, ifsc=other_ifsc),
                    AttributionCode.MENTIONED_WITH,
                    hedged=True,
                ),
            ],
        )

    a, b = case("C-101", "SYNB0000123", "SYNB0000456"), case("C-102", "SYNB0000456", "SYNB0000123")
    corpus = Corpus((a, b))
    entities = corpus.entities

    def same_account(x: str, y: str) -> bool:
        ex, ey = entities[x], entities[y]
        return (ex.normalized, ex.ifsc) == (ey.normalized, ey.ifsc)

    ctx = Context(corpus, identifier_flags(corpus, frequent=frozenset()), same_account)

    items = shared_identifier_items(ctx, first(a, EntityType.PERSON), first(b, EntityType.PERSON))

    assert items
    assert not any(i.is_anchor for i in items)


# --- F7: a provider's skipped block shows in the run record -------------------------------------


def test_f7_an_oversized_provider_block_is_counted_in_the_run_record() -> None:
    graphs = [build(f"C-{i:04d}", orgs=[org("Shree Balaji Traders")]) for i in range(501)]
    m = Matcher(
        store_of(*graphs),
        InMemoryLinkStore(),
        providers=(Tier2Provider(),),
        clock=clock(),
        new_id=lambda: str(uuid.UUID(int=next(_IDS), version=4)),
    )

    result = m.run_matching(input_case_ids=(), triggered_by="u-admin")

    assert result.run.oversized_block >= 1
    assert list(m.links.edges()) == []
