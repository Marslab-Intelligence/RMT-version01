# Feature coverage matrix

| Area | Cases or evidence | Status | Remaining scope |
|---|---|---|---|
| Build and dependencies | ENV-01, ENV-02, ENV-03 | Pass for build and installed tree, fail for type-check | Fresh install, supported runtime versions and CI enforcement |
| Fresh database and service startup | DB-01, API-01 | Fail | Bootstrap, upgrade, backups, restoration, transaction and role checks |
| Public browser and route guard | UI-01, UI-02, UI-03 | Baseline browser smoke | Signed-in navigation, accessibility and additional browsers |
| Auth, account management and tenant access | SUITE-01, UI-03 | Partial or blocked | Login, refresh, password recovery, SSO, MFA and role workflows on healthy DB |
| Renewals, quotes, clients and exports | SUITE-01, UNIT-01 | Partial | Real creation, edit, archive, quote, export and state transitions |
| Notifications, reminders and mailbox | SUITE-01 | Blocked or failed in initial suite | Validate timeline and delivery in isolated settings |
| Platform, payments and finance | SUITE-01, UNIT-01, SEC-02 | Partial, offline license mismatch | Business state transitions and provider sandboxes |
| Remi | UNIT-01, UI-03 | Partial | Signed-in chat across views, profile persistence, tasks, approvals, and model |
| Security | SEC-01, SEC-02, UNIT-01 | Scoped defensive review; findings open | Authenticated deny-path matrix and deployment configuration review |
| Performance | PERF-01 | Baseline only | Dashboard, large data, concurrency, SSE and external retry timing |
| Reliability and operational controls | DB-01, API-01 | Fail for clean startup readiness | Restart, leases, retries, dashboards, deployment and recoverability |

The [case register](05-TEST-CASES.csv) separates untested and blocked scope. [Remi capability matrix](13-REMI-AI-AGENT-AUDIT.md)

## Current coverage checkpoint — 2 December 2026

- Build, unit and integration coverage advanced to a full 419-test Node pass. The browser independently verified positive and negative login, account selection, tenant sign-out, populated CEO renewals, renewal confirmation, quote drafting and acceptance, Support submission, Activity Logs filtering, report counts/export and Field Operations map controls.
- Chromium visited public and tenant-role paths at six widths. This measures route rendering and sampled API responses. Per-control coverage remains partial. Master MFA, reload, Settings deep link and revoking sign-out passed after remediation.
- PostgreSQL first boot, grants, renewal updates, draft records, ticket/message writes, sign-in coordinates and readiness recovery were verified. Prior-version upgrade and backup/restore remain open.
- Provider-backed outputs, activation and recovery links, Remi live model and voice output, cross-browser validation, accessibility conformance and sustained load remain open. The full suite covers several simulated provider and scoped agent cases.

[Current execution](06-TEST-EXECUTION-RESULTS.md) · [Current case rows](05-TEST-CASES.csv)
