# P5 architecture review: fixer brief (TIR-23)

You fix findings from the P5 architecture review. Read `qa/p5-arch-review/BRIEF.md` for the product and the product rule (**a missed link is acceptable, a wrong link is not**), then the report sections your task names (`D*.md`, `R2-*.md` in `qa/p5-arch-review/` on branch `origin/t3/p5-codebase-architecture-review`: read them with `git show origin/t3/p5-codebase-architecture-review:qa/p5-arch-review/<file>`). Follow `AGENT_RULES.md`, `CODEBASE_RULES.md`, `docs/pull-requests.md`, and `DESIGN_RULES.md` for UI.

## How to work

1. Work in your own checkout. Branch from current `origin/main`: `fix/p5-<group>-<short-name>`. Never branch from another open PR.
2. **Reproduce first.** For each finding, write a test that fails on `main` and shows the concrete failure case. If you cannot make it fail, the finding may be wrong: do not change code for it; record it as "not reproduced" with what you tried.
3. Make the smallest correct fix in the layer the finding names. No new dependencies, no speculative abstractions, no unrelated refactors. Never loosen an existing test, never add entries to `backend/tests/engine/e2e/waiting.py`, never widen a failure kind to get green.
4. Run the checks for every area you touched (CI in `.github/workflows/ci.yml`): backend `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest`; data-kit the same with `--project ../backend` from `data-kit/`; frontend `npm run lint && npm run format:check && npm run typecheck && npm run check:i18n && npm test`. Put a timeout on every long command (at most 10 minutes); never wait on one command longer. Tests that need Neo4j or Postgres may skip locally; CI runs them, say so.
5. Commit and push after each step. **One PR per root cause** (findings that share a root cause share a PR). Open each PR against `main` with `.github/PULL_REQUEST_TEMPLATE.md` filled in. In the PR, list the finding ids it closes (e.g. "D3 F1, R2-C-BACK-sonnet extends D3 F1") and the Linear issue your task names.
6. Do not merge. Do not force-push. Do not run `taskkill` on all node processes; kill only processes you started.
7. Minor findings: fix only when the fix is small and in files you already touch; otherwise list them as "left for backlog".
8. Hindi: every new user-facing string needs EN and HI (`npm run check:i18n`).

## Report (reply with only this, under 25 lines)

```
GROUP:
PRS: (number, title, finding ids closed; one line each)
NOT REPRODUCED: (finding id: what you tried)
LEFT FOR BACKLOG: (finding id: why)
TESTS: (what ran locally, pass/fail counts; what only CI can run)
RISKS: (anything a reviewer must look at hard)
```
