# RMT-Demo — Renewal Management System

An internal B2B tool for tracking software/service contract renewals: expiry
dates, automated client reminder emails, sales edit-approval workflow, field
visits, and revenue/margin reporting. Node/Express (ESM) backend with a
PostgreSQL database, React 18 + Vite frontend, single server process serves
both the built SPA and the `/api` routes.

## Requirements

- Node.js 20+
- PostgreSQL
- npm (this repo uses `package-lock.json`; do not use pnpm/yarn)

## Setup

1. Copy `.env.example` to `.env` and fill in the values (database connection,
   `JWT_SECRET`, SMTP, etc).
2. Install dependencies: `npm install`

## Running locally

```bash
npm run dev:ui     # Vite dev server (hot reload, frontend only)
npm run build      # vite build -> dist/
npm start          # NODE_ENV=production node server/index.js (serves dist/ + /api)
npm run dev        # build then start (NOT a hot-reload dev server)
```

Useful scripts: `npm run seed` / `npm run seed:demo` / `npm run seed:30` to
seed data, `npm run db:clear` / `npm run db:keep100` to trim the database,
`npm test` to run the `node:test` suite in `test/*.test.js` (a few `.mjs`
files in `test/` are standalone Puppeteer scripts, run manually, not part of
`npm test`).

## Deployment

`./push.sh` builds the Docker image, pushes it, and runs `helm upgrade --install`
against the on-prem k3s cluster (see `Dockerfile` and `charts/rmt/`).

## More context

See `RMT-Project-Brief.md` for a deeper architecture/data-model primer aimed
at AI assistants and new contributors.

### Startup probes and private licensing

The application finishes PostgreSQL initialization before opening its HTTP port.
Use `/api/live` for liveness and `/api/ready` for readiness. `/api/health`
remains a compatibility alias for readiness. Readiness returns HTTP 503 if
PostgreSQL becomes unavailable.

Private deployments need the trusted issuer's Ed25519 public key in
`RMT_LICENSE_VERIFY_PUBLIC_KEY`. Set this on the RMT server or container.
The Helm equivalent is `app.licenseVerificationPublicKey`.
The signing key stays with the offline issuer. Existing HMAC-signed licenses
need to be reissued and installed when upgrading to this verification scheme.
Provision the public key and replacement license before upgrading a private
instance. The server verifies the installed signed token on each license check.

### Remi voice preview

Voice mode uses GPT-Live WebRTC. Set `REMI_VOICE_ENABLED=true` and provide a
server-side `REMI_VOICE_OPENAI_API_KEY` for a project with GPT-Live access.
The browser must use HTTPS or localhost. The default model is
`gpt-live-1.1`. `gpt-live-1` is supported by the same adapter. Use
`REMI_VOICE_DEFAULT_VOICE` to choose `marin`, `cedar` or `alloy`,
and `REMI_VOICE_SESSION_SECONDS` to set the duration (30–900 seconds,
default 300). The server rejects new sessions until voice is configured.

```mermaid
sequenceDiagram
    participant B as Remi browser
    participant R as RMT voice API
    participant O as OpenAI GPT-Live
    participant A as Remi briefing
    B->>R: Authenticated SDP offer
    R->>O: Create client-delegated Live session
    O-->>B: WebRTC audio and caption events
    B->>R: Confirm read-only briefing
    R->>A: Run with authenticated tenant and role
    A-->>B: Scoped report
    B->>O: Spoken summary
    B->>B: Save report in the active conversation
    B->>R: End call
    R->>O: Hang up
```

Session creation, briefing and hangup are scoped to the signed-in tenant and
user. The preview keeps session limits in the application process. A
multi-replica deployment needs shared session ownership or sticky routing
before enabling voice. Provider audio is streamed directly over WebRTC,
and RMT keeps live captions in memory. Confirmed reports use the existing
browser-backed chat history. Other operations and approvals continue in
text chat. Realtime 2.1, automatic reconnect and broader agent delegation
are outside this preview. Provider usage is metered by session duration.

Run `node --test test/remiVoice.test.js test/remiWorkspace.test.js` for
the isolated provider-contract and briefing regression checks. Live WebRTC
and language quality require a configured project and an explicit test call.

[OpenAI WebRTC guide](https://developers.openai.com/api/docs/guides/voice-webrtc)
[GPT-Live delegation](https://developers.openai.com/api/docs/guides/live-delegation)
[GPT-Live 1.1 model and pricing](https://developers.openai.com/api/docs/models/gpt-live-1.1)
