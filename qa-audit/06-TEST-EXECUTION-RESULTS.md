# Test execution results

All tests used the workspace baseline. PostgreSQL used disposable clusters and private Unix sockets. The app bound to loopback. App credentials and outbound connections were disabled in the harness.

| Check | Status | Evidence |
|---|---|---|
| Installed dependency tree | Pass, exit 0 | [npm tree](evidence/logs/dependencies.log) |
| Vite production build | Pass, exit 0 | [Build log](evidence/logs/build.log) |
| TypeScript whole-source validation | Fail, exit 1, two TS1005 diagnostics | [Compiler log](evidence/logs/typecheck.log) |
| PostgreSQL process and private-socket connectivity | Pass in isolated run | [Cluster lifecycle](evidence/logs/postgres-isolated.log) · [Connected database identity](evidence/logs/postgres-connection.log) |
| Fresh application initialization | Fail, migration 003 and missing tenant schema | [Startup log](evidence/logs/runtime-start.log) · [Schema probe](evidence/logs/runtime-schema.log) |
| Runtime readiness | Fail, health 200 while version and two protected Remi APIs return 500 | [HTTP statuses](evidence/api-results/runtime-http.txt) |
| Focused Node tests | Pass, 51 of 51 | [Focused TAP](evidence/logs/focused-tests.log) |
| Existing full Node suite | Fail and incomplete, exit 124 at 200 seconds | [Redacted observed TAP](evidence/logs/npm-test.log) |
| Chromium desktop and mobile login, anonymous Remi redirect | Pass for tested assertions | [Browser log](evidence/logs/browser.log) · [Screenshots](evidence/screenshots/) |
| Secret scanner | Fail, exit 1, two findings | [Redacted scanner log](evidence/logs/secret-scan.log) |
| Offline license signing/verification key pairing | Fail, configured keys differ | [Boolean-only key check](evidence/logs/license-key-format.log) |

The full suite emitted 184 results before timeout, with 110 passing and 74 failing. The observed pass rate is 59.8%. Suite-level results for nested tests are counted as emitted. The incomplete run cannot establish full-suite totals. The database bootstrap error preceded many failing test hooks, so the affected modules require individual reruns before classifying all failed assertions.

Desktop login reached a visible form in 304 ms at 1440 px. Mobile login reached the form in 76 ms at 390 px. Both reported a document width equal to the viewport. Samples are local and timestamped by the audit run. [Timing data](evidence/performance-results/login-smoke.json)

The added runtime smoke suite was rerun on another fresh disposable database. It passed five assertions and failed three. Version, anonymous tasks, and anonymous profile all returned 500. This reproduced the initialization/readiness dependency and preserved the browser positives. [Regression output](evidence/logs/runtime-regression.log)
