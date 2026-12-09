# Blockers and limitations

- **Fresh schema** — Migration 003 cannot complete before `automation_settings` exists. Signed-in browser and API workflows need a successfully initialized database.
- **Existing tests** — Database-dependent failures are grouped by the evidence available. A failing hook does not prove every downstream workflow is broken.
- **Browser and performance** — Only local Chromium and public surfaces are in the initial smoke. Cross-browser, accessibility and performance thresholds are unverified.
- **External services** — Voice, calendar, hosted model, payment, accounting and message delivery need authorized staging credentials and synthetic records.
- **Readiness and release** — The audit targets local source and disposable fixtures. Production configuration and data were excluded.
- **Discovery completeness** — Literal route extraction is a baseline. Dynamic routes, aliases and handler-specific access require further reconciliation.

[Execution evidence](06-TEST-EXECUTION-RESULTS.md) · [Coverage matrix](03-FEATURE-COVERAGE-MATRIX.md)

## Current limitations — 2 December 2026

- QA-001 through QA-004 have recorded remediation. Current fresh startup, TypeScript and signing regression checks passed. Private-deployment provisioning and migration from a representative deployed snapshot still need evidence.
- Master Admin session handling was repaired after approval. MFA, reload, Settings deep link and sign-out passed. Privileged and tenant session behavior still needs production ingress validation.
- Chromium rendered signed-in tenant routes at six widths across the sweep. Tab, Enter and a report Escape action were verified. Appearance changes persisted through reload and seven representative tenant routes in light and dark modes. Firefox, Safari/WebKit, Edge, screen-reader and full visual regression remain open.
- Provider-backed geocoding and map tiles, SSO, live email/chat delivery, payments, accounting, object storage and Remi model/voice quality require authorized fixtures or provider access. The available tests cover local and simulated behavior.
- Positive payment portal tokens, destructive/archive workflows across roles, broad form boundaries, all controls and API methods, sustained load, point-in-time restore, and actual deployment remain incomplete.
- The existing repository audit is the QA register. The product's Reports and Executive Reports surfaces handle business data and the Support desk handles customer tickets. No integrated QA defect lifecycle, attachment or deduplication API was found. Historical reports and original test outputs are retained.
