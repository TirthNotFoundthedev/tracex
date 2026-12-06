"""An entity id names one person for good, and a batch is DONE only once it is fully published.

TIR-130, P5 review G1: D2 F1, D3 F9, R2-C-BACK-sonnet X1 X2 X4 X5, R2-C-BACK-codex X2 X7 X9.
"""

from typing import Any

import pytest

from tests.api.conftest import Api, case_notes, upload_case
from tracex_api.engine_bridge import ingest_case

PEOPLE = (
    "Number 9000022310 is used by Kalu.",
    "Number 9000033333 is used by Irfan Qureshi.",
    "Number 9000044444 is used by Ramesh Kasana.",
)


def batches(api: Api) -> dict[str, dict[str, Any]]:
    items = api.get("hari", "/uploads").json()["items"]
    return {b["file_name"]: b for b in items}


def mirror(api: Api) -> dict[str, tuple[str, str]]:
    with api.owner() as conn:
        rows = conn.execute(
            "SELECT engine_entity_id, type, normalized_value FROM entities"
        ).fetchall()
    return {str(r["engine_entity_id"]): (str(r["type"]), str(r["normalized_value"])) for r in rows}


def first_case(api: Api) -> str:
    with api.owner() as conn:
        row = conn.execute("SELECT engine_case_id FROM cases").fetchone()
    assert row
    return str(row["engine_case_id"])


def engine_names(api: Api) -> dict[str, tuple[str, str]]:
    graph = api.engine.graphs.read_case(first_case(api))
    assert graph
    return {e.entity_id: (e.type.value, e.normalized) for e in graph.entities}


def notes_named(case: str, name: str, *lines: str) -> dict[str, str]:
    return {name: case_notes(case, *lines)["notes.txt"]}


def test_a_later_file_that_sorts_first_keeps_the_ids_officers_already_see(api: Api) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    before = mirror(api)
    assert before

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-1.txt", "Number 9000055555 is used by Amit Verma."),
    )

    after = mirror(api)
    assert before.items() <= after.items()
    assert after == engine_names(api)  # Postgres and the engine name the same people
    assert len(after) == len(before) + 2
    assert {b["status"] for b in batches(api).values()} == {"DONE"}


def test_an_alias_joining_two_published_people_fails_only_its_own_batch(api: Api) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    case = first_case(api)
    published = api.engine.graphs.read_case(case)
    before = mirror(api)

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named(
            "C-777", "notes-02.txt", "Number 9000044444 is used by Ramesh Kasana urf Kalu."
        ),
    )

    shown = batches(api)
    assert shown["notes.txt"]["status"] == "DONE"
    assert shown["notes-02.txt"]["status"] == "FAILED"
    assert shown["notes-02.txt"]["error_code"] == "ENTITY_ID_CONFLICT"
    assert api.engine.graphs.read_case(case) == published
    assert mirror(api) == before

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-03.txt", "Number 9000055555 is used by Amit Verma."),
    )
    assert batches(api)["notes-03.txt"]["status"] == "DONE"  # the refused file is not read again
    assert not any("kalu" in value for _, value in mirror(api).values() if value != "kalu")


def test_a_batch_is_not_done_until_its_graph_is_published(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[set[str]] = []

    def spy(conn: Any, engine: Any, case: Any) -> Any:
        seen.append({b["status"] for b in batches(api).values()})
        result = ingest_case(conn, engine, case)
        seen.append({b["status"] for b in batches(api).values()})
        return result

    monkeypatch.setattr("tracex_api.routers.admin.ingest_case", spy)

    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))

    assert seen == [{"READING"}, {"READING"}]  # DONE is committed with the mirror, after both
    assert {b["status"] for b in batches(api).values()} == {"DONE"}


def test_a_failed_graph_write_leaves_no_mirror_rows(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(self: Any, graph: Any) -> None:
        raise RuntimeError("neo4j down")

    monkeypatch.setattr(type(api.engine.graphs), "write_case", refuse)

    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))

    assert batches(api)["notes.txt"]["error_code"] == "INGEST_ERROR"
    assert mirror(api) == {}


def test_a_failed_mirror_publishes_no_graph(api: Api, monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*args: Any) -> None:
        raise RuntimeError("postgres refused")

    monkeypatch.setattr("tracex_api.engine_bridge._mirror_graph", refuse)

    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))

    assert batches(api)["notes.txt"]["status"] == "FAILED"
    engine_case = first_case(api)
    assert api.engine.graphs.read_case(engine_case) is None


def test_a_run_cannot_name_a_batch_that_is_not_done(api: Api) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named(
            "C-777", "notes-02.txt", "Number 9000044444 is used by Ramesh Kasana urf Kalu."
        ),
    )
    failed = batches(api)["notes-02.txt"]
    assert failed["status"] == "FAILED"

    response = api.post("hari", "/matching/runs", {"batch_ids": [failed["batch_id"]]})

    assert response.status_code == 422, response.text


def test_a_file_the_reader_could_not_use_fails_instead_of_looking_done(api: Api) -> None:
    files = {**case_notes("C-777", *PEOPLE), "cdr.csv": "junk\n"}

    upload_case(api, "C-777", "Rivergate", files)

    shown = batches(api)
    assert shown["cdr.csv"]["status"] == "FAILED"
    assert shown["cdr.csv"]["error_code"] == "UNREADABLE_FILE"
    assert shown["notes.txt"]["status"] == "DONE"
