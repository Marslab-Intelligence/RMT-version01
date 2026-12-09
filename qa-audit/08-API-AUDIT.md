# API audit

The measured inventory contains 505 literal method/path pairs including aliases. The CSV records declared endpoint and source locations. Inline role gates are captured where they occur on the route declaration. Router-level middleware, tenant gates and handler-level checks require separate validation.

The local runtime smoke sampled health, version, unauthenticated Remi profile and task APIs, and the SPA routes. Capture records HTTP status only. Response bodies with authentication or business data are excluded from evidence. API compatibility, error schemas, pagination, mutation idempotency, and authenticated APIs remain release gates.

[API route inventory](evidence/api-results/api-routes.csv) · [HTTP results](evidence/api-results/runtime-http.txt) · [Role matrix](14-ROLE-PERMISSION-MATRIX.md)

## 2 December 2026 checkpoint

The browser recorded authenticated responses on the CEO renewal command, Support, Billing, department plan quota, dashboard and reporting APIs. It confirmed renewal state and Support ticket persistence. The Field Map route added since the baseline inventory returned HTTP 400 to one- and 201-character search queries and invalid coordinates. Map provider success needs authorized access. Master session restoration returned HTTP 401 before remediation and HTTP 200 after remediation. The full Node suite passed 419 tests across its API, role and other test suites.

The dated route evidence samples application requests associated with rendering. The previous literal API census is historical. Full route-by-method, idempotency, external integration and error-schema coverage remain incomplete. [Browser route evidence](evidence/api-results/2026-12-02-browser-routes.csv) · [Execution results](06-TEST-EXECUTION-RESULTS.md)

A public quotation link from a non-default tenant initially returned 404. After approval and repair, verification and acceptance worked anonymously and created a renewal in the issuing tenant. Separate integration assertions covered invalid tokens and the one-click revision route. The quote verification log masks the token. [QA-017](07-BUG-REPORT.md)
