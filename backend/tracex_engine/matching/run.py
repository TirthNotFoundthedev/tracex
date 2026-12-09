"""One matching run: candidates, evidence, score, band and gates, then SAME_AS edges (spec 2-6).

Run order (C5): identifier pairs first, so person items can rely on settled identifier links,
then person and org pairs; inside each group by score descending, ties by entity ids. Rerun
rules (D37): CONFIRMED, REJECTED and UNDONE edges are never changed and blocked pairs never
compared; an AUTO edge that fails a gate is DEMOTED; a SUGGESTED edge that passes every gate is
PROMOTED unless a human reopened it; a SUGGESTED edge below medium_min is WITHDRAWN (removed).

While a pair waits for its turn, its own earlier AUTO edge is left out of the cluster checks,
so a rerun on an unchanged store reaches exactly the first run's decisions (AC-23).

Ruleset 1.2 (spec section 4 rule 2): one identical identifier value alone is SUGGESTED, failing
only G1 and G3. Such an edge still counts for persons and orgs: SHARED_* items and the Tier 3
exclusion read the *linked* identifier graph, which holds AUTO and CONFIRMED edges plus every
SUGGESTED, never reopened identifier edge with ID_EXACT whose failed gates are within {G1, G3}.
That is exactly the set that was AUTO under ruleset 1.1, so person and org scores do not change.
Identifier cluster checks (C3, C4) read the same graph, so they are never looser than before.
"""

from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import Decimal

from tracex_engine.graph import CaseGraphStore, Entity, EntityType, entity_sort_key
from tracex_engine.matching.blocking import Pair, canonical, identifier_candidates, party_candidates
from tracex_engine.matching.checks import checks_json
from tracex_engine.matching.clusters import ActiveGraph, cluster_verdict
from tracex_engine.matching.corpus import Corpus
from tracex_engine.matching.evidence import (
    Context,
    identifier_items,
    person_conflicts,
    shared_identifier_items,
)
from tracex_engine.matching.explanation import evidence_json
from tracex_engine.matching.flags import frequent_keys, identifier_flags
from tracex_engine.matching.link_store import LinkStore
from tracex_engine.matching.model import (
    ENGINE_ACTOR,
    HUMAN_STATES,
    HistoryEntry,
    LinkState,
    ReasonCode,
    RunRecord,
    RunResult,
    RunStatus,
    SameAsEdge,
    TransitionRecord,
)
from tracex_engine.matching.providers import EvidenceProvider
from tracex_engine.normalize.facts import phones_transposed
from tracex_engine.scoring import (
    RULESET_VERSION,
    Band,
    Breakdown,
    FailedGate,
    Thresholds,
    band_of,
    compose,
    evaluate_gates,
)
from tracex_engine.scoring.ruleset import IDENTIFIER_TYPES


@dataclass(frozen=True)
class Scored:
    a: Entity
    b: Entity
    breakdown: Breakdown
    band: Band

    @property
    def pair(self) -> Pair:
        return (self.a.entity_id, self.b.entity_id)

    def order(self) -> tuple[Decimal, tuple[int, int, int], tuple[int, int, int]]:
        """C5 order. Identifier pairs sort on their score without ID_SAME_OWNER: the second
        signal changes a pair's state, never the order of the cluster checks, so the linked
        identifier graph is the one ruleset 1.1 built (person scores stay unchanged)."""
        key = self.breakdown.score
        if self.a.type in IDENTIFIER_TYPES:
            key -= sum(
                (i.contribution for i in self.breakdown.items if i.kind == "ID_SAME_OWNER"),
                Decimal(0),
            )
        return (
            -key,
            entity_sort_key(self.a.entity_id),
            entity_sort_key(self.b.entity_id),
        )


class MatchRun:
    def __init__(
        self,
        graphs: CaseGraphStore,
        links: LinkStore,
        providers: Sequence[EvidenceProvider],
        clock: Callable[[], str],
        new_id: Callable[[], str],
        thresholds: Thresholds,
    ) -> None:
        self.graphs, self.links, self.providers = graphs, links, providers
        self.clock, self.new_id, self.thresholds = clock, new_id, thresholds
        # Filled only after the store write that makes each one true (never ahead of it).
        self.transitions: list[TransitionRecord] = []
        self.updated: list[str] = []
        self.created: Counter[str] = Counter({"AUTO": 0, "SUGGESTED": 0})
        self.by_state: Counter[str] = Counter()
        self.by_band: Counter[str] = Counter()

    def execute(self, input_case_ids: Sequence[str], triggered_by: str) -> RunResult:
        started, self.run_id = self.clock(), self.new_id()
        corpus = Corpus.load(self.graphs)
        scope = frozenset(input_case_ids) or frozenset(corpus.case_ids)
        self.corpus = corpus
        self.stored = {e.pair: e for e in self.links.edges()}
        confirmed = frozenset(
            frozenset(p)
            for p, e in self.stored.items()
            if e.state is LinkState.CONFIRMED and e.entity_type is EntityType.PERSON
        )
        id_found = identifier_candidates(corpus, scope)
        transposed = _confirmed_transposed_phones(corpus, self.stored)
        party_found = party_candidates(corpus, scope, transposed)
        id_pairs, party_pairs = id_found.pairs, party_found.pairs
        skipped = 0
        for provider in self.providers:
            for x, y in provider.candidates(corpus):
                self._add(canonical(x, y), scope, id_pairs, party_pairs)
            skipped += getattr(provider, "skipped_blocks", 0)
        for edge in self.stored.values():
            if edge.state not in HUMAN_STATES:
                self._add(edge.pair, scope, id_pairs, party_pairs)
        pending = (id_pairs | party_pairs) - {
            p for p, e in self.stored.items() if e.state in HUMAN_STATES
        }
        self.active = ActiveGraph()
        for edge in self.stored.values():
            if edge.state is LinkState.CONFIRMED or (
                edge.pair not in pending
                and (edge.state is LinkState.AUTO or _basis_only(edge, edge.gates_failed))
            ):
                self.active.add(*edge.pair)
        confirmed_pairs = frozenset(
            frozenset(p) for p, e in self.stored.items() if e.state is LinkState.CONFIRMED
        )
        frequent = frequent_keys(corpus)
        self.ctx = Context(
            corpus,
            identifier_flags(corpus, confirmed, frequent=frequent),
            self.active.has,
            lambda x, y: frozenset((x, y)) in confirmed_pairs,
            frequent,
        )
        for pairs in (id_pairs, party_pairs):
            scored = sorted((self._score(p) for p in pairs & pending), key=Scored.order)
            for item in scored:
                self._settle(item)
        self._demote_out_of_scope(pending)
        run = RunRecord(
            match_run_id=self.run_id,
            started_at=started,
            finished_at=self.clock(),
            triggered_by=triggered_by,
            input_case_ids=tuple(input_case_ids),
            ruleset_version=RULESET_VERSION,
            thresholds_version=self.thresholds.version,
            counts_by_state=dict(self.by_state),
            counts_by_band=dict(self.by_band),
            oversized_block=id_found.oversized_block + party_found.oversized_block + skipped,
            status=RunStatus.SUCCEEDED,
            created_by_state=dict(self.created),
        )
        return RunResult(run, tuple(self.transitions), tuple(self.updated))

    def _demote_out_of_scope(self, pending: set[Pair] | frozenset[Pair]) -> None:
        """R2-C-BACK-codex X5: a scoped run does not re-score links outside its scope, so new
        evidence in the scope (a new owner makes an anchor phone MULTI_USER) can leave such an
        AUTO link standing on invalidated evidence. Check each AUTO party link read-only against
        the finished run (identifier links are skipped: their score reads the in-order link
        graph and changes when re-scored out of order). If it no longer qualifies for AUTO,
        demote it to SUGGESTED. This never promotes, never withdraws and never raises a score;
        a link that still qualifies, and every SUGGESTED link, is left exactly as stored."""
        for edge in self.stored.values():
            if (
                edge.state is not LinkState.AUTO
                or edge.pair in pending
                or edge.entity_type in IDENTIFIER_TYPES
            ):
                continue
            if edge.pair[0] not in self.corpus.entities or edge.pair[1] not in self.corpus.entities:
                continue
            s = self._score(edge.pair)
            failed = evaluate_gates(
                s.breakdown,
                thresholds=self.thresholds,
                confidences=(s.a.confidence, s.b.confidence),
                cluster=cluster_verdict(self.active, self.corpus, *s.pair),
            )
            if s.band is not Band.LOW and not failed:
                continue
            now = self.clock()
            record = self._transition(
                edge, LinkState.AUTO, LinkState.SUGGESTED, ReasonCode.DEMOTED.value, now
            )
            content = self._content(s, failed) if s.breakdown.score <= edge.score else {}
            self.links.put(
                edge.with_changes(
                    state=LinkState.SUGGESTED,
                    match_run_id=self.run_id,
                    updated_at=now,
                    history=edge.history + (_entry(record),),
                    **content,
                )
            )
            self.transitions.append(record)

    def _add(self, pair: Pair, scope: frozenset[str], ids: set[Pair], parties: set[Pair]) -> None:
        entities = self.corpus.entities
        if pair[0] not in entities or pair[1] not in entities:
            return
        a, b = entities[pair[0]], entities[pair[1]]
        if a.type is not b.type or a.case_id == b.case_id:
            return
        if a.case_id in scope or b.case_id in scope:
            (ids if a.type in IDENTIFIER_TYPES else parties).add(pair)

    def _score(self, pair: Pair) -> Scored:
        a, b = self.corpus.entities[pair[0]], self.corpus.entities[pair[1]]
        if a.type in IDENTIFIER_TYPES:
            items = identifier_items(self.ctx, a, b)
        else:
            items = shared_identifier_items(self.ctx, a, b)
            if a.type is EntityType.PERSON:
                items += person_conflicts(self.corpus, a, b)
        for provider in self.providers:
            items += provider.items(self.ctx, a, b)
        breakdown = compose(a.type, items)
        return Scored(a, b, breakdown, band_of(breakdown, self.thresholds))

    def _settle(self, s: Scored) -> None:
        verdict = cluster_verdict(self.active, self.corpus, *s.pair)
        failed = evaluate_gates(
            s.breakdown,
            thresholds=self.thresholds,
            confidences=(s.a.confidence, s.b.confidence),
            cluster=verdict,
        )
        target = None if s.band is Band.LOW else (LinkState.SUGGESTED if failed else LinkState.AUTO)
        self.by_band[s.band.value] += 1
        existing = self.stored.get(s.pair)
        now = self.clock()
        if existing is None:
            final = self._create(s, failed, target, now) if target else None
        elif existing.reopened:
            final = existing.state
            if target:
                self._update(existing, s, failed, existing.state, now, ())
        elif target is None:
            final = None
            self._withdraw(existing, now)
        else:
            final = target
            reason = None
            if target is not existing.state:
                reason = ReasonCode.PROMOTED if target is LinkState.AUTO else ReasonCode.DEMOTED
            self._update(existing, s, failed, target, now, (reason,) if reason else ())
        self.by_state[final.value if final else "NONE"] += 1
        reopened = existing is not None and existing.reopened
        if final is LinkState.AUTO or (
            final is LinkState.SUGGESTED
            and not reopened
            and s.a.type in IDENTIFIER_TYPES
            and _eligible(s.breakdown, failed)
        ):
            self.active.add(*s.pair)

    def _content(self, s: Scored, failed: tuple[FailedGate, ...]) -> dict[str, object]:
        return {
            "score": s.breakdown.score,
            "band": s.band,
            "gates_failed": failed,
            "evidence": {
                **evidence_json(self.corpus, s.a, s.b, s.breakdown),
                "checks": checks_json(self.ctx, s.a, s.b, s.breakdown, failed),
            },
            "ruleset_version": RULESET_VERSION,
            "thresholds_version": self.thresholds.version,
            "high_min": self.thresholds.high_min,
            "medium_min": self.thresholds.medium_min,
        }

    def _transition(
        self,
        edge: SameAsEdge,
        frm: LinkState | None,
        to: LinkState | None,
        reason: str | None,
        at: str,
    ) -> TransitionRecord:
        return TransitionRecord(edge.link_id, frm, to, ENGINE_ACTOR, self.run_id, None, reason, at)

    def _create(
        self, s: Scored, failed: tuple[FailedGate, ...], state: LinkState, now: str
    ) -> LinkState:
        content = self._content(s, failed)
        edge = SameAsEdge(
            link_id=self.new_id(),
            entity_a_id=s.a.entity_id,
            entity_b_id=s.b.entity_id,
            entity_type=s.a.type,
            case_a=s.a.case_id,
            case_b=s.b.case_id,
            state=state,
            match_run_id=self.run_id,
            created_at=now,
            updated_at=now,
            **content,  # type: ignore[arg-type]
        )
        record = self._transition(edge, None, state, None, now)
        self.links.put(edge.with_changes(history=(_entry(record),)))
        self.transitions.append(record)
        self.created[state.value] += 1
        return state

    def _update(
        self,
        edge: SameAsEdge,
        s: Scored,
        failed: tuple[FailedGate, ...],
        state: LinkState,
        now: str,
        reasons: tuple[ReasonCode, ...],
    ) -> None:
        content = self._content(s, failed)
        if state is edge.state and all(getattr(edge, k) == v for k, v in content.items()):
            return
        records = [self._transition(edge, edge.state, state, r.value, now) for r in reasons]
        history = edge.history + tuple(_entry(r) for r in records)
        self.links.put(
            edge.with_changes(
                state=state, match_run_id=self.run_id, updated_at=now, history=history, **content
            )
        )
        self.transitions.extend(records)
        if not records:
            self.updated.append(edge.link_id)

    def _withdraw(self, edge: SameAsEdge, now: str) -> None:
        records = []
        if edge.state is LinkState.AUTO:
            records.append(
                self._transition(
                    edge, LinkState.AUTO, LinkState.SUGGESTED, ReasonCode.DEMOTED.value, now
                )
            )
        records.append(
            self._transition(edge, LinkState.SUGGESTED, None, ReasonCode.WITHDRAWN.value, now)
        )
        self.links.remove(edge.link_id)
        self.transitions.extend(records)


def _confirmed_transposed_phones(corpus: Corpus, stored: dict[Pair, SameAsEdge]) -> frozenset[Pair]:
    """Phone pairs a human CONFIRMED whose numbers are one adjacent swap apart: the only phone
    pairs whose owners B3 proposes through the B2 key (spec section 2)."""
    found = set()
    for pair, edge in stored.items():
        if edge.state is not LinkState.CONFIRMED or edge.entity_type is not EntityType.PHONE:
            continue
        a, b = (corpus.entities.get(x) for x in pair)
        if a and b and phones_transposed(a.normalized, b.normalized):
            found.add(pair)
    return frozenset(found)


# Gates an identifier pair may fail and still feed person evidence (ruleset 1.2).
BASIS_GATES = frozenset({"G1", "G3"})


def _eligible(breakdown: Breakdown, failed: tuple[FailedGate, ...]) -> bool:
    """An identifier pair with ID_EXACT that fails nothing but the score and the second-signal
    gates: under ruleset 1.1 it would have been AUTO."""
    return any(i.kind == "ID_EXACT" for i in breakdown.items) and all(
        g.gate in BASIS_GATES for g in failed
    )


def _basis_only(edge: SameAsEdge, failed: tuple[FailedGate, ...]) -> bool:
    """A stored SUGGESTED identifier edge that counts in the linked graph (see module text)."""
    if edge.state is not LinkState.SUGGESTED or edge.reopened:
        return False
    if edge.entity_type not in IDENTIFIER_TYPES:
        return False
    kinds = {i["kind"] for t in edge.evidence["support"] for i in t["items"]}
    return "ID_EXACT" in kinds and all(g.gate in BASIS_GATES for g in failed)


def _entry(record: TransitionRecord) -> HistoryEntry:
    return HistoryEntry(
        record.from_state, record.to_state, ENGINE_ACTOR, record.at, record.reason_code
    )
