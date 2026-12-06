"""R2-C-BACK-codex X11 (API side): an explanation that cites something Postgres does not hold
must not be saved, because it would narrow the source-line grant."""

import uuid

import pytest

from tests.api.conftest import World
from tracex_api.db import many
from tracex_api.engine_bridge import LinkMaps, UnresolvedCitation, cited_ranges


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
