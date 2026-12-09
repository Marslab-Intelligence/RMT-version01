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

## 2 December 2026 results

Tested checkout `0462f10` with its 14 pre-existing worktree edits and the remediation listed in the implementation log. The existing local instance on port 3001 passed 10 HTTP and public Chromium smoke assertions. Authenticated workflows and writes used two disposable PostgreSQL 18.6 clusters and loopback runtimes with synthetic tenants. Browser network access was restricted to the disposable app. Mail delivery was simulated. The final runtime used a dedicated unreachable local model endpoint to exercise the disconnected state.

| Check | Observed outcome |
|---|---|
| Full Node suite before these repairs | 408 passed, zero failed, seven cancelled by a missing database setup hook. |
| Full Node suite after repairs and compatible dependency updates | 419 passed, zero failed, cancelled or skipped. Includes API, database, tenancy, billing/payment fixtures, authorization, Remi and new CEO, Support, Master session and public quotation regressions. |
| Final HTTP and Chromium smoke | 17 assertions passed, including visible authentication focus, demo keyboard selection, signup success, Activity Logs user selection, mobile Reports KPIs, and a complete filtered CSV download. |
| Chromium route and viewport sweep | 420 observations on 60 distinct requested paths, six widths, and anonymous plus five signed-in tenant roles. All navigation responses were HTTP 200. There were no uncaught page errors or document-level horizontal overflow in the sampled observations. Activity Logs' retired roster endpoint returned 404 during this sweep and passed a targeted retest after repair. |
| Renewal browser workflow | Search matched a fixture and returned no records for a missing client. Payment Pending update returned HTTP 200, matched PostgreSQL, and survived refresh and opening the Contact & Commercial detail tab. |
| Reports browser workflow | Unfiltered department count matched PostgreSQL. Pipeline drilldown opened, search narrowed the fixture, CSV retained a hash-containing client name, and Escape closed the modal. |
| Support browser workflow | Required fields blocked an empty form. Submission returned HTTP 201. List and detail recovered after refresh, and both the ticket and opening message matched PostgreSQL. |
| Identity browser workflow | Invalid password returned 401 and rendered the error. All five tenant roles signed in. Tenant sign-out returned 200 and protected Reports redirected to login on a subsequent navigation. Master Admin completed authenticator enrollment. Reload initially caused HTTP 401. After repair, the dashboard and Settings deep link restored, and browser sign-out revoked the database session. |
| Field Dispatch browser workflow | Locator rendered, zoom controls were present, and zoom-in was exercised. |
| Build, type check and defensive credential scan | All completed, exit 0. Login readiness measured 235 ms at 1440 px and 67 ms at 390 px in one local run. |

Route observations sample rendered pages and API responses. HTTP 200 can correspond to an intentional redirect, guard or token error state. The banner and width checks cover specific pages and states. Case-level passes and remaining gaps are recorded in the [case register](05-TEST-CASES.csv). [Route evidence](evidence/api-results/2026-12-02-browser-routes.csv) · [Regression output](evidence/api-results/2026-12-02-regression.txt)

The browser also exercised a quotation draft form. The blank draft displayed a required-client error. A completed draft persisted its line item and total in PostgreSQL and appeared after reload. The Field Map API rejected short and long search strings and invalid coordinates. Browser opt-in sent the synthetic location and the database contained it. Navigation testing clicked 57 unique role/link combinations as sampled per role. Fifty-six passed initially, and the Field Operations link and browser history passed in a focused retest. [Workflow evidence](evidence/api-results/2026-12-02-regression.txt)

The shared-host quotation case passed from issue to anonymous recipient acceptance after remediation. PostgreSQL confirmed the agreed status and one linked renewal in the issuing tenant. The browser also passed active-form keyboard focus in both public authentication modes and light/dark preference changes across seven routes at two widths. The legacy theme script remains blocked by its obsolete sidebar-toggle assumption. [Final execution evidence](evidence/api-results/2026-12-02-regression.txt)

The dated case register contains 24 observations: 19 passed, one failed before its repair, three blocked and one not run. The Master reload failure and the subsequent successful retest are retained as separate observations. These case rows, Node tests, browser smoke assertions and route observations measure different scopes and overlap.
