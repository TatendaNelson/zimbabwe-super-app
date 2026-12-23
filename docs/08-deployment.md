# Zimbabwe Super App — Deployment Guide

## 1. Runtime architecture

- **Single-origin production (recommended for MVP):** the Fastify API serves the built React SPA (`apps/web/dist`) on the same origin, plus `/api/*`, `/uploads/*` and `/socket.io/*`. Run `npm run build` then `npm start`. Hashed assets are cached for 1 year; `index.html` is `no-cache`; non-API GET routes fall back to `index.html`.
- **Split-origin development:** `npm run dev` runs the API on `:3001` and Vite on `:5173` with proxies for `/api`, `/uploads` and `/socket.io` (including WebSocket upgrade).
- **Database:** `DATABASE_URL` selects PostgreSQL (`pg.Pool`). When omitted (development/test only) the API uses embedded PGlite in `DATA_DIR/pgdata`. Production refuses to start without `DATABASE_URL`, `JWT_SECRET` and `ENCRYPTION_KEY`, and forces `DEV_ECHO_OTP=false`.
- **Realtime:** Socket.IO 4 with JWT handshake. Set `REDIS_URL` to enable `@socket.io/redis-adapter` for multiple API instances; without it, an in-memory adapter works for a single instance.

## 2. Environment variables

Copy `.env.example` to `.env` and fill in production values.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enables safeguards and serves the built SPA |
| `PORT` / `HOST` | `3001` / `0.0.0.0` | API listen address |
| `APP_URL` | `http://localhost:5173` | Customer-facing web origin (return links, CORS) |
| `API_PUBLIC_URL` | `http://localhost:3001` | Public API origin (Paynow result URL default) |
| `CORS_ORIGINS` | `APP_URL,localhost:5173,127.0.0.1:5173` | Comma-separated allowed origins |
| `WEB_DIST_DIR` | `apps/web/dist` | Built SPA directory for single-origin serving |
| `DATABASE_URL` | — | **Required in production** (`postgres://user:pass@host:5432/zaieats`) |
| `DATABASE_POOL_MAX` | `20` | PostgreSQL pool size |
| `DATABASE_SSL` | auto | `true` (`rejectUnauthorized: false`) or `false` |
| `REDIS_URL` | — | Enables Socket.IO Redis adapter for multi-instance scaling |
| `DATA_DIR` / `UPLOAD_DIR` | `data` / `data/uploads` | PGlite data and uploaded files (mount persistent volume) |
| `JWT_SECRET` | dev fallback | **Required in production, ≥ 32 chars** |
| `ENCRYPTION_KEY` | dev fallback | **Required in production, ≥ 32 chars** (AES-256-GCM for payout details) |
| `DEV_ECHO_OTP` | `true` in dev | **Must be false in production** |
| `SEED_DEMO` | `true` | **Set to `false` in production** — demo accounts are for development only |
| `DEFAULT_COMMISSION_RATE` | `0.10` | Default merchant commission (8–15% band) |
| `DRIVER_BASE_PAY_CENTS`, `DRIVER_PER_KM_CENTS` | `60`, `16` | Rider pay formula |
| `DRIVER_MAX_ACTIVE_DELIVERIES`, `OFFER_TTL_SECONDS`, `DISPATCH_SWEEP_MS` | `1`, `45`, `10000` | Dispatch tuning |
| `RATE_LIMIT_MAX` | `600` | Global per-IP requests/minute |
| `LOG_LEVEL` | `info` | Pino log level |
| `PAYNOW_*` | see `07-payment-integration.md` | Merchant credentials and URLs |
| `WHATSAPP_*`, `TWILIO_*`, `GOOGLE_CLIENT_ID` | — | Optional notification / sign-in integrations |
| `SUPPORT_PHONE`, `SUPPORT_WHATSAPP` | `+263771000001`, empty | Shown via `/api/config` |

## 3. Migrations & seed data

- Migrations live in `db/migrations/` (`001_init.sql`, `002_superapp.sql`) and are applied automatically on startup via `apps/api/src/lib/migrate.ts`, tracked in `schema_migrations`. They are idempotent and safe to run on an existing database.
- `npm run seed` populates development demo data (Harare, 12+ merchants across 5 verticals, riders, vouchers, historical demo orders). Seeding only runs when `users` is empty and `SEED_DEMO=true`.
- `npm run reset` wipes the local development database. **Never run against production.**
- Production setup:
  1. Provision PostgreSQL and create the database/user.
  2. Set `.env` (`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, `SEED_DEMO=false`, `DEV_ECHO_OTP=false`, `APP_URL`, `API_PUBLIC_URL`, `PAYNOW_*`).
  3. `npm ci && npm run build`
  4. `npm start` — migrations run automatically on boot.
  5. Create the first admin account through a controlled onboarding script or SQL (do not ship seeded demo credentials).

## 4. Docker

`docker-compose.yml` provides `postgres`, `redis` and `api` (which serves the built web app). Build the SPA first with `npm run build`, then run `docker compose up --build`. Mount a persistent volume for `DATA_DIR` / uploads.

## 5. Health, scaling & operations

- Liveness probe: `GET /api/health` → `{ status: 'ok', database, realtime, time }`.
- Horizontal scaling: set `REDIS_URL` so Socket.IO rooms (`user:{id}`, `restaurant:{id}`, `order:{id}`, `admins`, `drivers:{id}`) work across instances; use sticky sessions for WebSocket polling transport or force WebSocket transport on the client.
- Backups: schedule `pg_dump` for PostgreSQL and snapshot the uploads volume; verify restore procedure before launch.
- Monitoring: log dispatch failures, `payment_events` of type `amount_mismatch` / `initiation_failed`, and 5xx rates; expose `/api/health` to uptime monitoring.
- Security: HTTPS everywhere with HSTS; rotate `JWT_SECRET` / `ENCRYPTION_KEY` carefully (rotating `ENCRYPTION_KEY` requires re-encrypting saved payout details); keep Paynow integration key out of logs and client bundles.
