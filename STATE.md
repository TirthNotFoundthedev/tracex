# STATE

Last updated: 2026-11-29, session S5 (P5 testing and fixes), usage rules checkpoint: agent concurrency and review scope capped to reduce token use. Fixes for round 1 continue; open PRs #90 to #100.

## Done
- PLAN.md approved by the owner (2026-11-11). Governance files in place.
- Private repo github.com/TirthNotFoundthedev/tracex. `main` protected (PR + required CI checks backend, frontend, smoke, data-kit; smoke and data-kit added 2026-11-28 with the owner's OK, D76).
- P0 foundation merged (PR #4), tag `m0-foundation`. PR #7 merged: self-hosted Noto fonts, Lucide, shared i18n with Hindi parity check, compose smoke job.
- P1 specs merged, tag `m1-specs`: `docs/specs/engine-matching.md` (Iyer), `api-access-control.md` + `api-audit-log.md` (Khan, gated by Dutta), `DESIGN_RULES.md`, `design-flows.md`, tokens, specimen (Sen).
- S1 merged with the owner's OK (PRs #12, #10, #11, #9, #13), `main` green, tag `m1-contracts` pushed: matching-spec errata (Iyer), `docs/specs/data-kit.md` (Bose, hired), `contracts/` + `docs/architecture.md` + access/audit spec amendments (Khan; Iyer approved, Dutta's security gate passed on the third round), review-queue filter Waiting / Rejected / Undone with Reopen, Approvals page and real-font specimen (Sen). Decisions D43-D49.
- S2 merged (PRs #17, #19, #16, #18, #15), `main` green: `data-kit` CI job + seed placeholders + Prettier pin (Rao), data kit generator small + demo tiers with golden hashes verified on Linux (Bose, 2.1), spec errata from the reviews (Iyer), parsers + extraction + normalization (Naidu, 2.2; ownership from closed patterns, D51). Decisions D50-D54.
- Later in S2, merged with the owner's OK by number (PRs #22, #24, #23, #20, #26, #25, #21), `main` green: Neo4j service in backend CI with Neo4j pinned to `5.26.12-community` and root devDependencies exact-pinned (Rao); extractor fix for role word + `M/s` and the raw_text rule (Naidu); reference scorer `python -m datakit score`, `engine-result/1` schema, G-09 isolation, ground-truth bare-name `raw_text` (Bose); noise persons in one case have distinct names, G-17 (Bose); spec errata 2/3 (Iyer); per-case graphs, order-independent within-case dedupe, Neo4j store and `docs/specs/engine-graph.md` (Bose, 2.3). The 9 Neo4j tests run in GitHub CI (822 backend tests, none skipped). Decisions D55-D56.
- PR #28 merged with the owner's OK, tag `m2-slice`: Tier 1 matching, scoring skeleton (composite score, bands, gates), SAME_AS link stores (in-memory and Neo4j), runs with the D37 rerun rules, human decisions as engine calls, explanation payload builder, `engine-result/1` adapter and the end-to-end kit gate (Iyer, 2.4; Khan approved after one fix round). 1006 backend tests in CI, Neo4j path included. Decisions D57.
- P4 apps done, tag `m4-apps` (annotated, tag object 4410993) on main 5406090; CI green on all four jobs (run 46077590666). Linear TIR-20 and TIR-39 Done.

## In progress (S5, D77-D84), checkpoint 2026-11-28 (first)
- The owner started P5 and moved TIR-88, TIR-91 to TIR-95 into it: TIR-91 to TIR-94 before round 1, TIR-88 and TIR-95 between rounds. Joshi (QA Lead) hired (D77).
- Merged before round 1 with the owner's OK by number: #76 (TIR-91, Khan, Dutta gate: one waiting change per user by partial unique index, 409 OLD_VALUE_CHANGED on coverage, username and display-name 422), #77 and #82 (TIR-94, Sen then Pillai: graph labels, shared org card), #78 and #83 (TIR-93, Pillai: "Change refused" tag; pending-changes read with no state filter), #79 and #84 (TIR-92, Khan then Pillai: `event_group` filter and `case_number` in the audit log), #80 (TIR-97, Rao: apps served by pinned nginx with an `/api` proxy, D78), #81 (TIR-99, Sen: disabled buttons keep the disabled look on hover), #75 (round 1 plan and briefs, Joshi).
- Round 1 ran on main `d7fe75b` with five new Sonnet testers in two waves (officer: Asha in Hindi, Bharat, Jatin; admin: Deepak, Hari). Access control held: no other-district case number, content, officer or person was seen. #86 merged (Joshi): `qa/tickets/T-001` to `T-018` (0 blocker, 8 major, 10 minor) and `qa/round-1/summary.md`; #85 closed (in #86). Rulings in D83.
- #87 merged (Sen, TIR-95 part): node labels get a paper box so link lines pass under them; Pillai APPROVE. Two follow-ups (box size from the label-placement helper, focus-ring clip on the diamond node) go into Sen's TIR-104 PR.
- Open, stopped by the weekly limit (resume each agent with SendMessage after the reset; their work is saved in their worktrees):
  - #88 TIR-88 (Khan): F1 stale role or district refused on approval, F2 database time limits, F3 409 `BUSY` with Retry-After 2. Dutta gate: CHANGES. Must fix: (1) the denial-row connection must not lose an ACCESS_DENIED, login-failure or refresh-reuse row under the 5 s lock limit (wait or retry; on failure 500, never BUSY); (2) USER_ENABLE and assignment changes must also record or recheck the subject user's role and district. Should fix: a saved link decision must not answer BUSY. Nit: order A59-A64. Khan had started the fix.
  - TIR-100 (Khan, then Mehta; Dutta gate): count only visible cases; hidden matches as one locked marker with no count; the API must not list hidden cases one by one. Paused for #88. After it: Khan's proposal for the new-user password step (T-014) and the audit data T-013 needs.
  - TIR-101 (Iyer): ruleset `engine-matching/1.2` accepted (D84); implementing on `iyer/tir101-single-id-cap` (push as `s5/iyer-tir101-single-id-cap`); was measuring the small kit. Reviews: Bose (gold labels in the same PR), Dutta (no hidden-case data in checks), Khan (contract), Sen (text).
  - TIR-102 (Mehta): officer app fixes T-002, T-003, T-005, T-006, T-008, T-016, T-017, plus the BUSY message once #88 merges. Branch `s5/mehta-r1-officer-fixes`. Was starting on the stack.
  - TIR-95 (Pillai): admin follow-ups plus Mehta's test notes from #82 and #84, branch `s5/pillai-tir95-followups`. Then TIR-103 (T-006 admin, T-007, T-009, T-012, T-013, T-014, T-017 admin).
  - TIR-104 (Sen): T-010, T-015, T-018 plus the #87 follow-ups, branch `s5/sen-r1-admin-layout`. Was in ApprovalsPage and i18n.
- Backlog from round 1: TIR-105 (open the source FIR or CDR line), TIR-106 (link page describes the two cases), TIR-98 (admin cannot withdraw own waiting change, D82).
- The round 1 stack still runs on `d7fe75b` for fix checks; it holds tester data (one access request, one confirmed link, one pending user), so round 2 needs a clean restart (about 285 s).

### Next (S5)
1. After the reset, resume Khan (#88 fixes, then TIR-100), Iyer, Mehta, Pillai, Sen with SendMessage. Dutta re-gates #88.
2. Ask the owner for merge OKs by PR number in one batch as reviews pass.
3. Round 2 (TIR-22): Joshi restarts the stack clean on the new main, records the SHA, briefs brand-new testers; then P5.3 final security and architecture review (TIR-23, Dutta).

## Session S4 (D63-D75), checkpoint 2026-11-28 (eighth)
- Stopped after `m4-apps` as the owner asked. Open PR: #69 (OPUS_HANDOVER.md, not from an agent; not merged, the owner decides).
- Linear project TraceX tracks P4 in detail (D66): TIR-17 to TIR-20, TIR-27 to TIR-43, TIR-84 to TIR-95. Update it at each checkpoint (CLAUDE.md).
- Merged into `main` in S4 (owner OKs D67, D68; clean reviews; CI green on current main): #41-#45, #47-#68, #70, #72. Officer app complete (#49). Admin panel complete: shell (#48), uploads/runs/thresholds (#53), review queue (#55, #61), approvals (#59), users and roles A5 (#65), activity log A6 (#66), network graph A8 (#70); admin screenshots and review fixes (#72).
- This checkpoint: #72 (Pillai, P4.4, TIR-20): 194 screenshots of every admin screen, EN and HI, 1280 and 375, plus zoom200, grayscale and keyboard-focus captures, on the seeded stack (API_PORT=18000), in `docs/design/screenshots/admin/` with a README (file table, fonts loaded, scroll width 375/375 on every -mobile file) and the capture scripts. Sen: CHANGES (9 blocking: admin body had the browser 8px margin and a serif fallback font, table caption shown as a second heading, Thresholds scrolled at 375, Hindi action buttons wrapped, rejected/undone link headed "Please check this link", phone menu filled the first screen, "(0)" counts while loading or after failure, case numbers broke in Approvals, no focus captures); Pillai fixed them in apps/admin (tests first) and retook every file; Sen APPROVE. Mehta: CHANGES (menu focus return), APPROVE after round 2. CI first failed on root eslint over the capture scripts; fixed in the scripts. Admin suite 827 tests. Sen's follow-ups in TIR-95. Ruling in D75.
- Earlier checkpoint: #70 (Pillai, P4.3f, TIR-35) network graph; rulings in D74.
- The owner's standing OK (D68) covers every remaining P4 PR once its reviews are clean and CI is green on current main.

### Next
- P5 per PLAN.md, in a new session and only when the owner says so.
- TIR-95 (Pillai, Sen reviews): queue case numbers break at the hyphen, A5 Hindi badge spacing, paging or "Show more" for long phone lists (queue about 14,000px, Hindi activity log about 22,000px), shorter phone header, capture the states the stack could not produce (matching running, server error, session ending, too many tries).
- TIR-94 (Sen, packages/ui): graph label clip at 375, edge words over labels, density at 150 nodes, RestrictedCard organisation line; then Pillai drops the admin's hand-built org stub section.
- Follow-ups from P4.3e: TIR-91 (Khan, Dutta gate: user changes checked at propose time: username 422, coverage old value recorded and approval refused if changed, one waiting change per user; until then a long-open user form can still send old coverage), TIR-92 (Khan: `event_group` filter on GET /audit and `case_number` on AuditCaseRef; then the Activity log uses them), TIR-93 (Pillai: "Change refused" tag on A5 rows).
- Later items: TIR-88 (Dutta F1-F3 after #60; Khan), TIR-41 (audit anchor reader), TIR-43 (upload failure reason codes), a `reopened` flag on queue items (Mehta's note on #57), empty "Seed data" heading in the runbook (Rao). Activity log names come from at most 1000 users (non-blocking).

### Leftovers
- Merged branches of #59-#67 and #70 deleted on GitHub. Agent worktrees of S4 reviewers (Mehta, Sen) and Pillai remain under `.claude/worktrees/`; Sen's screenshots for #70 are there, not committed. Branch of #72 deleted on GitHub; Pillai's worktree `agent-ac2b121663b114ab5` remains.
- `gh pr merge --delete-branch` tries to remove the local worktree that holds the branch; for #62 it failed half-way on `.t3/worktrees/Fable Run/t3-46afbc2b-...` (Permission denied; directory left without git metadata). Merge without `--delete-branch` and delete the remote branch with `gh api -X DELETE repos/<repo>/git/refs/heads/<branch>`.
- Agent worktrees under `.claude/worktrees/` hold branch names; do not reuse names. Branch `opus-5.5-phase-2-attempt-1` is kept as history.
- S4 lesson: agents stalled often ("no progress for 600s") during long test or docker waits. Brief agents to push after each step and never wait on one command more than 5 minutes (worked in P4.3f; in P4.4 Pillai stalled once in a fix round and resumed with SendMessage, pushed work intact).
## Session S3 (2026-11-21), on branch `opus-5.5-phase-2-attempt-1`
- Merged into the branch after review and green CI (D58): #31 Tier 2 (Naidu; Iyer review, phonetic floor rejected, D59), #32 Tier 3 + scorer `--defer` + kit 1.1 (Bose; Iyer approved, kit fixes K1-K3, D60), #33 case district from the FIR header (Bose, D61), #35 rarity needs a spelling match (Naidu, into #34), #34 P3.3 run context for providers, PER_NEAR_PHONE, MULTI_USER by `name_sim`, every AC with engine tests (Iyer; Fable reviewed), #36 scorer ignores refused steps + Neo4j district test (Bose), #30 FastAPI backend: Postgres model + migrations, DB roles, scrypt + JWT with refresh rotation, policy on all 57 routes, hash-chained append-only audit log, engine bridge with outbox and reconcile, compose with `migrate` service (Khan; Dutta APPROVE after one fix round, D62).
- Last CI on the full branch (PR #30 head after update): backend, data-kit, frontend, smoke all green.

## Where the engine stands after P3
- AC-01 worked scenario: three AUTO phone links at 100 and the Irfan person link AUTO 85.5 with real Tiers 1-3.
- `waiting.py` FAILING is empty for b01 and b02; the reference scorer is `ok: true` with nothing deferred; S3 non-links, S4 closed world and integrity, and trap checks hold. With HS-AC13 applied, EL-FX13-Q1Q2 is judged and passes.
- `default_providers()` = Tier2Provider, Tier3Provider; no catalogue item is pending.
- Known limits (safe side): ages compared as written (no case dates); oversized Tier 2 blocks skipped but not counted in the run record.

## Next
1. Before the demo (P6) at the latest, Khan: Dutta N3 (an empty engine store on restart must not mark every link WITHDRAWN), item 12 (missing audit anchor counts as BROKEN once the log has more than one row; verify cached, re-run at most once a minute; every route except `/health`, `/ready`, `POST /audit/verify` answers 503 while broken), N2 (refuse to start on `dev-only` secrets unless `TRACEX_ALLOW_DEV_SECRETS=1`), N1 (document the single-DB-login four-eyes limit; nightly verify matches each APPROVED change to its CHANGE_APPROVED audit row), nightly audit verify, runtime explanation-schema validation (minor).
2. P4 apps as in PLAN.md §5, in a new session. Contract consumers note: `CaseRef`, `EntitySummary`, `LinkSummary` now have open `*Base` schemas.

## Carried forward (not blocking)
- Sen: Hindi strings need a native-speaker review; checklist item 16 must be repeated on the real app screens; queue and approval i18n keys are listed in design-flows for the screen builders to add in both languages. A string for "a matching run is in progress, try again shortly" (409 RUN_IN_PROGRESS, D49) is needed in both apps.
- Rao: workspace packages under `apps/*` and `packages/*` were not audited for range pins.
- Naidu follow-ups (safe-side misses): family-note owners in parentheses, the Devanagari pronoun "उसका नंबर", a Devanagari name swallowing a following verb, a name directly after a locality with no comma, `M/s.` at a sentence end turning the next sentence's name into an ORG, landlines in CDR rows, `OrgMention` has no aliases field, a bare two-word suffix name without `M/s` ("Om Traders") reads as a PERSON. PR #23's final suffix-rule tightening was merged without a second look by Iyer (output on the small tier was identical).
- Bose: G-10 public-figure name check before demo readiness; replacing an uploaded case is a later Backend + Graph slice (files are immutable until then).
- Bose: G-10 public-figure name check before the demo-readiness checklist.

## Blockers
- None.

## Working notes for Fable
- 2026-11-29 usage rules adopted: at most 3 active agents; fresh agent for a different task or before resuming past roughly 250k tokens; one combined PR review; Security Reviewer only for auth/access/audit/data changes; screenshots limited to changed screens in English and Hindi at phone width; tester rounds after round 1 use 3 testers unless Fable identifies a coverage gap. Decision D85.
- 2026-11-29 model policy adopted: Opus only for tasks requiring high intelligence (core matching/scoring design or complex security/architecture review); Sonnet for normal implementation and review. Decision D86.
- Merging: sub-agents cannot run `gh pr merge` (permission check). Fable may merge only PRs the owner has explicitly OK'd by number; ask in one batch at each milestone. Force-push is blocked too: after a squash merge, rebase a stacked branch and push it as a new branch + new PR.
- Branch every PR from `main`, never from another open PR.
- Agents share one GitHub account, so GitHub approvals are not used; reviews are PR comments.
- Agents do not persist across sessions: re-hire each role with its ROSTER card and pointers to its merged spec.
- Local port 8000 is in use on this machine; use `API_PORT=18000` for local compose runs.
- A stray `python -m http.server` on 127.0.0.1:8765 may still be running from the design specimen check.
- Prettier is declared as `^3.3.3` in package.json (the lockfile pins it); CODEBASE_RULES wants exact pins. Give to Rao with his next task.
- Reviews: resume the same agent with SendMessage for re-reviews and fix rounds; it keeps its context and is much cheaper than a new hire.
- Do not `cd` into an agent worktree from the main session; use `git show origin/<branch>:<path>`.
- Usage in S2: the 5-hour limit was hit four times mid-task (agents fail with a rate-limit error and keep their work; resume them with SendMessage after the reset). Roughly one window buys two Sonnet authors with fix rounds plus four or five Opus review passes. Checkpoint STATE.md before a window reaches about 80%.
- Opus agents with a very large context stalled repeatedly ("no progress for 600s"). What worked: tell the agent to push the branch at once, write one small file at a time, commit and push after each, put timeouts on commands, and open a draft PR rather than hold work back. Prefer a fresh hire per task over resuming an agent past about 400k tokens.
- A subagent whose branch was merged and deleted cannot be resumed (its worktree is gone): hire a fresh one with the role card.
- Merges: keep asking the owner by PR number in one batch (D53); the owner answers quickly with "yes, merge them". Use `gh pr update-branch <n>` to bring a PR up to date with main before its final CI check. `gh pr merge` can fail with a transient GraphQL error: check the PR state and retry.
- Always re-run a PR's CI on top of current main before merging when other PRs landed since its review: #21 passed alone and failed in combination (D56).
- Leftover Neo4j containers from reviews may be running (`docker ps`); agents were denied permission to remove containers that were not theirs.
- Review pattern that worked: when adversarial review keeps finding holes in a deny-list, switch the author to an allow-list (closed patterns) instead of another patch round.
- Authors built against specs without seeing each other's output; have the reviewer run one against the other before approving.

- S3: a `gh pr checks --watch | tail` chain does not stop on a network drop; #36 merged while data-kit was still pending (it then passed). Read the check result itself before every merge.
- S3: the network to GitHub dropped twice and both running agents stalled ("no progress for 600s"); resume them with SendMessage, their pushed work survives.
- S3: an agent that keeps re-sending the same hand-back while "waiting on its own background work" can be stopped with TaskStop once its work is pushed.

- S5: never run `taskkill /IM node.exe` or any command that kills all Node processes; it stopped other agents' servers. Kill only processes you started, by PID.
- S5: the repo does not allow auto-merge; watch the PR and merge by hand after the checks pass.
- S5: disjoint-file PRs with the owner's OK may merge in one batch; check CI on main after the batch (D81).
- S5: the weekly usage limit stopped every agent at once (Sonnet and Opus). Checkpoint before long waves.

## Open questions for the owner
- None.

## Resume prompt (paste into a new session in this folder)
> You are Fable, CEO / Project Lead / CTO of TraceX. Read STATE.md, then PLAN.md §4–5, ROSTER.md and PROTOCOLS.md. Do not re-read the source document or PPT unless a task needs a section. Check usage, then continue from "Next" in STATE.md, delegating to the roles in ROSTER.md. Keep updates to me brief; checkpoint STATE.md, commit and push before limits run out.
