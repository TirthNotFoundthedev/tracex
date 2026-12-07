"""Ruleset 1.2 on the small kit (TIR-101).

Person and org links must not change: `party_links_ruleset_1_1.json` holds every person and org
edge (state, score, band, failed gates, evidence kinds and contributions) that the ruleset 1.1
engine (main at 6c10606) stored on the same kit after b01 and after b02. The 1.2 engine must
store exactly the same set, except the 7 noise-group pairs that D106 (TIR-134) lowered
or dropped. Only identifier links move: one identical value alone becomes
SUGGESTED at 65.
"""

import json
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from tests.engine.e2e.conftest import KitRun
from tracex_engine.matching import SameAsEdge

BASELINE = json.loads((Path(__file__).with_name("party_links_ruleset_1_1.json")).read_text("utf-8"))
IDENTIFIER = ("PHONE", "ACCOUNT", "VEHICLE")


def shape(edge: SameAsEdge) -> dict[str, Any]:
    support = [[i["kind"], i["contribution"]] for t in edge.evidence["support"] for i in t["items"]]
    against = [[i["kind"], i["contribution"]] for i in edge.evidence["against"]]
    return {
        "type": edge.entity_type.value,
        "cases": [edge.case_a, edge.case_b],
        "state": edge.state.value,
        "score": str(edge.score),
        "band": edge.band.value,
        "gates": [g.gate for g in edge.gates_failed],
        "items": sorted(support) + sorted(against),
    }


def party_links(run: KitRun) -> dict[str, dict[str, Any]]:
    return {
        "|".join(e.pair): shape(e)
        for e in run.matcher.links.edges()
        if e.entity_type.value in ("PERSON", "ORG")
    }


@pytest.mark.parametrize("batch", ["b01", "b02"])
def test_person_and_org_links_are_exactly_those_of_ruleset_1_1(
    batch: str, request: pytest.FixtureRequest
) -> None:
    run: KitRun = request.getfixturevalue(f"run_{batch}")

    assert party_links(run) == BASELINE[batch]


def test_one_identical_identifier_alone_is_never_auto(run_b02: KitRun) -> None:
    edges = [e for e in run_b02.matcher.links.edges() if e.entity_type.value in IDENTIFIER]
    for edge in edges:
        kinds = {i["kind"] for t in edge.evidence["support"] for i in t["items"]}
        if edge.state.value == "AUTO":
            assert kinds == {"ID_EXACT", "ID_SAME_OWNER"}, edge.pair
            assert edge.score >= 80
        if kinds == {"ID_EXACT"}:
            assert edge.score == 65 and edge.state.value == "SUGGESTED", edge.pair
    # Measured for TIR-101: 117 AUTO / 7 SUGGESTED under ruleset 1.1.
    # D106 (TIR-134): the account C-150:00008 / C-162:00013 lost its owner agreement (AUTO 84 to
    # SUGGESTED 71) because its person link was a common-name noise pair: AUTO 21 to 20.
    assert Counter(e.state.value for e in edges) == {"AUTO": 20, "SUGGESTED": 104}
