# R2 C-FRONT (Codex)

Verdict: SERIOUS PROBLEMS

## Connection findings (most severe first)

### X1 [blocker] Both clients retry work outside the sign-in that started it

Seam: D3 ↔ OpenAPI ↔ D4/D5
Where: `apps/officer/src/api/client.ts:58`, `apps/officer/src/api/session.ts:76`, `apps/officer/src/api/session.ts:120`, `apps/officer/src/api/session.ts:135`, `apps/admin/src/api/client.ts:60`, `apps/admin/src/api/session.ts:81`, `apps/admin/src/api/session.ts:130`, `apps/admin/src/api/session.ts:147`, `backend/tracex_api/routers/auth.py:269`, `backend/tracex_api/routers/auth.py:332`, `backend/tracex_api/routers/auth.py:338`, `backend/tracex_api/context.py:344`, `contracts/openapi.yaml:229`
Problem: Both copies use a changed access token as proof of a refresh, share one refresh promise across sign-ins, and publish refresh results without checking who started them. An outstanding request can be retried under a subsequent operator and attributed to that operator by the API. Sign-out also discards the result of its access-token-only logout request. If the access token has expired, authentication returns 401 before revocation, so the session remains live and an outstanding refresh can sign the app back in.
Fix: Both apps should use one session and request layer with a generation per sign-in. Bind refresh, retry, response delivery and session expiry to that generation. The API and contract should let the client revoke the same session when its access token expires and serialize revocation with refresh rotation. A logout failure must leave the local session cleared and distinguish local sign-out from confirmed server revocation.

### X2 [blocker] A confirmed decision can be recorded against evidence the officer never saw

Seam: D4/D5 ↔ OpenAPI ↔ D3 ↔ D2
Where: `apps/officer/src/screens/WhyLinked.tsx:47`, `apps/officer/src/screens/WhyLinked.tsx:307`, `apps/officer/src/api/client.ts:96`, `apps/admin/src/pages/LinkPanel.tsx:90`, `apps/admin/src/pages/LinkPanel.tsx:186`, `contracts/openapi.yaml:3135`, `backend/tracex_api/routers/links.py:175`, `backend/tracex_api/routers/links.py:185`, `backend/tracex_api/routers/links.py:195`, `backend/tracex_api/routers/links.py:207`, `backend/tracex_api/engine_bridge.py:441`, `backend/tracex_api/engine_bridge.py:638`, `backend/tracex_engine/matching/run.py:279`, `backend/tracex_engine/matching/decisions.py:52`
Problem: Both panels load detail and explanation separately. Even if those reads agree, a later run can add opposing evidence to a pair that stays SUGGESTED. The Officer sends only SUGGESTED on Confirm. The API checks state under the row lock, commits CONFIRMED with history and a LINK_CONFIRMED audit row, then delivers the decision to the engine with the same state-only guard. The audit row records the transition but cannot identify the reviewed evidence. The Officer shows success, a fresh Admin queue omits the confirmed pair, and a fresh explanation shows the newer evidence under CONFIRMED. Neither app can recover what supported the original click. Downstream views already open can lag as well.
Fix: The API should return one opaque revision across detail and explanation and require it under the decision lock, with the run admission guard held through the write. Bind the accepted revision to the decision history, audit and engine handoff. Both panels should enable decisions only for a coherent revision, reload after a mismatch, and invalidate their originating views after a successful decision.

### X3 [major] Both explanation panels omit checks the engine performed or could not perform

Seam: D2 ↔ D3 ↔ D4/D5 ↔ D6
Where: `backend/tracex_engine/matching/checks.py:122`, `backend/tracex_api/views.py:502`, `backend/tracex_api/views.py:534`, `docs/specs/engine-matching.md:270`, `apps/officer/src/lib/explain.ts:125`, `apps/admin/src/explain.ts:126`, `packages/ui/src/i18n/en.ts:149`, `packages/ui/src/components/explanation.tsx:97`
Problem: The API includes permitted check outcomes and their sources. Both adapters render only scored reasons and failed gates. An exact phone match whose recorded owner names differ can show “Nothing found against this link” with no owner-name check, even though matching sent that outcome. Missing DOB data likewise looks the same as a comparison that found agreement. Both language catalogs contain all 29 literal schema template keys, so matching the keys alone misses the rendering gap.
Fix: Use one explanation adapter for both apps and render the API-filtered checks and G5 record references in the shared evidence components. Keep unscored outcomes distinct from scored opposition, and preserve the existing visibility filtering and support for older explanations. Check schema keys and required placeholders against both catalogs.

### X4 [major] Link paging changes what is visible and can skip rows

Seam: D3 ↔ OpenAPI ↔ D4/D5
Where: `contracts/openapi.yaml:33`, `contracts/openapi.yaml:365`, `backend/tracex_api/routers/cases.py:198`, `backend/tracex_api/routers/cases.py:228`, `backend/tracex_api/routers/links.py:68`, `backend/tracex_api/routers/links.py:83`, `backend/tracex_api/views.py:68`, `apps/officer/src/api/client.ts:90`, `apps/officer/src/screens/AlsoAppears.tsx:121`, `apps/admin/src/pages/ReviewQueuePage.tsx:221`, `apps/admin/src/pages/ReviewQueuePage.tsx:450`
Problem: Switching Also appears in to the documented list route would give 404 for grant-only entity detail, even though detail contains the one permitted link. For ordinary entities, rejected and undone rows can consume slots in the detail array before the Officer filters them out. The list filters before paging. Its cursor and the review queue cursor encode offsets into live results, despite the contract promising a visible sort position. If the first row is decided between requests, the next page can skip the first remaining unseen row. On 422 for an expired cursor, Admin offers to retry the same cursor.
Fix: The API should define one active-link projection for detail and list, including the one-link grant case and a separate stub. Use a cursor anchored to the authorized sort position. Officer should page that projection and Admin should restart from the first page when a cursor expires.

### X5 [major] Matching starts polling after the real run has finished

Seam: D3 ↔ OpenAPI ↔ D5 ↔ D7
Where: `contracts/openapi.yaml:1457`, `contracts/openapi.yaml:1462`, `backend/tracex_api/routers/admin.py:278`, `backend/tracex_api/routers/admin.py:328`, `backend/tracex_api/routers/admin.py:380`, `backend/tracex_api/routers/admin.py:385`, `apps/admin/src/pages/MatchingPage.tsx:69`, `apps/admin/src/pages/MatchingPage.tsx:78`, `apps/admin/src/pages/MatchingPage.tsx:108`, `apps/admin/src/pages/MatchingPage.test.tsx:76`, `apps/admin/src/pages/MatchingPage.test.tsx:96`
Problem: The route commits RUNNING, runs matching synchronously, and returns 202 with a terminal record on success. The initiating tab has no run ID while it waits and cannot show its running or slow messages. When the successful response arrives, the tab briefly shows “Matching is running” and needs another GET to discover a result it already received. An exception is sent as a generic request error after the API stores FAILED. The frontend tests model an immediate RUNNING response. The API also returns RUN_IN_PROGRESS when an unfinished decision prevents a run from starting, which leaves Admin reporting a running job with no job to poll.
Fix: Align the contract and API so the start request returns a durable run ID promptly and the per-run read reports completion or failure. Give an unfinished decision its own start-conflict code. Admin should also accept a terminal response directly, preserve the run ID across a transient poll failure, and clear the poll error on recovery.

### X6 [major] The upload picker advertises formats the API always fails

Seam: D5/D6 ↔ OpenAPI ↔ D3
Where: `apps/admin/src/pages/UploadPage.tsx:17`, `apps/admin/src/pages/UploadPage.tsx:184`, `apps/admin/src/pages/UploadPage.test.tsx:71`, `contracts/openapi.yaml:3494`, `backend/tracex_api/routers/admin.py:106`, `backend/tracex_api/routers/admin.py:185`, `backend/tracex_api/engine_bridge.py:53`
Problem: The contract and picker accept PDF, Word, Excel and images. A PDF receives a WAITING batch, then fails with UNKNOWN_FILE_NAME. The API recognises only five filename families with .txt or .csv extensions and reads UTF-8. The UI test treats a PNG as DONE, which the running API cannot return for that input.
Fix: API and product owners should settle the supported formats in one contract. If this release supports text and CSV, expose the filename rules before submitting, reject unsupported files at intake and align the UI fixtures. If the broader formats are required, the API must parse them and produce line-addressable sources before advertising them.

### X7 [major] Polling can treat an upload as complete before matching can use it

Seam: D5 ↔ OpenAPI ↔ D3
Where: `contracts/openapi.yaml:1359`, `contracts/openapi.yaml:1420`, `backend/tracex_api/routers/admin.py:76`, `backend/tracex_api/routers/admin.py:89`, `backend/tracex_api/routers/admin.py:216`, `backend/tracex_api/routers/admin.py:227`, `backend/tracex_api/routers/admin.py:297`, `apps/admin/src/api/client.ts:123`, `apps/admin/src/pages/UploadPage.tsx:86`, `apps/admin/src/pages/UploadPage.tsx:125`
Problem: Admin stops tracking when its rows show DONE. The API publishes that status before graph ingest and uses it to pick batches for the default matching run. A successful poll can therefore tell the operator a batch is done just before ingest fails or a run starts too early. Independently, polling only the newest 50 batches lets newer uploads displace a still-pending batch and end tracking without its terminal result.
Fix: The API should publish DONE only after the graph and entity mirror are usable and matching should select only those batches. Admin should track submitted batch IDs using the individual status route until a terminal response and surface transient polling failures.

### X8 [major] Decision feedback confuses retryable contention with a stale or completed write

Seam: D3 ↔ OpenAPI ↔ D4/D5
Where: `contracts/openapi.yaml:2174`, `backend/tracex_api/routers/links.py:214`, `backend/tracex_api/context.py:573`, `apps/officer/src/api/http.ts:66`, `apps/officer/src/api/resultKeys.ts:25`, `apps/admin/src/api/http.ts:65`, `apps/admin/src/pages/LinkPanel.tsx:151`, `apps/admin/src/pages/ApprovalsPage.tsx:816`
Problem: The contract promises BUSY only when the write rolled back. Link decisions still perform reads after committing, and the generic lock-error handler can return BUSY for an error in that phase. Admin treats BUSY as a stale decision or a possibly applied approval. Officer distinguishes it but both adapters drop Retry-After. A failed response after commit can also reach the Officer as “Nothing was changed.” The 403 and 404 mappings preserve the visibility distinction, and 422 field errors are carried separately.
Fix: The API should build the committed result before commit and keep subsequent delivery failures off the rollback response path. Both apps should share an HTTP outcome mapping that preserves the retry delay and distinguishes a guaranteed rollback from an unknown outcome. After an unknown outcome, reload the authoritative status before offering another write.

### X9 [minor] Both clients lose citation identity before rendering evidence

Seam: D3 ↔ D4/D5 ↔ D6
Where: `contracts/explanation.schema.json:232`, `backend/tracex_api/views.py:468`, `apps/officer/src/lib/explain.ts:96`, `apps/officer/src/lib/explain.ts:114`, `apps/admin/src/explain.ts:97`, `apps/admin/src/explain.ts:115`, `packages/ui/src/components/explanation.tsx:6`, `packages/ui/src/components/explanation.tsx:44`
Problem: Two case notes in the same case may both cite line 14. The API supplies different document IDs, but both apps deduplicate on the same display label and line, and the shared reason component accepts only one source per reason. A second supporting citation can disappear from the entire panel.
Fix: Keep case ID, document ID and source position in the shared adapter and UI model. Render every cited source with a distinct authorized document label where available.

### X10 [minor] One waiting link gets different strength labels in the two apps

Seam: D3 ↔ D4/D5 ↔ D6
Where: `DECISIONS.md:96`, `backend/tracex_api/views.py:665`, `apps/officer/src/screens/AlsoAppears.tsx:41`, `apps/officer/src/screens/WhyLinked.tsx:226`, `apps/admin/src/strength.ts:12`, `packages/ui/src/components/strength.tsx:25`
Problem: A HIGH-band SUGGESTED link that fails an automatic-link gate reads Strong in Admin and Possible in Officer. The shared badge takes a finished label, so each app can interpret the same API data differently.
Fix: Share the D90 strength mapping across clients. Express whether a decision is waiting separately, and keep failed checks visible wherever the explanation supplies them.

### X11 [minor] The graph's second cap drops the restricted marker from the text view

Seam: D3 ↔ D5 ↔ D6
Where: `backend/tracex_api/routers/graph.py:104`, `backend/tracex_api/routers/graph.py:119`, `apps/admin/src/pages/GraphPage.tsx:64`, `apps/admin/src/pages/GraphPage.tsx:83`, `packages/ui/src/components/graph.tsx:169`, `packages/ui/src/components/graph.tsx:344`
Problem: A response can contain 150 visible nodes plus the center's restricted marker and legitimately say truncated is false. Admin appends the stub as node 151. The kit clips it and its edge from both picture and list, then displays a generic truncation message. The reviewer loses a restricted connection the API explicitly returned.
Fix: The kit should keep all supplied entries in the text view. The Admin adapter should preserve the center's restricted marker in the picture or surface it next to the picture when the layout cap is reached.

### X12 [minor] The contract fails to enforce the setup code's one-response boundary

Seam: D3 ↔ OpenAPI ↔ D5 ↔ D7
Where: `backend/tracex_api/routers/changes.py:728`, `contracts/openapi.yaml:1825`, `contracts/openapi.yaml:1842`, `contracts/openapi.yaml:3894`, `apps/admin/src/api/schema.d.ts:1615`, `apps/admin/src/pages/ApprovalsPage.tsx:670`, `e2e/admin/setup-code.spec.ts:63`
Problem: The API sends the code on issuing approvals with no-store. The same optional setup property is accepted by the schema for ordinary reads and approvals. A regression omitting it on a successful create or reissue still validates, and Admin shows “approved” with no code or recovery message. The current browser walk covers the successful create and handoff.
Fix: Give the approval response its own schema requiring setup for issuing kinds and forbidding it on reads. Declare the cache header and validate the success response at the handoff. Keep the single response available in session memory until the approver can see it, with explicit recovery for a lost response.

### X13 [minor] Badge-only queue reads create audit entries for rows the reviewer never saw

Seam: D5 ↔ D3
Where: `apps/admin/src/pages/ReviewQueuePage.tsx:115`, `apps/admin/src/pages/ReviewQueuePage.tsx:130`, `backend/tracex_api/routers/queue.py:87`, `backend/tracex_api/routers/queue.py:108`, `DECISIONS.md:75`, `DECISIONS.md:77`
Problem: Loading the Waiting tab fetches a one-item page for all three tabs. Admin displays only those responses' totals, while the API writes REVIEW_QUEUE_VIEWED with each sampled link ID and its case references. The audit records a read of a rejected or undone item whose row never appeared.
Fix: Use the open list's total and load the other counts only when their tabs open, as Approvals does. If badges for unopened tabs are required, give the API an authorized count response with count-specific audit semantics.

### X14 [minor] CI exercises individual screens without asserting the cross-app decision outcome

Seam: D7 ↔ D3/D4/D5
Where: `.github/workflows/ci.yml:100`, `.github/workflows/ci.yml:122`, `.github/workflows/ci.yml:130`, `e2e/admin/review-queue.spec.ts:195`, `e2e/admin/review-queue.spec.ts:245`, `e2e/officer/t017-t008.spec.ts:109`, `e2e/admin/setup-code.spec.ts:65`, `backend/tests/api/test_decisions.py:38`, `apps/officer/src/api/api.test.ts:172`, `apps/admin/src/api/api.test.ts:132`
Problem: The Officer walk checks which actions appear. The Admin confirm and undo walk checks a queue result. No browser walk makes an Officer decision and checks both apps plus the decision audit row, or holds a decision across a same-state evidence refresh. The current walks also omit logout and account switching with requests in flight, page boundaries after a decision, upload and run polling recovery, and navigation before the one-time approval response arrives. Type regeneration checks the YAML against generated declarations, so those checks can pass with these behavior mismatches.
Fix: Add seeded, required assertions for an Officer decision through the API, engine-backed result and audit, then verify what both apps show. Add controlled delayed-response coverage for account changes, polling and setup handoff, and a fixture spanning a page boundary.

## Round 1 findings extended or disputed

- X1 extends D4 F3 and D5 F1. The duplicated client logic shares one cause, and the refresh/logout contract leaves revocation unconfirmed when the access token has expired.
- X2 extends D4 F2 and D3 F5. Even a coherent screen can send a stale decision after a completed same-state rerun. X2 also extends D5 F3 to stale projections beyond the graph panel.
- X4 extends D4 F4. The proposed list replacement needs grant parity and stable paging before it can preserve the same visible set.
- X5 extends D3 F6. Pending delivery is also exposed as a running job in Admin, which cannot identify or poll it.
- X7 extends D3 F9 and D5 F6. Correct polling alone can still terminate early because the backend reports readiness prematurely.
- X8 extends D5 F4 and D4 F5. The API itself can violate the rollback promise, which changes the fix.
- X9 extends D4 F8. Both apps lose the same document identity, and the kit's singular source model limits the remedy.
- X10 disputes the strength change claimed as a defect in D4 F1. D90 explicitly says CONFIRMED and AUTO read Strong. The conflicting labels are for HIGH-band links still waiting. D4 F1's observation about disappearing failed checks also applies to Admin.
- X11 extends D6 F2. The API already caps visible nodes, but the separately returned stubs still overflow the kit's list cap.
- X12 extends D5 F5. The shared response schema cannot verify issuance or enforce exclusivity even after the navigation race is fixed.
- X13 extends D5 F8. Besides coupling list and count failures, the count requests alter the audit trail.
- X14 extends D7 F4 from skippable seeded walks to missing cross-app assertions.

## Not reviewed

- Backend connections outside the decision and frontend-facing API paths, data-kit scoring, and standalone layout issues.
- Docker, browser walks and hosted CI were not run. Findings follow the checked-in code and contracts. The wording comparison used a read-only check of the schema and both catalogs.
