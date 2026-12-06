"""R2-C-BACK-codex X11 (API side): an explanation that cites something Postgres does not hold
must not be saved, because it would narrow the source-line grant."""

import uuid

import pytest

from tests.api.conftest import World
from tests.api.helpers import ctx_for
from tracex_api.db import many, one
from tracex_api.engine_bridge import (
    LinkMaps,
    UnresolvedCitation,
    cited_ranges,
    persist_result,
    reconcile,
)
from tracex_engine.matching import RunRecord, RunResult, RunStatus


def _source(case: str, document: str, line: int) -> dict[str, object]:
    return {"case_id": case, "document_id": document, "line": line}


def _maps(world: World) -> LinkMaps:
    with world.api.owner() as conn:
        engine_cases = {
            r["engine_case_id"] for r in many(conn, "SELECT engine_case_id FROM cases")
        } - {None}
        return LinkMaps.load(conn, set(), {str(c) for c in engine_cases})


def test_x11_a_citation_that_resolves_gives_ranges(world: World) -> None:
    maps = _maps(world)
    (case, file_name), doc = next(iter(maps.documents.items()))
    with world.api.owner() as conn:
        ranges = cited_ranges({"records": [{"source": _source(case, file_name, 3)}]}, maps, conn)
    assert ranges and ranges[0][0] == doc and ranges[0][2:] == (3, 3)


@pytest.mark.parametrize("what", ["case", "file", "line"])
def test_x11_a_citation_that_does_not_resolve_is_refused(world: World, what: str) -> None:
    maps = _maps(world)
    (case, file_name), _ = next(iter(maps.documents.items()))
    bad = {
        "case": _source(str(uuid.uuid4()), file_name, 3),
        "file": _source(case, "no-such-file.txt", 3),
        "line": _source(case, file_name, 9999),
    }[what]
    with world.api.owner() as conn, pytest.raises(UnresolvedCitation):
        cited_ranges({"records": [{"source": bad}]}, maps, conn)


# ---- D104: one unresolved link is skipped and counted; the run and the sweep go on ----------

AT = "2026-11-21T10:00:00.000Z"


def _break_citations_of(world: World, link: str) -> None:
    """Delete the stored lines of the one document that only `link` cites."""
    with world.api.owner() as conn:
        doc = one(
            conn,
            "SELECT document_id FROM link_cited_lines WHERE link_id = %s AND document_id NOT IN "
            "(SELECT document_id FROM link_cited_lines WHERE link_id <> %s)",
            (link, link),
        )
        assert doc is not None
        conn.execute("DELETE FROM document_lines WHERE document_id = %s", (doc["document_id"],))
        conn.commit()


def _score(world: World, link: str) -> object:
    with world.api.owner() as conn:
        row = one(conn, "SELECT score FROM links WHERE link_id = %s", (link,))
    assert row is not None
    return row["score"]


def test_d104_a_run_skips_the_unresolved_link_and_saves_the_others(world: World) -> None:
    api = world.api
    bad, good = world.links["L-3"], world.links["L-2"]
    _break_citations_of(world, bad)
    before = {bad: _score(world, bad), good: _score(world, good)}
    for link in (bad, good):
        edge = api.engine.links.get(link)
        assert edge is not None
        api.engine.links.put(edge.with_changes(score=edge.score - 1))
    run_id = str(uuid.uuid4())
    with api.owner() as conn:
        conn.execute(
            "INSERT INTO match_runs (id, started_at, ruleset_version, thresholds_version, status) "
            "VALUES (%s, now(), 'engine-matching/1.1', 1, 'SUCCEEDED')",
            (uuid.UUID(run_id),),
        )
        conn.commit()
    record = RunRecord(
        run_id, AT, None, "u", (), "engine-matching/1.1", 1, {}, {}, 0, RunStatus.SUCCEEDED
    )
    with api.api_role() as conn:
        ctx = ctx_for(api, conn)
        skipped = persist_result(ctx, RunResult(record, (), (bad, good)), run_id)
        ctx.commit()
    assert skipped == 1
    assert _score(world, bad) == before[bad]  # nothing was written for the bad link
    assert _score(world, good) != before[good]  # the other link in the same run was saved
    assert api.client.get("/ready").status_code in (200, 503)  # no exception reached the caller


def test_d104_reconcile_skips_the_unresolved_edge_and_finishes(world: World) -> None:
    api = world.api
    source = api.engine.links.get(world.links["L-3"])
    assert source is not None
    _break_citations_of(world, world.links["L-3"])
    ghost = str(uuid.uuid4())
    api.engine.links.remove(source.link_id)
    api.engine.links.put(source.with_changes(link_id=ghost))
    with api.owner() as conn:
        ctx = ctx_for(api, conn)
        counts = reconcile(ctx)  # must not raise
        assert counts["imported"] == 0 and counts["unresolved_citations"] == 1
        assert one(conn, "SELECT 1 AS x FROM links WHERE link_id = %s", (ghost,)) is None
        run = one(conn, "SELECT counts FROM match_runs WHERE id = %s", (source.match_run_id,))
    assert run is not None and run["counts"]["unresolved_citations"] == 1
    with api.owner() as conn:  # a second sweep is as quiet: no retry loop on a bad file
        again = reconcile(ctx_for(api, conn))
    assert again["unresolved_citations"] == 1
