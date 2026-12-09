# Remediation verification

This pass addresses the four findings in the initial audit. Baseline reports and outputs are retained for comparison.

| Finding | Change | Verification |
|---|---|---|
| QA-001 | Create base automation, pricing and quotation tables and the quotation department column before migrations. Serialize application initialization and propagate migration errors. | Two concurrent initialization calls started on an empty database and completed. Tenant, license and Remi profile tables were present. |
| QA-002 | Complete initialization before binding HTTP. Separate liveness from readiness and update Kubernetes probes. | An unavailable database at boot produced exit 1 without opening HTTP. During a simulated outage after start, liveness returned 200, readiness and the compatibility health route returned 503. |
| QA-003 | Export the properly closed CountUp component and remove the TypeScript option unsupported by the installed compiler. | Whole-source type-checking and the production build passed. |
| QA-004 | Remove the bundled key material and replace shared-secret signing with Ed25519. The runtime verifies installed licenses with the configured public key. | Secret scanner, public-key-only verification, mismatched and missing key rejection, installation, expiry and rollback protections passed. |

The initial audit compared the two embedded key values. During remediation, source inspection also confirmed the old path used HMAC and did not consult the embedded public key. Private deployments need a new license from the trusted issuer and `RMT_LICENSE_VERIFY_PUBLIC_KEY` before rollout. Deployment key provisioning, license replacement and production verification remain operational tasks.

The isolated runtime additionally passed signed-in login, persisted Remi settings, tasks, on-demand portfolio briefing, and desktop and mobile Chromium smoke. The test suite was also repaired to wait for loopback fixture servers, create its own platform-admin record, and let idle test database clients release the process. The standard `npm test` command completed with 411 passing tests and zero failures on a disposable PostgreSQL 18.6 database.

[Database verification](evidence/logs/remediation-database.log) · [Runtime and outage tests](evidence/logs/remediation-runtime.log) · [Targeted regressions](evidence/logs/remediation-targeted.log) · [Standard npm test](evidence/logs/remediation-standard.log) · [Type-check](evidence/logs/remediation-typecheck.log) · [Secret scan](evidence/logs/remediation-secret-scan.log)

## 2 December 2026 resume and implementation log

The prior QA handoff is above. The current checkout was `0462f10` with 14 pre-existing modified files. The diff included Payment Pending status, Remi evidence expansion, model configuration and health, due-today grounding, and port-conflict handling. The committed Field Dispatch change was included in the runtime review. The current worktree was built and tested as received, and the existing edits are preserved.

| Defect | Implementation and verification |
|---|---|
| QA-005 | Reused database bootstrap and loopback listener helpers in the Department and Team Hub suite. Seven isolated subtests passed, followed by a clean full run. |
| QA-006 | Changed the demo options to native buttons and added a visible focus outline. All five options received keyboard focus and Enter selected the expected account. |
| QA-007 | Passed PostgreSQL calendar dates through the executive response without formatting them as JavaScript Date objects. Exact dates passed API regression. Populated browser views loaded at six widths. |
| QA-008 | Created the existing application database role before the migrations that grant it access. A new cluster's first boot had Support, plan and sequence grants. Browser and integration checks read a persisted ticket and message. Related Billing and plan-quota API 500s also cleared. |
| QA-009 | Switched the Activity Logs filter to the authenticated user roster. A Chromium regression opened the selector and applied a named option. |
| QA-010 | Reflowed the Reports KPI grid using the app's responsive breakpoints. Chromium verified label and value width and stacking at 360 and 390 px. |
| QA-011 | Reused the shared CSV serializer and downloaded its UTF-8 bytes through a Blob URL. The filtered report's downloaded file retained the full name containing a hash. |
| QA-012 | Linked browser restoration to the existing platform session and enforced revocation on signed access. Verified MFA, reload, Settings deep link and sign-out in Chromium, and IP rules, expiry and revocation in integration tests. |
| QA-013 | Updated the lockfile within existing dependency ranges. Clean installation and both audit scopes show zero critical or high entries. |
| QA-014 | Recorded five remaining moderate dependency entries across three provider-dependent chains. |
| QA-015 | Corrected signup success text. A fresh synthetic signup confirmed the ready-to-sign-in state. |
| QA-016 | Made the inactive authentication forms and side panels inert. Tab stayed in visible controls in sign-in and signup. |
| QA-017 | Resolved the issuer from the stored response token before tenant binding. A real recipient link passed verification and acceptance, with the agreed state and renewal persisted in the issuer. |

Current full Node suite totals were 419 passed, zero failed, cancelled or skipped. The final frontend build, type check, whitespace check and repository credential scanner completed successfully. Production deployment and replacement private licenses remain environment-specific gates. [Current execution evidence](evidence/api-results/2026-12-02-regression.txt) · [Defect register and modified files](07-BUG-REPORT.md)
