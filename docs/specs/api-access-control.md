# Spec: API access control

Owner: Khan (Backend Lead). Status: DRAFT, revised after Security Reviewer findings. Task P1.3. Encoded as table-driven tests in `backend/tests/`. Companion: `api-audit-log.md`.

## 1. Purpose and principles
The API decides who sees what on two dimensions: **seniority** (role) and **jurisdiction** (district within state). A link into a case the caller may not see reveals that a connection exists and nothing else. Every decision, allow or deny, is audited. Rules live in the API; the UI may hide things but is never the control. Deny by default. The matching engine creates AUTO links regardless of jurisdiction; that is a system action and never waits for a human. Access control governs what an officer sees of such a link and who may make human decisions on it.

## 2. Model
### 2.1 Roles (canonical names, defined once here; other specs, tests and the UI wording map cite these. Ranks are illustration only)
| Role | Illustrative ranks | Scope | Purpose |
|---|---|---|---|
| JUNIOR | Constable, Head Constable | one district | View cases, entities, links, explanations |
| INVESTIGATOR | Sub-Inspector, Inspector | one district | Above, plus confirm / reject links, source lines |
| SUPERVISOR | DSP, SP | one district | Above, plus undo, reopen, approve access requests |
| SENIOR | DIG, IG | a **coverage set** of districts and states (seeded; one SENIOR covers all states: "central desk") | Above across the coverage; approves pending changes |
| ADMIN | Technical staff | none | Runs the system; no case-data rights |

### 2.2 Jurisdiction
State contains districts. Every case belongs to one district. A user has one role and one jurisdiction (SENIOR: a coverage set; ADMIN: none).

### 2.3 Relation of a user to a case (read from the database on every request, never from the token)
| Relation | Definition |
|---|---|
| own case | User is active and in `case_assignments` for the case |
| own jurisdiction | Case district is inside the user's scope or coverage, not assigned |
| other jurisdiction | Everything else. ADMIN has no scope, so every case is "other" |

### 2.4 Rules
| # | Rule |
|---|---|
| R1 | Deny by default. Every route declares a policy and its audit event; a route lacking either fails startup and the route-inventory test. |
| R2 | One order everywhere: authenticate (401) -> can the caller see that the thing exists? If not, **404**, never 403 -> role permits? (403) -> state valid? (409) -> input valid (422). "Exists" means ALLOW on the resource: a REDACTED link, a hidden case, another user's access request, grant or pending change all give 404 by id. The 404 body is identical for unknown and hidden ids. Applies to cases, entities, links, stubs, requests, grants, changes and users. |
| R3 | Actions touching several cases (a link has two ends) evaluate every end; the worst outcome wins (DENY > REDACTED > ALLOW). |
| R4 | Role, jurisdiction, assignments, active flag come from the database, never from claims. |
| R5 | Redaction is applied in the query or service layer before serialization. No endpoint returns case data without the policy function. |
| R6 | A grant (section 5) adds ALLOW on exactly what it names, capped by what the holder's role may see in their own jurisdiction. It is not a role change and never widens any other cell. |

## 3. Permission matrix
Cell = `own case / own jurisdiction / other jurisdiction`. A = ALLOW, R = REDACTED, D = DENY. For links, the relation is that of each end (R3).

| Action (resource) | JUNIOR | INVESTIGATOR | SUPERVISOR | SENIOR | ADMIN |
|---|---|---|---|---|---|
| List cases | A/A/D | A/A/D | A/A/D | A/A/D | D/D/D |
| View case entities | A/A/D | A/A/D | A/A/D | A/A/D | D/D/D |
| View a link | A/A/R | A/A/R | A/A/R | A/A/R | D/D/D |
| View explanation | A/A/R | A/A/R | A/A/R | A/A/R | D/D/D |
| View source lines | A/D/D | A/A/D | A/A/D | A/A/D | D/D/D |
| Confirm / reject a link | D/D/D | A/A/D | A/A/D | A/A/D | D/D/D |
| Undo a link decision | D/D/D | D/D/D | A/A/D | A/A/D | D/D/D |
| Reopen a REJECTED / UNDONE link | D/D/D | D/D/D | A/A/D | A/A/D | D/D/D |
| Request access (via a stub) | D/A/A | D/A/A | D/A/A | D/A/A | D/D/D |
| Approve / deny access request (far case relation) | D/D/D | D/D/D | A/A/D | A/A/D | D/D/D |
| Revoke a grant (far case relation) | D/D/D | D/D/D | A/A/D | A/A/D | D/D/D |
| Upload data | D/D/D | D/D/D | D/D/D | D/D/D | A/A/A |
| Run matching | D/D/D | D/D/D | D/D/D | D/D/D | A/A/A |
| Propose a change (users, assignments, thresholds) | D/D/D | D/D/D | D/D/D | D/D/D | A/A/A |
| Approve / deny a pending change | D/D/D | D/D/D | D/D/D | A/A/D (subject in coverage) | D/D/D |
| View audit log (rows by case relation) | D/D/D | D/D/D | A/A/D | A/A/D | D/D/D |
| Verify audit chain | D/D/D | D/D/D | D/D/D | A/A/A | D/D/D |
| View system link totals (`GET /stats/links`) | D/D/D | D/D/D | D/D/D | D/D/D | A/A/A |
| Read own access requests and grants; read requests and grants of cases in own authority | A/A/A (own) | A/A/A (own) | A/A/D (authority) | A/A/D (authority) | D/D/D |

Notes: "Request access" on an own case is DENY (nothing to request). System-wide rows have equal columns. Audit reads follow one row-level rule (audit spec section 7): rows the reader may not see do not exist for them; ADMIN reads system events only. Rejected and undone links are not connections: no stub.

### 3.1 Link states: who may change them
| From -> To | Role (both end cases must be ALLOW for the caller by their own scope, R3) | Reason |
|---|---|---|
| SUGGESTED -> CONFIRMED, AUTO -> CONFIRMED | INVESTIGATOR+ | no |
| SUGGESTED -> REJECTED | INVESTIGATOR+ | yes |
| AUTO or CONFIRMED -> UNDONE | SUPERVISOR+ | yes |
| REJECTED or UNDONE -> SUGGESTED (reopen) | SUPERVISOR+ | yes |
An AUTO link can be undone but not rejected (409). A link whose ends are in different districts or states is decided only by a SENIOR whose coverage includes both ends; a grant never qualifies. Reasons live in the link history, not the audit log. Engine transitions (create, demote) come as transition records; the API audits them.

### 3.2 Pending changes (four-eyes; "major changes require senior approval")
The MVP has seeded users and no password feature: no route sets or resets credentials. Every ADMIN change to users (create, enable, disable), roles, jurisdictions, case assignments and thresholds is one generic `pending_change` (kind, subject, old value, new value, proposer, `change_hash` = SHA-256 of the canonical content, state PENDING / APPROVED / DENIED, decider). It applies only on approval. **Closed allow-list (D35, D51):** each change type has a fixed list of keys it accepts (USER_CREATE: `username`, `display_name`, `role`, and one of `district_id` or `coverage`; USER_ENABLE and USER_DISABLE: none; USER_ROLE: `role`, plus `coverage` when the new role is SENIOR or `district_id` when a SENIOR or ADMIN becomes a district role (required there, refused elsewhere); USER_JURISDICTION: one of `district_id` or `coverage`; ASSIGNMENT_ADD and ASSIGNMENT_REMOVE: `case_number`; THRESHOLDS: `high_min`, `medium_min`; SETUP_REISSUE: none). Any other key, at the top level, in `new_value` or in `coverage`, is refused with 422 `unknown_field` and nothing is stored. The stored value, the value the approver sees and the value that is applied are built from those keys only, and `change_hash` covers exactly that value. `coverage` is strict: `all_states` is a JSON boolean, and `state_ids` and `district_ids` are lists of unique ids, otherwise 422. A SENIOR or ADMIN has no district, so a district recorded for one never counts as authority to approve that district.
| Rule | |
|---|---|
| Approver | SENIOR whose coverage includes **every** jurisdiction the change touches, old and new: the subject's district; for an assignment change also the **district of the case**; for USER_CREATE and USER_JURISDICTION the new coverage must be a subset of the approver's coverage. Changes whose subject has no district (an ADMIN), changes of role to or from SENIOR or ADMIN, and thresholds need a SENIOR with all-state coverage. Not the proposer, not the subject. A caller outside that set gets 404 (a pending change and the case number inside it do not exist for them). |
| Binding | Approval presents the `change_hash`. A changed proposal is a new record needing new approval. If the current value no longer equals `old_value`, approval fails (409). |
| Checks at propose time (TIR-91) | A change is checked when it is proposed, not only when it is approved. USER_CREATE: `username` must match `^[a-z0-9._-]+$` and be 3 to 64 characters, otherwise 422 `username`. `display_name` must be 1 to 120 characters, not blank, and free of control characters (Unicode category Cc), format characters such as zero-width marks and bidi or direction overrides (Cf), and line or paragraph separators (Zl, Zp), otherwise 422 `display_name` (an approver reads this name, so it must not be able to pose as another). A username already held by an account is 422 `username`; a username held by a waiting USER_CREATE is 409 `PENDING_EXISTS`. Nothing is stored on a refusal, and a refused proposal writes no CHANGE_PROPOSED row (it is not a policy denial, so no ACCESS_DENIED row either, as for `OLD_VALUE_CHANGED`). **A change that would change nothing is refused (TIR-109):** ASSIGNMENT_ADD for a case the user is already assigned to, and ASSIGNMENT_REMOVE for a case the user is not assigned to, answer 422 `kind` `no_change` (like USER_ENABLE of an active user), and nothing is stored. **One waiting change per target:** if a PENDING change of the same kind exists for the same subject user (for an assignment change, the same case as well; for USER_CREATE, the same username), a new proposal is refused with 409 `PENDING_EXISTS`. THRESHOLDS are not limited: their `old_value` protects them (after one is approved any other waiting threshold change fails with 409 `OLD_VALUE_CHANGED`). The rule is enforced by a partial unique index on `pending_changes` (migration 0006), so two proposals sent at the same moment give one 201 and one 409; the read before the insert only gives the early answer. The check runs after the input checks (a bad proposal gets 422 first). The 409 can tell an ADMIN that another ADMIN's change is waiting, which that ADMIN cannot open (an ADMIN sees only own proposals); the body carries only the code and message key, never a change id, proposer or value. The existing change must be decided or denied first (no route lets a proposer withdraw one). |
| Old value (TIR-88) | The old value holds everything that decides who may approve, so a change goes stale when the subject moves. **Every change kind that has a subject user records the subject's `role` with `district_id` (null for an ADMIN) or, for a SENIOR, `coverage`**, next to what it changes (USER_ENABLE and USER_DISABLE add `active`; ASSIGNMENT_ADD and ASSIGNMENT_REMOVE add `assigned`; USER_ROLE and USER_JURISDICTION carry the scope alone; SETUP_REISSUE adds `password_set` and `active`). Approvers are chosen from the scope at propose time, so a user who moves, or is promoted, while a change waits makes it stale instead of letting an approver outside the new scope decide it. Approval compares the current value with `old_value` as a whole and fails with 409 `OLD_VALUE_CHANGED` if anything differs: a role change for a user who has moved to another district, or a coverage change for a user whose role changed, is refused and must be proposed again. A change that was waiting before this rule, with the older shorter `old_value`, also fails closed with 409. |
| Coverage old value | USER_JURISDICTION for a SENIOR records the current coverage as `old_value` (`all_states`, `state_ids`, `district_ids`, ids sorted), because a coverage change replaces the whole coverage. Approval compares the current coverage with `old_value` and fails with 409 `OLD_VALUE_CHANGED` if it differs (for example, another change approved in between). |
| New accounts | USER_CREATE makes an account with no usable password; a login for it fails exactly like a wrong password. The account gets its first password through a **setup code** (next row); no route changes a password that is already set. |
| Setup code (T-014) | When a SENIOR approves a USER_CREATE, the API makes a random setup code (26 characters from an alphabet without look-alikes, 130 bits (26 characters of 5 bits), shown in groups of four) and stores only its SHA-256 digest with the user id, an expiry of 72 hours and a count of wrong attempts (migration 0007; the code carries 130 bits, so an unkeyed digest cannot be searched and no fifth secret key is needed). The code is in the approve response only (`setup`: `code`, `expires_at`; USER_CREATE only; `Cache-Control: no-store`). It is never in a GET, in the change view, in the audit log, in a log line or in `change_hash`, and never shown to the proposing ADMIN. One live code per account: a new one voids the old. **First password:** `POST /auth/setup` (public) takes `username`, `setup_code` and `new_password`. The code, the account (active, no password yet) and the expiry are checked and the password is stored in one database step (`set_initial_password`, a SECURITY DEFINER function that only works while `password_hash` is null); the code is then used up. The user then signs in as usual. Every failure answers 401 exactly like a failed sign-in (unknown user, wrong, used, voided or expired code, disabled user, throttled: 429 as for sign-in) and counts in the sign-in throttle; ten wrong codes for one account void its code. A weak password (under 12 characters, equal to the username, or on a short list of common passwords) is a 422 `new_password`, answered only after the code has been accepted. Accepted limit (like N1): the approving SENIOR knows the code and could use it instead of handing it over. This is detected, not prevented: AUTH_PASSWORD_SET is written with the new user as actor, and the user's own code then fails. A failed setup attempt is written as AUTH_LOGIN_FAILED with `route` `setup` in its detail (a failed sign-in has no `route`), so an admin can tell code guessing from password guessing. **Reissue (TIR-112):** a lost or voided code, or an approve response that was lost, is replaced through a four-eyes change of kind `SETUP_REISSUE` (next row). |
| Setup code reissue (TIR-112) | `SETUP_REISSUE` takes `subject_user_id` and nothing else (a `new_value` key is 422 `unknown_field`). It is proposed by an ADMIN and approved by a SENIOR in the subject's scope, like USER_ENABLE: not the proposer, not the subject, and a SENIOR outside the scope gets 404. It is allowed only for an active account that has not set a password yet; otherwise the proposal is 422 on `kind` (`not_applicable`) and nothing is stored. Its `old_value` records `password_set` (false), `active` and the subject's scope, so if the user sets a password while the change waits, approval fails with 409 `OLD_VALUE_CHANGED`. One change of this kind may wait per user (409 `PENDING_EXISTS`). On approval the API makes a new code as for a USER_CREATE, which **voids the old code** (one live code per account) and restarts the 72 hours and the count of wrong attempts. The new code is shown once, in the approve response (`setup`, `Cache-Control: no-store`), to the approving SENIOR only, never to the proposing ADMIN, in no GET, audit row or log line. The approver may issue a code for a user again after a later loss: the rule is the same each time. SETUP_CODE_ISSUED is written with the approver as actor and the user as target. No grant is closed and no session revoked (the account has no password and so no session). |
| Limits on a request (TIR-88) | Every request connection has three bounds: `lock_timeout` 5 s, `statement_timeout` 30 s and `idle_in_transaction_session_timeout` 60 s, so no request, and no session it leaves open, can hold a lock or a worker for long. The separate append of denial rows (W3: refused requests, failed sign-ins, refresh reuse) has the statement and idle bounds but **no lock timeout**: that row must be written, so it waits for the audit lock and retries on a lock error. If it still cannot be written (a wait longer than the statement timeout, or three lock failures) the request answers 500 `INTERNAL` and the failure is logged at ERROR with the event types; it never answers `BUSY`. A request that waited 5 s for a lock, or was chosen as a deadlock victim, is rolled back and answers **409 `BUSY`** with `Retry-After` (seconds) and no data: nothing was applied, and the same request can be sent again. A link decision that is already saved never answers `BUSY`: if the outbox acknowledgement meets a lock, it is left to the replay. It is not a 5xx and not a 503 (a 503 means the safety pause) and not a 401, so a client keeps its session. A statement that runs over 30 s fails closed with 500 `INTERNAL`. |
| Last approver | Disabling or moving the last SENIOR able to approve a jurisdiction is refused (409). |

## 4. What a REDACTED link shows
Stubs are embedded where a link would appear (entity detail, link list, graph neighbours) and returned by `GET /stubs/{stub_id}`. **Never** from a link-id route and **never** in the review queue (the queue lists ALLOW items only). **One stub per visible entity, however many links are hidden (TIR-100, ruling on T-001):** all hidden matches of an entity collapse into one restricted marker, so no response lets a viewer count hidden cases or links. The stub stands for one hidden link, chosen **stably for each viewer**: first the hidden link with the viewer's waiting request, then the link of the viewer's oldest stub for that entity, then the lowest link id. A new hidden link therefore never changes the stub a viewer holds or its request status. It has the same shape whatever that link's state (AUTO, SUGGESTED, CONFIRMED). Any other stub of the entity (for example one left by an earlier build) answers the normal 404 on `GET /stubs/{stub_id}` and `POST /access-requests`, like an id that does not exist (R2, D43), so a viewer never holds two live stubs for one entity and at most one request can wait for it. When access to the stub's link is granted, that link becomes visible and the next hidden link, if any, is the stub. Two consequences are accepted. (1) If the current link leaves the hidden set by REJECT or UNDO while other hidden links remain, the stub id changes; the viewer then learns that at least one more hidden link exists. This is a small leftover leak, well below the old count leak. (2) After a DENIED or EXPIRED request the stub stays on the same link, because it is still the viewer's oldest stub, so the viewer cannot request the other hidden links of that entity. The paths view uses the same choice as the entity, links, graph and cluster views (A67).

| Field | Value |
|---|---|
| `redacted` | `true` |
| `stub_id` | Random opaque id bound to (caller, link); not derived from link, entity or case ids; usable only to request access |
| `near_entity_id` | The caller's own side entity |
| `connection_exists` | `true` |
| `access_request` | `{status: NONE / PENDING / DENIED / EXPIRED, requested_at}`, the caller's own request for this stub |
| `message_key` | Fixed i18n key |

**Never appears, in any response, header or error:** far case id, number, title, district, state, officer; far entity id, type, name, value; link id, state, score, band, tier, signals, evidence count, creation time, run id.

| Channel | Rule |
|---|---|
| Counts | `link_count`, totals, pagination, graph degree, queue sizes count ALLOW items only. Stubs add only `has_hidden_connection`. An entity has at most one stub, so the number of stub objects never reveals how many links or cases are hidden (TIR-100; this replaces the earlier accepted limit that stubs equalled hidden links). The "Also in N cases" count is `link_count`, which counts only what the viewer may see. A list or graph holds at most one stub per near entity, and one terminal stub per visible path, however many hidden links meet there. Access is requested one link at a time: the stub's request covers its link only, and a later stub appears for the next hidden link once that one is granted. |
| Ids | Hidden ids never echoed; unknown and hidden ids give the same 404 (R2). The test compares status, body and headers; no timing claim. |
| Errors | Fixed strings per code; none derived from hidden data. |
| Search | Matches ALLOW entities only; a value existing only in a hidden entity returns the same empty result as no match; no stubs. |
| Explanation | By link id: 404. `GET /stubs/{stub_id}`: the stub only. |
| Ordering | Stubs after visible items, ordered by `stub_id`. Which hidden link a stub stands for is chosen as in the stubs paragraph above (the viewer's waiting request, their oldest stub, then link id), never by state, score or time, so the choice carries no information about the hidden links. |
| Graph | A stub is an unlabelled leaf with no far-side edges. |
| Approver view | Approver sees requester, reason and a stub of the near side. |

### 4.1 Masking of identifier values (N4)
Names and vehicles are not masked in the MVP. **PHONE and ACCOUNT values** (and any government-id type added later) are shown in full only to a caller who may read source lines of the case the value belongs to, by the "View source lines" cell: JUNIOR own case; INVESTIGATOR and above own case and own jurisdiction; a grant only for a non-JUNIOR holder. Everyone else sees a masked value.
| Rule | |
|---|---|
| Server side | The API masks. When a value is masked, the full value appears **nowhere** in that response: not in `display_value`, `facts`, explanation `records[].raw_text` and `normalized`, evidence params `value`, `value_a`, `value_b` and `list`, `main_reason.params`, or a header or error. Search matches on the full value only for callers who see it in full. |
| Link types | The masking above applies to every link type, not only PHONE and ACCOUNT: PERSON, ORG and VEHICLE links are masked too, because their evidence can carry a full number (an ORG-to-ORG link that shares a phone has `params.value` with the number) (TIR-114). |
| Flag | `masked` is true on an object when any value in it was masked. |
| Formats (fixed) | Phone: first 2 and last 4 digits, the rest `x` (`98xxxx1234`). Account: last 4 digits behind exactly 8 `x`, whatever its length. |
| One mask everywhere (TIR-107) | A phone is masked to the same text wherever it appears and however it was written: the number is first reduced to its 10 national digits (a leading `+91`, `91` or `0` is dropped, spaces, line breaks and dashes ignored, in any grouping and in runs of up to 3 separator characters: `987-650-1234`, `98 76 50 12 34`, `98765  01234`, `98765 - 01234`, `+91-987-650-1234`; hyphen, en dash and em dash count as dashes), then first 2 and last 4 digits are kept (`98xxxx1234`). So `+91 98765 01234`, `919876501234`, `09876501234` and `98765 01234` all mask to `98xxxx1234`, in `display_value`, `facts`, explanation records, evidence params and free text alike. A UPI ID made of a phone number (`9876501234@upi`) is masked the same way and keeps its handle (`98xxxx1234@upi`). |
| UPI IDs are their own group (TIR-107) | Matching treats a UPI ID that is a phone number as a PHONE entity (engine spec), but a UPI ID is not shown as a phone number. Every entity summary has `group`, the heading the item belongs under: PERSON, ORG, PHONE, UPI, ACCOUNT or VEHICLE. An entity of type PHONE whose stored value has the form `<digits>@<handle>` has group UPI; every other entity has the group of its type. `GET /cases/{id}/entities` also returns `counts_by_group` (counts per group, UPI not counted in PHONE); `counts_by_type` is unchanged. The `type` filter is unchanged. |
| Test | For each masked view (entity, list, explanation, graph, cluster, path, queue, stub-adjacent) scan the response body for every seeded full value; none may appear. |

### 4.2 Actor names and reasons on queue items (TIR-85)
**Actor names.** `actor` on a history entry or on `last_decision` is a `UserRef` (name and role) only when the viewer may already know that person. The API checks this in the policy layer from the database at read time, never from the token, using the actor's current user record:
- the viewer is the actor; or
- the viewer is a SUPERVISOR, the actor is a JUNIOR, INVESTIGATOR or SUPERVISOR, and the actor's district is the viewer's district (chain of command, audit spec section 7 (b)); or
- the viewer is a SENIOR and `GET /users/{actor}` would return 200 for that viewer (actor inside coverage).

In every other case `actor` is `null`. This covers a JUNIOR or INVESTIGATOR viewing anyone else's decision, a SUPERVISOR viewing a SENIOR's decision, an actor outside the viewer's scope or coverage, and a SYSTEM or ADMIN actor. A null `actor` carries no role, district or partial name. `actor_user_id` stays as it is today. Resolving `actor` writes no audit row of its own, neither a user read nor an ACCESS_DENIED.

**Reason on queue items.** `last_decision.reason_text` follows the same rule as `reason_text` in link history: it is returned only when both ends of the link are ALLOW for the viewer by their own scope, never under a grant. It is built by the same policy function as the history entry (R5). Queue items are ALLOW-only by own scope (section 4), so every viewer who receives the queue item may receive its reason. `last_decision` is null for SUGGESTED items.

**Counts.** `total` on every page counts only the items the viewer may see (ALLOW), with the page's filters applied. It never includes stubs, grant-only links or hidden items.

## 5. Access-request lifecycle
| Item | Rule |
|---|---|
| Request | From one stub: one link, one far case. No fan-out, no aggregate. Reason 10 to 500 chars; a reason with a phone or account number is refused (422, `contains_phone_number` or `contains_account_number`, same detection as the free-text mask). One PENDING request per stub: a second answers 409 `REQUEST_ALREADY_OPEN`. Requesters: JUNIOR, INVESTIGATOR, SUPERVISOR, SENIOR. Max 10 PENDING per user. |
| Approver | SUPERVISOR of the far case's district, or SENIOR whose coverage includes it. Never the requester, never ADMIN. |
| States | Request: PENDING -> APPROVED / DENIED / WITHDRAWN / EXPIRED (7 days). Grant: ACTIVE -> EXPIRED / REVOKED. Denied: re-request after 24 hours. |
| Duration | 7, 30 or 90 days (default 30); hard `expires_at`, checked every request; no renewal. |
| Grant scope | Read-only. The far entity of that one link, the link's explanation, and the **exact source-line ranges** cited by its evidence, fixed at approval. Capped by the holder's role in their own jurisdiction (a JUNIOR gets no source lines). Covers only the link existing at request time. |
| No pivot | The far entity under a grant shows only the granted link: no stubs, no counts, no other links; it cannot anchor a stub or request. Other entities of the far case stay hidden (404). |
| Closes when | Link REJECTED or UNDONE, evidence later cites a line outside the fixed ranges (cause EVIDENCE_CHANGED), holder's role, jurisdiction, assignment or active flag changes, expiry, or revocation by the approving authority (effective next request). |
| Status shown | One status per stub. Approval simply makes the link ALLOW. |
| Denial note | The optional note reaches the requester: it must carry no case detail (the field is 200 characters and the UI says so). |
| Approver's own stub | The approver gets a stub bound to (approver, link) with `near_entity_id` on the approver's side; the requester's `stub_id` and near entity are never shown to the approver. |
| Views | Requester and approver have different response shapes (`AccessRequestMine`, `AccessRequestToDecide`; `GrantHeld`, `GrantAuthority`); neither carries a field of the other. |
| Approver view of the far case | `AccessRequestToDecide` carries `far_case_id` and `far_case_number` of the far case, which lies in the decider's own district (SUPERVISOR) or coverage (SENIOR). It carries no other far-case field. `AccessRequestMine` never carries either field. |
| Approver view of the requester | The decider sees the requester only as `UserRef` (user id, display name, role) and the requester's reason. No district, state, coverage or case of the requester appears in `AccessRequestToDecide`, its errors or its audit detail: the requester's side is the far side of the decider's own stub (section 4). |

## 6. Session rules
| Item | Rule |
|---|---|
| Auth | JWT, key from environment, algorithm pinned (`none`/switching rejected). Seeded users only. |
| Lifetime | Access token 15 min; refresh 8 h absolute, rotated, single use. |
| Claims | `sub`, `sid`, `iat`, `exp`, `jti`, `ver`. Role and jurisdiction claims ignored. |
| Live session | Every request checks `sid` is live (database), so logout bites at once. Reuse of a rotated refresh token revokes the whole `sid` and is audited. |
| Change of role, jurisdiction, assignment, disable | Bump `authz_version`: old tokens 401, refresh tokens revoked, the user's grants closed. |
| Throttle | 5 failed logins per (username string, IP) in 15 minutes: 429 for 15 minutes, applied whether or not the username exists; audited. |
| Failures | Missing, malformed, expired, bad signature, stale `ver`, dead `sid`: 401, audited. |

## 7. Acceptance cases
Seed (synthetic): state Northvale (districts Rivergate, Hillcrest), state Eastmark (Lakeside). Cases: C-101, C-102 Rivergate; C-201, C-202 Hillcrest; C-301 Lakeside; C-401 Rampur (Eastmark; no user, meena covers it). `case_number` is unique per district.
Users: asha JUNIOR Rivergate (C-101); isha JUNIOR Rivergate (no assignment); bharat INVESTIGATOR Rivergate (C-101, C-102); charu SUPERVISOR Rivergate; deepak SENIOR coverage Northvale; meena SENIOR coverage all states; esha INVESTIGATOR Hillcrest (C-201); farid SUPERVISOR Hillcrest; gita INVESTIGATOR Lakeside (C-301); hari ADMIN.
Entities: E-1 phone C-101; E-2 same phone C-201; E-3 C-102; E-4 vehicle C-101; E-5 C-301; E-7 C-201; E-8 C-202 (same phone value as E-1, in its own case so within-case merging cannot absorb it into E-2). A38 uses a second all-state SENIOR created only inside the test.
Links: L-1 E-1~E-2 AUTO; L-2 E-1~E-3 AUTO; L-3 E-4~E-5 CONFIRMED; L-4 E-1~E-7 REJECTED. L-5 E-1~E-8 AUTO is created after bharat's request in A22.

| # | Actor | Attempt | Expected |
|---|---|---|---|
| A1 | asha | List cases | C-101, C-102 only |
| A2 | asha | View L-2 | ALLOW |
| A3 | asha | Confirm L-2 | 403 |
| A4 | asha | Source lines of C-102 (case visible, cell D) | 403 |
| A5 | bharat | E-1 detail; E-4 detail | E-1: one stub for L-1 (L-4 is REJECTED, no stub). E-4: one stub for L-3. Same shape whatever the state; no far fields. An entity with several hidden links still has exactly one stub (A67) |
| A6 | bharat | GET /links/L-1 by id | Same 404 as a random UUID; audited |
| A7 | bharat | GET /links/L-1/explanation; GET /stubs/{L-1 stub} | 404; stub only |
| A8 | bharat | E-1 `link_count`; E-4 `link_count` | E-1 excludes L-1; E-4 excludes L-3; both `has_hidden_connection: true` |
| A9 | bharat | Search the phone value existing only in E-2 | Same empty result as an unknown number |
| A10 | bharat | Confirm L-2 | ALLOW; CONFIRMED |
| A11 | bharat | Undo L-2 | 403 |
| A12 | charu | Undo L-2 without, then with, a reason | 422; ALLOW, UNDONE; pair not auto-linked again |
| A13 | bharat | Reject L-2 while it is AUTO (before A10) | 409 invalid transition; AUTO can only be undone |
| A14 | charu / bharat | Reopen L-2 (UNDONE) | charu ALLOW to SUGGESTED; bharat 403 |
| A15 | charu | Confirm L-1 (end C-201 hidden) | 404 |
| A16 | deepak | Confirm L-1 (both ends in coverage) | ALLOW; CONFIRMED |
| A17 | deepak | View L-3 (Eastmark end); confirm or undo L-3 by id | Stub; 404 |
| A18 | meena | Undo L-3 (coverage includes both ends) | ALLOW; UNDONE |
| A19 | bharat | Request access on L-1's stub with reason | PENDING; stub shows PENDING |
| A20 | bharat | Request with a link, case or entity id instead of `stub_id`; other user's stub | 404 |
| A21 | bharat / charu | bharat approves own request; charu approves it | 403 (visible to bharat, requester); 404 (charu cannot see it) |
| A22 | farid | Approve bharat's request, 30 days; then L-5 is created | Grant ACTIVE on L-1 only; bharat still sees only a stub for L-5; farid saw a stub of bharat's near side |
| A23 | bharat | After A22: L-1, its explanation, cited source line ranges | ALLOW. Any other line range of the same document: 403 |
| A67 | bharat, charu | An entity with one visible link and three hidden links (several hidden cases, in different states): entity detail, `GET /links`, graph, cluster and paths | `link_count` 1; exactly one stub for the entity in every response (one terminal stub per visible path in paths); the response is the same as for an entity with one hidden link, so the number of hidden cases cannot be read from item counts, stub counts, `total`, `truncated` or `degree` |
| A68 | bharat | Request access through the stub, have it granted, then open the entity again | The granted link is visible with `link_count` 2; one stub remains for the next hidden link while any is left, none after the last |
| A69 | bharat | Move a hidden link between AUTO, SUGGESTED and CONFIRMED, or add another hidden link to the same entity | The entity response keeps the same shape and the same single stub count |
| A24 | bharat | After A22: open E-2 | Shows only L-1: no stubs, no counts; request access from E-2 or list C-201: 404 |
| A25 | isha (JUNIOR, own request approved) | Source lines of the cited ranges | 403 (role cap); explanation and E-2 ALLOW |
| A26 | bharat | After A22: confirm L-1 | 403 (visible, grant does not qualify) |
| A27 | bharat | After A22 and 31 days (clock injected) | Stub again; grant EXPIRED |
| A28 | farid | Revoke; bharat repeats A23 | Stub on the next request |
| A29 | system | Evidence of L-1 later cites a new line | Grant closed, EVIDENCE_CHANGED; stub again |
| A30 | bharat | Role or district changed (pending change approved); reuse old token | 401; grants closed |
| A31 | hari | List cases, view E-1, L-1, explanation | 404 for every case resource |
| A32 | hari | Approve a request; confirm a link; GET a grant or pending change not his | 404 (cannot see them) |
| A33 | hari | Upload; run matching | ALLOW; response has batch id and system-wide totals only |
| A34 | hari | Propose: create an INVESTIGATOR in Hillcrest; re-enable a disabled user; add bharat to C-201; raise a threshold; disable a user | Each is PENDING, nothing applies. No route exists to set or reset a password (404) |
| A35 | deepak / hari | deepak approves a change whose subject is deepak; deepak approves a change for a Lakeside user; hari approves any change | 403; 404 (outside coverage); 403 |
| A36 | deepak | Approve a threshold change | 404 (needs all-state coverage); meena approves, value changes |
| A37 | meena | Approve with a stale `change_hash`; approve after `old_value` changed | 409; new proposal needed |
| A59 | hari | Propose USER_CREATE with username `Bad Name`, `ab`, 65 characters, or a display name of 121 characters, blank, or holding a newline, U+202E or a zero-width character | 422 on `username` or `display_name`; nothing stored; no CHANGE_PROPOSED row |
| A60 | hari | Propose a USER_JURISDICTION for deepak; propose the same again | First 201, with the current coverage as `old_value`; second 409 `PENDING_EXISTS`, also when both are sent at the same moment (one 201, one 409). After the first is denied, a new one is accepted |
| A61 | hari, meena | Propose a coverage change for deepak; meena approves another coverage change for deepak first; approve the first | 409 `OLD_VALUE_CHANGED` |
| A62 | hari, meena | Propose a role change and a district change for bharat; meena approves the district change, then the role change | 409 `OLD_VALUE_CHANGED` for the role change; propose again |
| A63 | hari, meena | Propose a coverage change for deepak and a role change of deepak to ADMIN; approve the role change, then the coverage change | 409 `OLD_VALUE_CHANGED` |
| A64 | meena | Approve while another transaction holds a lock on the change row | 409 `BUSY` with `Retry-After` after about 5 s; no change applied, no audit row; the same approval succeeds once the lock is free |
| A65 | hari, meena, deepak | Dutta's three cases: omkar's USER_ENABLE waits, then omkar moves to Lakeside; or is made an all-state SENIOR; isha's ASSIGNMENT_ADD waits, then isha moves to Lakeside. deepak (Northvale only) approves each | 409 `OLD_VALUE_CHANGED` for each; nothing applied |
| A66 | bharat, any | Hold the audit lock for 6 s; send a probe of a hidden id and a failed login | 404 and 401 as usual; the ACCESS_DENIED and AUTH_LOGIN_FAILED rows exist afterwards; never 409 `BUSY` |
| A70 | meena, hari | meena approves a USER_CREATE proposed by hari; hari and meena read the change again | The approve response has `setup.code`; no GET of the change, the user or the audit log holds it; hari never sees it |
| A71 | new user | `POST /auth/setup` with the code and a good password; then sign in | 204; sign-in works; the same code again gives 401 |
| A72 | any | `/auth/setup` with a wrong code, an unknown user, an expired code, a used code, a disabled user | 401 each, one body; throttled like sign-in; ten wrong codes void the code |
| A73 | new user | A weak password with a right code | 422 `new_password`; the code still works afterwards |
| A74 | meena | Approve a USER_CREATE; read the audit log | SETUP_CODE_ISSUED (actor meena, target the user, no code); after setup AUTH_PASSWORD_SET (actor the user) |
| A76 | hari, meena | A user has a code; hari proposes SETUP_REISSUE; meena approves | The approve response has a new `setup.code` and `no-store`; the old code gives 401; the new code sets the password; hari, meena and deepak read the change and the audit log and never find the code |
| A77 | hari | SETUP_REISSUE for bharat (has a password); for a disabled new user; with a `new_value` key | 422 `kind`; 422 `kind`; 422 `unknown_field`; nothing stored, no CHANGE_PROPOSED row |
| A78 | hari, meena | SETUP_REISSUE waits; the user sets a password with the old code; meena approves | 409 `OLD_VALUE_CHANGED`; no new SETUP_CODE_ISSUED row; a second proposal while one waits is 409 `PENDING_EXISTS` |
| A79 | hari, meena | A user's code is voided by ten wrong attempts, or has expired; reissue and approve | The new code works |
| A80 | hari, deepak | A SETUP_REISSUE for a user in a district deepak does not cover | deepak: 404 on read and on approve |
| A81 | meena | Approve a SETUP_REISSUE; read the audit log | A second SETUP_CODE_ISSUED row (actor meena, target the user, no detail) |
| A38 | hari | In a test with a second all-state SENIOR who is then the only other approver: propose disabling the SENIOR who is the last able to approve Lakeside; approve | 409 `LAST_APPROVER` refused |
| A39 | Any | Token with edited `role`, bad signature; `alg: none`; expired; none | 401 each, audited |
| A40 | isha | Valid token plus `role: SENIOR`, `district: Hillcrest` claims | Ignored; JUNIOR Rivergate |
| A41 | Any | 1000 random or sequential ids on case, entity, link, stub, explanation, request, grant, change routes, as bharat and as hari | Identical 404 body and headers; each audited |
| A42 | esha | `?district=Rivergate` or `?case_id=C-101` on list | Filters never widen scope |
| A43 | Disabled user; logged-out `sid` | Unexpired access token | 401 |
| A44 | Any | Reuse a rotated refresh token | 401; whole `sid` revoked; audited |
| A45 | Any | 6 failed logins for the same username string, then for a nonexistent one | 429 in both cases |
| A46 | bharat | Review queue | Only ALLOW links; no stub appears |
| A47 | test | Walk the route table | Every route has a policy and an audit event |
| A52 | bharat | `GET /links/{id}`, its explanation and a stub of a WITHDRAWN link | Same 404 as a random id; not listed anywhere |
| A53 | hari | Start a run scoped to one batch, then read the run | Matched against all loaded cases; response has totals of AUTO and SUGGESTED created only: no LOW count, no per-case or per-pair counts |
| A54 | charu | Review queue, REJECTED, after bharat (INVESTIGATOR, Rivergate) rejected a Rivergate-only link; and after deepak (SENIOR) did | `last_decision.actor` is bharat's `UserRef`; `null` for deepak. Same on `GET /links/{id}` history |
| A55 | asha | Queue, UNDONE, after charu undid a link; and a link whose stored decider is asha | `actor` null; asha's own `UserRef` for her own decision |
| A56 | deepak | Queue, after meena (all-state SENIOR) rejected a Rivergate-only link | `actor` null: `GET /users/{meena}` would be 404 for deepak |
| A57 | charu | One review-queue page with `last_decision` | Exactly one REVIEW_QUEUE_VIEWED row; no LINK_VIEWED, user-read or ACCESS_DENIED row; no name or reason text in the log |
| A58 | bharat / deepak | Review queue `total` with and without filters | Equals the number of ALLOW items matching the filters (bharat 1, deepak 3 of the three SUGGESTED person links) |
| A49 | deepak | Approve an ASSIGNMENT_ADD naming C-301 for a Northvale officer; approve a USER_CREATE of a SENIOR covering Eastmark | 404 (case district outside coverage); 404 (new coverage not a subset) |
| A75 | asha | A case whose phone appears as `98765 01234`, `+91 98765 01234` and `9876501234@upi`; read the case entities as a viewer who sees them masked | One mask `98xxxx1234` for the phones; the UPI ID is `98xxxx1234@upi` with group UPI; `counts_by_group` counts it under UPI and not PHONE |
| A50 | asha, isha, bharat | Fetch entity, list, explanation of a phone in C-102 (asha: own case) and in C-201 under a grant held by isha (JUNIOR) | asha sees it in full; the other masked (`98xxxx1234`); the full value is in no field of the body |
| A51 | hari | `GET /stats/links` | One object of totals; no parameters, no breakdown; any officer role 404; `/review-queue` 404 for hari |
| A48 | Worked scenario | AUTO person link between C-101 and C-201; bharat sees stub, requests, deepak approves, bharat reads explanation | Link AUTO throughout; stub, PENDING, grant ACTIVE; explanation returned |

## 8. Out of scope
Case management, FIR storage, SSO, per-field permissions, export, MFA, password reset or credential changes, citizen access.
