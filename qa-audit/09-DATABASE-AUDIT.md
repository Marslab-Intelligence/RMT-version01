# Database audit

The source contains 44 SQL migrations in addition to bootstrap statements in `server/db.js`. Migrations are sorted and executed from app initialization. Some baseline tables are created after migration execution, which led to a reproducible dependency failure for `automation_settings` on an empty database. See QA-001.

A disposable PostgreSQL cluster was initialized in scratch storage. Tests used an isolated Unix socket and a fixed disposable database name. The runtime schema probe checks whether the tenant table, Remi profile table and application role exist after startup. Further work includes testing an upgrade snapshot, role isolation, migration retries, rollback and application data restoration. No production data was used.

[Database initialization](evidence/logs/postgres-init.log) · [Runtime migration errors](evidence/logs/runtime-start.log) · [Schema probe](evidence/logs/runtime-schema.log)

## 2 December 2026 checkpoint

A separate fresh cluster completed its first startup with the existing application role and the Support schema, table and sequence permissions in place. PostgreSQL queries confirmed the browser's saved renewal confirmation, quotation draft, Support ticket and message, and opt-in synthetic login coordinates. On a controlled PostgreSQL restart, liveness stayed at HTTP 200, readiness and health returned 503 during the outage, and readiness returned 200 after recovery. The full Node suite covered additional tenancy and migration-backed checks in a separate database.

Representative production upgrade, backup and restore, saturation and query tuning still require controlled fixtures. [Current regression evidence](evidence/api-results/2026-12-02-regression.txt)
