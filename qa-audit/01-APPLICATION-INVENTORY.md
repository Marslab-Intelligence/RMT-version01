# Application inventory

Baseline commit `22f9925`, inventoried on 26 November 2026 (Asia/Kolkata).

The static inventory found 61 frontend route declarations including redirects and the wildcard, 54 page source files, 43 server router files, 505 distinct literal mounted method/path pairs, 44 SQL migrations, 42 Node test files, and 12 registered Remi tools. The API count includes compatibility aliases such as `/api/nlq` and excludes computed or dynamically registered paths. A declared route establishes an implementation surface. Behavioral evidence is recorded separately.

| Module | Features and frontend routes | API families | Key data | Roles and state |
|---|---|---|---|---|
| Identity and tenancy | Login, signup, account recovery, MFA, SSO, account settings | `/api/auth`, `/api/account`, `/api/sso`, `/api/tenants` | Users, tenant records, refresh sessions, identity provider settings | Public entry points plus signed-in self-service and admin setup |
| Platform administration | `/master/dashboard`, `/master/settings`, onboarding | `/api/platform`, `/api/onboarding`, `/api/license`, `/api/status` | Platform admins, plans, tenants, licensing | Master operator and organization admin surfaces |
| Renewals and clients | `/renewals`, `/renewals/:id`, `/clients`, trash, edit history | `/api/renewals`, `/api/clients`, `/api/v1/renewals` | Renewals, clients, history, departments and categories | Organization users, admins, and restricted Infra Manager views |
| Home and analytics | `/`, `/analytics`, `/reports`, `/intelligence` | `/api/dashboard`, `/api/analytics`, renewal intelligence | Renewals, outcomes, anomalies, risk and dashboard configurations | Organization users and admins subject to scope |
| Executive workspace | `/ceo/*` | `/api/ceo`, `/api/ceo/compare` | Aggregates, portfolio risk, preferences | CEO and Super Admin frontend gate |
| Quotations and pricing | `/quotations`, `/pricing`, quote response | `/api/quotations`, `/api/pricing` | Quotes, line items, workflow and provider metadata | Organization users plus public responses subject to token checks |
| Finance and billing | `/finance-intel`, `/billing`, client payment portal | `/api/finance`, `/api/finance-intel`, `/api/billing`, `/api/portal` | Invoices, payments, plans and connections | Permissioned organization surfaces and token-based public portal |
| Team and activity | `/admin/users`, `/admin/departments`, `/activity-logs` | `/api/admin/users`, `/api/departments`, `/api/services`, `/api/user-activity` | Users, departments, groups and action history | Organization admins and route-specific scopes |
| Visits | `/visits` | `/api/visits` | Visit records, login and GPS data | Authenticated clients with record-level policies |
| Notifications and mail | `/notifications`, `/notification-settings`, `/automation`, `/channels`, mailbox | `/api/notify`, `/api/mailbox`, `/api/automation`, `/api/channels` | Settings, templates, notifications and dispatch | User settings, admin automation, provider dependencies |
| Import and integrations | Integrations, import screens, data sync | `/api/import`, `/api/integrations/hub`, `/api/webhooks`, `/api/config/data-sync`, `/api/paas` | Connectors, subscriptions, custom fields and import staging | Org admins, signed inbound routes and scoped service keys |
| Remi | `/ask`, drawer, CEO chat | `/api/assistant`, `/api/nlq`, `/api/agent`, `/api/agent-dots`, self-account profile | Profiles, Dots, approvals, traces and browser conversation storage | Authenticated roles. The main Ask page opens directly to Chat. |
| Support and setup | `/settings?tab=support`, `/setup`, theme customization | `/api/support`, `/api/domain`, `/api/account` | Tickets, settings and local theme state | Self-service and admin access |
| Background and realtime | Scheduler, renewal intelligence, notifications, agent jobs and Dots | API job/status surfaces, SSE | Scheduler and job state, renewal events, PostgreSQL notifications | Server-side workers with tenant context |

Alias paths `/approval-inbox` and `/agent-health` currently redirect to the dashboard. `CountUpDemo.jsx` exists without an App route. [Frontend routes](evidence/api-results/frontend-routes.csv) · [API routes](evidence/api-results/api-routes.csv) · [Counts](evidence/api-results/inventory-counts.json)
