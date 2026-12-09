"""Tier 1 evidence and the exact opposing checks (spec sections 3 and 4).

    ID_EXACT             identifier pair, identical normalized value
    ACCT_BANK_CONFLICT   same account digits, both IFSCs known and different (veto)
    SHARED_PHONE/_ACCOUNT/_VEHICLE
                         person or org pair: each side tied to an identifier, the two
                         identifiers joined in the linked identifier graph (section 4 rule 2:
                         AUTO, CONFIRMED, or SUGGESTED with ID_EXACT failing only G1 and G3)
    PER_DOB_CONFLICT / PER_DOB_MISMATCH / PER_GENDER_CONFLICT
                         exact comparisons of stated facts; they only ever lower a score

Tier 2 and Tier 3 items come from `EvidenceProvider`s (providers.py).
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from tracex_engine.graph import Entity, EntityType
from tracex_engine.matching.corpus import Corpus, Tie
from tracex_engine.matching.flags import ValueKey, frequent_keys, identifier_flags
from tracex_engine.normalize.facts import HARD_CONFLICT_AGE_YEARS, closest_ages, parse_age
from tracex_engine.scoring import EvidenceItem, Modifier, Source
from tracex_engine.scoring.ruleset import ATTRIBUTION_FACTOR, MIN_CONFIDENCE, TRAP_FACTOR

SHARED_KIND = {
    EntityType.PHONE: "SHARED_PHONE",
    EntityType.ACCOUNT: "SHARED_ACCOUNT",
    EntityType.VEHICLE: "SHARED_VEHICLE",
}
ONE = Decimal("1.0")

# Are these two entities joined in the run's linked graph (AUTO or CONFIRMED, plus identifier
# edges that would have been AUTO under ruleset 1.1; see run.py)?
ActiveLink = Callable[[str, str], bool]


def _no_link(a: str, b: str) -> bool:
    return False


@dataclass(frozen=True)
class Context:
    """What evidence builders and providers read: the corpus, the identifier flags (MULTI_USER
    already knowing the run's CONFIRMED person pairs), the live links (AUTO or CONFIRMED, as
    settled so far in C5 order) and the CONFIRMED links."""

    corpus: Corpus
    flags: dict[ValueKey, frozenset[str]]
    active_link: ActiveLink
    confirmed_link: ActiveLink = _no_link
    # Corpus-frequent phonetic name keys, computed once per run (flags.frequent_keys).
    frequent: frozenset[str] = frozenset()

    @classmethod
    def for_corpus(
        cls,
        corpus: Corpus,
        active_link: ActiveLink = _no_link,
        confirmed_link: ActiveLink = _no_link,
    ) -> "Context":
        """A context with no stored links unless given (tests, one-off comparisons)."""
        frequent = frequent_keys(corpus)
        return cls(
            corpus,
            identifier_flags(corpus, frequent=frequent),
            active_link,
            confirmed_link,
            frequent,
        )


def identifier_items(ctx: Context, a: Entity, b: Entity) -> list[EvidenceItem]:
    items: list[EvidenceItem] = []
    sources = tuple(sorted({*ctx.corpus.sources(a.entity_id), *ctx.corpus.sources(b.entity_id)}))
    if a.normalized == b.normalized:
        items.append(
            EvidenceItem(
                "ID_EXACT",
                ONE,
                {"id_label": a.type.value, "value": a.normalized},
                sources,
            )
        )
    if a.type is EntityType.ACCOUNT and a.ifsc and b.ifsc and a.ifsc != b.ifsc:
        items.append(bank_conflict(ctx.corpus, a, b))
    return items


def bank_conflict(corpus: Corpus, a: Entity, b: Entity) -> EvidenceItem:
    sources = tuple(sorted({*corpus.sources(a.entity_id), *corpus.sources(b.entity_id)}))
    return EvidenceItem(
        "ACCT_BANK_CONFLICT", ONE, {"bank_a": a.ifsc or "", "bank_b": b.ifsc or ""}, sources
    )


def _same_value(x: Entity, y: Entity) -> bool:
    """One identifier value (`SHARED_*` claims both records share one literal value; a
    transposed pair is PER_NEAR_PHONE, never a shared value)."""
    return x.type is y.type and x.normalized == y.normalized


def tier1_used_values(ctx: Context, a: Entity, b: Entity) -> set[ValueKey]:
    """Identifier values used by a Tier 1 SHARED_* item of this pair: both ends of every tie
    pair whose identifiers have a live link (Tier 3 leaves them out, spec 3.2)."""
    corpus = ctx.corpus
    used: set[ValueKey] = set()
    for ta in corpus.ties_of_party.get(a.entity_id, []):
        ia = corpus.entities[ta.identifier_id]
        for tb in corpus.ties_of_party.get(b.entity_id, []):
            ib = corpus.entities[tb.identifier_id]
            if _same_value(ia, ib) and ctx.active_link(ia.entity_id, ib.entity_id):
                used |= {(ia.type, ia.normalized), (ib.type, ib.normalized)}
    return used


def shared_identifier_items(ctx: Context, a: Entity, b: Entity) -> list[EvidenceItem]:
    """One SHARED_* item per identifier value both parties are tied to through a live link.

    The two ties of an item come from one linked identifier pair of that value, so a statement
    about the account at one bank is never joined to a statement about the account at another."""
    corpus = ctx.corpus
    ties_a = corpus.ties_of_party.get(a.entity_id, [])
    ties_b = corpus.ties_of_party.get(b.entity_id, [])
    best: dict[ValueKey, tuple[tuple[Decimal, float, Source, Source], Tie, Tie]] = {}
    for ta in ties_a:
        ia = corpus.entities[ta.identifier_id]
        for tb in ties_b:
            ib = corpus.entities[tb.identifier_id]
            if not _same_value(ia, ib) or not ctx.active_link(ia.entity_id, ib.entity_id):
                continue
            rank = (
                -min(ATTRIBUTION_FACTOR[ta.code], ATTRIBUTION_FACTOR[tb.code]),
                -min(ta.confidence, tb.confidence),
                *sorted((ta.source, tb.source)),
            )
            key = (ia.type, ia.normalized)
            if key not in best or rank < best[key][0]:
                best[key] = (rank, ta, tb)  # type: ignore[assignment]
    items = []
    for key in sorted(best):
        _, best_a, best_b = best[key]
        codes = sorted(ctx.flags.get(key, frozenset()))
        trap = TRAP_FACTOR if codes else ONE
        factor = min(ATTRIBUTION_FACTOR[best_a.code], ATTRIBUTION_FACTOR[best_b.code])
        anchor = (
            best_a.code == best_b.code == "OWNS"
            and not codes
            and min(best_a.confidence, best_b.confidence) >= MIN_CONFIDENCE
        )
        items.append(
            EvidenceItem(
                SHARED_KIND[key[0]],
                factor * trap,
                {
                    "value": key[1],
                    "how_a": best_a.code,
                    "case_a": a.case_id,
                    "how_b": best_b.code,
                    "case_b": b.case_id,
                },
                tuple(sorted({best_a.source, best_b.source})),
                is_anchor=anchor,
                modifiers=tuple(Modifier(c) for c in codes),
            )
        )
    return items


def _dob(corpus: Corpus, entity_id: str) -> date | None:
    for value in sorted(corpus.attribute(entity_id, "dob")):
        try:
            return date.fromisoformat(value)
        except ValueError:
            continue
    return None


def person_conflicts(corpus: Corpus, a: Entity, b: Entity) -> list[EvidenceItem]:
    """Opposing items from facts both records state (DOB, gender)."""
    items: list[EvidenceItem] = []
    dob_a, dob_b = _dob(corpus, a.entity_id), _dob(corpus, b.entity_id)
    if dob_a and dob_b and dob_a != dob_b:
        kind = "PER_DOB_CONFLICT" if abs((dob_a - dob_b).days) > 365 else "PER_DOB_MISMATCH"
        sources = corpus.attribute_sources(a.entity_id, "dob") + corpus.attribute_sources(
            b.entity_id, "dob"
        )
        items.append(
            EvidenceItem(
                kind, ONE, {"dob_a": dob_a.isoformat(), "dob_b": dob_b.isoformat()}, sources
            )
        )
    genders_a = corpus.attribute(a.entity_id, "gender")
    genders_b = corpus.attribute(b.entity_id, "gender")
    if genders_a and genders_b and not genders_a & genders_b:
        sources = corpus.attribute_sources(a.entity_id, "gender") + corpus.attribute_sources(
            b.entity_id, "gender"
        )
        items.append(EvidenceItem("PER_GENDER_CONFLICT", ONE, {}, sources))
    return items


def hard_conflict(corpus: Corpus, a: Entity, b: Entity) -> bool:
    """C3: does any opposing item between these two entities block AUTO?

    Persons: a DOB or gender conflict, or stated ages more than 10 years apart (the hard
    PER_AGE_CONFLICT of Tier 2, compared as written like the Tier 2 item)."""
    if a.type is EntityType.PERSON:
        return _hard_age_gap(corpus, a, b) or any(
            i.kind in ("PER_DOB_CONFLICT", "PER_GENDER_CONFLICT")
            for i in person_conflicts(corpus, a, b)
        )
    return bool(a.type is EntityType.ACCOUNT and a.ifsc and b.ifsc and a.ifsc != b.ifsc)


def _hard_age_gap(corpus: Corpus, a: Entity, b: Entity) -> bool:
    ages = [
        {n for v in corpus.attribute(e.entity_id, "age") if (n := parse_age(v)) is not None}
        for e in (a, b)
    ]
    closest = closest_ages(ages[0], ages[1])
    return closest is not None and abs(closest[0] - closest[1]) > HARD_CONFLICT_AGE_YEARS
