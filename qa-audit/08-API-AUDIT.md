# API audit

The measured inventory contains 505 literal method/path pairs including aliases. The CSV records declared endpoint and source locations. Inline role gates are captured where they occur on the route declaration. Router-level middleware, tenant gates and handler-level checks require separate validation.

The local runtime smoke sampled health, version, unauthenticated Remi profile and task APIs, and the SPA routes. Capture records HTTP status only. Response bodies with authentication or business data are excluded from evidence. API compatibility, error schemas, pagination, mutation idempotency, and authenticated APIs remain release gates.

[API route inventory](evidence/api-results/api-routes.csv) · [HTTP results](evidence/api-results/runtime-http.txt) · [Role matrix](14-ROLE-PERMISSION-MATRIX.md)
