# P5 final screenshots (TIR-23)

Screens changed by #157 to #168, on the seeded stack (`API_PORT=18000`, main at a38f289, 122 seeded cases). Following D98: 1280px and 375px wide, English and Hindi. Full-page captures. Files ending `-mobile` are 375px wide; the others are 1280px.

Data is synthetic. Where a state cannot be made on a fresh seed (failed or unfinished uploads, a failed check, a refused decision on changed evidence, an approved access request, a second page of links), the page code is real and only the API answer was shaped in the browser with Playwright `route`. Those rows say `shaped answer`. The setup code itself is masked grey in every setup-code capture.

Checks on every file: page scroll width against the window width, and any text box cut off at its edge (screen-reader-only text, table captions and the hidden phone table header are not counted). Scroll column = page scroll width / window width.

| File                                                            | App     | Screen                                                                  | Size | Language | Scroll    | Note                  |
| --------------------------------------------------------------- | ------- | ----------------------------------------------------------------------- | ---- | -------- | --------- | --------------------- |
| admin/A1-upload-failures-skipped-unfinished-en-mobile.png       | admin   | Upload: failure wording per reason, skipped-row count, unfinished batch | 375  | English  | 375/375   | shaped answer         |
| admin/A1-upload-failures-skipped-unfinished-en.png              | admin   | Upload: failure wording per reason, skipped-row count, unfinished batch | 1280 | English  | 1280/1280 | shaped answer         |
| admin/A1-upload-failures-skipped-unfinished-hi-mobile.png       | admin   | Upload: failure wording per reason, skipped-row count, unfinished batch | 375  | Hindi    | 375/375   | shaped answer         |
| admin/A1-upload-failures-skipped-unfinished-hi.png              | admin   | Upload: failure wording per reason, skipped-row count, unfinished batch | 1280 | Hindi    | 1280/1280 | shaped answer         |
| admin/A1-upload-poll-error-en-mobile.png                        | admin   | Upload: the check of an unfinished file failed (poll error)             | 375  | English  | 375/375   | shaped answer         |
| admin/A1-upload-poll-error-en.png                               | admin   | Upload: the check of an unfinished file failed (poll error)             | 1280 | English  | 1280/1280 | shaped answer         |
| admin/A1-upload-poll-error-hi-mobile.png                        | admin   | Upload: the check of an unfinished file failed (poll error)             | 375  | Hindi    | 375/375   | shaped answer         |
| admin/A1-upload-poll-error-hi.png                               | admin   | Upload: the check of an unfinished file failed (poll error)             | 1280 | Hindi    | 1280/1280 | shaped answer         |
| admin/A2-matching-completed-run-en-mobile.png                   | admin   | Matching: last completed run and totals                                 | 375  | English  | 375/375   |                       |
| admin/A2-matching-completed-run-en.png                          | admin   | Matching: last completed run and totals                                 | 1280 | English  | 1280/1280 |                       |
| admin/A2-matching-completed-run-hi-mobile.png                   | admin   | Matching: last completed run and totals                                 | 375  | Hindi    | 375/375   |                       |
| admin/A2-matching-completed-run-hi.png                          | admin   | Matching: last completed run and totals                                 | 1280 | Hindi    | 1280/1280 |                       |
| admin/A2-matching-poll-error-en-mobile.png                      | admin   | Matching: a run is going and checking it failed (poll error)            | 375  | English  | 375/375   | shaped answer         |
| admin/A2-matching-poll-error-en.png                             | admin   | Matching: a run is going and checking it failed (poll error)            | 1280 | English  | 1280/1280 | shaped answer         |
| admin/A2-matching-poll-error-hi-mobile.png                      | admin   | Matching: a run is going and checking it failed (poll error)            | 375  | Hindi    | 375/375   | shaped answer         |
| admin/A2-matching-poll-error-hi.png                             | admin   | Matching: a run is going and checking it failed (poll error)            | 1280 | Hindi    | 1280/1280 | shaped answer         |
| admin/A3-review-queue-en-mobile.png                             | admin   | Review queue                                                            | 375  | English  | 375/375   |                       |
| admin/A3-review-queue-en.png                                    | admin   | Review queue                                                            | 1280 | English  | 1280/1280 |                       |
| admin/A3-review-queue-hi-mobile.png                             | admin   | Review queue                                                            | 375  | Hindi    | 375/375   |                       |
| admin/A3-review-queue-hi.png                                    | admin   | Review queue                                                            | 1280 | Hindi    | 1280/1280 |                       |
| admin/A3b-review-link-details-en-mobile.png                     | admin   | Review queue: link details of the first link                            | 375  | English  | 375/375   |                       |
| admin/A3b-review-link-details-en.png                            | admin   | Review queue: link details of the first link                            | 1280 | English  | 1280/1280 |                       |
| admin/A3b-review-link-details-hi-mobile.png                     | admin   | Review queue: link details of the first link                            | 375  | Hindi    | 375/375   |                       |
| admin/A3b-review-link-details-hi.png                            | admin   | Review queue: link details of the first link                            | 1280 | Hindi    | 1280/1280 |                       |
| admin/A4-approvals-changes-waiting-en-mobile.png                | admin   | Approvals: changes waiting                                              | 375  | English  | 375/375   |                       |
| admin/A4-approvals-changes-waiting-en.png                       | admin   | Approvals: changes waiting                                              | 1280 | English  | 1280/1280 |                       |
| admin/A4-approvals-changes-waiting-hi-mobile.png                | admin   | Approvals: changes waiting                                              | 375  | Hindi    | 375/375   |                       |
| admin/A4-approvals-changes-waiting-hi.png                       | admin   | Approvals: changes waiting                                              | 1280 | Hindi    | 1280/1280 |                       |
| admin/A4-approvals-decided-status-en-mobile.png                 | admin   | Approvals: changes in state Approved                                    | 375  | English  | 375/375   |                       |
| admin/A4-approvals-decided-status-en.png                        | admin   | Approvals: changes in state Approved                                    | 1280 | English  | 1280/1280 |                       |
| admin/A4-approvals-decided-status-hi-mobile.png                 | admin   | Approvals: changes in state Approved                                    | 375  | Hindi    | 375/375   |                       |
| admin/A4-approvals-decided-status-hi.png                        | admin   | Approvals: changes in state Approved                                    | 1280 | Hindi    | 1280/1280 |                       |
| admin/A4-approvals-setup-code-card-en-mobile.png                | admin   | Approvals: setup code card after approving                              | 375  | English  | 378/375   | **horizontal scroll** |
| admin/A4-approvals-setup-code-card-en.png                       | admin   | Approvals: setup code card after approving                              | 1280 | English  | 1280/1280 |                       |
| admin/A4-approvals-setup-code-card-hi-mobile.png                | admin   | Approvals: setup code card after approving                              | 375  | Hindi    | 375/375   |                       |
| admin/A4-approvals-setup-code-card-hi.png                       | admin   | Approvals: setup code card after approving                              | 1280 | Hindi    | 1280/1280 |                       |
| admin/A8-graph-link-details-en-mobile.png                       | admin   | Graph: link details after See why                                       | 375  | English  | 375/375   |                       |
| admin/A8-graph-link-details-en.png                              | admin   | Graph: link details after See why                                       | 1280 | English  | 1280/1280 |                       |
| admin/A8-graph-link-details-hi-mobile.png                       | admin   | Graph: link details after See why                                       | 375  | Hindi    | 375/375   |                       |
| admin/A8-graph-link-details-hi.png                              | admin   | Graph: link details after See why                                       | 1280 | Hindi    | 1280/1280 |                       |
| admin/A8-graph-network-en-mobile.png                            | admin   | Graph: network of one phone number                                      | 375  | English  | 375/375   |                       |
| admin/A8-graph-network-en.png                                   | admin   | Graph: network of one phone number                                      | 1280 | English  | 1280/1280 |                       |
| admin/A8-graph-network-hi-mobile.png                            | admin   | Graph: network of one phone number                                      | 375  | Hindi    | 375/375   |                       |
| admin/A8-graph-network-hi.png                                   | admin   | Graph: network of one phone number                                      | 1280 | Hindi    | 1280/1280 |                       |
| officer/O2-cases-access-approved-en-mobile.png                  | officer | Case list with the approved access request note                         | 375  | English  | 375/375   | shaped answer         |
| officer/O2-cases-access-approved-en.png                         | officer | Case list with the approved access request note                         | 1280 | English  | 1280/1280 | shaped answer         |
| officer/O2-cases-access-approved-hi-mobile.png                  | officer | Case list with the approved access request note                         | 375  | Hindi    | 375/375   | shaped answer         |
| officer/O2-cases-access-approved-hi.png                         | officer | Case list with the approved access request note                         | 1280 | Hindi    | 1280/1280 | shaped answer         |
| officer/O5-also-hidden-request-open-en-mobile.png               | officer | Also appears in: hidden item with an open access request                | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-hidden-request-open-en.png                      | officer | Also appears in: hidden item with an open access request                | 1280 | Hindi    | 1280/1280 |                       |
| officer/O5-also-hidden-request-open-hi-mobile.png               | officer | Also appears in: hidden item with an open access request                | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-hidden-request-open-hi.png                      | officer | Also appears in: hidden item with an open access request                | 1280 | Hindi    | 1280/1280 |                       |
| officer/O5-also-possible-and-hidden-en-mobile.png               | officer | Also appears in: possible card and a hidden item (no request yet)       | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-possible-and-hidden-en.png                      | officer | Also appears in: possible card and a hidden item (no request yet)       | 1280 | Hindi    | 1280/1280 |                       |
| officer/O5-also-possible-and-hidden-hi-mobile.png               | officer | Also appears in: possible card and a hidden item (no request yet)       | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-possible-and-hidden-hi.png                      | officer | Also appears in: possible card and a hidden item (no request yet)       | 1280 | Hindi    | 1280/1280 |                       |
| officer/O5-also-show-more-button-en-mobile.png                  | officer | Also appears in: Show more cases button                                 | 375  | English  | 375/375   | shaped answer         |
| officer/O5-also-show-more-button-en.png                         | officer | Also appears in: Show more cases button                                 | 1280 | English  | 1280/1280 | shaped answer         |
| officer/O5-also-show-more-button-hi-mobile.png                  | officer | Also appears in: Show more cases button                                 | 375  | Hindi    | 375/375   | shaped answer         |
| officer/O5-also-show-more-button-hi.png                         | officer | Also appears in: Show more cases button                                 | 1280 | Hindi    | 1280/1280 | shaped answer         |
| officer/O5-also-show-more-loaded-en-mobile.png                  | officer | Also appears in: after Show more cases                                  | 375  | English  | 375/375   | shaped answer         |
| officer/O5-also-show-more-loaded-en.png                         | officer | Also appears in: after Show more cases                                  | 1280 | English  | 1280/1280 | shaped answer         |
| officer/O5-also-show-more-loaded-hi-mobile.png                  | officer | Also appears in: after Show more cases                                  | 375  | Hindi    | 375/375   | shaped answer         |
| officer/O5-also-show-more-loaded-hi.png                         | officer | Also appears in: after Show more cases                                  | 1280 | Hindi    | 1280/1280 | shaped answer         |
| officer/O5-also-strong-by-band-en-mobile.png                    | officer | Also appears in: waiting link with a high band reads Strong             | 375  | English  | 375/375   |                       |
| officer/O5-also-strong-by-band-en.png                           | officer | Also appears in: waiting link with a high band reads Strong             | 1280 | English  | 1280/1280 |                       |
| officer/O5-also-strong-by-band-hi-mobile.png                    | officer | Also appears in: waiting link with a high band reads Strong             | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-strong-by-band-hi.png                           | officer | Also appears in: waiting link with a high band reads Strong             | 1280 | Hindi    | 1280/1280 |                       |
| officer/O5-also-strong-en-mobile.png                            | officer | Also appears in: strong card                                            | 375  | English  | 375/375   |                       |
| officer/O5-also-strong-en.png                                   | officer | Also appears in: strong card                                            | 1280 | English  | 1280/1280 |                       |
| officer/O5-also-strong-hi-mobile.png                            | officer | Also appears in: strong card                                            | 375  | Hindi    | 375/375   |                       |
| officer/O5-also-strong-hi.png                                   | officer | Also appears in: strong card                                            | 1280 | Hindi    | 1280/1280 |                       |
| officer/O6-link-decision-refused-evidence-changed-en-mobile.png | officer | Link detail: decision refused because the evidence changed              | 375  | English  | 375/375   | shaped answer         |
| officer/O6-link-decision-refused-evidence-changed-en.png        | officer | Link detail: decision refused because the evidence changed              | 1280 | English  | 1280/1280 | shaped answer         |
| officer/O6-link-decision-refused-evidence-changed-hi-mobile.png | officer | Link detail: decision refused because the evidence changed              | 375  | Hindi    | 375/375   | shaped answer         |
| officer/O6-link-decision-refused-evidence-changed-hi.png        | officer | Link detail: decision refused because the evidence changed              | 1280 | Hindi    | 1280/1280 | shaped answer         |
| officer/O6-link-detail-en-mobile.png                            | officer | Link detail: investigator view                                          | 375  | English  | 375/375   |                       |
| officer/O6-link-detail-en.png                                   | officer | Link detail: investigator view                                          | 1280 | English  | 1280/1280 |                       |
| officer/O6-link-detail-hi-mobile.png                            | officer | Link detail: investigator view                                          | 375  | Hindi    | 375/375   |                       |
| officer/O6-link-detail-hi.png                                   | officer | Link detail: investigator view                                          | 1280 | Hindi    | 1280/1280 |                       |

## Visual problems found

1. `admin/A4-approvals-setup-code-card-en-mobile.png` and `admin/A4-approvals-setup-code-card-hi-mobile.png`: in the Proposed box the sign-in name (for example `shotg0bep375en`) runs past the right edge of the box, and the page is 3px wider than the window (378 against 375), so the page scrolls sideways. The same box in `A4-approvals-changes-waiting-*-mobile.png` is not affected only because the detail is closed there.
2. Minor, Hindi at 375px (`admin/*-hi-mobile.png`, for example `A2-matching-poll-error-hi-mobile.png`): the Sign out button drops to its own row in the top bar, so the bar is taller than in English. Nothing is cut off.
3. Matching poll error (`admin/A2-matching-poll-error-*`): the error and the note "matching is running" show together; this is the expected result of the shaped answer, listed so the reader knows.
