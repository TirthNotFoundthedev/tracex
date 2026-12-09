"""An entity id names one person for good, and a batch is DONE only once it is fully published.

TIR-130, P5 review G1: D2 F1, D3 F9, R2-C-BACK-sonnet X1 X2 X4 X5, R2-C-BACK-codex X2 X7 X9.
"""

from typing import Any

import pytest

from tests.api.conftest import Api, case_notes, upload_case
from tracex_api.engine_bridge import ingest_case, unreadable_files
from tracex_engine.ingest.cdr import CDR_HEADER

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

    def spy(conn: Any, engine: Any, case: Any, on_committed: Any = None) -> Any:
        seen.append({b["status"] for b in batches(api).values()})
        result = ingest_case(conn, engine, case, on_committed)
        seen.append({b["status"] for b in batches(api).values()})
        return result

    monkeypatch.setattr("tracex_api.routers.admin.ingest_case", spy)

    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))

    assert seen == [{"READING"}, {"READING"}]  # DONE is committed with the mirror, after both
    assert {b["status"] for b in batches(api).values()} == {"DONE"}


def test_a_failed_graph_write_keeps_the_batch_reading_and_the_next_upload_finishes_it(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    original = type(api.engine.graphs).write_case

    def refuse(self: Any, graph: Any) -> None:
        raise RuntimeError("neo4j down")

    monkeypatch.setattr(type(api.engine.graphs), "write_case", refuse)
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    assert batches(api)["notes.txt"]["status"] == "READING"  # committed mirror, no graph yet
    assert api.engine.graphs.read_case(first_case(api)) is None

    monkeypatch.setattr(type(api.engine.graphs), "write_case", original)
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )

    assert {b["status"] for b in batches(api).values()} == {"DONE"}
    assert mirror(api) == engine_names(api)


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


def test_a_partly_read_file_reports_how_many_rows_were_skipped(api: Api) -> None:
    good = "SYN-C-777-1,2026-09-18T10:15:00+05:30,75,9000021203,9000014471,VOICE,CELL9,Hillcrest"
    files = {**case_notes("C-777", *PEOPLE), "cdr.csv": f"{','.join(CDR_HEADER)}\n{good}\njunk\n"}

    upload_case(api, "C-777", "Rivergate", files)

    shown = batches(api)
    assert shown["cdr.csv"]["status"] == "DONE"
    assert shown["cdr.csv"]["skipped_row_count"] == 1
    assert shown["notes.txt"]["skipped_row_count"] == 0


def fail_after_graph_write(monkeypatch: pytest.MonkeyPatch) -> None:
    """The first publish writes the graph, then fails before Postgres commits."""
    calls: list[int] = []

    def flaky(records: Any) -> Any:
        if not calls:
            calls.append(1)
            raise RuntimeError("postgres commit failed")
        return unreadable_files(records)

    monkeypatch.setattr("tracex_api.routers.admin.unreadable_files", flaky)


def test_a_commit_failure_after_the_graph_write_does_not_wedge_the_case(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    fail_after_graph_write(monkeypatch)
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )
    assert engine_names(api).keys() <= mirror(api).keys()  # the mirror is never behind the graph
    assert batches(api)["notes-02.txt"]["status"] == "READING"  # not FAILED, not ready

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-03.txt", "Number 9000066666 is used by Dev Anand."),
    )

    shown = batches(api)
    assert {b["status"] for b in shown.values()} == {"DONE"}  # the stuck batch is published too
    assert mirror(api) == engine_names(api)
    values = {value for _, value in mirror(api).values()}
    assert {"9000055555", "9000066666"} <= values


def test_the_mirror_is_committed_before_the_graph_names_any_entity(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Whatever a run can read from the graph already has a committed mirror row."""
    original = type(api.engine.graphs).write_case
    unmirrored: list[set[str]] = []

    def checking(self: Any, graph: Any) -> None:
        # A separate connection sees only what Postgres has committed.
        unmirrored.append({e.entity_id for e in graph.entities} - mirror(api).keys())
        original(self, graph)

    monkeypatch.setattr(type(api.engine.graphs), "write_case", checking)
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    fail_after_graph_write(monkeypatch)  # then the DONE commit fails
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )

    assert unmirrored == [set(), set()]
    assert batches(api)["notes-02.txt"]["status"] == "READING"
    assert engine_names(api).keys() <= mirror(api).keys()  # the stuck window names no orphan
    stuck = batches(api)["notes-02.txt"]["batch_id"]
    assert api.post("hari", "/matching/runs", {"batch_ids": [stuck]}).status_code == 422


def test_a_failed_file_can_be_uploaded_again_under_its_name(api: Api) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named(
            "C-777", "notes-02.txt", "Number 9000044444 is used by Ramesh Kasana urf Kalu."
        ),
    )
    assert batches(api)["notes-02.txt"]["error_code"] == "ENTITY_ID_CONFLICT"

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )

    names = [
        b for b in api.get("hari", "/uploads").json()["items"] if b["file_name"] == "notes-02.txt"
    ]
    assert sorted(b["status"] for b in names) == ["DONE", "FAILED"]
    assert "9000055555" in {value for _, value in mirror(api).values()}
    assert mirror(api) == engine_names(api)

    again = upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000077777 is used by Sita Rao."),
    )
    assert again[0]["status"] != "DONE"
    assert {b["error_code"] for b in api.get("hari", "/uploads").json()["items"]} >= {
        "DUPLICATE_FILE"
    }


def test_a_conflicting_upload_after_a_stuck_batch_does_not_fail_the_stuck_batch(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    fail_after_graph_write(monkeypatch)
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )
    stuck = batches(api)["notes-02.txt"]["status"]
    assert stuck in ("READING", "DONE")  # published or retried, never FAILED by its own upload

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named(
            "C-777", "notes-03.txt", "Number 9000044444 is used by Ramesh Kasana urf Kalu."
        ),
    )
    shown = batches(api)
    assert shown["notes-03.txt"]["error_code"] == "ENTITY_ID_CONFLICT"
    assert shown["notes-02.txt"]["status"] != "FAILED"

    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-04.txt", "Number 9000066666 is used by Dev Anand."),
    )
    shown = batches(api)
    assert shown["notes-04.txt"]["status"] == "DONE"  # no ENTITY_ID_CONFLICT wedge
    assert shown["notes-02.txt"]["status"] == "DONE"
    assert mirror(api) == engine_names(api)


def test_an_ordinal_committed_to_the_mirror_is_never_handed_out_again(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A failure past the mirror commit leaves an orphan id; no later upload may reuse it."""
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    original = type(api.engine.graphs).write_case

    def refuse(self: Any, graph: Any) -> None:
        raise RuntimeError("neo4j down")

    monkeypatch.setattr(type(api.engine.graphs), "write_case", refuse)
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )
    monkeypatch.setattr(type(api.engine.graphs), "write_case", original)
    orphans = mirror(api).keys() - engine_names(api).keys()
    assert orphans  # the stuck window left mirror rows the graph does not have

    upload_case(  # an alias joins the stuck person to a published one
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-03.txt", "Number 9000055555 is used by Amit Verma urf Kalu."),
    )
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-04.txt", "Number 9000066666 is used by Dev Anand."),
    )

    shown = batches(api)
    assert {b["status"] for b in shown.values()} == {"DONE"}
    names, held = engine_names(api), mirror(api)
    assert all(held[key] == value for key, value in names.items())  # no id names two entities
    dev = next(key for key, (_, value) in names.items() if value == "9000066666")
    assert dev not in orphans  # the new entity did not take an orphan's ordinal


def two_ram_kumars() -> tuple[str, str]:
    return (
        "The accused Ram Kumar, aged 30, mobile 9000011111.",
        "The accused Ram Kumar, aged 50, mobile 9000022222.",
    )


def test_a_stuck_batch_of_two_same_name_people_keeps_them_apart(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Entities are never merged: a retry gives each stuck person the id the mirror holds."""
    original = type(api.engine.graphs).write_case

    def refuse(self: Any, graph: Any) -> None:
        raise RuntimeError("neo4j down")

    monkeypatch.setattr(type(api.engine.graphs), "write_case", refuse)
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *two_ram_kumars()))
    held = mirror(api)
    assert len(held) >= 2  # the stuck batch committed both people

    monkeypatch.setattr(type(api.engine.graphs), "write_case", original)
    upload_case(
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-02.txt", "Number 9000055555 is used by Amit Verma."),
    )

    names, after = engine_names(api), mirror(api)
    assert {b["status"] for b in batches(api).values()} == {"DONE"}
    assert all(after[key] == value for key, value in names.items())
    with api.owner() as conn:
        rows = conn.execute(
            "SELECT e.engine_entity_id AS id, array_agg(m.line ORDER BY m.line) AS lines "
            "FROM entities e JOIN entity_mentions m ON m.entity_id = e.id "
            "WHERE e.normalized_value = 'ram kumar' GROUP BY e.engine_entity_id"
        ).fetchall()
    assert len(rows) == 2 and all(len(r["lines"]) == 1 for r in rows)  # never one merged row
    for key in held:  # an id the stuck batch held still names the same person
        assert after[key] == held[key]


def test_an_orphan_is_not_reclaimed_by_a_different_same_name_person(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    original = type(api.engine.graphs).write_case

    def refuse(self: Any, graph: Any) -> None:
        raise RuntimeError("neo4j down")

    monkeypatch.setattr(type(api.engine.graphs), "write_case", refuse)
    stuck = "Number 9000055555 is used by Amit Verma, aged 30."
    upload_case(api, "C-777", "Rivergate", notes_named("C-777", "notes-02.txt", stuck))
    monkeypatch.setattr(type(api.engine.graphs), "write_case", original)
    orphans = mirror(api).keys() - engine_names(api).keys()
    assert orphans

    upload_case(  # an alias joins the stuck person to a published one: their row is an orphan
        api,
        "C-777",
        "Rivergate",
        notes_named(
            "C-777", "notes-03.txt", "Number 9000055555 is used by Amit Verma, aged 30 urf Kalu."
        ),
    )
    upload_case(  # a different Amit Verma, thirty years older
        api,
        "C-777",
        "Rivergate",
        notes_named("C-777", "notes-04.txt", "Number 9000077777 is used by Amit Verma, aged 60."),
    )
    names, held = engine_names(api), mirror(api)
    assert {b["status"] for b in batches(api).values()} == {"DONE"}
    assert all(held[key] == value for key, value in names.items())
    new = next(key for key, (_, value) in names.items() if value == "9000077777")
    assert new not in orphans  # the new person did not take an orphan's id
    with api.owner() as conn:
        rows = conn.execute(
            "SELECT e.engine_entity_id AS id, count(*) AS n FROM entities e "
            "JOIN entity_mentions m ON m.entity_id = e.id GROUP BY e.engine_entity_id"
        ).fetchall()
    sixty = [r for r in rows if r["id"] in orphans]
    assert all(r["n"] == 1 for r in sixty)  # no orphan gained the new person's mentions


def test_a_failed_file_keeps_its_text_but_adds_nothing_to_the_case(api: Api) -> None:
    """The upload-failure wording (D114) says no case data was added and the file text is kept."""
    upload_case(api, "C-777", "Rivergate", case_notes("C-777", *PEOPLE))
    before = mirror(api)
    graph = api.engine.graphs.read_case(first_case(api))
    refused = "Number 9000044444 is used by Ramesh Kasana urf Kalu."

    upload_case(api, "C-777", "Rivergate", notes_named("C-777", "notes-02.txt", refused))

    assert batches(api)["notes-02.txt"]["error_code"] == "ENTITY_ID_CONFLICT"
    assert mirror(api) == before  # no entity was written
    assert api.engine.graphs.read_case(first_case(api)) == graph  # no link was written
    with api.owner() as conn:
        lines = conn.execute(
            "SELECT l.text FROM documents d JOIN document_lines l ON l.document_id = d.id "
            "WHERE d.file_name = 'notes-02.txt'"
        ).fetchall()
    assert any(refused in str(row["text"]) for row in lines)  # the text stays on the record
