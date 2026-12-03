# Pull requests

A PR in this repo has two jobs. It lets a reader who has never seen TraceX understand what changed and why. It lets a reviewer see the change working without taking the author's word for it.

The template is `.github/PULL_REQUEST_TEMPLATE.md`. This page says how to fill it in.

The shape comes from the T3 Code contributing guide (`pingdotgg/t3code`, `CONTRIBUTING.md`). Those parts are kept: fix one problem per PR, show that it works, upload screenshots instead of committing them, keep the PR mergeable. The parts about outside contributors, bans and vouching do not apply here. This is a private repo with agent authors and the rules in `PROTOCOLS.md` §3.

## The five rules

1. **One problem per PR.** Include every change that fix needs: contract, API, apps, tests, docs. Put cleanup, refactors and a second fix in their own PRs. Title in conventional-commit form.
2. **Say what this is.** Open with where the change sits in TraceX (officer app, admin app, API, matching engine, data kit, tests, process), what was wrong, and what is different now. Link the Linear issue, phase and spec. A reader should not need to open another file to follow the PR.
3. **Show that it works.** "Tests pass" is not evidence. Say how you found the problem, how you checked, and what you saw.
4. **Say how hard it is to undo.** Fill in Merge Danger: two-way or one-way door, and the blast radius.
5. **Keep it mergeable.** Rebase on `main` before asking for merge. The branch must contain current `main` and all four checks must be green on that head (D93).

## Evidence, best first

| Tier | What                                      | When                                           |
| ---- | ----------------------------------------- | ---------------------------------------------- |
| 1    | Screenshots, before and after             | Any UI change                                  |
| 2    | A test that failed before and passes now  | Any bug fix                                    |
| 3    | Command output, API response, CI run link | Backend, data, tooling                         |
| 4    | Short video                               | Only when the change is about motion or timing |

### Before and after

For a bug fix, the strongest "before" is a failing test on `main`. Write the test first, show it red, then show it green with the fix. Name the test and say what it checks:

```text
test_shared_item_count_ignores_hidden_cases
  main:   expected 2, got 3   (counts the hidden case)
  this PR: passes
```

For a new feature there is no "before". Show the "after" and the exact steps that produce it.

For a docs or process PR, the evidence is that the thing works when used. Run the command, open the page, follow the steps you wrote.

### Screenshots

- UI changes: changed screens only, at 1280px wide and 375px wide, in English and Hindi, with the longest real strings. This is `DESIGN_RULES.md` §15 and rule 17 in `AGENT_RULES.md`.
- Upload them to the PR (drag into the description or a comment). **Do not commit them.** The one exception is the design system record in `docs/design/screenshots/`, which is kept on purpose.
- Browser walks already take screenshots. CI uploads them as the `playwright-report` artifact. Link the run instead of re-taking them.

### Produce the proof

Run the stack and seed it (see `README.md` and `docs/runbook.md`):

```sh
cp .env.example .env
docker compose up --build -d --wait
docker compose run --rm seed
```

Then pick what fits the change:

| Change            | Command                                               | What to show                                        |
| ----------------- | ----------------------------------------------------- | --------------------------------------------------- |
| Backend           | `cd backend && uv run pytest path/to/test.py -k name` | The named test, red then green                      |
| Frontend          | `npm test --workspace <app> -- -t "name"`             | The named test, red then green                      |
| Whole screen flow | `npm run e2e`                                         | `e2e/test-results/` screenshots, or the CI artifact |
| API               | `curl` against `http://localhost:8000`                | Request and response, with ids and secrets removed  |
| Lint rule         | Run lint on a file that breaks it                     | The error the rule gives                            |

Put the exact commands in the PR. A reviewer should paste them and see the same result.

Never paste real secrets, setup codes, seeded passwords, or real case data into a PR. Seed data only.

## Merge Danger

- **Two-way door:** revert the PR and nothing is lost. Most code, tests and docs.
- **One-way door:** a revert does not undo it. A migration that drops or rewrites data, a contract change that clients already use, a published tag, a rotated secret, a deleted branch with unmerged work.

Blast radius is one word, then a line on what could break: layout shift, phone width, Hindi strings, API consumers, access control, audit log.

## Example

PR #123 (`test: add admin Playwright browser walks`) rewritten to this guide. The original had Summary, Validation and a found-bug note; this adds the orientation, the before and after, and Merge Danger.

```text
## What this is
Admin app browser tests. Four walks drive a real browser through the review
queue, confirm and undo, the one-time setup code, and cross-district access.
Test code only; no app or backend code changed.

## Evidence
- Before: no browser test covered the admin app.
- After: `npm run e2e` → 13 passed, 1 expected failure (T-010: at 390x844 zero
  review-queue rows fit; recorded with `test.fail`). Run twice on a clean seed.
  CI run: <link>. Screenshots: `playwright-report` artifact.

## Merge Danger
Door: two-way. Blast Radius: tests (CI smoke job now runs both projects).
```

## Updating an open PR

Update the description in the same push that changes the work. If the diff changed, the summary and evidence changed too. A stale "After" is worse than none.

When a reviewer asks for changes, add a line under Evidence for what you re-ran. Do not delete the earlier proof.

## Credit line

End every PR description with one line that names three things: the model that committed it, who or what wrote the code, and the tool it ran in. This replaces "Generated with Claude Code".

```text
Committed by Sonnet 5.5 High · Code written by GitHub Copilot Auto · T3 Code
```

If the committer and the writer are the same, say so in both places. Name the real source, not a guess.
