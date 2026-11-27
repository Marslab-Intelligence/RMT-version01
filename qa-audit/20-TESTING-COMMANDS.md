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
