# Confirmed findings

## QA-001 — Fresh PostgreSQL initialization stops before tenant migrations finish

- **Module, severity and priority** — Database bootstrap, Critical, P0.
- **Environment and preconditions** — PostgreSQL 18.6, baseline `22f9925`, clean disposable database.
- **Steps and expected outcome** — Start the existing application or run the repository's initialization on a new database. The startup should create base tables, complete all migrations and leave the tenant and Remi schema available.
- **Actual outcome** — Migration M2 fails on the missing `marslab_schema.automation_settings` relation. Initialization later reaches a missing-tenant error. Existing integration tests report setup failures on related schema dependencies.
- **Root cause** — The migration loop precedes creation of `automation_settings`, although migration 003 alters that table. The catch logs the failure and lets initialization continue.
- **Impact** — Initial deployments and clean local or CI installs cannot reliably reach an operational schema.
- **Fix and regression** — Reorder the base schema and migrations, surface errors to startup, and add clean-install, upgrade and second-boot checks. Complexity medium. Status open.

[Migration 003, line 136](../server/migrations/003_m2_multi_tenancy.sql#L136) · [Database bootstrap, line 679](../server/db.js#L679) · [Runtime evidence](evidence/logs/runtime-start.log)

## QA-002 — Health reporting can succeed during failed database initialization

- **Module, severity and priority** — Runtime probes, High, P0 because it can admit a broken instance.
- **Environment and preconditions** — Disposable startup under QA-001.
- **Steps and expected outcome** — Check the HTTP health endpoint while schema initialization fails. A probe used for traffic readiness should fail until dependencies are ready.
- **Actual source behavior** — The health handler returns a static success. The listener starts before initialization and the initialization catches database failures. Runtime status is recorded separately in the linked smoke output.
- **Impact** — Deployment automation can treat a failed instance as healthy if this endpoint is used as readiness.
- **Fix and regression** — Add distinct liveness and readiness checks, and make startup/bootstrap failures explicit. Probe with PostgreSQL reachable and unreachable, with migrations failing, and after recovery. Complexity medium. Status open.

[Health handler, line 395](../server/index.js#L395) · [Listen callback, line 469](../server/index.js#L469) · [Runtime HTTP results](evidence/api-results/runtime-http.txt)

## QA-003 — Full-source TypeScript validation fails in CountUp

- **Module, severity and priority** — Frontend build hygiene, Medium, P1.
- **Environment and preconditions** — Installed repository dependencies and the committed TypeScript configuration.
- **Steps and expected outcome** — Run the local compiler with `--noEmit`. All source should parse.
- **Actual outcome** — Two TS1005 parser errors at line 147. Vite succeeds because the only identified consumer is a demo page without an application route.
- **Root cause** — The exported `forwardRef(` expression is left unclosed. The component's display-name assignment also needs a binding after closing the expression.
- **Impact** — Repository-wide type validation is red. Importing this component into a routed page would break the build.
- **Fix and regression** — Close the expression with a named component binding; add the compiler command to the checks gate. Complexity low. Status open.

[Component, line 147](../src/components/common/CountUp.jsx#L147) · [Compiler output](evidence/logs/typecheck.log)

## QA-004 — Offline license issuer contains a private key that differs from the verifier

- **Module, severity and priority** — Licensing and signing-key management, High, P0 before private-deployment release.
- **Environment and preconditions** — Tracked baseline and Node's standard key parser.
- **Steps and expected outcome** — Defensively review key placement and verify the configured public key corresponds to the intended signing identity. Runtime distribution should contain only the trusted public key.
- **Actual outcome** — The repository scanner flags a private-key marker in the runtime licensing service. Both key values parse, and comparing their public components shows a mismatch.
- **Impact** — The in-tree issuer and verifier are inconsistent. A parseable private key ships in application source, so its trust and usage need review. No runtime issuance, deployment or key privilege was asserted.
- **Fix and regression** — Separate signing from the deployed verifier, establish trusted key provenance, rotate any exposed key used in a trusted environment, and validate with dedicated test keys. Complexity medium to high. Status open.

[Scanner output](evidence/logs/secret-scan.log) · [Key-format check with values redacted](evidence/logs/license-key-format.log)

## Current verification

The four findings above document the initial baseline. Their code fixes and local verification are recorded in the [remediation report](22-REMEDIATION-VERIFICATION.md). Private deployments require replacement licenses before rollout.
