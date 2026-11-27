# Regression test plan

1. Create a fresh database and run application boot through readiness. Verify the latest tables and policies before serving business routes.
2. Repeat migrations, restart, and upgrade from a synthetic prior-version snapshot. Assert schema and data integrity.
3. Repeat the Node suite against a fresh disposable fixture. Record assertion failures separately from setup, timeout and unavailable-provider failures.
4. Run authenticated Chromium desktop and mobile journeys for all supported roles. Include renewals, quotes, settings, activity and Remi cross-view chat, history and task status.
5. Revalidate denied cross-tenant, restricted-finance, owner-scope and CEO read-only behavior with controlled fixtures.
6. Run private-deployment licensing tests using external test keys, and provider integration tests with sandbox credentials.
7. Verify browser compatibility, accessibility and operational recovery in the release environment.

Dedicated cases for the open findings are linked in the [case register](05-TEST-CASES.csv).
