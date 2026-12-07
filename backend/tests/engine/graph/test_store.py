"""Case graph stores: write idempotently, read back what was built, look up values across cases.

The same tests run against the in-memory store and, when `NEO4J_URI` is set (with `NEO4J_USER`
and `NEO4J_PASSWORD`, as in `.env.example`), against a real Neo4j. They use case ids C-901 to
C-903, which no kit case uses, and remove only those cases' nodes before and after.
"""

import os
from collections import Counter
from collections.abc import Iterator
from dataclasses import replace

import pytest
from neo4j import Driver, GraphDatabase

from tests.engine.support import (
    BANK_HEADER,
    CDR_HEADER,
    cdr_row,
    fir_file,
    note,
    notes_file,
    pinned_file,
)
from tracex_engine.extract import extract_case
from tracex_engine.graph import (
    CaseDistrict,
    CaseGraph,
    CaseGraphStore,
    EdgeType,
    EntityIdConflict,
    EntityType,
    InMemoryCaseGraphStore,
    Neo4jCaseGraphStore,
    build_case_graph,
)

NEO4J_URI = os.environ.get("NEO4J_URI")
TEST_CASES = ("C-901", "C-902", "C-903")

STORES = [
    "memory",
    pytest.param(
        "neo4j",
        marks=pytest.mark.skipif(
            not NEO4J_URI, reason="NEO4J_URI not set: Neo4j integration tests skipped"
        ),
    ),
]


def make_graph(case_id: str, phone: str = "9000014471") -> CaseGraph:
    row = (
        f"SYN-{case_id}-3,2026-09-18T10:15:00+05:30,75,9000021203,{phone},"
        "VOICE,CELL9,Hillcrest Market"
    )
    bank = (
        f"TX1,2026-09-10,5010000019082,SYNB0000123,MOHD IRFAN,DR,{phone}@upi,pay,1500.00,20000.50"
    )
    files = {
        "fir.txt": fir_file(case_id, {12: "The accused Mohd. Irfan, mobile 90000 14471, fled."}),
        "notes.txt": notes_file(case_id, {3: note(f"Number {phone} is used by Irfan bhai.")}),
        "cdr.csv": pinned_file({1: CDR_HEADER, 3: row}, lambda n: cdr_row(n), last=3),
        "bank.csv": f"{BANK_HEADER}\n{bank}\n",
    }
    return build_case_graph(extract_case(case_id, files))


def neo4j_driver() -> Driver:
    assert NEO4J_URI
    auth = (os.environ.get("NEO4J_USER", "neo4j"), os.environ.get("NEO4J_PASSWORD", ""))
    return GraphDatabase.driver(NEO4J_URI, auth=auth)


def clean(driver: Driver) -> None:
    driver.execute_query("MATCH (n) WHERE n.case_id IN $cases DETACH DELETE n", cases=TEST_CASES)


@pytest.fixture(params=STORES)
def store(request: pytest.FixtureRequest) -> Iterator[CaseGraphStore]:
    if request.param == "memory":
        yield InMemoryCaseGraphStore()
        return
    driver = neo4j_driver()
    clean(driver)
    adapter = Neo4jCaseGraphStore(driver)
    adapter.ensure_schema()
    yield adapter
    clean(driver)
    driver.close()


def test_a_written_case_reads_back_equal_to_the_built_graph(store: CaseGraphStore) -> None:
    graph = make_graph("C-901")
    assert graph.places and graph.edges and graph.mentions

    store.write_case(graph)

    assert store.read_case("C-901") == graph


def test_writing_the_same_case_twice_changes_nothing(store: CaseGraphStore) -> None:
    graph = make_graph("C-901")

    store.write_case(graph)
    store.write_case(graph)

    assert store.read_case("C-901") == graph
    assert len(store.find_entities(EntityType.PHONE, "9000014471")) == 1


def test_a_case_district_reads_back_with_its_source_line(store: CaseGraphStore) -> None:
    district = CaseDistrict("rivergate", "Rivergate", "fir.txt", 6)
    graph = replace(make_graph("C-901"), district=district)

    store.write_case(graph)

    read = store.read_case("C-901")
    assert read is not None
    assert read.district == district
    assert (read.district.normalized, read.district.display_value) == ("rivergate", "Rivergate")
    assert (read.district.file, read.district.line) == ("fir.txt", 6)


def test_a_case_without_a_district_reads_back_none(store: CaseGraphStore) -> None:
    graph = replace(make_graph("C-901"), district=None)

    store.write_case(graph)

    read = store.read_case("C-901")
    assert read is not None
    assert read.district is None


def test_rewriting_a_case_without_a_district_clears_the_old_one(store: CaseGraphStore) -> None:
    graph = make_graph("C-901")
    store.write_case(replace(graph, district=CaseDistrict("rivergate", "Rivergate", "fir.txt", 6)))

    store.write_case(replace(graph, district=None))

    read = store.read_case("C-901")
    assert read is not None
    assert read.district is None


def test_an_unknown_case_reads_as_none(store: CaseGraphStore) -> None:
    assert store.read_case("C-903") is None


def test_cases_are_read_separately_and_listed_in_numeric_order(store: CaseGraphStore) -> None:
    store.write_case(make_graph("C-902"))
    store.write_case(make_graph("C-901"))

    assert [c for c in store.case_ids() if c in TEST_CASES] == ["C-901", "C-902"]
    assert {e.case_id for e in (store.read_case("C-901") or make_graph("C-903")).entities} == {
        "C-901"
    }


def test_an_exact_value_lookup_finds_the_entity_in_every_case_in_id_order(
    store: CaseGraphStore,
) -> None:
    store.write_case(make_graph("C-902"))
    store.write_case(make_graph("C-901"))

    found = store.find_entities(EntityType.PHONE, "9000014471")

    assert [e.case_id for e in found] == ["C-901", "C-902"]
    assert all(e.type is EntityType.PHONE and e.normalized == "9000014471" for e in found)
    assert store.find_entities(EntityType.ACCOUNT, "9000014471") == ()
    assert store.find_entities(EntityType.PHONE, "9999999999") == ()


def test_ensure_schema_can_run_again(store: CaseGraphStore) -> None:
    store.ensure_schema()
    store.ensure_schema()


@pytest.fixture
def driver() -> Iterator[Driver]:
    if not NEO4J_URI:
        pytest.skip("NEO4J_URI not set: Neo4j integration tests skipped")
    connection = neo4j_driver()
    clean(connection)
    yield connection
    clean(connection)
    connection.close()


@pytest.mark.skipif(not NEO4J_URI, reason="NEO4J_URI not set: Neo4j integration tests skipped")
class TestNeo4jOnly:
    """Properties only a real database has: constraints, relationship types, SAME_AS."""

    def test_the_matchers_lookup_has_its_constraints_and_indexes(self, driver: Driver) -> None:
        Neo4jCaseGraphStore(driver).ensure_schema()

        records, _, _ = driver.execute_query("SHOW CONSTRAINTS YIELD labelsOrTypes, properties")
        constraints = {(tuple(r["labelsOrTypes"]), tuple(r["properties"])) for r in records}
        records, _, _ = driver.execute_query("SHOW INDEXES YIELD labelsOrTypes, properties")
        indexes = {(tuple(r["labelsOrTypes"] or ()), tuple(r["properties"] or ())) for r in records}
        assert (("Entity",), ("entity_id",)) in constraints
        assert (("Mention",), ("mention_id",)) in constraints
        assert (("Place",), ("place_id",)) in constraints
        assert (("Entity",), ("type", "normalized")) in indexes
        assert (("Entity",), ("case_id",)) in indexes

    def test_edges_are_real_relationship_types_between_entity_nodes(self, driver: Driver) -> None:
        store = Neo4jCaseGraphStore(driver)
        store.ensure_schema()
        store.write_case(make_graph("C-901"))

        records, _, _ = driver.execute_query(
            "MATCH (a:Entity {case_id: 'C-901'})-[r]->(b) "
            "RETURN type(r) AS t, count(r) AS n ORDER BY t"
        )
        counts = {r["t"]: r["n"] for r in records}
        built = make_graph("C-901")
        expected = Counter(e.type.value for e in built.edges)
        assert set(expected) == {t.value for t in EdgeType} - {"REGISTERED_TO"}
        assert {t: n for t, n in counts.items() if t != "HAS_MENTION"} == dict(expected)
        assert counts["HAS_MENTION"] == len(built.mentions)

    def test_a_same_as_edge_survives_loading_a_case_again_and_is_not_part_of_the_case(
        self, driver: Driver
    ) -> None:
        store = Neo4jCaseGraphStore(driver)
        store.ensure_schema()
        first, second = make_graph("C-901"), make_graph("C-902")
        store.write_case(first)
        store.write_case(second)
        phone_a = store.find_entities(EntityType.PHONE, "9000014471")[0]
        phone_b = store.find_entities(EntityType.PHONE, "9000014471")[1]
        driver.execute_query(
            "MATCH (a:Entity {entity_id: $a}), (b:Entity {entity_id: $b}) "
            "CREATE (a)-[:SAME_AS {link_id: 'test-link'}]->(b)",
            a=phone_a.entity_id,
            b=phone_b.entity_id,
        )

        store.write_case(first)

        records, _, _ = driver.execute_query(
            "MATCH (:Entity)-[r:SAME_AS {link_id: 'test-link'}]->(:Entity) RETURN count(r) AS n"
        )
        assert records[0]["n"] == 1
        assert store.read_case("C-901") == first
        assert store.read_case("C-902") == second


# ----------------------------------------------------------------------------------------------
# stable entity ids: an id names the same person for as long as the case exists (TIR-130)


def _people_case(extra: dict[str, str] | None = None, case_id: str = "C-901") -> dict[str, str]:
    notes = {
        3: note("Number 9000022310 is used by Kalu."),
        4: note("Number 9000033333 is used by Irfan Qureshi."),
        5: note("Number 9000044444 is used by Ramesh Kasana."),
    }
    return {"notes.txt": notes_file(case_id, notes), **(extra or {})}


def _owner_of(graph: CaseGraph) -> dict[str, str]:
    return {m.mention_id: m.entity_id for m in graph.mentions}


def test_an_alias_that_joins_two_published_people_is_refused_by_the_store(
    store: CaseGraphStore,
) -> None:
    first = build_case_graph(extract_case("C-901", _people_case()))
    store.write_case(first)
    later = _people_case(
        {
            "notes-02.txt": notes_file(
                "C-901", {3: note("Number 9000044444 is used by Ramesh Kasana urf Kalu.")}
            )
        }
    )
    rewrite = build_case_graph(extract_case("C-901", later))  # built without the prior graph

    with pytest.raises(EntityIdConflict):
        store.write_case(rewrite)

    assert store.read_case("C-901") == first


def test_a_store_refuses_a_graph_that_hands_an_id_to_another_person(store: CaseGraphStore) -> None:
    first = make_graph("C-901")
    store.write_case(first)
    entity = first.entities[0]
    moved = replace(
        first,
        entities=(replace(entity, normalized="someone else"), *first.entities[1:]),
    )

    with pytest.raises(EntityIdConflict):
        store.write_case(moved)

    assert store.read_case("C-901") == first


def test_an_earlier_sorting_file_keeps_every_published_id(store: CaseGraphStore) -> None:
    first = build_case_graph(extract_case("C-901", _people_case()))
    store.write_case(first)
    files = _people_case(
        {"notes-0.txt": notes_file("C-901", {3: note("Number 9000055555 is used by Amit Verma.")})}
    )

    grown = build_case_graph(extract_case("C-901", files), prior=store.read_case("C-901"))
    store.write_case(grown)

    kept = {e.entity_id: (e.type, e.normalized) for e in first.entities}
    now = {e.entity_id: (e.type, e.normalized) for e in grown.entities}
    assert kept.items() <= now.items()
    assert len(grown.entities) == len(first.entities) + 2  # the person and their phone
    assert _owner_of(first).items() <= _owner_of(grown).items()


def test_a_prior_graph_does_not_hide_a_merge_it_cannot_keep() -> None:
    first = build_case_graph(extract_case("C-901", _people_case()))
    later = _people_case(
        {
            "notes-02.txt": notes_file(
                "C-901", {3: note("Number 9000044444 is used by Ramesh Kasana urf Kalu.")}
            )
        }
    )

    with pytest.raises(EntityIdConflict):
        build_case_graph(extract_case("C-901", later), prior=first)
