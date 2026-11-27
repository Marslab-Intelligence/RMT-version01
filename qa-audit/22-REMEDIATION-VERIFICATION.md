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
