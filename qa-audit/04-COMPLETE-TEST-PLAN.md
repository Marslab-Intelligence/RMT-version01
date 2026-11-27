# QA plan and progress

| Phase | Verification | Progress |
|---|---|---|
| Discovery | Source inventory, routes, architecture and data stores | Initial inventory captured |
| Environment | Dependency tree, build, types, disposable database, API startup | Executed |
| Frontend and responsive | Public smoke, desktop and mobile layout, protected navigation | Public pass only where documented |
| Auth, role and tenant | Tenant-local fixture identities, denied operations, owner/resource scope and consent | Full release gate awaits initialized schema |
| Domain workflows | Renewals, import/export, quotations, approvals, reminders, visits, finance and billing | Existing suite attempted. Authenticated browser journeys remain open. |
| Backend and database | Contracts, idempotency, DDL, RLS, rollback/restore and simulator failures | Fresh-schema failure captured |
| Remi | Context, scoped tools, cross-view chat, tasks, job recovery, approvals and response quality | Focused tests run. Live scenarios remain open. |
| Security | Defensive config and authorization review, secret scan and permission regression | Initial checks run |
| Integrations | Provider sandbox setup, inbound status, dispatch, retries and deadline handling | Blocked pending sandbox credentials or fixtures |
| Performance, reliability and compatibility | Browser load, dashboard and query baselines, worker restart, SSE reconnect, additional browsers | Initial local browser samples only |
| Readiness and remediation | Record findings, prioritization and post-fix gates | Initial release recommendation recorded |

The initial audit uses disposable fixtures and external connections are disabled. The application source remains at the baseline during this pass. Every new execution needs a unique case ID, reproducible steps, outcome, evidence and a linked bug when applicable. [Test cases](05-TEST-CASES.csv) · [Check commands](20-TESTING-COMMANDS.md)
