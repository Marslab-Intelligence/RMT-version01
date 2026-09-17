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
