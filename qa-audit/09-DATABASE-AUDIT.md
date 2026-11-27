# Database audit

The source contains 44 SQL migrations in addition to bootstrap statements in `server/db.js`. Migrations are sorted and executed from app initialization. Some baseline tables are created after migration execution, which led to a reproducible dependency failure for `automation_settings` on an empty database. See QA-001.

A disposable PostgreSQL cluster was initialized in scratch storage. Tests used an isolated Unix socket and a fixed disposable database name. The runtime schema probe checks whether the tenant table, Remi profile table and application role exist after startup. Further work includes testing an upgrade snapshot, role isolation, migration retries, rollback and application data restoration. No production data was used.

[Database initialization](evidence/logs/postgres-init.log) · [Runtime migration errors](evidence/logs/runtime-start.log) · [Schema probe](evidence/logs/runtime-schema.log)
