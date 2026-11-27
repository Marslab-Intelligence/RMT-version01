# Blockers and limitations

- **Fresh schema** — Migration 003 cannot complete before `automation_settings` exists. Signed-in browser and API workflows need a successfully initialized database.
- **Existing tests** — Database-dependent failures are grouped by the evidence available. A failing hook does not prove every downstream workflow is broken.
- **Browser and performance** — Only local Chromium and public surfaces are in the initial smoke. Cross-browser, accessibility and performance thresholds are unverified.
- **External services** — Voice, calendar, hosted model, payment, accounting and message delivery need authorized staging credentials and synthetic records.
- **Readiness and release** — The audit targets local source and disposable fixtures. Production configuration and data were excluded.
- **Discovery completeness** — Literal route extraction is a baseline. Dynamic routes, aliases and handler-specific access require further reconciliation.

[Execution evidence](06-TEST-EXECUTION-RESULTS.md) · [Coverage matrix](03-FEATURE-COVERAGE-MATRIX.md)
