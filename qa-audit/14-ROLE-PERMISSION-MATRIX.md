# Role and permission matrix

This is the static route-gate inventory. Record-level authorization has independent server rules. A claimed role capability needs an authenticated test before release.

| Role | Frontend entry | Initial verification |
|---|---|---|
| Anonymous | Public login/signup and token-based client pages | Browser login and Remi redirect smoke |
| Master admin | Master dashboard and master settings | Authenticated journey blocked by bootstrap |
| Super admin | Organization workspace, admin pages and CEO cockpit | Source verified, live journey pending |
| Department admin | Organization and admin routes, department data scope | Remi scoped query tested with a mocked department |
| Organization user | Organization routes and limited data visibility | Remi finance and task-owner regression passed with mocked DB |
| CEO | Executive cockpit and self-service preferences | Source checked, live role journey pending |
| Infra Manager | Infra-specific routes, restricted backend role | Source checked, live role journey pending |
| Client portal user | Token-based portal | Live fixture and provider sandbox needed |

[Frontend gates](../src/App.jsx) · [Server middleware](../server/middleware/auth.js) · [Role-related test output](evidence/logs/focused-tests.log)

## 2 December 2026 checkpoint

The browser signed in as Super Admin, Department Admin, organization user, CEO and Infra Manager and sampled permitted and redirected routes. Master Admin enrolled with an authenticator, restored the session on reload, opened Settings by deep link and signed out. The original failure and repair are tracked in QA-012. Anonymous Remi access was redirected. Invalid client portal tokens were exercised. Positive portal tokens remain open.

The current Node run additionally exercised authenticated role and tenant boundaries using PostgreSQL. Browser and Node evidence are linked in the [execution results](06-TEST-EXECUTION-RESULTS.md).
