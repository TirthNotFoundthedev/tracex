# P5.3 round 3 verdict (Opus): THUMBS UP

Checked on `origin/main` at b3278ec (after #171, #172). The check was read-only and the full stack was not run. Only some items were spot-checked; this is not a full re-review.

## What I checked

| Item                                                              | Where                                                                                                                                                                                                                                                                                                                 | Result                                       |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| (a) Missed link is acceptable, wrong link is not                  | D104 (a link with unresolved citations is skipped and counted), D105 (no ordinal reuse by name), D106 (common names in `matching/flags.py`, `owners.py`, `blocking.py`; the pinned snapshot only goes down), D107 (ORG is the default, never AUTO)                                                                    | Present. The decisions match the code paths. |
| (b) Entities never merged; audit log append-only and hash-chained | `tracex_api/audit.py:109` `row_hash = sha256(prev_hash + canonical)`; `migrations/0001_schema.sql:331-341` triggers block UPDATE, DELETE and TRUNCATE; `tests/api/test_audit_log.py` covers tampering. Neo4j `MERGE` in `graph/neo4j_store.py` is an idempotent upsert on `entity_id`/`edge_id`, not an entity merge. | Fixed or held                                |
| (c) Grants and sessions (G3)                                      | `routers/auth.py:278` session row `FOR UPDATE`; `routers/access.py:480-482` link and request rows locked; D103 audit pause                                                                                                                                                                                            | Present (spot check only)                    |
| (d) D113 decision guard, D112                                     | `routers/links.py:192-211`: expected_state and expected_updated_at are checked before the lock and again after `SELECT ... FOR UPDATE`, in the same transaction as the write, history and outbox insert. `routers/admin.py:357` raises `DECISIONS_NOT_DELIVERED` (409 in `errors.py:48`).                             | Fixed                                        |
| (e) One `strengthOf`                                              | `packages/ui/src/components/strength.tsx:34`. Admin GraphPage, LinkPanel and ReviewQueuePage import it, and no other copy exists.                                                                                                                                                                                     | Fixed (D108)                                 |
| (f) Setup code in memory only; batch IDs in sessionStorage        | `ApprovalsPage.tsx` has no storage call, and `ApprovalsPage.test.tsx:862` checks storage, URL, history and console. The only sessionStorage use in admin is `uploadTracking.ts:10`. Officer uses sessionStorage only for the language key (`App.tsx:25`), which is not sensitive.                                     | Fixed                                        |
| (g) Secrets and personal data                                     | No `.env`, `.pem` or key file is tracked. A grep for private keys and AWS, GitHub, OpenAI and Slack tokens found nothing. Phone-like numbers outside data-kit are the synthetic `90000xxxxx` test values.                                                                                                             | Clean                                        |

## Disputes (FIX-PLAN)

- D4 F1 vs FRONT-codex X10: D108 settles this. D90 holds, there is one shared rule, and officer shows failed checks on every state. Admin showing failed checks on every state is still open (D108 says "later PR").

## Not verified as fixed (not read in this round)

- G1 stable identity (#135): read only through D105.
- G4 intake details (D1 F1-F10), G6 tooling (D7 F1-F10, e2e/CI), G10 UI kit (D6 F1-F8): not read line by line.
- R2-C-BACK-codex X1 (strongest pair of ties on an identifier edge) and BACK-sonnet `Decimal` thresholds (D3 F1, `engine_bridge.py`/`admin.py` `int()`): not checked.
- FIX-PLAN backlog: `close_grant` audits when 0 rows moved; reconcile-only retry of skipped edges.

## Blocking

None.

## Later (new only; the rest is in TIR-140 to TIR-142)

- Admin should show failed checks on every link state, to match officer (D108 follow-up). Check that a Linear issue exists for it.
- Decision guard: an `expected_updated_at` that is not a string (for example a number) is compared with `!=` and gives STATE_MISMATCH, not 422. This is safe, so it is low priority.
