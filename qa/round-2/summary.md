# Round 2 (small) summary

Tester: one independent tester. Build: `main` at 6ccab1c (PRs up to #172). Stack rebuilt from main with the 122-case seed. Synthetic data only.

## What was covered

- Officer app (English and Hindi, 1280px and 375px): sign-in with wrong password, My cases, a case, an item, Also appears in, why a link exists, confirm, reject, undo (supervisor), stale decision from a second tab, double clicks, reload, asking for access to a hidden case and its status after sending, role differences (junior, investigator, supervisor).
- Admin app (English, Hindi menu sweep, 375px for approvals): upload of good, bad, misnamed and large (1.9 MB) files, reload and sign in again during an unfinished upload, starting matching twice, a blocked progress check, review queue, add-user proposal with a very long name, approval and setup code, sign-out, Users, Audit log, Thresholds, Network graph (picture and list).
- Safety: a junior officer was refused in the admin app. The API answered 404 for another area's case, item, graph and cluster. No data from a case the officer may not see appeared in any screen.
- Not covered: "Also appears in" paging (no seeded item has more than 4 links), the graph edge click in the picture (used the list view), review-queue Show more, large demo tier.

## New tickets

Counts: 0 blocker, 2 major, 9 minor (11 total).

| ID    | One line                                                                                                       | Severity |
| ----- | -------------------------------------------------------------------------------------------------------------- | -------- |
| T-019 | Setup code is lost with no warning when the approver leaves the screen; no "I have sent the code" button there | major    |
| T-020 | Two people with different names offered as Possible match; "Nothing found against this link"                   | major    |
| T-021 | Confirmed link says "Strong match" and "not strong enough for an automatic link" together                      | minor    |
| T-022 | Refused decision (someone else decided) gives a vague message and a "Try again" that cannot retry              | minor    |
| T-023 | Reject step says "no longer be shown as the same" for a link never shown as same                               | minor    |
| T-024 | File-name hint "a number may follow" but cdr2.csv is refused (needs cdr-2.csv)                                 | minor    |
| T-025 | Upload list has no case column                                                                                 | minor    |
| T-026 | File with unreadable rows says "Done", no line number                                                          | minor    |
| T-027 | Matching says "10 possible matches are waiting"; queue has 135                                                 | minor    |
| T-028 | Matching progress error: no Try again, Start matching stays active                                             | minor    |
| T-029 | Network graph search and list show identical names with no case number                                         | minor    |

Checked and working (not ticketed): unfinished upload shown as Reading after reload and new sign-in, and finishes by itself; matching recovers by itself after a blocked progress check; double click sends one request; strength words Strong/Possible agree across case list, also-appears-in, explanation and queue; restricted card shows no case data and the request status; Hindi screens had no stray English except data values.

## Old tickets (round 1)

| ID    | Result       | Evidence                                                                                                                                                  |
| ----- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-001 | FIXED        | Case list "1 item appears in other cases" matched the other-cases page (C-110); a hidden-area item shows one locked card.                                 |
| T-002 | FIXED        | Locked card now says "We do not show why it matches. That would show the other case."                                                                     |
| T-003 | FIXED        | Hindi item page shows "आरोपी" and Hindi labels; only data names are Latin.                                                                                |
| T-004 | FIXED        | A link with only a shared phone is Possible (score 65 to 71) and says "nothing else agrees". (T-020 is a different gap.)                                  |
| T-005 | FIXED        | FIR, CDR, SDR and "line" are explained on the page. Sources are still plain text, left to a ruling.                                                       |
| T-006 | FIXED        | Reload still signs out by design, but the page says "Sign in to open this page" and returns to it after sign-in.                                          |
| T-007 | STILL BROKEN | Confirm is still one click with no check step. After Done there is only "Back to this case"; an investigator has no undo. Reject does have a reason step. |
| T-008 | FIXED        | Both "Confirm they are the same" and "They are not the same" are shown.                                                                                   |
| T-009 | FIXED        | Queue: Strong 90 to 100, Possible 65 to 75; words match the threshold.                                                                                    |
| T-010 | FIXED        | Compact rows, sorted by strength, summary line "5 strong matches among 50 loaded links".                                                                  |
| T-011 | FIXED        | The reason line says why a person must check. The two cases are still not described.                                                                      |
| T-012 | FIXED        | Own rows show "Hari (you)", time to the second. "Looked at a change" rows still add noise.                                                                |
| T-013 | STILL BROKEN | Failed sign-in now shows the user ID. The Item column still says only "User" or a dash, never a name or case.                                             |
| T-014 | FIXED        | Area and role on one form, approval note before save, setup code handed over.                                                                             |
| T-015 | FIXED        | Opens on Waiting, state filter present.                                                                                                                   |
| T-016 | FIXED        | No Back on My cases; heading says "Phone numbers and UPI IDs"; short "Also in another police area"; no Try again on wrong password.                       |
| T-017 | FIXED        | Access form says who decides and that a request ends after 7 days; junior in admin app is told what to do.                                                |
| T-018 | FIXED        | Admin starts on Users and roles, area says "No area" in both places, buttons are "Open Asha" etc.                                                         |

Counts: 16 FIXED, 2 STILL BROKEN, 0 NOT CHECKED.

## Opinion: fit for a demo to police officers?

**Yes, with fixes.** The officer app is clear, safe and calm. No wrong link is shown as sure, nothing from a hidden case leaks, Hindi is complete, and the 375px layout holds. Fix before a demo: T-020 (an officer can confirm two different people on a "nothing against" page, and an investigator cannot undo) and T-019 (the one-time code can vanish by one click in front of an audience). The rest is wording and small clarity items.
