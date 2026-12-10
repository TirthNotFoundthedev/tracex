# R2 C-BACK (codex)

Verdict: SERIOUS PROBLEMS

## Connection findings (most severe first)

### X1 [blocker] Account evidence combines ownership from different banks

Seam: D1 ↔ D2
Where: `backend/tracex_engine/extract/text.py:319`, `backend/tracex_engine/extract/text.py:599` (intake), `backend/tracex_engine/graph/dedupe.py:112`, `backend/tracex_engine/matching/evidence.py:114`, `backend/tracex_engine/matching/run.py:224` (graph and matcher)
Problem: Two synthetic people with the same name each own an account with the same digits at different IFSCs. Each also has a hedged mention of the account at the other IFSC. The graph correctly keeps the two accounts separate per case. Matching pairs accounts by compatible IFSC, then collects ties from both pairs under the same digits and selects the strongest tie on each side independently. The resulting `SHARED_ACCOUNT` cites the two incompatible ownership statements and contributes a 50-point anchor. The production matcher returned an AUTO person link at 84.0 in memory.
Fix: Matching should choose the strongest supported **pair** of ties on an eligible identifier edge. Retain digit-only blocking and apply bank compatibility before selecting and citing the two ties.

### X2 [blocker] Upload can make Neo4j and Postgres disagree about who an entity ID names

Seam: D1 ↔ D2 ↔ D3
Where: `backend/tracex_engine/extract/case.py:67` (intake), `backend/tracex_engine/graph/builder.py:38`, `backend/tracex_engine/graph/order.py:12`, `backend/tracex_engine/graph/neo4j_store.py:75` (graph), `backend/tracex_api/routers/admin.py:106`, `backend/tracex_api/engine_bridge.py:131`, `backend/tracex_api/engine_bridge.py:152`, `backend/tracex_api/engine_bridge.py:405` (API)
Problem: The API allows notes to arrive before the FIR. In memory, `notes.txt` gave Irfan Qureshi ordinal 1, and uploading `fir.txt` afterwards gave that ordinal to Ramesh Kasana and moved Irfan to ordinal 2. Neo4j replaces the entity under ordinal 1 and retains its SAME_AS relationships. Postgres keeps Irfan's existing row under that engine ID and adds the incoming mentions to it. The same ID can now drive matching for Ramesh and map a resulting link to Irfan in Postgres. This extends D2 F1 to ordinary out-of-order uploads and the API entity mirror.
Fix: The graph writer should check prior mention ownership before publishing, under a per-case write guard. Preserve published IDs and allocate fresh ones for new groups. Reject any append that would change ownership until an audited replacement flow can handle it. The API should reject a mirror conflict before publishing the batch as ready.

### X3 [blocker] A withdrawn AUTO link stays live in Postgres

Seam: D2 ↔ D3
Where: `backend/tracex_engine/matching/run.py:302`, `backend/tests/engine/matching/test_rerun_and_decisions.py:365` (matcher), `backend/tracex_api/engine_bridge.py:316`, `backend/tracex_api/engine_bridge.py:365`, `backend/tracex_api/engine_bridge.py:396`, `backend/tracex_api/routers/admin.py:344` (API)
Problem: When an AUTO person link falls to Low, the engine deletes it and returns AUTO → SUGGESTED → withdrawn. The bridge compares both transitions against the same AUTO row, treats the second as divergence and tries to revert a missing Neo4j edge. The run still reports success. Postgres retains the AUTO link and any active grant, and records a divergence event in place of the demotion and withdrawal. This extends D3 F4 to a successful run with no failure or restart required.
Fix: The bridge should validate each record against the preceding state, apply the full sequence in one Postgres transaction, audit both steps and close grants at withdrawal. The engine should return the metadata needed to audit the demotion even after deletion.

### X4 [blocker] A starting API worker can release a live run's exclusion

Seam: D2 ↔ D3
Where: `backend/tracex_engine/matching/run.py:256`, `backend/tracex_engine/matching/neo4j_links.py:90` (matcher and link store), `backend/tracex_api/main.py:152`, `backend/tracex_api/engine_bridge.py:680`, `backend/tracex_api/engine_bridge.py:714`, `backend/tracex_api/routers/admin.py:312` (API)
Problem: Each worker's first reconcile marks every RUNNING row interrupted. With shared Postgres and Neo4j, starting worker B while A is still matching releases the unique RUNNING slot. Another run can acquire it while A continues writing edges. B has already audited A's interruption, and A can later overwrite that run status with success. This extends D3 F5 from competing admission checks to loss of exclusion after admission.
Fix: The API coordinator should hold a database-backed ownership lock for the entire run, through Postgres persistence. Startup must acquire the same lock before declaring an interruption or reconciling run effects. Use the same coordinator for decision admission.

### X5 [blocker] Upload-scoped runs leave old AUTO links using invalidated anchors

Seam: D1 ↔ D2 ↔ D3
Where: `backend/tracex_engine/extract/text.py:607` (intake), `backend/tracex_engine/matching/flags.py:38`, `backend/tracex_engine/matching/run.py:129`, `backend/tracex_engine/matching/run.py:171` (matcher), `backend/tracex_api/routers/admin.py:288`, `backend/tracex_api/routers/admin.py:330`, `backend/tracex_api/engine_bridge.py:306` (API)
Problem: Upload a note in a third case that identifies a different owner for the phone anchoring the AC-01 person link. In memory the new note raised `MULTI_USER`. A run limited to that case left the old link AUTO at 85.5 and emitted no transition for it. A full rerun demoted it to SUGGESTED at 49.5. The API derives scope from uploaded batches and only persists returned link changes, so the scoped run can complete and mark the batch matched while the old AUTO link and its audit history still show the previous assessment.
Fix: The matcher should re-evaluate existing machine-owned links whose evidence depends on changed corpus-wide flags, including links with both endpoints outside the upload scope. Until dependency tracking exists, recheck existing machine-owned links against the new corpus on each run. Keep new-candidate generation scoped to the requested cases.

### X6 [blocker] Upload line splitting can turn a hedged statement into ownership

Seam: D1 ↔ D2 ↔ D3
Where: `backend/tracex_api/routers/admin.py:131`, `backend/tracex_api/engine_bridge.py:117` (API), `backend/tracex_engine/ingest/tabular.py:9`, `backend/tracex_engine/ingest/text.py:26`, `backend/tracex_engine/extract/case.py:100` (intake), `backend/tracex_engine/graph/builder.py:207`, `backend/tracex_engine/matching/evidence.py:129` (graph and matcher)
Problem: The API treats Unicode U+2028 as a line break and reconstructs it as LF. The engine's physical-line reader uses CR, LF and CRLF. In an officer note with U+2028 between an ownership sentence and “Possibly, not verified,” direct intake produced `MENTIONED_WITH`. The upload reconstruction produced `OWNS` and an unreadable continuation. With the same name, age and phone in a second case, the reconstruction produced AUTO person and phone links at 85.0 and 95.0. Direct intake produced only a SUGGESTED phone link. The split also shifts later citations relative to the original file.
Fix: Intake and API document storage should share one physical-line reader. Preserve the text within each line so extraction and the source-line endpoint use the same boundaries.

### X7 [major] A graph can enter matching before its entity IDs can be persisted

Seam: D2 ↔ D3
Where: `backend/tracex_engine/matching/corpus.py:84`, `backend/tracex_engine/matching/run.py:114`, `backend/tracex_engine/matching/blocking.py:65` (matcher), `backend/tracex_api/engine_bridge.py:131`, `backend/tracex_api/engine_bridge.py:405`, `backend/tracex_api/engine_bridge.py:796`, `backend/tracex_api/routers/admin.py:339` (API)
Problem: The bridge publishes the Neo4j graph before the Postgres entity mirror commits. A run scoped only to a previously ready case can still read that graph as the other endpoint. If matching creates a link before the mirror commits, persisting it fails at the entity lookup. The engine edge survives, while the API marks the run FAILED. A startup sweep before the mirror is repaired can alert and skip importing the edge. This extends D3 F9 to the full corpus, even when the selected batch itself is ready.
Fix: The ingestion and run coordinators should share a published case revision or an exclusion guard covering graph writes and mirror commit. Match against a consistent set of published graphs and keep incomplete revisions outside the comparison corpus.

### X8 [major] Outbox delivery can reverse Postgres history order

Seam: D2 ↔ D3
Where: `backend/tracex_api/routers/links.py:185`, `backend/tracex_api/routers/links.py:214`, `backend/tracex_api/engine_bridge.py:97`, `backend/tracex_api/engine_bridge.py:626`, `backend/tracex_api/engine_bridge.py:669` (API), `backend/tracex_engine/matching/decisions.py:45`, `backend/tracex_engine/matching/neo4j_links.py:104` (matcher and link store)
Problem: Postgres can commit CONFIRM and then UNDO in order while a later worker delivers UNDO first. The engine rejects UNDO because it still sees SUGGESTED. CONFIRM can then arrive and leave the graph CONFIRMED while Postgres has audited UNDONE. Replay sorts by outbox creation time and attempts the next row even when delivery for that link failed. The process-local lock also leaves concurrent delivery across workers exposed to the millisecond compare-and-set defect. This extends D3 F6 and D2 F6 to normal delivery across workers.
Fix: Use one dispatcher for immediate delivery and retry. Under a database-backed per-link lock, deliver the first unacknowledged decision in `link_history.id` order and stop advancing that link on failure. The engine store should compare against a revision that advances on every write.

### X9 [major] Intake row errors disappear before the upload status is recorded

Seam: D1 ↔ D3
Where: `backend/tracex_engine/ingest/tabular.py:34`, `backend/tracex_engine/extract/case.py:69`, `backend/tracex_engine/extract/case.py:118` (intake), `backend/tracex_api/engine_bridge.py:131`, `backend/tracex_api/routers/admin.py:76`, `backend/tracex_api/routers/admin.py:363` (API)
Problem: A UTF-8 CDR with the wrong header produces a `RowError` on line 1 and zero parsed rows. The bridge passes `CaseRecords` straight to the graph builder, whose output carries no diagnostics. The API reports DONE after storing the text and can record a successful match against that batch. A malformed file looks like a valid file with no useful matches.
Fix: The API ingest service should retain the parse outcome per document. Fail unreadable files before publishing them for matching and expose safe error counts and line references for partially parsed files. Keep raw rows out of status and audit fields.

### X10 [major] The scorer can pass both snapshots of a reassigned entity ID

Seam: D2 ↔ D7
Where: `backend/tracex_engine/graph/dedupe.py:238`, `backend/tracex_engine/matching/result_export.py:35` (graph and exporter), `data-kit/datakit/scoremap.py:55`, `data-kit/datakit/scorer.py:318`, `data-kit/datakit/scorer.py:471` (scorer)
Problem: Schema-valid exports from the D2 F1 alias example both passed the scorer in memory. At b01 ordinal 2 mapped to Kalu. After b02 it mapped to Irfan Qureshi. Each snapshot had individually valid mention groups. The scorer can flag a wrong edge in the current snapshot if a planted expectation or closed-world check catches it, but compares no prior assignments. This extends D2 F1 to a gap in the acceptance gate.
Fix: Add a sequential-ingest assertion to the engine and data-kit harness. Compare prior mention-to-entity assignments and retained link endpoints between snapshots of the same store. Keep stage-local accuracy scoring separate from that continuity check.

### X11 [major] Incomplete evidence citations also narrow the source-line grant

Seam: D2 ↔ D3
Where: `backend/tracex_engine/matching/tier2.py:201`, `backend/tracex_engine/matching/explanation.py:139` (matcher), `backend/tracex_api/engine_bridge.py:266`, `backend/tracex_api/routers/access.py:497`, `backend/tracex_api/routers/cases.py:351` (API)
Problem: In D2 F4's owner-alias case, the scoring item cites the ownership statements and omits the later lines that establish the shared alias. Approval copies the stored citation ranges. A recipient whose role permits source access can read the ownership statements but is refused access to the omitted alias line. This extends D2 F4 from an incomplete explanation to an incomplete authorization scope.
Fix: Have the matcher cite the selected ownership statements and the facts actually used in the comparison. At persistence, have the bridge verify that each cited case, file and line resolves before saving the link or refreshing grant ranges.

### X12 [minor] The scorer reports zero skips for a provider block the engine discarded

Seam: D2 ↔ D7
Where: `backend/tracex_engine/matching/tier2.py:156`, `backend/tracex_engine/matching/run.py:165`, `backend/tracex_engine/matching/result_export.py:56` (matcher and exporter), `data-kit/datakit/scoreinput.py:149`, `data-kit/datakit/scorer.py:406` (scorer)
Problem: An in-memory run with 501 cases containing the same organisation skipped the B7 block and compared no pairs. The exported skip count was zero, and the scorer reports that value verbatim. It can report a missing expected pair but has no data to attribute the miss to blocking. This extends D2 F7 to misleading benchmark statistics.
Fix: The matcher should aggregate each provider's skipped counts into its run record. Add a harness check for an oversized provider block and confirm its exported count. S6 can remain informational.

## Round 1 findings extended or disputed

- X2 and X10 extend D2 F1. X8 extends D2 F6 and D3 F6. X11 extends D2 F4. X12 extends D2 F7.
- X3 extends D3 F4. X4 extends D3 F5. X7 extends D3 F9.
- The threshold seam narrows the fix for D3 F1. Engine validation and explanation serialization already preserve decimals. Change the public matcher argument type along with the two API integer casts, then assert the approved value in the stored explanation. `backend/tracex_api/engine_bridge.py:204`, `backend/tracex_api/routers/admin.py:330`, `backend/tracex_engine/matching/engine.py:64`, `backend/tracex_engine/scoring/ruleset.py:63`, `backend/tracex_engine/matching/explanation.py:116`

## Not reviewed

- UI and client connections, deployment and CI execution were outside C-BACK. Database behavior was traced through source and storage statements. Live Postgres and Neo4j were outside the verification. One targeted engine unit test passed. In-memory checks exercised extraction, matching, result export and the scorer.
