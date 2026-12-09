# Testing commands

Run from the repository root. Database-backed tests require a new disposable PostgreSQL database, an explicit private socket, and fixture-only credentials. Set `DOTENV_CONFIG_PATH=/dev/null` to avoid loading the workspace's service configuration.

```bash
npm ls --depth=0
DOTENV_CONFIG_PATH=/dev/null npm run build -- --outDir /tmp/rmt-qa-build
./node_modules/.bin/tsc --noEmit
```

Focused tests run without a real database.

```bash
DOTENV_CONFIG_PATH=/dev/null node --experimental-test-isolation=none --test \
  test/agentDots.test.js test/agentRunner.test.js test/remiWorkspace.test.js \
  test/realtimeClient.test.js test/exportCore.test.js test/financeCommon.test.js \
  test/domain_hub.test.js test/safetyGate.test.js
```

The existing full suite is `npm test`. Set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` to the isolated instance before running it and set test-only auth values. The baseline harness used a sanitized environment, disabled outbound app sockets, disabled mail and used a time limit. The repo scanner `npm run security:scan` emits finding snippets. Redact or suppress those snippets before retaining its output.

For browser smoke, run the built app against a separate disposable DB and fetch `/api/health`, `/api/version`, `/api/assistant/tasks`, `/api/account/remi-profile`, `/login` and `/ask`. In Chromium, verify the visible login form on desktop and mobile and confirm an anonymous `/ask` visit redirects to login.

The repeatable smoke script includes public UI assertions and expected status codes. It takes an explicit disposable loopback origin and uses the installed Puppeteer browser by default. Set `PUPPETEER_EXECUTABLE_PATH` when your test browser is managed separately.

```bash
QA_EVIDENCE_DIR=qa-audit/evidence node test/qa-runtime-smoke.mjs http://127.0.0.1:55846
```

[Smoke script](../test/qa-runtime-smoke.mjs) · [Verification at the current baseline](evidence/logs/runtime-regression.log)

For the authenticated browser regressions, use a freshly provisioned disposable runtime with live demo fixtures. The CSV check takes the exact name of a synthetic renewal seeded in the demo tenant, such as `QA # CSV & Browser`.

```bash
QA_DEMO_KEYBOARD=1 QA_DEMO_WORKFLOWS=1 QA_REPORT_CSV_CLIENT='QA # CSV & Browser' \
  node test/qa-runtime-smoke.mjs http://127.0.0.1:55846
```

The dated evidence records the current worktree. The earlier audit's output remains in place. [Current regression output](evidence/api-results/2026-12-02-regression.txt)

Set `QA_SIGNUP_WORKFLOW=1` on a disposable runtime to include public signup. This adds a synthetic account to its fixture database. The existing M3 suite now covers Master session restoration after real TOTP enrollment, IP fencing, expiry and revocation.

Set `QA_REMI_EXPORT=1` alongside `QA_DEMO_WORKFLOWS=1` to verify a live snapshot download, workbook values, a PDF follow-up after reloading the chat, and conversion back to Excel. The browser reads from the disposable demo tenant. The existing `remiWorkspace.test.js` suite also opens generated files and checks legacy Markdown tables, exact numeric values and CSV formula protection.
