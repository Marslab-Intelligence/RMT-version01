# Architecture and dependencies

React 18, React Router, Tailwind and Vite build the SPA. Node 22 and Express 4 served it in the audit runtime. PostgreSQL 18.6 was used for isolated testing. The application uses `pg`, tenant state carried in AsyncLocalStorage, and SQL row policies. Model access is adapter-based, including a Nemotron-compatible endpoint. The project ships Docker and Helm artifacts. No GitHub Actions workflow was found in the tracked baseline.

```mermaid
flowchart LR
  Browser[React SPA] --> Express[Express API and SPA hosting]
  Express --> Gates[Tenant resolution, auth, subscription and licensing gates]
  Gates --> Domain[RMT domain routers and services]
  Gates --> Remi[Remi chat and agent APIs]
  Remi --> Tools[Scoped tools, deterministic intents and briefing]
  Remi -. optional model .-> Model[Configured model endpoint]
  Domain --> DB[(PostgreSQL)]
  Tools --> DB
  Scheduler[Scheduler and job processor] --> Domain
  Scheduler --> Tools
  Domain --> Providers[Configured mail, CRM, accounting and payment providers]
  DB --> SSE[LISTEN/NOTIFY and SSE]
  SSE --> Browser
```

| Dependency | Local evidence | Release evidence needed |
|---|---|---|
| PostgreSQL | Disposable clusters initialize. Application fresh-schema migration fails. | Empty and upgrade targets, restart, RLS, recoverability and restore |
| React/Vite | Static bundle generated. | Role journeys and long-session UI on an initialized backend |
| AI model | Offline deterministic and mocked tests. | Staging model, response quality, timeouts and token-budget tests |
| Notifications and accounting | Configuration and routes found. | Sandbox-provider delivery and failure states |
| Container and chart | Source artifacts present. | Image startup, secrets provisioning, probes, ingress and replica smoke |
