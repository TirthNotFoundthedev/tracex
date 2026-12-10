# P5 architecture review, round 2: connections (TIR-23)

Read `qa/p5-arch-review/BRIEF.md` first for the product, the rules and the skills. Round 1 reviewed each division alone (`D1.md` to `D7.md`). Those reviewers could not judge what crosses a boundary. **Your job is only the connections.** Read every round 1 report, especially each "Seams" section, then review the code on both sides of each seam in your scope.

Two independent reviewers (one Codex, one Claude Sonnet) get the same scope and do not see each other's work. Do not try to guess the other's answer.

## Scopes

**C-BACK (backend connections)**

- D1 intake → D2 engine core: `CaseRecords`, `SourceRef`, attribution codes, stable entity IDs across later batches, normalized keys shared between blocking, flags and evidence.
- D1/D2 engine → D3 API: `engine_bridge`, `EngineGateway`, run exclusion and per-link decision serialization across workers and restarts, outbox / replay / reconcile, thresholds passed to runs, explanation payloads and file/line citations, upload readiness vs case graph existence.
- D2 → D7 data-kit: `engine-result/1`, what the scorer can and cannot detect (e.g. an entity ID moving to another identity, skipped blocks).
- Level up: follow one upload end to end: file → API → ingest → graph → matching run → link state in Postgres → audit row. Find what breaks only when the parts run together.

**C-FRONT (frontend connections)**

- D3 API ↔ `contracts/openapi.yaml` ↔ D4 officer / D5 admin: does the contract match the routes and the client types? Auth refresh, logout, account switch with requests in flight (both D4 and D5 found this: find the shared root cause), `expected_state` / evidence revision on decisions, paging parity, 403/404/409/422 handling, setup code one-time response, polling.
- D4/D5 ↔ D6 `packages/ui`: shared components, wording catalog parity with API evidence keys, duplicated logic that should live in one place (or one place that should not be shared).
- D7 `e2e` and CI: which cross-boundary flows have no test.
- Level up: follow one officer decision end to end: screen → client → API → engine → audit → what both apps show next.

## Rules

- Same rules as BRIEF.md: read only, no edits, no commits, no docker. Cite `path:line` on both sides of the seam.
- Do not repeat a round 1 finding unless the connection changes its cause, its severity or its fix. If it does, say "extends D3 F2" and explain.
- Mark a round 1 finding you believe is wrong as "disputes D2 F1" with the evidence. That is valuable.
- Under 200 lines.

## Report

Write exactly one file: `qa/p5-arch-review/R2-<scope>-<codex|sonnet>.md` (example: `R2-C-BACK-codex.md`), shape:

```
# R2 <scope> (<model>)
Verdict: HEALTHY | NEEDS FIXES | SERIOUS PROBLEMS
## Connection findings (most severe first)
### X1 [blocker|major|minor] <title>
Seam: Dn ↔ Dm
Where: path:line (side A), path:line (side B)
Problem: concrete failure case.
Fix: smallest correct change, which side owns it.
## Round 1 findings extended or disputed
## Not reviewed
```

Reply with only: the report path, the verdict, and counts.
