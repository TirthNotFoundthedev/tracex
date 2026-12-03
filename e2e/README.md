# TraceX end-to-end browser walks

## Run locally

From the repository root:

```sh
cp .env.example .env
docker compose up --build -d --wait
docker compose run --rm seed
npm ci
npx playwright install --with-deps chromium
npm run e2e
docker compose down -v
```

The apps are expected at `http://localhost:4173` and `http://localhost:4174`. Recreate the stack before a walk so seeded data and access requests start from a clean state.

## Add a walk

Put officer tests in `e2e/officer/*.spec.ts` and admin tests in `e2e/admin/*.spec.ts`. Keep tests independent of execution order and of other tests. Use `e2e/lib/auth.ts` for the real sign-in form and API setup tokens, `e2e/lib/data.ts` for seed discovery, `e2e/lib/seed.ts` for all dev-only passwords, and product i18n exports for accessible names.

The admin walk covers the review queue's desktop and phone layout, confirm and undo, the one-time setup-code flow across both apps, and senior access to changes in another district. Screenshots are written under Playwright's `e2e/test-results/` output folder.

Use Playwright roles and visible text for locators. Use API setup calls only to discover or create setup data, not to bypass the browser flow under test. Do not add fixed sleeps. The CI smoke job runs both the `officer` and `admin` projects.

## Read a trace

Failed runs keep traces in `e2e/test-results/`. Open the HTML report in `e2e/playwright-report/`:

```sh
npx playwright show-report e2e/playwright-report
```

To inspect one failure directly:

```sh
npx playwright show-trace e2e/test-results/<failure-directory>/trace.zip
```
