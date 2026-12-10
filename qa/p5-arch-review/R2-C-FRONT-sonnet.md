# R2 C-FRONT (Claude Sonnet 5.5)

Verdict: SERIOUS PROBLEMS

Scope read: D3-D7 round 1 reports, then both sides of each seam. Read only; no tests run (no installed Vitest, no Docker). Contract shape is well guarded (backend `test_contract_conformance`, `check:api` in both apps). The failures below are semantic: codes, headers, ordering, sync versus async, who owns a rule.

## Connection findings (most severe first)

### X1 [blocker] The sign-in race is one bug in two copies, and the API cannot detect a replay

Seam: D4 ↔ D5 ↔ D3
Where: `apps/admin/src/api/session.ts:63,81-95,130-132,147-153` and `apps/officer/src/api/session.ts:58,76-91,120-122,135-141` (copies); `apps/admin/src/api/client.ts:71`, `apps/officer/src/api/client.ts:69`; API side `backend/tracex_api/routers/links.py:149-190` (`_decide` trusts whatever token arrives).
Problem: The root cause is that there is no shared client package. `session.ts`, `http.ts`, `client.ts` and `resultKeys.ts` are copy-pasted into both apps and are already drifting (officer maps `BUSY`, admin does not; admin has FormData, `endLocally`, 202; the `unavailable` shape differs). Both copies have the same flaw: `tokens` and `inFlight` are module-level state with no sign-in generation. Concrete chain: officer A starts `POST /links/L/confirm`; A signs out and B signs in; A's request gets 401; `refreshAfter(failedTokenA)` sees `tokens.access !== failedToken` and returns B's token, so A's POST is resent under B. The API has no way to tell. `_decide` accepts it, writes `LINK_CONFIRMED` with B as actor, and B never saw the link. The audit log, which is append-only and signed, now holds a false attribution. Second chain: A's `rotate()` is still in flight at sign-out. It gets 401 (the logout already revoked the session) and calls `clear()` unconditionally (`session.ts:95` / `:91`), which wipes B's fresh tokens. Third: B's first 401 reaches `inFlight ??=` and joins A's old refresh promise, so B gets A's result.
Fix: Create `packages/api-client` (session with a generation counter, `send`, `toResult`, result kinds, generated types once). Bind every request, retry and refresh to the generation. `rotate` clears only if the generation is unchanged. Retry only with a rotated token of the same generation. Delete both copies. A decision request should also carry the user it was built for if cheap (`X-Acting-User`, compared by the API); at least the client must never resend a mutation across a generation. Owner: new shared package, then D4/D5 thin wrappers.

### X2 [major] Sign-out after the access token expires never revokes the session

Seam: D4/D5 ↔ D3
Where: `apps/admin/src/api/session.ts:130-139`, `apps/officer/src/api/session.ts:120-129`; `backend/tracex_api/routers/auth.py:336-344` (logout needs `authed_ctx`); `backend/tracex_api/config.py:73` (access token 15 minutes); `contracts/openapi.yaml:229-248`.
Problem: `signOut` clears tokens, then sends one `/auth/logout` with the old access token. If the tab sat idle more than 15 minutes (the shared-workstation case the apps care about), the call gets 401 and is dropped. The server session is not revoked, the refresh token stays valid for up to 8 hours, and no `AUTH_LOGOUT` audit row is written. The contract says logout "marks the session dead"; the client cannot make that true after expiry.
Fix: `signOut` should refresh once on 401, then log out with the new token. Alternative on the API side: let `/auth/logout` accept the refresh token as the credential. The shared client owns the first option.

### X3 [major] The audit safety pause locks out the one person who can end it

Seam: D3 ↔ D5 (and D4)
Where: `backend/tracex_api/main.py:36,197-203` (`GATE_EXEMPT` has only health, ready, `POST /audit/verify`); `backend/tracex_api/routers/auth.py:252,336` (refresh and logout are gated); `apps/admin/src/api/session.ts:93-99` (a 503 on refresh keeps the session but keeps the expired token); `apps/admin/src/pages/AuditPage.tsx:145`; `contracts/openapi.yaml:2194-2199`.
Problem: While the gate is closed every route answers 503, including `/auth/refresh` and `/auth/login`. `POST /audit/verify` is exempt, but it still needs a valid Bearer token. After at most 15 minutes the admin's token expires, refresh returns 503, the client maps it to `safetyPause`, and the Verify button answers "paused for a safety check". Nobody can sign in to verify. Only the 60-second tail recheck can reopen the gate, which is the weak path of D3 F3.
Fix: Exempt `POST /auth/refresh` (and logout) from the gate, or let `/audit/verify` accept a refresh token. API owns it; the client needs no change.

### X4 [major] `POST /matching/runs` is contracted as async 202 but runs inside the request

Seam: D3 ↔ D5 ↔ D7 (nginx)
Where: `backend/tracex_api/routers/admin.py:255-262` (202) and `:330-390` (`run_matching`, persist and completion all inside the handler); `contracts/openapi.yaml:1457-1464`; `apps/admin/src/pages/MatchingPage.tsx:49-106,111-121` (poll loop, "slow" notice); `docker/app-nginx.conf:19` (`proxy_read_timeout 120s`).
Problem: The admin screen is built for "started, then poll `getMatchingRun`". The real API answers only when the run has finished, so the polling path never runs in practice and the 3-second poll fires once after completion. A run longer than 120 seconds ends in an nginx 504, which `toResult` maps to `serverError` ("server problem"). The API keeps working and the run may succeed or fail behind that message. The page only reloads runs on `tryAgainShortly`, so the reviewer sees a failure for a run that is still going. During the run, link decisions answer 409 `RUN_IN_PROGRESS` (`links.py:181-182`).
Fix: Make the handler return after the `RUNNING` commit and run the engine in a worker thread (also fixes D3 F9 and the in-process risks), or change the contract and UI to say the call blocks. Pick one; the contract and the UI must match. On `serverError` or 504 the UI should reload the run list.

### X5 [major] Explanation wording: `checks` never reach a screen, and unknown keys vanish

Seam: D2/D3 ↔ D6 ↔ D4/D5
Where: `contracts/explanation.schema.json:125-130` (`checks`), `:561`, `:1420` (open key patterns `match.evidence.*`, `match.check.*.*`); `packages/ui/src/i18n/en.ts:149-162` (check strings exist); `apps/admin/src/explain.ts:129-139`, `apps/officer/src/lib/explain.ts` (`panelContent` reads `support`, `against`, `gates` only); `apps/admin/src/explain.ts:75-84` (`renderTemplate` returns `undefined` for a key not in the shared catalog and `defined()` drops the line).
Problem: (1) Neither app reads `explanation.checks`, so "Could not check the bank: not written in one or both cases" (TIR-101) is never shown. A reviewer confirming a SUGGESTED link is not told which conflict checks could not run, which is exactly the "a wrong link is not acceptable" case. The catalog strings are dead. (2) I compared every `template_key` const in the schema and in the engine with the catalog: today all are present in en and hi. But the schema pattern admits any new `match.evidence.*` key, the API validates the schema only, and no test checks keys against the catalog. A new key is silently dropped, and a dropped `against` item shows "Nothing found against this link."
Fix: Render `checks` in the shared `ReasonList` area (kit owns the component, apps pass the strings). On an unknown key show a neutral line with the key rather than dropping it. Add one test that walks schema keys, engine keys and both catalogs.

### X6 [major] The two apps show different strength for the same link row

Seam: D4 ↔ D5 ↔ D6
Where: `apps/officer/src/screens/AlsoAppears.tsx:41,49` and `apps/officer/src/screens/WhyLinked.tsx:241` (`state === "SUGGESTED"` means "possible"); `apps/admin/src/strength.ts:13` (`strengthOf(state, band)`); `CODEBASE_RULES.md:71`; `DECISIONS.md:96` (D90); `packages/ui/src/components/strength.tsx` (kit has the `Strength` type, no mapping).
Problem: A HIGH-band link waiting for review (gate failed) reads "Strong match" in admin and "Possible match" in the officer app. The rule says strength follows band; only admin follows it, and the helper lives in one app, so the rule is prose only. This extends D4 F1 (see below).
Fix: Move `strengthOf` into `packages/ui` (next to `Strength`) and add the lint or test that bans comparing to `"SUGGESTED"` for strength. Both apps import it.

### X7 [major] The decision guard covers state only; the audit row cannot show what the officer saw

Seam: D4/D5 ↔ D3 (and D2)
Where: `contracts/openapi.yaml:3134-3153` (`expected_state` optional on both bodies); `backend/tracex_api/routers/links.py:157-161` (`isinstance(expected, str)`; absent means no check), `:182-206` (audit detail has `previous_state` and `new_state` only); `apps/officer/src/screens/WhyLinked.tsx:47-55,80-86,307`; `apps/admin/src/pages/LinkPanel.tsx:186`; `contracts/openapi.yaml:2919` (`updated_at` already on `LinkSummaryBase`).
Problem: A matching run can rescore or re-evidence a link and keep it `SUGGESTED`. Detail and explanation are two reads (D4 F2), and Confirm sends `expected_state: SUGGESTED`, which still matches. The decision is stored with no record of the score, `updated_at` or thresholds version that was on screen. The guard is also opt-in: a client that omits the field skips it.
Fix: API: make `expected_state` required, add `expected_updated_at` (the detail's `updated_at`; the explanation payload should carry the same value), compare it under the row lock (`links.py:164-167`) and write both into the audit detail. Both apps already hold `detail.updated_at`.

### X8 [major] `409 BUSY` and a stuck outbox are reported as other things

Seam: D3 ↔ D5 ↔ D4
Where: `apps/admin/src/api/http.ts:65-70` (`BUSY` becomes plain `conflict`, no `Retry-After`); `apps/admin/src/pages/ApprovalsPage.tsx:814-823` (`maybeApproved` fires for any `conflict` whose code is not one of three); `backend/tracex_api/context.py:586`; `backend/tracex_api/routers/admin.py:279-283`; `packages/ui/src/i18n/en.ts:47`.
Problem: (1) Approving a `USER_CREATE` or `SETUP_REISSUE` under lock contention gets `BUSY` (nothing applied). Admin turns it into `conflict` with code `BUSY`, which is not "known", so the approver is told the answer may have been lost and to ask for a new setup code. No code exists; a reissue for a user that was never created is proposed. This extends D5 F4. (2) `start_run` raises `RUN_IN_PROGRESS` when decisions are unacknowledged but the engine is unreachable (`admin.py:281-283`). The UI says "A matching run is in progress" and `refresh()` then finds no `RUNNING` run. The message is false and never clears while Neo4j is down (extends D3 F6).
Fix: Shared client maps `BUSY` to a retryable kind with the delay; `maybeApproved` must exclude it. API uses a distinct code for "decisions waiting for the engine".

### X9 [major] The entity read's 50-link cap has no truncation signal and counts hidden states

Seam: D3 ↔ D4
Where: `backend/tracex_api/routers/cases.py:228-231` (`[:50]` over every non-WITHDRAWN state, newest first); `contracts/openapi.yaml:2828-2832` (`maxItems: 50`, no cursor or flag); `apps/officer/src/screens/AlsoAppears.tsx:18,163` (client drops REJECTED and UNDONE after the cut); `backend/tracex_api/policy.py:15`.
Problem: For a phone with many rejected links, the newest 50 can all be REJECTED or UNDONE. The screen filters them and shows "nothing" (`also.empty`) while the summary `count` (VISIBLE states only) says there are connections. This extends D4 F4: it is a contract problem, not only a missing pager.
Fix: API filters to `VISIBLE_LINK_STATES` before the cut and the entity read returns a `truncated` flag or a total; the officer loader then pages `listLinks`.

### X10 [minor] Upload failures lose their reason between API, nginx and admin

Seam: D3 ↔ D5 ↔ D7
Where: `backend/tracex_api/routers/admin.py:43,175-180` (20 files, 2,000,000 bytes each, 422 `files` with `too_many` or `too_large`); `backend/tracex_api/config.py:75`; `docker/app-nginx.conf:7` (`client_max_body_size 10m`); `apps/admin/src/pages/UploadPage.tsx:25-29,107,116-122` (field codes are ignored; only the field name is kept).
Problem: A 3 MB file gets 422 `files`/`too_large`; admin shows "Please fill in: Files". Five files of 2 MB hit nginx's 10 MB body cap first and answer 413, which `toResult` maps to "server problem". The 2 MB limit is checked nowhere in the browser.
Fix: Admin maps the field code to its own message and checks per-file size; align the nginx cap with 20 × limit or lower the API count.

### X11 [minor] Shared logic is duplicated and already drifted (explanation adapter, phone, document codes)

Seam: D4 ↔ D5 ↔ D6
Where: `apps/admin/src/explain.ts:20-44` vs `apps/officer/src/lib/value.ts:3-23` (`groupPhone`, `titleCase` twice; admin accepts `0` + 10 digits, officer only 10 digits); `apps/officer/src/lib/explain.ts:58-69` (`DOCUMENT_WORDS` map outside the i18n files) vs `apps/admin/src/explain.ts:96-99` (raw `BANK`, `NOTE` codes shown); admin keeps case numbers unbreakable, officer does not; `apps/*/src/api/schema.d.ts` (4,596 lines, byte-identical twice).
Problem: The same number or source renders differently per app. The shared kit has the panel but not the adapter that feeds it. A fix to one copy (for example the D4 F8 identity fix) misses the other.
Fix: Put the payload-to-panel adapter, `groupPhone`, `titleCase` and document labels in `packages/ui` (or the new api-client package) with a `showNumbers` flag. Generate `schema.d.ts` once.

### X12 [minor] Contract constants are hand-copied; `thresholds` are typed looser than the client

Seam: D3 ↔ D4/D5
Where: `apps/officer/src/api/client.ts:34-40` (10/500), `apps/admin/src/api/client.ts:81-82` (3/1000), `:41` (200) vs `contracts/openapi.yaml:3123,3150,3224,3244`; `apps/admin/src/pages/ThresholdsPage.tsx:32` (integers only) vs `contracts/openapi.yaml:3636-3643` (`type: number`).
Problem: Nothing ties the copies to the contract. `high_min` accepts fractions in the contract but the only UI sends integers. So D3 F1 can only be reached by a non-UI client, which lowers its practical reach but not the contract defect.
Fix: Declare `integer` (or `multipleOf: 0.1` and enforce it) in the contract; add a test that reads the min and max from the YAML.

### X13 [major] Cross-boundary flows with no test

Seam: D7 ↔ all
Where: `e2e/` has 8 walks (`e2e/admin/*.spec.ts`, `e2e/officer/*.spec.ts`); grep for upload, matching, logout or "Sign out", refresh, graph, audit, threshold, reopen, 409 finds nothing. `e2e/officer/t017-t008.spec.ts:26,35,45,59,93,128` skip or fixme (D7 F4); `.github/workflows/ci.yml:117-124` (seed goes through the real upload path but nothing asserts what it produced).
Problem: Untested: officer confirm, reject and undo (only admin does); the whole access loop (officer asks → senior approves → officer sees the link → decision closes the grant); sign-out and account switch with a request in flight (X1, X2); the audit pause and recovery (X3); upload → run → queue in the browser (X4); stale `expected_state` 409 (X7); `BUSY` (X8). `e2e/lib/data.ts:3-45` redefines API shapes by hand instead of importing the generated types.
Fix: Add four walks: officer decision both ways; grant loop across both apps; sign-out/switch with a delayed request (Playwright route delay); upload to queue. Import generated types in `e2e/lib`.

### X14 [minor] The graph banner says "closest"; the API orders by recency and UUID

Seam: D3 ↔ D6 ↔ D5
Where: `backend/tracex_api/routers/graph.py:93-115,121-124`, `backend/tracex_api/views.py:211` (`ORDER BY updated_at DESC`; nodes sorted by `(distance, id)`); `packages/ui/src/i18n/en.ts:187` ("Showing the 150 closest"); `apps/admin/src/pages/GraphPage.tsx:38,126`.
Problem: At depth 1 every node has distance 1, so "closest" means nothing; the 150 kept are the most recently updated, shown in UUID order, with no regard for strength.
Fix: API keeps strongest-first within a distance and orders by that; or change the banner to "Showing 150 of the connections."

## Round 1 findings extended or disputed

- **Extends D4 F3 and D5 F1:** one cause, two copies (X1). The API-side consequence (wrong actor in the audit log) is new; D5's "confirmed with mocks" understates it. Rating blocker for both.
- **Extends D4 F1:** the officer app contradicts CODEBASE_RULES.md:71 and D90 while admin obeys them; the missing piece is a shared helper (X6).
- **Extends D4 F2:** `updated_at` is already in the contract; the guard and the audit detail are the fix (X7).
- **Extends D4 F4:** the 50 includes hidden states and has no signal (X9).
- **Extends D4 F5:** admin already special-cases a lost answer (`maybeApproved`); officer does not. One shared "outcome unknown" result kind fixes both.
- **Extends D5 F4:** `BUSY` sends the approver to ask for a setup code that does not exist (X8).
- **Extends D3 F6:** the stuck-outbox state surfaces as a false "run in progress" (X8).
- **Extends D3 F1:** reachable only outside the admin UI today; the contract type is the smallest fix (X12).
- **Extends D3 F3:** the pause also blocks refresh, so recovery by an admin is not possible after 15 minutes (X3).
- **Extends D7 F4:** the missing-walk list is X13.
- **Disputes D6 F2 (severity):** the API caps the graph at 150 (`graph.py:93`, `le=150`) and admin asks for 150 (`GraphPage.tsx:126`), so the kit's own 150 cap drops nothing today. Latent, minor; the wrong "closest" claim is X14.
- **Disputes D5 F8 (one half):** the contract makes `total` required (`openapi.yaml:2608-2610`), so "a response omits the optional total" is a contract violation, not a client case. The all-or-nothing load state in the same finding is real.
- Confirmed, no change: D6 F7/F8 (kit-only), D4 F6/F9/F10, D5 F2/F3/F5-F7/F9/F10.

## Not reviewed

- Engine ↔ API internals (C-BACK scope). Live browser behaviour, Hindi rendering of the new strings, and the Vitest suites (not installed).
- Explanation `sides` and masking rules, `GET /audit` read filtering (D3 F10), assignment identity (D3 F8) as seen by the admin screens.
- Whether `max_upload_bytes` is overridden in compose; I used the config default.
