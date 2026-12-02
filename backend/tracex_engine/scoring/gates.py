"""Gates G1-G7: the High rule, the only path to a link without human review (spec section 5).

Identifier pairs are judged on G1, G3, G4, G5, G6 (ruleset 1.2: one identical value alone is
one kind of check, so G3 needs a second signal such as ID_SAME_OWNER); person pairs on G1-G6;
org pairs on G1, G4, G5, G6 and G7 (org pairs are never AUTO in this ruleset). A pair is AUTO
only when no gate fails. The cluster checks C3 and C4 (G6) need the store, so the matcher
computes them and passes the verdict in.
"""

from dataclasses import dataclass

from tracex_engine.graph import EntityType
from tracex_engine.scoring.composite import Breakdown
from tracex_engine.scoring.ruleset import (
    G3_IDENTIFIER,
    G6_BRIDGE,
    G6_CONFLICT,
    G6_SAME_CASE,
    GATE_TEMPLATE_KEYS,
    IDENTIFIER_TYPES,
    MIN_CONFIDENCE,
    TIER_MIN_CONTRIBUTION,
    Severity,
    Thresholds,
)


@dataclass(frozen=True)
class FailedGate:
    """One failed gate. For G5, `records` holds the indices (0 = entity_a, 1 = entity_b) of the
    records below the legibility threshold, so the explanation can name them."""

    gate: str
    template_key: str
    records: tuple[int, ...] = ()


@dataclass(frozen=True)
class ClusterVerdict:
    """C3 and C4 on the cluster the edge would create (spec section 6)."""

    conflict: bool = False
    bridge: bool = False
    same_case: bool = False


def _failed(gate: str) -> FailedGate:
    return FailedGate(gate, GATE_TEMPLATE_KEYS[gate])


def evaluate_gates(
    breakdown: Breakdown,
    *,
    thresholds: Thresholds,
    confidences: tuple[float, float],
    cluster: ClusterVerdict,
) -> tuple[FailedGate, ...]:
    """The failed gates in gate order; empty means every gate passed (AUTO)."""
    entity_type = breakdown.entity_type
    person = entity_type is EntityType.PERSON
    identifier = entity_type in IDENTIFIER_TYPES
    failed: list[FailedGate] = []
    if breakdown.vetoed or breakdown.score < thresholds.high_min:
        failed.append(_failed("G1"))
    if person and not any(i.is_anchor for t in breakdown.support for i in t.items):
        failed.append(_failed("G2"))
    if person or identifier:
        counting = [t for t in breakdown.support if t.subtotal >= TIER_MIN_CONTRIBUTION]
        if len(counting) < 2:
            failed.append(FailedGate("G3", G3_IDENTIFIER) if identifier else _failed("G3"))
    if any(i.severity in (Severity.HARD, Severity.VETO) for i in breakdown.against):
        failed.append(_failed("G4"))
    unclear = tuple(i for i, c in enumerate(confidences) if c < MIN_CONFIDENCE)
    if unclear:
        failed.append(FailedGate("G5", GATE_TEMPLATE_KEYS["G5"], unclear))
    for flag, key in (
        (cluster.conflict, G6_CONFLICT),
        (cluster.bridge, G6_BRIDGE),
        (cluster.same_case, G6_SAME_CASE),
    ):
        if flag:
            failed.append(FailedGate("G6", key))
    if entity_type is EntityType.ORG:
        failed.append(_failed("G7"))
    assert person or identifier or entity_type is EntityType.ORG  # noqa: S101
    return tuple(failed)
