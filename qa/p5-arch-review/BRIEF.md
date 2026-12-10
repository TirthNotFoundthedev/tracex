# P5 architecture review: shared brief (TIR-23)

Owner of this review: Fable (orchestrator). Base commit: `main` at febfc9d.

## What TraceX is (one paragraph)

Cross-case entity resolution for police case files (synthetic data only). The engine (`backend/tracex_engine`) extracts people, phones, accounts and organisations from case documents, then links them across cases as SAME_AS edges with evidence. Entities are never merged. The API (`backend/tracex_api`, FastAPI + Postgres + Neo4j) enforces access, records an append-only hash-chained audit log, and serves two React apps: `apps/officer` (field officers) and `apps/admin` (admins, reviewers). `packages/ui` is the shared UI kit. `contracts/openapi.yaml` is the API contract. `data-kit/` generates synthetic cases and scores the engine. `e2e/` holds Playwright walks.

Product rule above all: **a missed link is acceptable, a wrong link is not.** Access rules live in the API. The audit log is append-only.

Read for context only as needed: `docs/architecture.md`, `CODEBASE_RULES.md`, `DESIGN_RULES.md` (UI), the spec in `docs/specs/` for your area.

## Your job

Find **architecture mistakes** in your division only: wrong boundaries, logic in the wrong layer, duplicated sources of truth, leaky abstractions, shallow modules, hidden coupling, dead or speculative code, unsafe defaults, error handling that hides failures, state that can drift, things that contradict the spec or the product rule. Also code-quality slop and, for UI, visual slop.

Use these skills (read the SKILL.md files and apply them):

- `$thermo-nuclear-code-quality-review` (Codex skill; if not installed, apply a maximum-severity code-quality review on your own).
- antislop-code: `C:\Users\SGSLP219\.claude\skills\antislop-code\SKILL.md`
- antislop-ui (UI divisions only): `C:\Users\SGSLP219\.claude\skills\antislop-ui\SKILL.md` and core `C:\Users\SGSLP219\.claude\skills\antislop\SKILL.md`

## Rules

- **Read only.** Do not edit, commit, push, branch or open PRs. Do not run docker. You may run read-only commands and the unit tests of your division.
- Stay inside your division's paths. When you see a seam to another division (an import, a call, a shared type, an HTTP route, a DB table), list it under "Seams" and do not review the other side.
- Every finding must be real and checked: cite `path:line`, say what goes wrong in a concrete case. No style nits unless they hide a bug. Do not pad.
- Keep the report under 200 lines.

## Report

Write exactly one file: `qa/p5-arch-review/<your division id>.md`, in this shape:

```
# <division id>: <name>
Reviewer: <model>  Paths: <paths>
Verdict: HEALTHY | NEEDS FIXES | SERIOUS PROBLEMS

## Findings (most severe first)
### F1 [blocker|major|minor] <one-line title>
Where: path:line (and others)
Problem: what is wrong, and a concrete failure case.
Fix: the smallest correct change. Name the owner layer.

## Seams (for the connection round)
- <other division / file> : <what crosses the seam, what to check>

## Not reviewed
- what you skipped and why
```

When done, reply with only: the report path, the verdict, and the count of blocker/major/minor findings.

## Divisions (round 1, Codex gpt-6.2-sol)

| Id  | Name          | Paths                                                                                          |
| --- | ------------- | ---------------------------------------------------------------------------------------------- |
| D1  | Engine intake | `backend/tracex_engine/extract`, `normalize`, `ingest`, top-level `backend/tracex_engine/*.py` |
| D2  | Engine core   | `backend/tracex_engine/matching`, `scoring`, `graph`                                           |
| D3  | API           | `backend/tracex_api` (routers, auth, policy, audit, engine bridge, migrations)                 |
| D4  | Officer app   | `apps/officer`                                                                                 |
| D5  | Admin app     | `apps/admin`                                                                                   |
| D6  | UI kit        | `packages/ui`                                                                                  |
| D7  | Tooling       | `data-kit`, `e2e`, `docker`, `docker-compose.yml`, `.github/workflows`, `eslint.config.js`     |

Round 2 (connection review, Codex gpt-6.2-sol and Claude Sonnet 5.5 each, separately) reads all round 1 reports and reviews only the seams between divisions. Round 3: Claude Opus 5.5 gives a thumbs up or down per report.
