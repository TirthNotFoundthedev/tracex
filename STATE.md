# STATE

Last updated: 2026-12-11, session S5, P5 day 9. P5 is done: P5.1 round 1 and fixes, P5.3 final review (3 rounds, THUMBS UP, `qa/p5-arch-review/ROUND3-opus.md`), P5.2 small round 2 (`qa/round-2/summary.md`, tickets T-019 to T-029; the two major ones fixed). Merged into `main` with the owner's OK: #130-#176. No PR open. Decisions D102-D115. Next: P6 demo readiness (PLAN.md 6.1 to 6.3) when the owner says so; backlog TIR-140 to TIR-144.

## UI redesign, checkpoint 2026-12-24 (D116)
- Both apps and `packages/ui` are redesigned on branch `t3/modernize-officer-ui`, as the owner asked: first version by Opus 5.6, three reviews by Codex gpt-6.3-astra (usability 5/10, craft 6/10, accessibility 6/10), then a rebuild from the findings by Opus 5.6. The rebuilt version has not had a new review.
- Unit tests, type checks, lint and builds pass locally. PR #179 fixes the desktop queue spacing after CI showed only five complete rows. The fresh local Playwright run met the six-row requirement and finished with 14 ordinary passes and one expected failure for phone queue density (T-010).
- Seen on the way, not changed: `GET /audit` takes about 2.5 seconds on the small demo set and longer under load; the API answered `INTERNAL` a few times when many pages loaded at once.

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

## In progress (S5, D77-D96), checkpoint 2026-11-30 (third): owner asked to end work here
- The owner lifted the stop on 2026-11-30 and asked to end the work at the next checkpoint. No agent was stopped. This is that checkpoint; nothing new is started.
- 2026-12-02: P5 Day 3 admin browser walk added on `s5/day3-e2e-admin-walk`. Two clean-seed runs each completed 13 ordinary tests plus the scoped T-010 phone-density expected failure. The seed had 124 waiting links, so the T-007 fallback and TIR-122 seed note were not needed. PR and CI checks are pending.
- Merged since checkpoint 2, each with the owner's OK by number: #102 (TIR-102 officer fixes), #108 (TIR-103 admin fixes), #106 (TIR-100 hidden matches as one marker), #107 (TIR-112 setup code reissue), #109 (TIR-101 ruleset 1.2), #111 (TIR-114 masks phones with spaces or dashes, ORG and VEHICLE links too), #113 (hotfix, below), #112 (TIR-104 admin layout, replaced #105), #114 (TIR-115 "Set your password" on both sign-in pages). Linear: TIR-100, 101, 102, 103, 112, 114 Done.
- Main went red after #107 (frontend typecheck and smoke): #107 added the `SETUP_REISSUE` change kind and #108 added `auditWords.ts`, which needs every kind. Each PR was green alone. Hotfix #113 (3 lines) fixed it with the owner's OK; main is green on 4e62a2f (#112); the run on c87517c (#114) was still running at this checkpoint. Since then every merge goes through `merge_strict`: the branch must contain current main and all four checks must pass on that head (D93).
- Merged on 2026-12-02 with the owner's OK by number, through `merge_strict`: #115 (TIR-115 setup code shown once to the approver; Linear TIR-115 Done), #116 (checkpoint 3 docs) and #69 (old Opus handoff doc). #110 was closed earlier. No PR is open from before this date.
- Backlog: TIR-117 (rarer phone and account forms in free text: 4+ separators, other dash characters, spaced non-ASCII digits, `reason_text` unmasked in link history and queue, spaced account numbers, a database test for ORG links), TIR-118 (ruleset 1.2: admin-run version test, old 1.1 text in spec and kit README, Hindi `relative_name.none` text), TIR-105, TIR-106, TIR-98, TIR-111, TIR-113, TIR-116. #112 left T-010 and T-015 part done: grouping links about one phone number, a summary of top links, search and an explanation of repeated rows in Approvals, phone numbers wrapping mid-number, "All states" reading like Indian states, reason text only on hover on desktop. Filed as TIR-119.
- The round 1 stack data is dirty and runs an old build; round 2 needs a clean restart on the new main.

### P5 progress since 2026-12-02 (D97 to D101)
- Merged 12-02 to 12-04: #117 (plan), #118 (regression coverage list), #119 and #120 (round 1 regression tests, backend and apps), #121 (linter rules for the round 1 bug types), #122 and #123 (Playwright walks, officer and admin), #124 (PR template and guide).
- Saturday 12-05, round 2 (TIR-22): stack restarted clean on main 01993cf (compose project `tracex-r2`, API port 18000, small tier, 122 cases, run acad9cb5: auto 42, waiting 124). Two Sonnet testers; reports gave TIR-123 to TIR-127. Fixed and merged with the owner's OK: #126 (TIR-123 and TIR-124: real case numbers in reasons, no leak found, D99), #127 (TIR-125: access request reason checks, D100), #125 (TIR-126 and TIR-127: admin screens). Dutta's gate PASS on #126 and #127. Details in D101. Linear TIR-123 to TIR-127 Done.
- CI: main df193ff green. The #126 merge run (aa33ca3) failed smoke on a flaky e2e test (T-014 setup code); TIR-128, fix in progress.
- Backlog added: TIR-128 (flaky test), TIR-129 (test gaps from the reviews; refusal page link back to the officer app; P6).
- The `tracex-r2` stack runs the OLD build (01993cf). Rebuild on current main before the Sunday re-run.

### Next (S5): the 5-day P5 plan (D97)
Rule: one action per step; at most 3 agents at once; Gemini 4 Hydrogen (high) for low-opinion work, Sonnet for login, access, audit and data work and for all reviews; every merge needs the owner's OK by number. Wed and Thu are light; Fri, Sat and Sun carry the weight.
1. **Wed 2026-12-02 (light).** Write this plan; TIR-115 Done in Linear (done). One Gemini agent lists which of the 18 round 1 bugs (T-001 to T-018) already have an automatic test: `qa/round-2/regression-coverage.md`.
2. **Thu (light).** Write the missing regression tests: backend (Sonnet: access, audit, matching) and frontend (Gemini: screens, wording).
3. **Fri (heavy).** Three Gemini agents: new linter rules for the bug types of round 1, a browser walk for the officer app, a browser walk for the admin app. All run in CI after that.
4. **Sat (heavy).** Joshi restarts the stack clean on the new main and records the SHA. Round 2 (TIR-22) with 2 fresh testers on Sonnet (officer app and hostile user; admin app and senior officer). Fable sorts the tickets. Two fixers: Gemini (wording, layout) and Sonnet (login, access, data, matching).
5. **Sun (heavy).** Re-run the walks and regression tests. P5.3 final security and architecture review (TIR-23, Dutta, one combined pass; add the TIR-118 note on modifier flags over all cases). Fix what it finds. P5 checkpoint. Owner OK to close P5, then P6.
If round 2 finds many bugs, the Sunday review moves to Monday; tell the owner on Saturday evening.
Before the demo (P6): TIR-111, TIR-113, TIR-116, TIR-117, TIR-118, TIR-119, and Khan's older items (empty store on restart, audit anchor, dev-only secrets) from the S3 list below. Retake the admin screenshots (Pillai and Mehta added files; the README says so).

### P5.3 final architecture review (TIR-23), checkpoint 2026-12-10
- Round 1 (7 divisions) and round 2 (connections C-BACK and C-FRONT, Codex and Sonnet each) done: 11 reports. Plan and status: `qa/p5-arch-review/FIX-PLAN.md`. Decisions D102-D114 (D105-D107 engine and entity rules; D108 one link-strength rule; D109 batch IDs in sessionStorage; D110 setup code in memory only; D111 review queue reads only the open list; D112 `DECISIONS_NOT_DELIVERED`; D113 decision guard; D114 upload failure wording).
- Codex hit its ChatGPT usage limit; the owner chose Sonnet (medium) as fixer and reviewer. On 2026-12-09 the owner allowed Codex gpt-6.1-terra again; its runs crashed twice with a connection error ("Bad Request"), so unfinished Codex work was taken over by Sonnet.
- Merged into `main` with the owner's OK: #130-#169, one at a time, branch updated first, 4 green checks each (2026-12-10: #169 docs, #156, #159, #167, #160, #161, #166, #168, #163, #164, #157, #158, #162, #165). Conflicts in test files (#167, #161, #164, #162) and in `AlsoAppears.tsx` (#165) were resolved by keeping both sides. Linear TIR-130 to TIR-139 done.
- Backlog (Linear TIR-140 to TIR-142): make `expected_updated_at` required after admin sends it; admin Users page proposal summary; run inside the request; document label in the shared UI kit; minor engine items.
- Final walk (2026-12-11): stack rebuilt from main, Playwright 15 of 15 green (T-010 stays an expected failure). Screenshots (D98) merged in #171. The walk found one real defect: the Proposed/Now boxes and `.officer-fact` pushed the page past 375px with a long unbroken name; fixed in #172 (real-browser e2e fails on old CSS, passes on the fix).
- Round 3 (Opus 5.5 low): THUMBS UP. Not verified by the judge (read only through decisions or not line by line): G1 #135 code, G4 intake, G6 tooling, G10 UI kit, engine tie choice on identifier edges (BACK-codex X1), `Decimal` thresholds (BACK-sonnet), `close_grant` audit when 0 rows moved, retry of skipped links only. New small items for the backlog: admin must show failed checks on every link state like the officer app (TIR-141); `expected_updated_at` sent as a number gives 409, not 422 (TIR-140); Hindi phone Sign out wraps (TIR-141).
- P5.2 small round 2 (2026-12-11, one new Sonnet tester, both apps, EN and HI, 1280 and 375): 11 new tickets (0 blocker, 2 major, 9 minor), old tickets T-001 to T-018: 16 fixed, 2 still open (T-007 confirm is one click, T-013 audit Item column). Verdict: fit for a demo with fixes. Major T-019 (setup code lost on Back to the list) fixed in #175 (code held in memory with an "I have sent the code" button). Major T-020 (two different names offered as Possible, page said "Nothing found against this link") fixed in #176 with D115: a NAMES check on person links, shown not counted (AGREE >= 0.80 and two real words each; PARTIAL; DIFFER < 0.50; NO_DATA; hidden from viewers who cannot see one case). Four review rounds on #176; no score, band or state changed on b01 and b02. Report in #174.
- Backlog: TIR-143 (minor round 2 tickets T-021 to T-029, T-007, T-013, and the decision buttons whose wrapped text is taller than the button at 375px on the officer Why-linked page, also on main: fix before the demo), TIR-144 (names check hardening: more title words, repeated words, placeholder names; owner question: same first and last name with different middle names reads "alike"), TIR-140 to TIR-142. Not covered by round 2: Also appears in paging with more than 50 links, graph edge clicks in the picture, review-queue Show more, the demo-size seed.
- Next: P6 demo readiness (runbook, seed script, architecture overview, API doc current; then tag `v1.0-demo`) when the owner says so. Suggested first: fix the 375px decision buttons (TIR-143) and the two open old tickets T-007 and T-013.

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
- S5: a rebase that needs force-push goes to a new branch and a new PR; close the old PR. An owner OK is by PR number, so a replacement PR needs a new OK.
- S5: Khan-made minimal admin edits (audit event types and groups) are needed to compile when the API adds enum values; Pillai rewords later.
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
- S5: before every merge, update the branch to current main and wait for all four checks on that head (D93); two PRs that were green alone broke main once. `gh pr update-branch` only merges main in (no force-push); an author resolves a conflict with a normal merge and push, and a broken test file after a merge must be re-run before the push.
- S5: the weekly usage limit stopped every agent at once (Sonnet and Opus). Checkpoint before long waves.

## Open questions for the owner
- OK to merge #115 by number when its checks and the hint-fix check are done.

## Resume prompt (paste into a new session in this folder)
> You are Fable, CEO / Project Lead / CTO of TraceX. Read STATE.md, then PLAN.md §4–5, ROSTER.md and PROTOCOLS.md. Do not re-read the source document or PPT unless a task needs a section. Check usage, then continue from "Next" in STATE.md, delegating to the roles in ROSTER.md. Keep updates to me brief; checkpoint STATE.md, commit and push before limits run out.
