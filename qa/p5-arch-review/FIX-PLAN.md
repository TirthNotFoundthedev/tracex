# P5 architecture review: fix plan (D102)

Round 1 total: 9 blocker, 38 major, 20 minor. Round 2: C-BACK codex 6/5/1, C-BACK sonnet 1/4/3, C-FRONT codex 2/6/6, C-FRONT sonnet 1/8/5.

| Group | Scope | Findings | Linear | Order |
|---|---|---|---|---|
| G1 | Stable entity identity across uploads; ingest order; upload readiness; intake errors to admin | D2 F1, D3 F9, BACK-sonnet X1 X2 X4 X5, BACK-codex X2 X7 X9 | TIR-130 | wave 1 |
| G2 | API matching runs and link decisions | D3 F1 F4 F5 F6, BACK-sonnet X3 X6, BACK-codex X3 X4 X5 X8, FRONT-codex X2 X8 (API side) | TIR-131 | wave 1 |
| G3 | API access grants, sessions, audit | D3 F2 F3 F7 F8 F10 F11, BACK-codex X11, FRONT-sonnet X1 (API) X2 X3, FRONT-codex X12 X13 | TIR-132 | wave 1 |
| G7 | Shared frontend client in `packages/ui`: session-bound requests, outcome-unknown results, strength label, explanation adapter, contract constants | D4 F3 F5, D5 F1 F2 F4, FRONT-codex X1 X3 X8 X9 X10, FRONT-sonnet X1 X5 X6 X8 X11 X12 | | wave 2 |
| G4 | Engine intake (extract, normalize, ingest parsing) | D1 F1-F10, BACK-codex X6 | | wave 2 |
| G5 | Engine scoring and evidence | D2 F2-F8, BACK-sonnet X8, BACK-codex X1 | | wave 2 |
| G6 | Tooling: data-kit scorer, e2e, CI, compose | D7 F1-F10, BACK-sonnet X7, BACK-codex X10 X12, FRONT-sonnet X13, FRONT-codex X14 | | wave 3 |
| G8 | Admin app (after G7) | D5 F3 F5-F10, FRONT-codex X5 X6 X7, FRONT-sonnet X10 X4 | | wave 3 |
| G9 | Officer app (after G7) | D4 F1 F2 F4 F6-F10, FRONT-codex X4, FRONT-sonnet X7 X9 X14 | | wave 3 |
| G10 | UI kit components | D6 F1-F8, FRONT-codex X11 | | wave 4 |

Disputes for the round 3 verdict: D4 F1 (FRONT-codex X10 disputes, FRONT-sonnet X6 extends); D6 F2 severity and D5 F8 half (FRONT-sonnet).
Each fix PR gets one Sonnet review. Merges need the owner's OK by PR number, through `merge_strict` (D93).
