"""The API side of the engine boundary (docs/architecture.md sections 2 and 6).

The engine is a library: it reads and writes Neo4j (or the in-memory stores in tests) and
returns plain records. This module ingests uploaded cases into it, persists what a run returns
(links, history, cited lines, grant closures and one audit row per record), sends human
decisions through the outbox, and reconciles Postgres with the engine's edges.
"""

import copy
import logging
import re
import threading
import uuid
from collections import defaultdict
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from psycopg import errors as pg_errors
from psycopg.types.json import Jsonb

from tracex_api import audit
from tracex_api.db import Conn, Row, many, need, one
from tracex_engine.extract import CaseRecords, extract_case
from tracex_engine.graph import (
    CaseGraph,
    CaseGraphStore,
    EntityIdConflict,
    InMemoryCaseGraphStore,
    Neo4jCaseGraphStore,
    build_case_graph,
)
from tracex_engine.graph.builder import Provenance
from tracex_engine.matching import (
    DecisionError,
    HistoryEntry,
    InMemoryLinkStore,
    LinkState,
    LinkStore,
    Matcher,
    Neo4jLinkStore,
    RunResult,
    ThresholdsError,
    TransitionRecord,
)
from tracex_engine.scoring import Thresholds

if TYPE_CHECKING:
    from tracex_api.context import AppState, Ctx

logger = logging.getLogger(__name__)

DOC_TYPES = {"fir": "FIR", "notes": "NOTE", "sdr": "SDR", "cdr": "CDR", "bank": "BANK"}
_FILE = re.compile(r"^(?P<kind>fir|notes|sdr|cdr|bank)(?:-\d+)?\.(?:txt|csv)$")
_FACT_KEY = re.compile(r"^[a-z_]+$")


def doc_type_of(file_name: str) -> str | None:
    match = _FILE.match(file_name)
    return DOC_TYPES[match["kind"]] if match else None


def engine_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)


def engine_iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass
class EngineGateway:
    """The two engine stores plus the per-link locks that serialise decisions."""

    graphs: CaseGraphStore
    links: LinkStore
    clock: Callable[[], str] | None = None
    _locks: dict[str, threading.Lock] = field(default_factory=lambda: defaultdict(threading.Lock))
    _guard: threading.Lock = field(default_factory=threading.Lock)

    @classmethod
    def in_memory(cls) -> "EngineGateway":
        return cls(InMemoryCaseGraphStore(), InMemoryLinkStore())

    @classmethod
    def from_neo4j(cls, uri: str, user: str, password: str) -> "EngineGateway":
        graphs = Neo4jCaseGraphStore.connect(uri, user, password)
        links = Neo4jLinkStore.connect(uri, user, password)
        graphs.ensure_schema()
        links.ensure_schema()
        return cls(graphs, links)

    def copy(self) -> "EngineGateway":
        """An independent gateway over copies of the in-memory stores (tests clone a world)."""
        return EngineGateway(copy.deepcopy(self.graphs), copy.deepcopy(self.links), self.clock)

    def lock_for(self, link_id: str) -> threading.Lock:
        with self._guard:
            return self._locks[link_id]

    def matcher(self, run_id: str | None = None) -> Matcher:
        """A matcher whose first generated id is `run_id` (the run id the API already holds)."""
        pending = [run_id] if run_id else []

        def new_id() -> str:
            return pending.pop() if pending else str(uuid.uuid4())

        if self.clock is not None:
            return Matcher(self.graphs, self.links, clock=self.clock, new_id=new_id)
        return Matcher(self.graphs, self.links, new_id=new_id)


# ----------------------------------------------------------------------------------------------
# ingest


def case_files(conn: Conn, case_id: str) -> dict[str, str]:
    files: dict[str, str] = {}
    for doc in many(
        conn,
        "SELECT d.id, d.file_name FROM documents d JOIN upload_batches b ON b.id = d.batch_id "
        "WHERE d.case_id = %s AND b.status <> 'FAILED'",
        (uuid.UUID(case_id),),
    ):
        lines = many(
            conn,
            "SELECT text FROM document_lines WHERE document_id = %s ORDER BY line_no",
            (doc["id"],),
        )
        files[doc["file_name"]] = "".join(f"{r['text']}\n" for r in lines)
    return files


# One lock orders the two things that must not interleave: publishing a case (its mirror rows
# and its graph) and a matching run (which reads every published graph and writes links that
# name mirror rows). A run holds it shared, an ingest holds it exclusive until its commit.
_PUBLISH_LOCK = 4_170_130


@contextmanager
def publishing(conn: Conn) -> Iterator[None]:
    """Hold the publish lock exclusively, so no run reads a half-published case."""
    conn.execute("SELECT pg_advisory_lock(%s)", (_PUBLISH_LOCK,))
    try:
        yield
    finally:
        conn.rollback()  # the lock outlives the transaction; leave a clean one to release it in
        conn.execute("SELECT pg_advisory_unlock(%s)", (_PUBLISH_LOCK,))
        conn.commit()


def hold_published_graphs(conn: Conn) -> None:
    """Hold the publish lock shared until `conn` closes: the run reads whole published cases."""
    conn.execute("SELECT pg_advisory_lock_shared(%s)", (_PUBLISH_LOCK,))
    conn.commit()


def ingest_case(
    conn: Conn, engine: EngineGateway, case: Row, on_committed: Callable[[], None] | None = None
) -> CaseRecords:
    """Commit the case's new entities and mentions to Postgres, then publish its graph.

    The caller holds `publishing`. The mirror commits first and the graph write is a pure
    function of the case's files, so repeating it is safe: a graph never names an entity that
    Postgres lacks, and a failure after the commit leaves only mirror rows no graph uses yet.
    A failure before the commit leaves both stores as they were. Published entity ids keep
    naming the same entity: `EntityIdConflict` is raised, with nothing written, when an upload
    cannot keep that. `on_committed` runs once the mirror is committed.
    """
    case_id = str(case["id"])
    records = extract_case(case["engine_case_id"], case_files(conn, case_id))
    prior = engine.graphs.read_case(case["engine_case_id"])
    graph = build_case_graph(records, prior=prior, committed=_mirror_entities(conn, case))
    _mirror_graph(conn, case, graph)
    conn.commit()
    if on_committed:
        on_committed()
    engine.graphs.write_case(graph)
    return records


def unreadable_files(records: CaseRecords) -> set[str]:
    """Files that had a row or line error and gave the case nothing at all."""
    gave = {m.source.file for m in records.persons}
    gave |= {m.source.file for m in records.orgs}
    gave |= {m.source.file for m in records.identifiers}
    gave |= {r.source.file for r in records.cdr_rows}
    gave |= {r.source.file for r in records.bank_rows}
    gave |= {a.holder.source.file for a in records.attributions}
    return {e.source.file for e in records.errors} - gave


def _mirror_entities(conn: Conn, case: Row) -> dict[int, Provenance]:
    """Every entity the mirror holds for the case, published or not: ordinal -> what it holds."""
    rows = many(
        conn,
        "SELECT e.engine_entity_id, e.type, d.file_name, m.line FROM entities e "
        "LEFT JOIN entity_mentions m ON m.entity_id = e.id "
        "LEFT JOIN documents d ON d.id = m.document_id "
        "WHERE e.case_id = %s",
        (case["id"],),
    )
    kind: dict[int, str] = {}
    held: dict[int, set[tuple[str, int]]] = defaultdict(set)
    for r in rows:
        ordinal = int(str(r["engine_entity_id"]).rsplit(":", 1)[1])
        kind[ordinal] = str(r["type"])
        held.setdefault(ordinal, set())
        if r["file_name"] is not None:
            held[ordinal].add((str(r["file_name"]), int(r["line"])))
    return {ordinal: (kind[ordinal], frozenset(held[ordinal])) for ordinal in kind}


def _mirror_graph(conn: Conn, case: Row, graph: CaseGraph) -> None:
    documents = {
        r["file_name"]: r["id"]
        for r in many(
            conn,
            "SELECT d.id, d.file_name FROM documents d JOIN upload_batches b ON b.id = d.batch_id "
            "WHERE d.case_id = %s AND b.status <> 'FAILED'",
            (case["id"],),
        )
    }
    by_entity: dict[str, list[Any]] = defaultdict(list)
    for mention in graph.mentions:
        by_entity[mention.entity_id].append(mention)
    for entity in graph.entities:
        mentions = by_entity[entity.entity_id]
        first = mentions[0] if mentions else None
        facts = _facts(first.attributes) if first else []
        document = documents.get(entity.file)
        if document is None:
            continue
        row = one(
            conn,
            "INSERT INTO entities (case_id, engine_entity_id, type, normalized_value, "
            "display_value, raw_text, extraction_confidence, source_document_id, source_line, "
            "facts) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (engine_entity_id) DO NOTHING RETURNING id",
            (
                case["id"],
                entity.entity_id,
                entity.type.value,
                entity.normalized,
                entity.display_value,
                first.raw_text if first else entity.display_value,
                round(entity.confidence, 3),
                document,
                entity.line,
                Jsonb(facts),
            ),
        )
        if row:
            entity_uuid = row["id"]
        else:
            known = need(
                one(
                    conn,
                    "SELECT id, type, normalized_value FROM entities WHERE engine_entity_id = %s",
                    (entity.entity_id,),
                )
            )
            if (known["type"], known["normalized_value"]) != (entity.type.value, entity.normalized):
                raise EntityIdConflict(f"{entity.entity_id} names another entity in Postgres")
            entity_uuid = known["id"]
        for mention in mentions:
            doc = documents.get(mention.file)
            if doc is not None:
                conn.execute(
                    "INSERT INTO entity_mentions (entity_id, document_id, line) "
                    "VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
                    (entity_uuid, doc, mention.line),
                )


def _facts(attributes: Sequence[tuple[str, Any]]) -> list[dict[str, str]]:
    facts = []
    for key, value in attributes:
        if not _FACT_KEY.match(key) or key.endswith("_raw"):
            continue
        text = ", ".join(value) if isinstance(value, tuple) else str(value)
        if text:
            facts.append({"key": key, "value": text})
    return facts


# ----------------------------------------------------------------------------------------------
# thresholds and runs


def current_thresholds(conn: Conn) -> Thresholds:
    row = one(conn, "SELECT * FROM threshold_versions ORDER BY thresholds_version DESC LIMIT 1")
    row = need(row)
    return Thresholds.validated(row["high_min"], row["medium_min"], int(row["thresholds_version"]))


def validate_thresholds(conn: Conn) -> Thresholds:
    """Before a run is marked RUNNING: invalid limits stop here with `ThresholdsError`."""
    return current_thresholds(conn)


def outbox_pending(conn: Conn) -> bool:
    row = one(conn, "SELECT 1 AS x FROM decision_outbox WHERE acked_at IS NULL LIMIT 1")
    return row is not None


ADMISSION_LOCK_KEY = 7_204_002  # pg_advisory_xact_lock key shared by run and decision admission
RUN_LOCK_CLASS = 7_204_003  # pg_advisory_lock class; the object is the run id's hash


def lock_admission(conn: Conn) -> None:
    """Serialise the two ways into the engine: starting a run and queueing a decision. Held to the
    commit, so a decision cannot pass its RUNNING check and then queue behind a run that has
    already checked for an empty outbox."""
    conn.execute("SELECT pg_advisory_xact_lock(%s)", (ADMISSION_LOCK_KEY,))


def own_run(conn: Conn, run_id: str) -> None:
    """Take the session lock that says this process is still running `run_id`. It outlives
    commits and rollbacks and vanishes with the connection, so a dead owner is detectable."""
    conn.execute("SELECT pg_advisory_lock(%s, hashtext(%s))", (RUN_LOCK_CLASS, run_id))


def release_run(conn: Conn, run_id: str) -> None:
    conn.execute("SELECT pg_advisory_unlock(%s, hashtext(%s))", (RUN_LOCK_CLASS, run_id))


def run_is_owned_elsewhere(conn: Conn, run_id: str) -> bool:
    """True when a live connection holds the ownership lock of `run_id`."""
    row = one(
        conn,
        "SELECT pg_try_advisory_lock(%s, hashtext(%s)) AS got",
        (RUN_LOCK_CLASS, run_id),
    )
    if row is not None and row["got"]:
        release_run(conn, run_id)
        return False
    return True


def run_in_progress(conn: Conn) -> bool:
    return one(conn, "SELECT 1 AS x FROM match_runs WHERE status = 'RUNNING' LIMIT 1") is not None


@dataclass
class LinkMaps:
    """Engine ids to API ids, loaded once per persist call."""

    entities: dict[str, Row]
    cases: dict[str, Row]
    documents: dict[tuple[str, str], str]

    @classmethod
    def load(cls, conn: Conn, entity_ids: set[str], case_ids: set[str]) -> "LinkMaps":
        entities = {
            r["engine_entity_id"]: r
            for r in many(
                conn,
                "SELECT id, case_id, engine_entity_id FROM entities "
                "WHERE engine_entity_id = ANY(%s)",
                (sorted(entity_ids),),
            )
        }
        cases = {
            r["engine_case_id"]: r
            for r in many(
                conn,
                "SELECT c.id, c.engine_case_id, c.district_id FROM cases c "
                "WHERE c.engine_case_id = ANY(%s)",
                (sorted(case_ids),),
            )
        }
        documents = {
            (r["engine_case_id"], r["file_name"]): str(r["id"])
            for r in many(
                conn,
                "SELECT d.id, d.file_name, c.engine_case_id FROM documents d "
                "JOIN cases c ON c.id = d.case_id JOIN upload_batches b ON b.id = d.batch_id "
                "WHERE c.engine_case_id = ANY(%s) AND b.status <> 'FAILED'",
                (sorted(case_ids),),
            )
        }
        return cls(entities, cases, documents)


class UnresolvedCitation(Exception):
    """An explanation cites a case, file or line that Postgres does not hold. Saving the link
    would narrow what an access grant can read, so the link is not saved."""


def cited_ranges(
    payload: dict[str, Any], maps: LinkMaps, conn: Conn
) -> list[tuple[str, str, int, int]]:
    """(document id, case id, line_from, line_to) for every line the payload cites, with
    consecutive lines merged. The engine names a document by its file name inside the case.
    Every cited case, file and line must resolve, else `UnresolvedCitation`."""
    lines: dict[tuple[str, str], set[int]] = defaultdict(set)
    sources: list[dict[str, Any]] = [r["source"] for r in payload.get("records", [])]
    for tier in payload.get("support", []):
        for item in tier.get("items", []):
            sources.extend(item.get("sources", []))
    for item in payload.get("against", []):
        sources.extend(item.get("sources", []))
    for source in sources:
        doc = maps.documents.get((source["case_id"], source["document_id"]))
        if doc is None or source["case_id"] not in maps.cases:
            raise UnresolvedCitation(f"{source['case_id']}/{source['document_id']}")
        lines[(doc, source["case_id"])].add(int(source["line"]))
    for (doc, engine_case), numbers in lines.items():
        held = {
            r["line_no"]
            for r in many(
                conn,
                "SELECT line_no FROM document_lines WHERE document_id = %s AND line_no = ANY(%s)",
                (uuid.UUID(doc), sorted(numbers)),
            )
        }
        if held != numbers:
            raise UnresolvedCitation(f"{engine_case}/{doc} lines {sorted(numbers - held)}")
    ranges = []
    for (doc, engine_case), numbers in lines.items():
        ordered = sorted(numbers)
        start = prev = ordered[0]
        for n in ordered[1:]:
            if n != prev + 1:
                ranges.append((doc, str(maps.cases[engine_case]["id"]), start, prev))
                start = n
            prev = n
        ranges.append((doc, str(maps.cases[engine_case]["id"]), start, prev))
    return ranges


def _dec(value: Any) -> Decimal:
    return Decimal(str(value))


def persist_result(ctx: "Ctx", result: RunResult, run_id: str) -> int:
    """Write what a run returned, in the caller's transaction (architecture section 6). Returns
    how many links were skipped because a citation did not resolve (D104).

    The links to refresh are every transition's link plus `updated_link_ids`; an edge is read
    back from the engine for each, so Postgres never lags it. A transition whose `from` state is
    not the Postgres state is rejected: nothing is written, the edge is reverted, the system
    event ENGINE_DIVERGENCE_REVERTED is audited and an alert is raised. A link whose citations do
    not resolve is skipped (nothing is written for it) and the rest go on: one bad file must not
    stop all matching."""
    engine = ctx.state.engine
    matcher = engine.matcher()
    ids = list(
        dict.fromkeys([t.link_id for t in result.transitions] + list(result.updated_link_ids))
    )
    edges = {i: engine.links.get(i) for i in ids}
    entity_ids = {e for edge in edges.values() if edge for e in edge.pair}
    case_ids = {c for edge in edges.values() if edge for c in (edge.case_a, edge.case_b)}
    maps = LinkMaps.load(ctx.conn, entity_ids, case_ids)
    transitions: dict[str, list[TransitionRecord]] = defaultdict(list)
    for t in result.transitions:
        transitions[t.link_id].append(t)
    unresolved = 0
    for link_id in ids:
        edge = edges[link_id]
        row = one(ctx.conn, "SELECT * FROM links WHERE link_id = %s", (uuid.UUID(link_id),))
        records = transitions.get(link_id, [])
        broken = _broken_record(row, records)
        if broken is not None:
            _reject_record(ctx, row, broken)
        else:
            try:
                _apply_link(ctx, matcher, edge, row, records, maps, run_id)
            except UnresolvedCitation as exc:
                # `_apply_link` resolves every citation before its first write, so nothing of
                # this link was written.
                unresolved += 1
                ctx.state.alert(f"link {link_id} not saved: its citations do not resolve ({exc})")
    return unresolved


def _broken_record(row: Row | None, records: Sequence[TransitionRecord]) -> TransitionRecord | None:
    """The first record whose `from` state is not the state the one before it left: the stored
    state for the first record, then each record's `to` state. One run can move a link twice
    (AUTO to SUGGESTED, then withdrawn), so every record is checked against the one before it,
    never all against the stored state."""
    state = None if row is None or row["state"] == "WITHDRAWN" else row["state"]
    for record in records:
        if (record.from_state.value if record.from_state else None) != state:
            return record
        state = record.to_state.value if record.to_state else None
    return None


def _reject_record(ctx: "Ctx", row: Row | None, record: TransitionRecord) -> None:
    ctx.state.alert(f"transition record for {record.link_id} does not match the stored state")
    if row is None:
        ctx.state.engine.links.remove(record.link_id)
        return
    revert_edge(ctx, row)
    ctx.audit(
        "ENGINE_DIVERGENCE_REVERTED",
        actor=audit.SYSTEM,
        refs=[str(row["case_a_id"]), str(row["case_b_id"])],
        target_type="LINK",
        target_id=str(row["link_id"]),
        detail={"link_ids": [str(row["link_id"])], "cause": "FROM_STATE_MISMATCH"},
    )


def history_from_rows(rows: Sequence[Row]) -> tuple[HistoryEntry, ...]:
    return tuple(
        HistoryEntry(
            LinkState(r["from_state"]) if r["from_state"] else None,
            LinkState(r["to_state"]) if r["to_state"] else None,
            "engine" if r["actor_kind"] == "ENGINE" else str(r["actor_user_id"]),
            engine_iso(r["at"]),
            r["reason_code"],
            r["reason_text"],
            str(r["decision_id"]) if r["decision_id"] else None,
        )
        for r in rows
    )


def revert_edge(ctx: "Ctx", row: Row) -> None:
    """Put the Neo4j edge back to the Postgres state and history (never only alert). A WITHDRAWN
    row has no edge, so the edge is removed."""
    engine = ctx.state.engine
    edge = engine.links.get(str(row["link_id"]))
    if edge is None:
        return
    if row["state"] == "WITHDRAWN":
        engine.links.remove(edge.link_id)
        return
    history = many(
        ctx.conn, "SELECT * FROM link_history WHERE link_id = %s ORDER BY id", (row["link_id"],)
    )
    engine.links.put(
        edge.with_changes(
            state=LinkState(row["state"]),
            history=history_from_rows(history),
            updated_at=engine_iso(row["updated_at"]),
        )
    )


def _apply_link(
    ctx: "Ctx",
    matcher: Matcher,
    edge: Any,
    row: Row | None,
    records: list[TransitionRecord],
    maps: LinkMaps,
    run_id: str,
) -> None:
    link_id = (records[0].link_id) if records else edge.link_id
    withdrawn = bool(records) and records[-1].to_state is None
    if withdrawn:
        _withdraw(ctx, row, records, run_id)
        return
    if edge is None:
        return
    payload = matcher.explanation(edge.link_id)
    payload = need(payload)
    ranges = cited_ranges(payload, maps, ctx.conn)  # every citation resolves before any write
    a, b = maps.entities[edge.entity_a_id], maps.entities[edge.entity_b_id]
    swapped = str(a["id"]) > str(b["id"])
    if swapped:
        a, b = b, a
    case_a, case_b = (str(a["case_id"]), str(b["case_id"]))
    at = engine_time(edge.updated_at)
    previous_version = row["thresholds_version"] if row else None
    values = (
        edge.state.value,
        edge.band.value,
        _dec(edge.score),
        edge.thresholds_version,
        edge.ruleset_version,
        uuid.UUID(edge.match_run_id),
        Jsonb(payload),
        at,
    )
    if row is None:
        ctx.conn.execute(
            "INSERT INTO links (link_id, entity_a_id, entity_b_id, case_a_id, case_b_id, "
            "entity_type, state, band, score, thresholds_version, ruleset_version, match_run_id, "
            "explanation, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, "
            "%s, %s, %s, %s, %s)",
            (
                uuid.UUID(edge.link_id),
                a["id"],
                b["id"],
                uuid.UUID(case_a),
                uuid.UUID(case_b),
                edge.entity_type.value,
                *values[:7],
                engine_time(edge.created_at),
                at,
            ),
        )
    else:
        ctx.conn.execute(
            "UPDATE links SET state = %s, band = %s, score = %s, thresholds_version = %s, "
            "ruleset_version = %s, match_run_id = %s, explanation = %s, updated_at = %s "
            "WHERE link_id = %s",
            (*values, uuid.UUID(edge.link_id)),
        )
    for record in records:
        _insert_engine_history(ctx, uuid.UUID(link_id), record)
        _audit_record(
            ctx, record, edge, case_a, case_b, a, b, previous_version, record.match_run_id
        )
    refresh_cited_lines(ctx, edge.link_id, ranges)
    close_grants_if_needed(ctx, edge.link_id, edge.state.value, case_a, case_b)


def _audit_record(
    ctx: "Ctx",
    record: TransitionRecord,
    edge: Any,
    case_a: str,
    case_b: str,
    a: Row,
    b: Row,
    previous_version: int | None,
    run_id: str | None,
) -> None:
    to, frm = record.to_state, record.from_state
    base: dict[str, Any] = {
        "actor": audit.SYSTEM,
        "refs": [case_a, case_b],
        "target_type": "LINK",
        "target_id": edge.link_id,
    }
    if frm is None and to in (LinkState.AUTO, LinkState.SUGGESTED):
        event = "LINK_AUTO_CREATED" if to is LinkState.AUTO else "LINK_SUGGESTED"
        ctx.audit(
            event,
            detail={
                "run_id": run_id,
                "band": edge.band.value,
                "score": float(edge.score),
                "entity_ids": [str(a["id"]), str(b["id"])],
            },
            **base,
        )
    else:
        _audit_step(
            ctx, record, [case_a, case_b], previous_version, edge.thresholds_version, run_id
        )


def _audit_step(
    ctx: "Ctx",
    record: TransitionRecord,
    refs: list[str],
    previous_version: int | None,
    version: int | None,
    run_id: str | None,
) -> None:
    """LINK_DEMOTED or LINK_PROMOTED for one step, visible to the two cases in `refs`."""
    to, frm = record.to_state, record.from_state
    if not (frm and to):
        return
    base: dict[str, Any] = {
        "actor": audit.SYSTEM,
        "refs": refs,
        "target_type": "LINK",
        "target_id": record.link_id,
    }
    if record.reason_code == "DEMOTED":
        cause = (
            "THRESHOLDS_CHANGED"
            if previous_version is not None and version is not None and previous_version != version
            else "EVIDENCE_LOST"
        )
        ctx.audit(
            "LINK_DEMOTED",
            detail={
                "run_id": run_id,
                "previous_state": frm.value,
                "new_state": to.value,
                "cause": cause,
            },
            **base,
        )
    elif record.reason_code == "PROMOTED":
        ctx.audit(
            "LINK_PROMOTED",
            detail={"run_id": run_id, "previous_state": frm.value, "new_state": to.value},
            **base,
        )


def _withdraw(ctx: "Ctx", row: Row | None, records: list[TransitionRecord], run_id: str) -> None:
    """A link the run ended by withdrawing. Steps before the withdrawal (AUTO to SUGGESTED, then
    gone) are written and audited too, so the history shows why it fell; the grants close once,
    at the withdrawal."""
    if row is None or row["state"] == "WITHDRAWN":
        return
    run = one(ctx.conn, "SELECT thresholds_version FROM match_runs WHERE id = %s", (run_id,))
    version = run["thresholds_version"] if run else None
    for record in records[:-1]:
        _insert_engine_history(ctx, row["link_id"], record)
        _audit_step(
            ctx,
            record,
            [str(row["case_a_id"]), str(row["case_b_id"])],
            row["thresholds_version"],
            version,
            record.match_run_id,
        )
    last = records[-1]
    before = {**row, "state": last.from_state.value if last.from_state else row["state"]}
    mark_withdrawn(ctx, before, last.match_run_id, engine_time(last.at))


def _insert_engine_history(ctx: "Ctx", link_id: uuid.UUID, record: TransitionRecord) -> None:
    """The step is attributed to the run named on the record, or to none when that is unknown:
    the audit log is append-only, so a guess would stay wrong for good."""
    run_id = record.match_run_id
    ctx.conn.execute(
        "INSERT INTO link_history (link_id, from_state, to_state, actor_kind, at, reason_code, "
        "match_run_id) VALUES (%s, %s, %s, 'ENGINE', %s, %s, %s)",
        (
            link_id,
            record.from_state.value if record.from_state else None,
            record.to_state.value if record.to_state else None,
            engine_time(record.at),
            record.reason_code,
            uuid.UUID(run_id) if run_id else None,
        ),
    )


def mark_withdrawn(ctx: "Ctx", row: Row, run_id: str | None, at: datetime) -> None:
    ctx.conn.execute(
        "UPDATE links SET state = 'WITHDRAWN', updated_at = %s WHERE link_id = %s",
        (at, row["link_id"]),
    )
    ctx.conn.execute(
        "INSERT INTO link_history (link_id, from_state, to_state, actor_kind, at, reason_code, "
        "match_run_id) VALUES (%s, %s, NULL, 'ENGINE', %s, 'WITHDRAWN', %s)",
        (row["link_id"], row["state"], at, uuid.UUID(run_id) if run_id else None),
    )
    detail: dict[str, Any] = {"previous_state": row["state"]}
    if run_id:
        detail["run_id"] = run_id
    ctx.audit(
        "LINK_WITHDRAWN",
        actor=audit.SYSTEM,
        refs=[str(row["case_a_id"]), str(row["case_b_id"])],
        target_type="LINK",
        target_id=str(row["link_id"]),
        detail=detail,
    )
    close_grants_if_needed(
        ctx, str(row["link_id"]), "WITHDRAWN", str(row["case_a_id"]), str(row["case_b_id"])
    )


def refresh_cited_lines(ctx: "Ctx", link_id: str, ranges: list[tuple[str, str, int, int]]) -> None:
    ctx.conn.execute("DELETE FROM link_cited_lines WHERE link_id = %s", (uuid.UUID(link_id),))
    for doc, _case, line_from, line_to in ranges:
        ctx.conn.execute(
            "INSERT INTO link_cited_lines (link_id, document_id, line_from, line_to) "
            "VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
            (uuid.UUID(link_id), uuid.UUID(doc), line_from, line_to),
        )


def close_grants_if_needed(ctx: "Ctx", link_id: str, state: str, case_a: str, case_b: str) -> None:
    """Close live grants when the link is REJECTED, UNDONE or WITHDRAWN (LINK_CLOSED), or its
    evidence now cites a line outside the ranges fixed at approval (EVIDENCE_CHANGED)."""
    grants = many(
        ctx.conn,
        "SELECT id FROM access_grants WHERE link_id = %s AND state = 'ACTIVE'",
        (uuid.UUID(link_id),),
    )
    for grant in grants:
        cause: str | None = None
        if state in ("REJECTED", "UNDONE", "WITHDRAWN"):
            cause = "LINK_CLOSED"
        else:
            outside = one(
                ctx.conn,
                "SELECT 1 AS x FROM link_cited_lines c "
                "JOIN documents d ON d.id = c.document_id "
                "JOIN links l ON l.link_id = c.link_id "
                "JOIN access_grants g ON g.id = %s "
                "WHERE c.link_id = %s AND d.case_id = g.far_case_id "
                "AND NOT EXISTS (SELECT 1 FROM grant_line_ranges r WHERE r.grant_id = g.id "
                "AND r.document_id = c.document_id AND r.line_from <= c.line_from "
                "AND r.line_to >= c.line_to) "
                "AND (SELECT role_at_grant FROM access_grants WHERE id = g.id) <> 'JUNIOR' LIMIT 1",
                (grant["id"], uuid.UUID(link_id)),
            )
            if outside is not None:
                cause = "EVIDENCE_CHANGED"
        if cause:
            close_grant(ctx, grant["id"], cause, link_id, case_a, case_b, "ACCESS_GRANT_CLOSED")


def close_grant(
    ctx: "Ctx",
    grant_id: uuid.UUID,
    cause: str,
    link_id: str,
    case_a: str,
    case_b: str,
    event: str,
) -> None:
    ctx.conn.execute(
        "UPDATE access_grants SET state = %s, closed_at = %s, close_cause = %s "
        "WHERE id = %s AND state = 'ACTIVE'",
        ("REVOKED", ctx.now(), cause, grant_id),
    )
    ctx.audit(
        event,
        actor=audit.SYSTEM if event == "ACCESS_GRANT_CLOSED" else None,
        refs=[case_a, case_b],
        target_type="GRANT",
        target_id=str(grant_id),
        detail={"cause": cause},
    )


# ----------------------------------------------------------------------------------------------
# decisions


@dataclass(frozen=True)
class DecisionOutcome:
    ok: bool
    note: str = ""


DELIVERY_LOCK_CLASS = 7_204_004  # pg_advisory_lock class; the object is the link id's hash


def send_decision(state: "AppState", conn: Conn, decision_id: str) -> DecisionOutcome:
    """Deliver the decision's link, oldest decision first, and report whether this decision is
    acknowledged afterwards. A decision never overtakes an earlier undelivered one on its link."""
    row = one(
        conn, "SELECT * FROM decision_outbox WHERE decision_id = %s", (uuid.UUID(decision_id),)
    )
    if row is None or row["acked_at"] is not None:
        return DecisionOutcome(True)
    deliver_link(state, conn, str(row["link_id"]))
    again = one(
        conn,
        "SELECT acked_at FROM decision_outbox WHERE decision_id = %s",
        (uuid.UUID(decision_id),),
    )
    if again is None or again["acked_at"] is not None:
        return DecisionOutcome(True)
    return DecisionOutcome(False, "UNDELIVERED")


def deliver_link(state: "AppState", conn: Conn, link_id: str) -> bool:
    """Send a link's unacknowledged decisions in `link_history` order (the order they were
    committed under the link's row lock) and stop at the first that fails, so a later decision
    never reaches the engine before an earlier one. A session lock per link keeps two workers
    from delivering the same link at once. True when nothing is left to send for the link."""
    key = (DELIVERY_LOCK_CLASS, link_id)
    got = one(conn, "SELECT pg_try_advisory_lock(%s, hashtext(%s)) AS got", key)
    if got is None or not got["got"]:
        return False
    try:
        while True:
            row = one(
                conn,
                "SELECT o.* FROM decision_outbox o "
                "LEFT JOIN link_history h ON h.decision_id = o.decision_id "
                "WHERE o.link_id = %s AND o.acked_at IS NULL "
                "ORDER BY h.id NULLS LAST, o.created_at LIMIT 1",
                (uuid.UUID(link_id),),
            )
            if row is None:
                return True
            if not _deliver_row(state, conn, row).ok:
                return False
    finally:
        conn.execute("SELECT pg_advisory_unlock(%s, hashtext(%s))", key)


def _deliver_row(state: "AppState", conn: Conn, row: Row) -> DecisionOutcome:
    """Call the engine for one outbox row (idempotent on `decision_id`) and acknowledge it.
    Any of the four engine answer codes is divergence: alerted, left unacknowledged."""
    decision_id = str(row["decision_id"])
    engine = state.engine
    link_id = str(row["link_id"])
    try:
        with engine.lock_for(link_id):
            answer = engine.matcher().apply_decision(
                link_id,
                LinkState(row["expected_from"]),
                LinkState(row["to_state"]),
                str(row["actor_user_id"]),
                decision_id,
                row["reason_code"],
                row["reason_text"],
            )
    except Exception:
        logger.exception("engine call failed for decision %s", decision_id)
        state.alert(f"engine call failed for decision {decision_id}; it will be retried")
        return DecisionOutcome(False, "ENGINE_UNAVAILABLE")
    if isinstance(answer, DecisionError):
        state.alert(f"engine answered {answer.value} for decision {decision_id}")
        return DecisionOutcome(False, answer.value)
    try:
        conn.execute(
            "UPDATE decision_outbox SET acked_at = %s WHERE decision_id = %s",
            (state.now(), uuid.UUID(decision_id)),
        )
        conn.commit()
    except (pg_errors.LockNotAvailable, pg_errors.DeadlockDetected):
        # The decision is saved and the engine has applied it. A lock held by the retry worker on
        # this row must not turn that into a "nothing applied" answer: leave the acknowledgement
        # to the replay (the engine call is idempotent on `decision_id`).
        conn.rollback()
        logger.warning("outbox acknowledgement for decision %s left to the replay", decision_id)
    return DecisionOutcome(True)


def replay_outbox(state: "AppState", conn: Conn) -> int:
    """One retry of every link with an unacknowledged decision. Returns how many links cleared."""
    cleared = 0
    for pending in many(
        conn,
        "SELECT link_id FROM decision_outbox WHERE acked_at IS NULL "
        "GROUP BY link_id ORDER BY min(created_at)",
    ):
        if deliver_link(state, conn, str(pending["link_id"])):
            cleared += 1
    return cleared


def interrupt_stale_runs(ctx: "Ctx") -> int:
    """A run still RUNNING when the process starts belongs to a process that died: fail it, or
    run_in_progress would refuse every new run for good."""
    stale = many(ctx.conn, "SELECT id, thresholds_version FROM match_runs WHERE status = 'RUNNING'")
    dead = [run for run in stale if not run_is_owned_elsewhere(ctx.conn, str(run["id"]))]
    ctx.state.live_runs_skipped = len(stale) - len(dead)
    stale = dead
    for run in stale:
        ctx.conn.execute(
            "UPDATE match_runs SET status = 'FAILED', error_code = 'INTERRUPTED', "
            "finished_at = %s WHERE id = %s",
            (ctx.now(), run["id"]),
        )
        ctx.audit(
            "MATCHING_RUN_COMPLETED",
            actor=audit.SYSTEM,
            target_type="RUN",
            target_id=str(run["id"]),
            outcome="FAILED",
            detail={
                "thresholds_version": run["thresholds_version"],
                "auto_count": 0,
                "suggested_count": 0,
            },
        )
    return len(stale)


# ----------------------------------------------------------------------------------------------
# reconcile


def reconcile(ctx: "Ctx") -> dict[str, int]:
    """Startup sweep (architecture section 2, Reconciliation). Returns counts for the log."""
    engine = ctx.state.engine
    conn = ctx.conn
    counts = {
        "reverted": 0,
        "withdrawn": 0,
        "replayed": 0,
        "imported": 0,
        "recovered": 0,
        "interrupted": 0,
        "unresolved_citations": 0,
    }
    if not ctx.state.stale_runs_handled:
        # Only the first sweep after process start: a RUNNING run seen later is a live one.
        counts["interrupted"] = interrupt_stale_runs(ctx)
        ctx.commit()
        # A RUNNING run whose owner lock is held was skipped as alive. Its owner may die later in
        # this same process, so the next sweep looks again; once nothing is skipped, the first-
        # sweep rule holds (a RUNNING run seen after that has an owner, or is not ours to fail).
        ctx.state.stale_runs_handled = ctx.state.live_runs_skipped == 0
    known_decisions = {
        str(r["decision_id"]) for r in many(conn, "SELECT decision_id FROM decision_outbox")
    }
    seen_ids: set[str] = set()
    live_run = run_in_progress(conn)  # a live run is writing edges: recovery must not touch them
    for edge in engine.links.edges():
        seen_ids.add(edge.link_id)
        row = one(conn, "SELECT * FROM links WHERE link_id = %s", (uuid.UUID(edge.link_id),))
        forged = [
            h
            for h in edge.history
            if h.decision_id is not None and h.decision_id not in known_decisions
        ]
        if row is None or row["state"] == "WITHDRAWN":
            if forged:
                engine.links.remove(edge.link_id)
                ctx.state.alert(f"edge {edge.link_id} carries a forged decision and no row")
                counts["reverted"] += 1
            else:
                imported, unresolved = import_edge(ctx, edge)
                counts["imported"] += imported
                counts["unresolved_citations"] += unresolved
            continue
        if forged:
            revert_edge(ctx, row)
            ctx.audit(
                "ENGINE_DIVERGENCE_REVERTED",
                actor=audit.SYSTEM,
                refs=[str(row["case_a_id"]), str(row["case_b_id"])],
                target_type="LINK",
                target_id=edge.link_id,
                detail={"link_ids": [edge.link_id], "cause": "UNKNOWN_DECISION"},
            )
            ctx.state.alert(f"edge {edge.link_id} carried a decision that is not in the outbox")
            counts["reverted"] += 1
        elif not live_run:
            recovered, unresolved = recover_edge(ctx, edge, row)
            counts["recovered"] += recovered
            counts["unresolved_citations"] += unresolved
    live = many(conn, "SELECT * FROM links WHERE state <> 'WITHDRAWN'")
    if live and not seen_ids:
        # An empty store beside live links means the store was lost, not that every link is
        # gone. Keep every state, say so, and stay not ready until the store answers again.
        ctx.state.store_lost = True
        ctx.state.alert(
            f"engine store is empty but {len(live)} links are live; no link was withdrawn"
        )
        ctx.commit()
        return counts
    ctx.state.store_lost = False
    if one(conn, "SELECT 1 AS x FROM match_runs WHERE status = 'RUNNING' LIMIT 1") is not None:
        # A live run is writing edges: a withdrawal now could hit links it has not made yet.
        ctx.state.withdrawals_deferred = True
        ctx.state.alert("a match run is in progress; the startup sweep waits before withdrawing")
        ctx.commit()
        return counts
    ctx.state.withdrawals_deferred = False
    for row in live:
        if str(row["link_id"]) not in seen_ids:
            mark_withdrawn(ctx, row, None, ctx.now())
            counts["withdrawn"] += 1
    ctx.commit()
    counts["replayed"] = replay_outbox(ctx.state, conn)
    return counts


def recover_edge(ctx: "Ctx", edge: Any, row: Row) -> tuple[int, int]:
    """Engine changes to a link Postgres already has that never reached Postgres (the process
    died, or persisting failed, after the run wrote the edge). Missing engine steps and a stale
    score or run id are written through the normal persist path, with history, audit, cited
    lines and grant closure. A step that does not follow the stored state is a human decision the
    engine has not seen: Postgres wins and the edge is put back, then the score and run id are
    brought up to date in a second pass. Returns (recovered, unresolved)."""
    acted = 0
    for _ in range(2):
        missing, stale = _unpersisted(ctx, edge, row)
        if not missing and not stale:
            break
        _ensure_run_row(ctx.conn, edge)
        result = RunResult(run=None, transitions=missing, updated_link_ids=(edge.link_id,))  # type: ignore[arg-type]
        unresolved = persist_result(ctx, result, edge.match_run_id)
        if unresolved:
            add_unresolved_count(ctx, uuid.UUID(edge.match_run_id), unresolved)
            return acted, unresolved
        acted = 1
        fresh = one(ctx.conn, "SELECT * FROM links WHERE link_id = %s", (row["link_id"],))
        current = ctx.state.engine.links.get(edge.link_id)
        if fresh is None or current is None:
            break
        row, edge = fresh, current
    return acted, 0


def _unpersisted(ctx: "Ctx", edge: Any, row: Row) -> tuple[tuple[TransitionRecord, ...], bool]:
    """The engine steps Postgres lacks, and whether its score, thresholds or run id lag."""
    stored = {
        (h["from_state"], h["to_state"], engine_iso(h["at"]))
        for h in many(
            ctx.conn,
            "SELECT from_state, to_state, at FROM link_history "
            "WHERE link_id = %s AND actor_kind = 'ENGINE'",
            (row["link_id"],),
        )
    }
    steps = [
        h
        for h in edge.history
        if h.actor == "engine"
        and (
            h.from_state.value if h.from_state else None,
            h.to_state.value if h.to_state else None,
            engine_iso(engine_time(h.at)),
        )
        not in stored
    ]
    # Postgres has no engine history for this link at all (a seed, an import, a link from before
    # history was kept): its creation step and old steps are not "lost", Postgres simply never
    # recorded them. Writing them back would look like a divergence and revert a good edge, so
    # only the score and run id are brought up to date. Otherwise the link row already exists,
    # so its creation step is never missing.
    steps = [h for h in steps if h.from_state is not None] if stored else []
    missing = tuple(
        TransitionRecord(
            edge.link_id,
            h.from_state,
            h.to_state,
            "engine",
            _run_of_step(ctx, edge, h),
            None,
            h.reason_code,
            h.at,
        )  # fmt: skip
        for h in steps
    )
    stale = edge.state.value == row["state"] and (
        str(row["match_run_id"]) != edge.match_run_id
        or _dec(row["score"]) != _dec(edge.score)
        or row["thresholds_version"] != edge.thresholds_version
    )
    return missing, stale


def _run_of_step(ctx: "Ctx", edge: Any, step: Any) -> str | None:
    """The run that made one engine step, for the history and audit rows of a recovered link.
    The engine keeps no run id per step, so: the step made at the edge's last update belongs to
    the edge's run; any other step belongs to the one finished run whose time span holds it; if
    that is not exactly one run, none (a null is honest, a wrong run id would stay in an
    append-only log)."""
    if step.at == edge.updated_at:
        return str(edge.match_run_id)
    at = engine_time(step.at)
    runs = many(
        ctx.conn,
        "SELECT id FROM match_runs WHERE error_code IS DISTINCT FROM 'RECONCILED' "
        "AND started_at <= %s AND finished_at >= %s",
        (at, at),
    )
    return str(runs[0]["id"]) if len(runs) == 1 else None


def _ensure_run_row(conn: Conn, edge: Any) -> None:
    run_id = uuid.UUID(edge.match_run_id)
    if one(conn, "SELECT 1 AS x FROM match_runs WHERE id = %s", (run_id,)) is None:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, finished_at, ruleset_version, "
            "thresholds_version, status, error_code) VALUES (%s, %s, %s, %s, %s, 'FAILED', "
            "'RECONCILED')",
            (
                run_id,
                engine_time(edge.created_at),
                engine_time(edge.updated_at),
                edge.ruleset_version,
                edge.thresholds_version,
            ),
        )


def import_edge(ctx: "Ctx", edge: Any) -> tuple[int, int]:
    """An edge written by a run whose records never reached Postgres: stub the run row if it is
    missing and write the link, history and audit row from the engine's edge. Returns (imported,
    unresolved): an edge whose citations do not resolve is skipped and counted in its run row."""
    conn = ctx.conn
    _ensure_run_row(conn, edge)
    maps = LinkMaps.load(conn, set(edge.pair), {edge.case_a, edge.case_b})
    if edge.entity_a_id not in maps.entities or edge.entity_b_id not in maps.entities:
        ctx.state.alert(f"edge {edge.link_id} names an entity the API does not know")
        return 0, 0
    created = TransitionRecord(
        edge.link_id, None, edge.state, "engine", edge.match_run_id, None, None, edge.created_at
    )
    result = RunResult(run=None, transitions=(created,))  # type: ignore[arg-type]
    unresolved = persist_result(ctx, result, edge.match_run_id)
    if unresolved:
        add_unresolved_count(ctx, uuid.UUID(edge.match_run_id), unresolved)
    return 1 - unresolved, unresolved


def add_unresolved_count(ctx: "Ctx", run_id: uuid.UUID, number: int) -> None:
    """Add skipped links to the run record's `unresolved_citations` count (D104)."""
    ctx.conn.execute(
        "UPDATE match_runs SET counts = COALESCE(counts, '{}'::jsonb) || jsonb_build_object("
        "'unresolved_citations', COALESCE((counts ->> 'unresolved_citations')::int, 0) + %s) "
        "WHERE id = %s",
        (number, run_id),
    )


def thresholds_error_to_fields(exc: ThresholdsError) -> list[dict[str, str]]:
    del exc
    return [{"field": "thresholds", "code": "invalid"}]


def counts_to_json(created: dict[str, int]) -> dict[str, Any]:
    return {
        "created_by_state": {
            "AUTO": created.get("AUTO", 0),
            "SUGGESTED": created.get("SUGGESTED", 0),
        }
    }
