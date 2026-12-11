"""The checks that ran against one link, for the explanation payload (spec section 7, TIR-101).

`against` lists only what was found. `checks` also says what was looked at and found nothing,
and what could not be checked because one record does not state the fact, so the page never
shows a bare "nothing found".

    check            outcome                          entity types
    OWNER_NAMES      AGREE / DIFFER / CONFLICT /      PHONE, ACCOUNT, VEHICLE
                     NO_DATA                          (identical values only)
    BANK             FOUND / NONE / NO_DATA           ACCOUNT
    NAMES            AGREE / PARTIAL / DIFFER /       PERSON
                     NO_DATA
    DOB              FOUND / NONE / NO_DATA           PERSON
    AGE              FOUND / NONE / NO_DATA           PERSON
    GENDER           FOUND / NONE / NO_DATA           PERSON
    RELATIVE_NAME    FOUND / NONE / NO_DATA           PERSON
    TRAP_IDENTIFIER  FOUND / NONE                     every type
    LEGIBLE          FOUND / NONE                     every type
    CLUSTER          FOUND / NONE                     every type

A check never changes the score: OWNER_NAMES and NAMES DIFFER are shown, not counted (name
difference alone is never opposing evidence, spec section 3.2, D115). Facts about one record sit
in `sides` (`record` 0 = entity_a, 1 = entity_b) so the API can drop a side the viewer may not
see (D43); every side source is a line of that record's own case. TRAP_IDENTIFIER never says
which other cases raised a flag.
"""

from decimal import Decimal
from typing import Any

from tracex_engine.graph import Entity, EntityType
from tracex_engine.matching.evidence import Context
from tracex_engine.matching.explanation import source_json
from tracex_engine.matching.names import is_placeholder
from tracex_engine.matching.owners import (
    PERSON_AGREE_MIN,
    names_agree_somewhere,
    owner_match,
    owner_ties,
    party_names,
)
from tracex_engine.normalize.facts import parse_age, parse_iso_date
from tracex_engine.normalize.names import HONORIFICS
from tracex_engine.normalize.similarity import name_similarity, name_tokens
from tracex_engine.scoring import Breakdown, FailedGate
from tracex_engine.scoring.ruleset import IDENTIFIER_TYPES

FOUND, NONE, AGREE, DIFFER, NO_DATA = "FOUND", "NONE", "AGREE", "DIFFER", "NO_DATA"
# Names agree, but other facts about the people (DOB, gender, age) clearly disagree.
CONFLICT = "CONFLICT"
UNKNOWN_RELATION = "relative"
# NAMES has three bands on the best `name_sim` over every name and alias of both people:
# AGREE at the owner-name threshold (PERSON_AGREE_MIN, 0.80) or more; DIFFER under 0.50 (nothing
# shared); PARTIAL between (a surname or common word shared, `ramesh yadav` / `suresh yadav`).
# A pair where either name is one word never reaches AGREE.
PARTIAL = "PARTIAL"
NAMES_DIFFER_BELOW = Decimal("0.50")

Side = dict[str, Any]


def _check(code: str, outcome: str, sides: list[Side] | None = None) -> dict[str, Any]:
    return {
        "check": code,
        "outcome": outcome,
        "template_key": f"match.check.{code.lower()}.{outcome.lower()}",
        "sides": sides or [],
    }


def _missing(present: tuple[bool, bool]) -> list[Side]:
    return [{"record": i, "values": [], "sources": []} for i, ok in enumerate(present) if not ok]


def _fact_check(code: str, found: bool, present: tuple[bool, bool]) -> dict[str, Any]:
    if found:
        return _check(code, FOUND)
    if all(present):
        return _check(code, NONE)
    return _check(code, NO_DATA, _missing(present))


def _kinds(breakdown: Breakdown) -> set[str]:
    return {i.kind for i in breakdown.items}


def _owner_side(ctx: Context, index: int, entity: Entity) -> Side:
    ties = owner_ties(ctx.corpus, entity)
    names = sorted({party_names(ctx.corpus, t.party_id)[0] for t in ties})
    sources = sorted({t.source for t in ties})
    return {"record": index, "values": names, "sources": [source_json(s) for s in sources]}


def owner_names_check(ctx: Context, a: Entity, b: Entity) -> dict[str, Any]:
    sides = [_owner_side(ctx, 0, a), _owner_side(ctx, 1, b)]
    present = (bool(sides[0]["values"]), bool(sides[1]["values"]))
    if not all(present):
        return _check("OWNER_NAMES", NO_DATA, _missing(present))
    if owner_match(ctx.corpus, a, b, ctx.frequent) is not None:
        outcome = AGREE
    elif names_agree_somewhere(ctx.corpus, a, b, ctx.frequent):
        outcome = CONFLICT
    else:
        outcome = DIFFER
    return _check("OWNER_NAMES", outcome, sides)


# Words that are a title, not part of a name, for the NAMES check only (the shared normaliser drops
# fewer; `mohd` and `md` are real first names and are not here). Includes the romanised Devanagari
# spellings (`डॉ` -> `do`, `डॉक्टर` -> `doktar`, `स्वर्गीय` -> `svargiy`).
NAME_TITLES = HONORIFICS | frozenset(
    {
        "dr",
        "do",
        "doktar",
        "mrs",
        "ms",
        "miss",
        "prof",
        "adv",
        "late",
        "sri",
        "shree",
        "svargiy",
        "swargiy",
        "nan",
    }
)


def _real_words(name: str) -> list[str]:
    """The words of a normalized name that are a name: no title, no single letter (`r kumar`)."""
    return [w for w in name_tokens(name) if w not in NAME_TITLES and len(w) > 1]


def _subset_needs_surname(x: list[str], y: list[str]) -> bool:
    """True when one name is a proper token subset of the other but lacks the other's last word
    (`anil kumar` inside `anil kumar singh`): a shared first name and middle name is not enough."""
    short, long = (x, y) if len(x) < len(y) else (y, x)
    return set(short) < set(long) and long[-1] not in short


def names_check(ctx: Context, a: Entity, b: Entity) -> dict[str, Any]:
    """Do the two people's names, with every alias, agree? Shown, not counted (D115).

    Only real name words count (no title, no initial). AGREE needs two or more on both sides of
    the compared pair, and a name inside a longer one must hold the longer one's last word."""
    words_a = {n: _real_words(n) for n in ctx.corpus.names(a.entity_id) if not is_placeholder(n)}
    words_b = {n: _real_words(n) for n in ctx.corpus.names(b.entity_id) if not is_placeholder(n)}
    known_a = [w for w in words_a.values() if w]
    known_b = [w for w in words_b.values() if w]
    present = (bool(known_a), bool(known_b))
    if not all(present):
        return _check("NAMES", NO_DATA, _missing(present))
    near = Decimal(0)
    full = Decimal(0)
    for x in known_a:
        for y in known_b:
            sim = name_similarity(" ".join(x), " ".join(y)).name_sim
            near = max(near, sim)
            # A one-word name inside a full name scores 1.00 (`kumar` / `anil kumar`), and a bare
            # surname is common: such a pair, even an identical one, can never be AGREE.
            if len(x) > 1 and len(y) > 1 and not _subset_needs_surname(x, y):
                full = max(full, sim)
    if full >= PERSON_AGREE_MIN:
        return _check("NAMES", AGREE)
    return _check("NAMES", PARTIAL if near >= NAMES_DIFFER_BELOW else DIFFER)


def _has(ctx: Context, entity: Entity, key: str) -> bool:
    return bool(ctx.corpus.attribute(entity.entity_id, key))


def _has_dob(ctx: Context, entity: Entity) -> bool:
    return any(parse_iso_date(v) for v in ctx.corpus.attribute(entity.entity_id, "dob"))


def _has_age(ctx: Context, entity: Entity) -> bool:
    ages = ctx.corpus.attribute(entity.entity_id, "age")
    return _has_dob(ctx, entity) or any(parse_age(v) is not None for v in ages)


def _has_relative(ctx: Context, entity: Entity) -> bool:
    for mention in ctx.corpus.mentions[entity.entity_id]:
        attributes = dict(mention.attributes)
        relation, name = attributes.get("relative_relation"), attributes.get("relative_name")
        known = isinstance(relation, str) and relation != UNKNOWN_RELATION
        if known and isinstance(name, str) and name:
            return True
    return False


def _pair(fn: Any, ctx: Context, a: Entity, b: Entity) -> tuple[bool, bool]:
    return (bool(fn(ctx, a)), bool(fn(ctx, b)))


def checks_json(
    ctx: Context, a: Entity, b: Entity, breakdown: Breakdown, failed: tuple[FailedGate, ...]
) -> list[dict[str, Any]]:
    """Every check of this entity type, in a fixed order."""
    kinds = _kinds(breakdown)
    out: list[dict[str, Any]] = []
    if a.type in IDENTIFIER_TYPES:
        if a.normalized == b.normalized:
            # Only an identical value can carry ID_SAME_OWNER, so only there can this check
            # be backed by a score item; a transposed pair has no second signal to show.
            out.append(owner_names_check(ctx, a, b))
        if a.type is EntityType.ACCOUNT:
            banks = (bool(a.ifsc), bool(b.ifsc))
            out.append(_fact_check("BANK", "ACCT_BANK_CONFLICT" in kinds, banks))
    else:
        if a.type is EntityType.PERSON:
            out.append(names_check(ctx, a, b))
            out.append(
                _fact_check(
                    "DOB",
                    bool(kinds & {"PER_DOB_CONFLICT", "PER_DOB_MISMATCH"}),
                    _pair(_has_dob, ctx, a, b),
                )
            )
            out.append(_fact_check("AGE", "PER_AGE_CONFLICT" in kinds, _pair(_has_age, ctx, a, b)))
            out.append(
                _fact_check(
                    "GENDER",
                    "PER_GENDER_CONFLICT" in kinds,
                    (_has(ctx, a, "gender"), _has(ctx, b, "gender")),
                )
            )
            out.append(
                _fact_check(
                    "RELATIVE_NAME",
                    "PER_RELATIVE_CONFLICT" in kinds,
                    _pair(_has_relative, ctx, a, b),
                )
            )
    # Found only when the trap modifier cut an item in this link; flags computed over other
    # cases are never read here, so nothing about a case the viewer cannot see leaks (D43).
    trap = any(i.modifiers for t in breakdown.support for i in t.items)
    out.append(_check("TRAP_IDENTIFIER", FOUND if trap else NONE))
    unclear = [r for g in failed if g.gate == "G5" for r in g.records]
    out.append(
        _check(
            "LEGIBLE",
            FOUND,
            [{"record": r, "values": [], "sources": []} for r in sorted(set(unclear))],
        )
        if unclear
        else _check("LEGIBLE", NONE)
    )
    out.append(_check("CLUSTER", FOUND if any(g.gate == "G6" for g in failed) else NONE))
    return out
