"""Continuity of two snapshots of one store (D7 X7, X10).

`score` reads one engine result. A result is internally correct even when an entity id moved
between batches (id 2 was Kalu in b01 and Irfan in b02), because entities map to ground truth
by mention, never by id. Stage-local accuracy stays in `score`; this module compares an earlier
result with a later one taken from the same store and reports what changed under an id.

Rules: an entity id keeps its type, its normalized form and every mention it had; an edge keeps
its two endpoint ids (loading more data never removes or moves an edge).
"""

from __future__ import annotations

from typing import Any

from datakit.scoreinput import ScoreInputError, parse_result, ref_of

__all__ = ["check_continuity"]


def check_continuity(first: dict[str, Any], second: dict[str, Any]) -> list[dict[str, Any]]:
    """Violations between an earlier and a later result of one store; empty means continuous."""
    before, after = parse_result(first), parse_result(second)
    if after.batches_loaded < before.batches_loaded:
        raise ScoreInputError("the second result must not have fewer batches loaded than the first")
    found: list[dict[str, Any]] = []
    for entity_id, old in before.entities.items():
        new = after.entities.get(entity_id)
        if new is None:
            found.append({"kind": "entity_lost", "entity": entity_id})
            continue
        if (old["type"], old["normalized"]) != (new["type"], new["normalized"]):
            found.append(
                {
                    "kind": "entity_reassigned",
                    "entity": entity_id,
                    "before": [old["type"], old["normalized"]],
                    "after": [new["type"], new["normalized"]],
                }
            )
            continue
        lost = sorted({ref_of(r) for r in old["mentions"]} - {ref_of(r) for r in new["mentions"]})
        if lost:
            found.append({"kind": "mentions_lost", "entity": entity_id, "mentions": lost})
    pairs = {frozenset({e.a, e.b}) for e in after.edges}
    for edge in before.edges:
        if frozenset({edge.a, edge.b}) not in pairs:
            found.append({"kind": "edge_lost", "a": edge.a, "b": edge.b})
    return found
