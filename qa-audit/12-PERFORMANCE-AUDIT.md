# Performance baseline

Build output records artifact sizes and local build duration. Browser measurements record elapsed time from navigation to the visible login form in a local Chromium smoke run. One sample per viewport is a functional baseline. Production latency, network conditions, concurrency capacity and resource consumption remain unmeasured.

After database bootstrap is fixed, measure signed-in dashboard and renewals, a representative large table, Remi answer latency, scheduler load, and SSE reconnect under an agreed local workload.

[Build metrics](evidence/logs/build.log) · [Browser timing samples](evidence/performance-results/login-smoke.json)
