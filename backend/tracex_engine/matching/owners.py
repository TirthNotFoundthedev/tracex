"""Who each case says uses an identifier, and whether the two cases name the same party.

Ruleset 1.2 (spec section 3.1, TIR-101): one identical identifier value is weak proof on its
own (family phones, reused SIMs, recycled numbers). The second, independent signal is that each
case ties the identifier to a party whose names agree:

    owner tie    `owns` or `registered to` (never `mentioned alongside`), attribution
                 confidence at least 0.7, a party with a name that is not a placeholder
    agreement    persons: best `name_sim` at least 0.80 counting only names that share a
                 non-common token spelled alike (the MULTI_USER rule, errata 6), so names alike
                 only by sound (`kamal` / `kamla`) or only on common tokens (`ramesh yadav` /
                 `suresh yadav`) never agree; orgs: reduced names `name_sim` at least 0.85
    no conflict  two owner persons with a hard conflict (DOB more than a year apart, different
                 genders, stated ages more than 10 years apart: the C3 test) never agree, even
                 when their names do (planted trap SF-06: two Pooja Vermas of different gender)
    strength     name strength (name_sim x completeness x rarity; orgs name_sim)
                 x min(attribution factors) x trap factor

The same agreement test drives the OWNER_NAMES check (checks.py), so the item and the check
never disagree.
"""

from dataclasses import dataclass
from decimal import Decimal

from tracex_engine.graph import Entity, EntityType
from tracex_engine.matching.corpus import Corpus, Tie
from tracex_engine.matching.evidence import hard_conflict
from tracex_engine.matching.flags import best_name_sim
from tracex_engine.matching.names import is_placeholder
from tracex_engine.normalize.similarity import name_similarity, org_name_similarity
from tracex_engine.scoring.ruleset import ATTRIBUTION_FACTOR, MIN_CONFIDENCE

OWNER_CODES = frozenset({"OWNS", "REGISTERED_TO"})
PERSON_AGREE_MIN = Decimal("0.80")
ORG_AGREE_MIN = Decimal("0.85")


@dataclass(frozen=True)
class OwnerMatch:
    """The strongest agreeing owner pair of two identifier entities."""

    tie_a: Tie
    tie_b: Tie
    name_a: str
    name_b: str
    name_strength: Decimal

    @property
    def factor(self) -> Decimal:
        return min(ATTRIBUTION_FACTOR[self.tie_a.code], ATTRIBUTION_FACTOR[self.tie_b.code])


def party_names(corpus: Corpus, party_id: str) -> list[str]:
    return sorted(n for n in corpus.names(party_id) if not is_placeholder(n))


def owner_ties(corpus: Corpus, identifier: Entity) -> list[Tie]:
    """The owner ties of one identifier entity, strongest first, then by line."""
    ties = [
        t
        for t in corpus.ties_of_identifier.get(identifier.entity_id, [])
        if t.code in OWNER_CODES
        and t.confidence >= MIN_CONFIDENCE
        and party_names(corpus, t.party_id)
    ]
    return sorted(ties, key=lambda t: (-ATTRIBUTION_FACTOR[t.code], -t.confidence, t.source))


def _agreement(
    corpus: Corpus, a: str, b: str, frequent: frozenset[str]
) -> tuple[Decimal, str, str] | None:
    """(name strength, name_a, name_b) when the two parties' names agree, else None."""
    pa, pb = corpus.entities[a], corpus.entities[b]
    if pa.type is not pb.type:
        return None
    names_a, names_b = party_names(corpus, a), party_names(corpus, b)
    best: tuple[Decimal, str, str] | None = None
    if pa.type is EntityType.ORG:
        for na in names_a:
            for nb in names_b:
                found = org_name_similarity(na, nb)
                agrees = found is not None and found.name_sim >= ORG_AGREE_MIN
                if found is not None and agrees and (best is None or found.name_sim > best[0]):
                    best = (found.name_sim, na, nb)
        return best
    for na in names_a:
        for nb in names_b:
            if best_name_sim({na}, {nb}, frequent) < PERSON_AGREE_MIN:
                continue
            strength = name_similarity(na, nb, frequent).strength
            if best is None or strength > best[0]:
                best = (strength, na, nb)
    return best


def names_agree_somewhere(
    corpus: Corpus, a: Entity, b: Entity, frequent: frozenset[str] = frozenset()
) -> bool:
    """Some owner of `a` and some owner of `b` have agreeing names (conflicts not looked at)."""
    return any(
        _agreement(corpus, ta.party_id, tb.party_id, frequent) is not None
        for ta in owner_ties(corpus, a)
        for tb in owner_ties(corpus, b)
    )


def owner_match(
    corpus: Corpus, a: Entity, b: Entity, frequent: frozenset[str] = frozenset()
) -> OwnerMatch | None:
    """The agreeing owner pair, with no hard conflict between the two parties, with the
    highest name strength x attribution factor."""
    best: tuple[Decimal, OwnerMatch] | None = None
    for ta in owner_ties(corpus, a):
        for tb in owner_ties(corpus, b):
            found = _agreement(corpus, ta.party_id, tb.party_id, frequent)
            if found is None:
                continue
            pa, pb = corpus.entities[ta.party_id], corpus.entities[tb.party_id]
            if hard_conflict(corpus, pa, pb):
                continue
            match = OwnerMatch(ta, tb, found[1], found[2], found[0])
            value = match.name_strength * match.factor
            if best is None or value > best[0]:
                best = (value, match)
    return best[1] if best else None
