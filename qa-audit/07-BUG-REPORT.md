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

## QA-005 — Department and Team Hub suite cancels on an empty database

- **Module, severity and priority** — Automated release verification for Departments and Team Hub, Medium, P1.
- **Environment and steps** — Run `npm test` on a new disposable PostgreSQL 18.6 database. Expect the seven Department and Team Hub subtests to reach their assertions.
- **Actual and evidence** — The suite setup queries `tenants` before the schema exists and receives PostgreSQL `42P01`. TAP records 408 passes and seven cancellations across the full run.
- **Root cause and proposed fix** — The suite omits the shared test database bootstrap. Use the existing helper, then rerun on an empty database.
- **Status** — Verified. The existing Department and Team Hub suite passed all seven subtests on its own empty database and in the full Node run. Modified `test/departments_team_hub_remodel.test.js`.

## QA-006 — Keyboard users cannot select a demo account

- **Module, severity and priority** — Public demo login, Medium, P2.
- **Environment and steps** — In Chromium at 1440 px, open `/login/demo` against a provisioned demo workspace and use Tab to navigate the account picker. Expect all available demo accounts to receive focus and activate with Enter or Space.
- **Actual and evidence** — Five account cards rendered, but none received focus over 26 Tab presses. Each card rendered as a non-focusable `DIV`. [Before screenshot](evidence/screenshots/qa-006-demo-before.png)
- **Root cause and proposed fix** — Click handlers are attached to generic containers. Use native buttons with a visible focus treatment and preserve the existing credential-selection behavior.
- **Status** — Verified. Chromium reached all five demo options by Tab with visible focus, then populated the selected account with Enter. Modified `src/pages/Login.jsx`, `src/components/signup/authSwitch.css`, and `test/qa-runtime-smoke.mjs`. [After screenshot](evidence/screenshots/qa-006-demo-after.png)

## QA-007 — CEO Renewals Command Center fails on high-value renewal dates

- **Module, severity and priority** — CEO Renewals, High, P1.
- **Environment and steps** — Sign in as CEO in a populated disposable tenant. Open `/ceo/renewals` with at least one dated renewal among the ten highest-value records.
- **Expected and actual** — The timeline and renewal lists should load. Chromium observed HTTP 500 from `GET /api/ceo/renewals-command` at all six tested widths. The server logs `TypeError: item.expiry_date.toISOString is not a function`.
- **Root cause and proposed fix** — The PostgreSQL DATE parser returns calendar strings. The high-value mapper calls a Date method on the string. Preserve the database calendar strings and the existing `N/A` fallback.
- **Status** — Verified. The PostgreSQL integration test asserts exact dates against both payload lists. Chromium loaded populated CEO Renewals and Risk & Attention without the previous API 500. Modified `server/routes/ceo.js` and `test/m4_roles_structure.test.js`. [Before](evidence/screenshots/qa-007-ceo-renewals-before.png) · [After](evidence/screenshots/qa-007-ceo-renewals-after.png)

## QA-008 — First startup leaves tenant Support without database grants

- **Module, severity and priority** — Database bootstrap and tenant Support, High, P1.
- **Environment and steps** — Start the current application on a fresh PostgreSQL cluster. Sign in as CEO and open `/ceo/support`. Expect a ticket list or empty state.
- **Actual and evidence** — Chromium observed HTTP 500 from `GET /api/support/tickets`. PostgreSQL confirmed both `has_schema_privilege('rmt_app', 'platform', 'USAGE')` and `has_table_privilege('rmt_app', 'platform.support_tickets', 'SELECT')` were false.
- **Root cause and proposed fix** — Migrations grant existing permissions conditionally before bootstrap creates `rmt_app`. Create the role before the migration loop, with application schema grants still applied after tables exist.
- **Status** — Verified on the first boot of a separate fresh cluster. Support, billing, and department quota calls lost their previous 500s. The Support regression creates and reads a persisted ticket and initial thread through the application role. The browser also submitted and reopened a ticket, then checked both rows in PostgreSQL. Modified `server/db.js` and `test/m4_roles_structure.test.js`.

## QA-009 — Activity Logs user filter has no user choices

- **Module, severity and priority** — Activity Logs, Medium, P2.
- **Steps and expected behavior** — Sign in as a Super Admin with workspace members, open `/activity-logs`, and open All Operating Users. Named users should be available for filtering.
- **Actual and evidence** — No named users are offered. Chromium records HTTP 404 for `GET /api/auth/demo/users`. [Before screenshot](evidence/screenshots/qa-009-activity-before.png)
- **Root cause and proposed fix** — The page still requests a retired demo endpoint that the server intentionally rejects. Load the list from the existing authenticated, role-scoped user endpoint.
- **Status** — Verified. Chromium used the authenticated roster, offered named options, and displayed the selected user in the filter. Modified `src/pages/ActivityLogs.jsx` and `test/qa-runtime-smoke.mjs`. [After screenshot](evidence/screenshots/qa-009-activity-after.png)

## QA-010 — Mobile Reports KPI cards clip labels and values

- **Module, severity and priority** — Reports and Executive Analytics, Medium, P2.
- **Steps and expected behavior** — Open `/reports` at 360 px as a Super Admin. The portfolio and pending-reminders labels and values should be readable.
- **Actual and evidence** — The first two cards show truncated labels and cut off their values. The page itself fits within 360 px. [Before screenshot](evidence/screenshots/qa-010-reports-before.png)
- **Root cause and proposed fix** — The two-column mobile grid assigns each card too little space for its icon, label and value. Stack cards at narrow widths and increase the column count with the existing responsive breakpoints.
- **Status** — Verified at 360 and 390 px using rendered label and value widths and card position. Modified `src/pages/Reports.jsx` and `test/qa-runtime-smoke.mjs`. [After screenshot](evidence/screenshots/qa-010-reports-after.png)

## QA-011 — Reports CSV is truncated by a hash in exported data

- **Module, severity and priority** — Reports CSV export, High, P1.
- **Steps and expected behavior** — With a synthetic renewal named `QA # CSV & Browser`, open Reports, select Total Contract Pipeline, search for that client and click Export CSV. The file should contain a complete row with the exact client name.
- **Actual and evidence** — Chromium downloaded 312 bytes ending at the start of the client name (`"QA `). The part beginning with the hash and all subsequent cells were absent. The report drilldown itself showed the full name.
- **Root cause and proposed fix** — The report inserts escaped CSV into a data URL using `encodeURI`, which leaves the hash as a fragment delimiter. Use the existing CSV serializer and download the resulting bytes through a Blob URL.
- **Status** — Verified by an actual Chromium download from the filtered drilldown. The file retained the complete `QA # CSV & Browser` cell. The browser also closed the drilldown with Escape. Modified `src/pages/Reports.jsx` and `test/qa-runtime-smoke.mjs`.

## QA-012 — Master Admin is signed out by a page refresh

- **Module, severity and priority** — Master Console session restoration, High, P1.
- **Environment and reproduction** — In an isolated workspace, sign in as Master Admin, complete authenticator enrollment, enter the dashboard, open Master Settings, and reload the page before the session expires.
- **Expected and actual** — An active session should survive a reload. Authenticator enrollment, dashboard entry and in-app Settings succeeded. The reload triggered `POST /api/auth/refresh` with HTTP 401 and redirected to `/login`. [Browser evidence](evidence/screenshots/qa-012-master-refresh.png)
- **Root cause** — Master sign-in issues an in-memory bearer and a platform session record. The general session bootstrap restores from an organization refresh cookie, and Master sign-in supplies no compatible session credential. The frontend's legacy Master storage fallback has readers but no active login writer.
- **Implementation and status** — Verified after user approval. Master sign-in issues a signed refresh cookie linked to the existing, expiring platform session. Restoration and signed access validate the session record, account and IP rules. Sign-out revokes the stored session. Chromium passed MFA, reload, the direct Settings link and sign-out. The integration regression also passed expiry and revoked-token denial. Modified `server/routes/auth.js`, `server/middleware/auth.js`, `server/platform/platformMiddleware.js` and `test/m3_security.test.js`. [After screenshot](evidence/screenshots/qa-012-master-after.png)

## QA-013 — Production dependency graph contains critical and high advisories

- **Module, severity and priority** — Dependency security, Critical package advisories, P0 for dependency verification.
- **Steps and evidence** — Run `npm audit --omit=dev` against the original lockfile. The registry reported 18 affected package entries, including two critical and eight high entries. The critical entries were `proxy-addr@2.0.7` and `cross-spawn@7.0.6`. Advisory applicability varies by runtime and platform. Reference the defensive security audit for details.
- **Root cause and proposed fix** — Resolved transitive versions predate upstream fixes. Apply compatible lockfile changes, install from the revised lockfile, and rerun the audit and application suites.
- **Status** — Verified. Compatible lockfile upgrades cleared all critical and high entries in both the production and full audits. Clean install, build, type-check, 419 Node tests and Chromium smoke passed. Five moderate entries remain under QA-014. Modified `package-lock.json`.

## QA-014 — Moderate dependency advisories require coordinated upgrades

- **Module, severity and priority** — Dependency security, Medium, P2.
- **Steps and evidence** — Run a compatible, non-force production dependency audit fix, then repeat the audit. Five moderate dependency entries remain in the candidate lockfile. The registry proposes breaking dependency changes for the MinIO, ExcelJS and LDAP dependency chains.
- **Expected behavior and root cause** — A supported dependency set should resolve to maintained, patched transitive versions. The remaining advisories affect versions selected by the current parent package ranges.
- **Proposed solution and status** — Evaluate compatible upstream replacements or coordinated version changes against real object-storage, import/export and LDAP sandboxes. Open. Provider coverage and approval for breaking version changes are needed.

## QA-015 — Signup success claims a confirmation email was sent

- **Module, severity and priority** — Public account registration, Medium, P2.
- **Steps and expected behavior** — Complete signup using valid synthetic details and review the success panel. The UI should explain the successful account state and the next step.
- **Actual and evidence** — The panel said a verification email had been sent. The successful request returned HTTP 201 and immediately persisted the account as active. The handler has no confirmation-email send or verification step. Duplicate signup returned HTTP 409 and left one database row. [Before screenshot](evidence/screenshots/qa-015-signup-before.png)
- **Root cause and proposed fix** — Static success text describes a verification workflow absent from the current endpoint. Align the message with the account state and its existing sign-in action.
- **Status** — Verified by a fresh Chromium signup. The success panel shows the account is ready and offers Sign In Now. Modified `src/pages/Login.jsx` and `test/qa-runtime-smoke.mjs`. [After screenshot](evidence/screenshots/qa-015-signup-after.png)

## QA-016 — Keyboard focus enters the hidden authentication form

- **Module, severity and priority** — Sign-in and signup accessibility, Medium, P2.
- **Steps and expected behavior** — Open `/login` or `/signup` in Chromium and press Tab through the form. Focus should stay on visible controls.
- **Actual and evidence** — Sign-in Tab steps 10–15 focused the hidden signup form in the initial run. The opposite direction was also observed on the signup page. [Before screenshot](evidence/screenshots/qa-016-login-focus-before.png)
- **Root cause and proposed fix** — Opacity and pointer-event styling hide the inactive form from view while its inputs stay in sequential navigation. Make the inactive form and side panel inert.
- **Status** — Verified. Chromium kept 24 successive Tab presses out of the inactive controls in each mode. Demo picker and signup retests passed. Modified `src/pages/Login.jsx` and `test/qa-runtime-smoke.mjs`. [After screenshot](evidence/screenshots/qa-016-login-focus-after.png)

## QA-017 — Public quotation link uses the wrong organization on the shared host

- **Module, severity and priority** — Client-facing quotations, High, P1.
- **Steps and expected behavior** — Generate and send a quote from a non-default synthetic organization. Open its valid response link in a Chromium session without organization credentials. The recipient should see the matching quote and be able to respond.
- **Actual and evidence** — The quote was stored as sent and had a response token. The browser showed an invalid link. The quote verification endpoint returned HTTP 404. [Before screenshot](evidence/screenshots/qa-017-quote-link-before.png)
- **Root cause and proposed fix** — Shared-host requests resolve the default tenant before the quote handler reads the token. Row-level security then excludes the quote. Resolve the issuer from the exact stored token before running the normal tenant, subscription and license checks.
- **Status** — Verified after approval. The public verification and response endpoints bind to the exact token’s issuing tenant before normal gates and row-level checks. Chromium opened and accepted a newly sent quote. PostgreSQL recorded the agreed quote and one renewal in its issuing tenant. An integration regression also verified invalid-token denial and the one-click revision path. Modified `server/index.js`, `server/middleware/tenant.js` and `test/m2_tenancy.test.js`. [After screenshot](evidence/screenshots/qa-017-quote-link-after.png)
