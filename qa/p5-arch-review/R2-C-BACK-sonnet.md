# R2 C-BACK (Claude Sonnet 5.5)

Verdict: SERIOUS PROBLEMS

Read: BRIEF, BRIEF-R2, D1 to D3, D7. Read only; no docker, so every Neo4j claim is traced through the Cypher, not run. X1's renumbering was reproduced with the engine in memory.

## Connection findings (most severe first)

### X1 [blocker] An upload file name the API accepts renumbers every entity ID; the Postgres mirror never follows

Seam: D3 ↔ D1/D2 (upload name rule → graph IDs → entity mirror → links and grants)
Where: `backend/tracex_api/engine_bridge.py:54` (`_FILE` allows `-\d+`, so `notes-0.txt`, `notes-1.txt`, `fir-00.txt`), `backend/tracex_api/routers/admin.py:109,117-123` (only an exact-name duplicate check), `backend/tracex_engine/extract/order.py:7,15-16` and `graph/order.py:8,19-20` (no batch means 1; ties sort by name; batch 0 sorts first), `backend/tracex_engine/graph/builder.py:50,95-96,99-120` (entity ID is the position in load order), `graph/dedupe.py:238-243` (ordinals recomputed from scratch), `backend/tracex_api/engine_bridge.py:150-155` (`ON CONFLICT (engine_entity_id) DO NOTHING`), `docs/specs/engine-graph.md:59` ("adding a later batch file only appends: earlier ids do not move").
Problem: reproduced. A case has `notes.txt` with Ramesh Kasana (`C-101:00001`) and Irfan Qureshi. An admin uploads `notes-1.txt` (or `notes-0.txt`) with one new person, Amit Verma. The engine now gives `C-101:00001` to Amit, `:00003` to Ramesh and `:00005` to Irfan. Only `notes-02.txt` and later keep the old IDs. The API treats all of these names as valid. This is a second way to trigger D2 F1, with no alias needed, and a plain upload does it.
The mirror makes it worse than D2 F1 describes. `ingest_case` inserts a Postgres `entities` row once and never updates it. `normalized_value`, `display_value`, `facts` and the first-mention line stay as the first batch had them. `entity_mentions` only grows. So after the renumber, `links`, `access_requests` and `access_grants` (`near/far_entity_id`, `0001_schema.sql:221,249`) point at an entity UUID whose engine ID now means another identity. Officers read `entities.display_value` through `cases.py:118,288` and `views.py:136,148`. They would see "Ramesh" on a link the engine scored for Amit. A CONFIRMED link is never re-scored, so nothing corrects it.
Neo4j differs from the in-memory store the tests use. `write_case` only MERGEs and SETs (`neo4j_store.py:62-80,117`). An entity that vanishes from the new numbering stays as a ghost node with its old properties, and `_read` returns it (`MATCH (e:Entity {case_id})`, `:249`). `MERGE (a)-[r:T {edge_id}]->(b)` with a moved endpoint cannot match the old relationship. Under the unique `edge_id` constraint that likely aborts the write, so the append ends as INGEST_ERROR. If the ghost path is the one taken, `engine_result` raises KeyError for the mention-less ghost (`result_export.py:45`). I could not confirm which of the two happens without Neo4j.
Fix: (1) Engine owns the name grammar. Export one `parse_file_name` and have the API call it. The API accepts a batch number only if it is at least 2 and above every stored batch of that case. This removes the whole file-name regex copy at `engine_bridge.py:54`, plus the two engine copies. (2) Engine `write_case` or its caller compares old and new mention-to-entity assignment, and refuses an append that moves one (D2 F1's fix). (3) API mirror: when the engine returns the same ID with a different normalized value, stop and alert. Do not keep the old row.

### X2 [major] A batch can be marked "matched" without ever being matched

Seam: D3 ↔ D2 (batch readiness → run scope → `matched_run_id`)
Where: `backend/tracex_api/routers/admin.py:76-88` (DONE committed per file), `:89-93` (ingest after the loop), `:297-309` (default run selection and `engine_ids`), `:330-334` (call), `:363-367` (`matched_run_id` set on SUCCEEDED), `backend/tracex_engine/matching/run.py:115` (scope is any set of strings, no check against the corpus).
Problem: extends D3 F9. A second `POST /matching/runs` that lands between DONE and the end of `ingest_case` selects the new batch. Its case is in scope but its graph is missing. For a new case the run finds nothing and succeeds. For an existing case it matches the old graph without the new file. Either way the run SUCCEEDS and `:364` stamps `matched_run_id`. The default selection (`matched_run_id IS NULL`, `:299`) never picks that batch again. The new file's mentions get matched only by an unrelated full run. The window is as long as ingest, and it grows with each extra file in the upload because each file is DONE as soon as it is stored.
Fix: Engine `run_matching` returns the scope cases it found in the corpus (or raises on a missing one). API stamps `matched_run_id` only for batches whose case it found and whose ingest finished. Smallest change: add `graph_ready_at` on `cases`, set by `ingest_case`, and select batches on it.

### X3 [major] One divergence between Postgres and the engine blocks all matching for good

Seam: D3 `_decide` / outbox ↔ D2 `apply_decision` ↔ run admission
Where: `backend/tracex_api/routers/links.py:215` (the outcome of `send_decision` is discarded), `backend/tracex_api/engine_bridge.py:651-653` (every engine error code stays unacknowledged), `:709-775` (reconcile repairs only unknown decision IDs, `:726-750`), `backend/tracex_api/routers/admin.py:280-283` (a run needs an empty outbox), `backend/tracex_engine/matching/decisions.py:60-61` (`STATE_MISMATCH` when the engine state is not `expected_from`).
Problem: extends D3 F4 and F6. Start from the divergence D3 F4 already finds: a run demotes AUTO to SUGGESTED in the engine, then `persist_result` fails and `_fail_run` rolls Postgres back (`admin.py:339-343,385-392`). Postgres still shows AUTO. An officer confirms it. Postgres commits CONFIRMED and the outbox row says `expected_from=AUTO`. The engine answers `STATE_MISMATCH`. The API ignores that answer and returns 200 with CONFIRMED. The row can never succeed: every replay gets the same code, and restart reconcile does not look at state differences. Every later `POST /matching/runs` replays, fails and returns `RUN_IN_PROGRESS`, which is the wrong error for a stuck outbox. Only SQL fixes it. A crash after the engine commit and before persist (D3 F4's second case) reaches the same state without any error log.
Fix: API owns it. Reconcile compares `links.state` with the engine edge for every link, not only edges with unknown decisions, and repairs one side by history. A decision whose engine answer is `STATE_MISMATCH` must be resolved (revert or accept) rather than left pending. Return a different error for an undeliverable outbox row than for a live run.

### X4 [major] Ingest writes the engine graph first and the mirror second, so a mirror failure poisons later runs

Seam: D3 ↔ D2 (non-atomic two-store write)
Where: `backend/tracex_api/engine_bridge.py:135` (`write_case`), `:143-185` (Postgres inserts, rolled back on error by `admin.py:95-103`), `:405` (`maps.entities[...]`), `:286` (`maps.cases[engine_case]`), `backend/tracex_engine/matching/corpus.py:76-78` (corpus is every stored case, not only the scope).
Problem: any Postgres error during the mirror leaves the case in Neo4j with no `entities` rows. The batch becomes FAILED, so it is not selected again. But the run's corpus is every stored case, so a later run for another case that links to one of those entities gets a link that `LinkMaps` cannot resolve. `persist_result` raises KeyError at `:405`. The run ends FAILED/`PERSIST_ERROR` after the engine has written the edges (D3 F4's recovery gap). Reconcile logs "names an entity the API does not know" (`:797-799`) and skips it, so nothing repairs it. The failure repeats on every run that compares against that case.
Fix: API owns it. Mirror into Postgres first (or in the same transaction scope), then write the engine graph; or on failure call a compensating delete for that case's new engine nodes. `persist_result` should skip and alert on an unknown entity instead of raising.

### X5 [major] Row and file errors from intake never reach the admin

Seam: D1 `CaseRecords.errors` ↔ D3 upload status
Where: `backend/tracex_engine/ingest/tabular.py:35-41` (a header mismatch or empty file returns one error row and no data), `backend/tracex_engine/extract/case.py:86-125` (readers append `.errors` and carry on), `backend/tracex_api/engine_bridge.py:134` (`extract_case(...)` goes straight into `build_case_graph`; `.errors` is never read), `backend/tracex_api/routers/admin.py:77-82` (`DONE` is set before extraction runs).
Problem: checked with `extract_case('C-101', {'sdr.csv': 'junk\n', 'bank.csv': 'junk\n'})`: two RowErrors, no rows. The API would record both batches DONE with `document_count: 1` and no error. A CDR with a changed column order, or an SDR with every row malformed, gives an upload that looks fine and adds nothing to matching. The reasons exist (file, line, text) but nothing stores or shows them. This extends D1 F9 and F10: those findings say intake mis-parses a row, and this one is that the API cannot report that to anyone. (A BOM was a hypothesis; I checked it and `split_lines` strips it, `tabular.py:13`, so that is fine.)
Fix: API owns it. After extraction, store `records.errors` (count, first N with file and line) on the batch, and set status DONE only when the file produced at least one row or the file is a text file. Surface it in `GET /uploads`.

### X6 [minor] An empty case list means "every case", and the run record does not say so

Seam: D3 `start_run` ↔ D2 `run_matching`
Where: `backend/tracex_api/routers/admin.py:297-309,330` (no unmatched batch gives `engine_ids == []`), `backend/tracex_engine/matching/run.py:115` (`frozenset(input_case_ids) or frozenset(corpus.case_ids)`), `admin.py:251` (`input_batch_count` 0).
Problem: pressing "start matching" with nothing new silently re-evaluates the whole corpus. That is the only way a threshold change reaches existing links, so it may be intended. But it can demote or withdraw links, and the stored run shows zero input cases and zero batches, so the audit row `MATCHING_RUN_STARTED` does not say that it covered everything.
Fix: API owns it. Pass an explicit `all_cases=True`, record `input_case_ids` as the real scope, and label it in the run output.

### X7 [minor] The kit scorer cannot see the failures in X1, X2 and D2 F4

Seam: D2 `engine_result` ↔ D7 scorer
Where: `backend/tests/engine/e2e/kit.py:55-62,132-141` (b02 reloaded from all files through `InMemoryCaseGraphStore.write_case`, which replaces the graph; only `notes-02`-style names), `backend/tracex_engine/matching/result_export.py:36-47,59-60` (one snapshot; `oversized_block_count` is the run's own count, which misses provider skips, D2 F7), `data-kit/datakit/scorer.py:161-189` (provenance only requires cited lines to be a subset of the edge's sources), `data-kit/datakit/scoremap.py:55-66` (entities are matched by mention, not by ID), `data-kit/datakit/scorer.py:433` (oversized count is reported only; S6 does not gate).
Problem: the scorer reads one document. It matches entities through their mentions, so an ID that moves between b01 and b02 is invisible: the b02 snapshot is internally correct. The harness never goes through Neo4j's MERGE semantics or the Postgres mirror, and never uses a name like `notes-1.txt`. Provenance passes when an edge cites extra lines that do not support its facts (D2 F4). A skipped block shows up only if a planted link was inside it. Together with D7 F2, nothing in the kit would have failed on X1.
Fix: D7 owns it. Add a harness test that loads b01, records `entity_id → mention keys`, loads b02 via the Neo4j store or a no-replace in-memory store, and asserts every b01 pair is unchanged. Make `oversized_block_count` include provider skips (D2 F7 fix) and gate S6 on it staying at zero for the kit.

### X8 [minor] The same two people score differently depending on which case was created first

Seam: D1 `similarity` ↔ D2 `canonical` ↔ D3 case serial
Where: `backend/tracex_engine/normalize/similarity.py:115-133`, `backend/tracex_engine/matching/blocking.py:43-44` (pair orientation from `entity_sort_key`, case number first), `backend/tracex_api/routers/admin.py:164-171` (serial from `nextval`).
Problem: extends D1 F7. The order dependence there is deterministic only because orientation comes from the case serial, and that is allocation order at upload time, not anything in the data. `sharma singh` versus `sharman singh` is 0.384 in one orientation and 0.96 in the other. Which one applies depends on which case an admin happened to upload first.
Fix: D1 fix (symmetric rarity). Until then the API cannot compensate.

## Round 1 findings extended or disputed

- Extends D2 F1: also triggered by `notes-0.txt` and `notes-1.txt`, which the API accepts (X1). The Postgres mirror keeps the old identity forever, officers see it, and Neo4j keeps ghost entities and may abort the append on moved edge endpoints. The kit and tests cannot detect any of it (X7).
- Extends D3 F9: the stale `matched_run_id` (X2). Ingest ordering across stores (X4).
- Extends D3 F4 and F6: a divergence becomes a permanent matching outage, because the outbox outcome is discarded and the row can never acknowledge (X3).
- Extends D1 F9 and F10: row errors are produced and then dropped at the API (X5).
- Extends D3 F1: the engine already accepts `Decimal` (`scoring/ruleset.py:63-71`, `Thresholds.validated(int | Decimal, ...)`). The truncation is only in the API at `engine_bridge.py:208` and `admin.py:334`. The fix is to pass the `Decimal` through and stop calling `int()`, with no engine change. The edge also stores `high_min` and `medium_min` from the run (`run.py:242-243`), so the explanation would show 85, not 85.9, until fixed.
- Extends D1 F7: orientation is the case serial (X8).
- Extends D2 F7 and D7 F2: skipped blocks and AUTO-edge gates are not visible to the scorer (X7).
- Disputes: none. One probe I tried did not hold. A byte-order mark at the start of a CSV is stripped by `ingest/tabular.py:13`, so I dropped it.

## Not reviewed

- Neo4j at runtime (no docker): X1's ghost-node and constraint behaviour, and D2 F8, are read from the Cypher only.
- The audit chain, auth, and grant masking in `views.py` past the explanation overlay. I checked that `visible_checks` maps sides by case ID, not by link orientation (`views.py:538-555`), and found nothing wrong.
- Tier 3 and the evidence comparators (D2 F2, F3, F5), the extractor's regex findings (D1 F1 to F6, F8), and the data-kit generator.
- The frontend seams (C-FRONT's scope).
- Worker-count behaviour: `EngineGateway._locks` is per-process (`engine_bridge.py:78`). I did not establish how many API workers the deployment runs, so D3 F5 and F6's multi-worker claims are unchecked.
