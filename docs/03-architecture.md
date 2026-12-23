# Zimbabwe Super App — System Architecture

## 1. Architecture at a glance

```
                       ┌─────────────────────────────────────────────┐
                       │        React + Vite + Tailwind PWA           │
                       │  Customer · Restaurant · Driver · Admin      │
                       │  (installable on Android/iOS/desktop)        │
                       └───────────────┬─────────────┬───────────────┘
                             HTTPS/REST │             │ WSS (Socket.IO)
                                       ▼             ▼
                  ┌──────────────────────────────────────────────────┐
                  │            Fastify API (Node 22, TypeScript)     │
                  │  Auth/RBAC · Catalogue · Orders · Dispatch       │
                  │  Payments · Ledger · Admin · Notifications       │
                  │  Zod validation · Rate limits · Helmet · Uploads │
                  └───────┬───────────────┬───────────────┬──────────┘
                          │ SQL           │ cache/pubsub  │ HTTPS
                          ▼               ▼               ▼
                  ┌──────────────┐  ┌──────────┐   ┌────────────────────┐
                  │ PostgreSQL   │  │  Redis   │   │ Paynow / WhatsApp  │
                  │ (PGlite in   │  │ (optional│   │ Cloud API / Twilio │
                  │  local dev)  │  │ in dev)  │   │ / Google Identity  │
                  └──────────────┘  └──────────┘   └────────────────────┘
                          │
                  ┌──────────────┐
                  │ Object store │  local disk in MVP; S3/R2 in production
                  └──────────────┘
```

## 2. Stack decision and alternatives

| Layer | Chosen | Alternatives considered | Why chosen |
|---|---|---|---|
| Web/PWA | React 19, Vite, TypeScript, Tailwind CSS, React Router | Next.js | Four role-based portals share one design system and auth layer. Vite produces a small static bundle deployable on any CDN, with no server-rendering infrastructure needed for an authenticated app. Next.js is a good future choice for SEO landing pages. |
| Mobile | Installable PWA (MVP); API is client-agnostic for Expo | Expo React Native from day one | PWA ships now for Android/iOS with one codebase. The REST + Socket.IO contract is ready for an Expo client; native push/store review is a later workstream. |
| API | Fastify 5 + TypeScript, modular services | NestJS | Fastify has lower overhead and a smaller operational surface while still supporting plugins, schemas and dependency injection patterns. The code is split by domain (`services/`, `routes/`) so it can be migrated to NestJS if team conventions require it. |
| Database | PostgreSQL 15+ (production), PGlite embedded PostgreSQL (local dev/tests) | SQLite, MySQL | One PostgreSQL-dialect schema runs unchanged locally and in production. PGlite removes Docker as a prerequisite for reviewers/developers. `pg` Pool is used when `DATABASE_URL` is set. |
| Cache / realtime fan-out | Redis 7 (optional) + Socket.IO | Pure in-memory | Local mode works without Redis. Production sets `REDIS_URL` for the Socket.IO Redis adapter and shared cache; API instances remain stateless. |
| Realtime | Socket.IO (JWT handshake, rooms per user/order/restaurant) | SSE, raw WebSocket | Rooms + reconnect + fallback polling fit order tracking and dispatch offers. |
| Maps | Leaflet + OpenStreetMap tiles (MVP) | Google Maps, Mapbox | No API key or billing dependency at launch. Coordinates, haversine pricing and deep links to Google Maps are provider-agnostic. Swap the tile/geocoding provider when traffic justifies it. |
| Payments | Provider-agnostic payment service; Paynow hosted checkout adapter; COD | Direct bank/mobile-money APIs | Paynow is a documented Zimbabwean gateway aggregating EcoCash, InnBucks and cards. Direct EcoCash/InnBucks/ZIPIT merchant APIs require commercial onboarding; adapter slots exist but refuse to pretend they are configured. |
| Notifications | In-app outbox + WhatsApp Cloud API / Twilio adapters | Hard-coded SMS vendor | WhatsApp is the dominant business messaging channel in Zimbabwe; Twilio covers SMS OTP fallback. Unconfigured providers are recorded as skipped, not "sent". |
| Hosting | Containerised API + managed PostgreSQL/Redis + CDN static web | Serverless-only | Predictable long-lived WebSocket connections and simple scaling. |

## 3. Repository layout

```
zaieats/
├─ apps/
│  ├─ api/                 Fastify API, services, migrations runner, tests
│  └─ web/                 React PWA with four role portals
├─ db/migrations/          PostgreSQL SQL migrations (single source of truth)
├─ docs/                   PRD, research, architecture, API, payments, testing, deployment
├─ scripts/                End-to-end smoke script
├─ data/                   Local PGlite data + uploads (gitignored)
├─ docker-compose.yml      PostgreSQL + Redis + API + web (production-like)
└─ package.json            npm workspaces + scripts
```

## 4. Backend modules

| Module | Responsibilities |
|---|---|
| `lib/db.ts` | Unified `Db` interface: `query`, `tx`, `close`. PGlite adapter for local/test, `pg.Pool` adapter for production. |
| `lib/migrate.ts` | Applies `db/migrations/*.sql` in order, records `schema_migrations`, idempotent. |
| `lib/security.ts` | bcrypt hashing, JWT sign/verify, opaque refresh tokens, AES-256-GCM encryption, OTP HMAC, CSV escaping. |
| `lib/geo.ts` | Haversine distance, ETA by vehicle, Zimbabwe phone normalisation, coordinate validation. |
| `services/auth.ts` | Registration, OTP, login, refresh rotation, Google token verification, RBAC helpers. |
| `services/catalogue.ts` | Restaurant discovery/search, menu assembly, open-now logic, fee estimates. |
| `services/orders.ts` | Server-side pricing, voucher validation, order placement, state transitions, cancellation, reviews. |
| `services/dispatch.ts` | Candidate scoring, offer lifecycle, accept/reject/expire, admin assignment/reassignment, driver status flow. |
| `services/ledger.ts` | Double-entry order sale transactions, payout summaries, payout settlement, refund entries. |
| `services/payments/*` | `PaymentProvider` interface, `CashProvider`, `PaynowProvider` (hash, initiate, poll, webhook verify), `ZipitAdapter` (configuration-gated). |
| `services/notifications.ts` | In-app outbox + WhatsApp/Twilio delivery, OTP delivery, dev-only code echo. |
| `realtime.ts` | Socket.IO rooms, JWT handshake, event emitters, location relay. |
| `routes/*` | Thin HTTP layer with Zod schemas and role guards. |

## 5. Key flows

### 5.1 Order + dispatch

```
Customer            API                  Restaurant          Dispatch            Driver
   │  POST /orders    │                      │                  │                  │
   ├─────────────────►│ price, voucher, fee  │                  │                  │
   │                  │ create order+payment │                  │                  │
   │◄─────────────────┤ order + pay info     │                  │                  │
   │  (COD confirmed / Paynow redirect / webhook verifies)       │                  │
   │                  ├─ notify new order ──►│                  │                  │
   │                  │◄─ accept + prep mins ─┤                  │                  │
   │                  ├─ status=preparing ───►│                  │                  │
   │                  ├───────────────────────┼─ offerNext ─────►│ score candidates │
   │                  │                       │                  ├─ offer (45s) ───►│
   │                  │                       │                  │◄─ accept ────────┤
   │◄─ driver assigned┤                       │                  │                  │
   │                  │◄──────────────── ready for pickup ──────┤                  │
   │                  │◄──────────────── arrived + picked up ───┤                  │
   │◄─ out for delivery + live location ─────┼──────────────────┤                  │
   │                  │◄──────────────── complete + delivery code ─────────────────┤
   │◄─ delivered ─────┤ ledger + payout entries + notifications   │                  │
```

### 5.2 Dispatch scoring

For each approved, online, non-suspended driver with `last_lat/lng`, `active_deliveries < max_active` and no prior rejection for this order:

```
proximity  = haversine(driver, restaurant) / 10 km        (clamped 0..1)
workload   = active_deliveries / max_active                (0..1)
idle       = clamp(minutes_since(last_delivery_at or approved_at) / 60, 0, 1)
score      = 0.55 * proximity + 0.25 * workload + 0.20 * (1 - idle)
```

Lowest score wins. An offer expires after `OFFER_TTL_SECONDS` (default 45). Reject/expire immediately offers the next candidate. If no candidate exists the order waits in `preparing`/`ready_for_pickup`; going online or admin reassignment retries dispatch. A periodic sweeper expires stale offers.

### 5.3 Payment verification

- **Cash:** `payments.status = pending`, `orders.payment_status = unpaid`; only driver delivery completion marks it `paid` and writes the ledger.
- **Paynow:** order is `pending_payment`; server calls `initiatetransaction` with SHA-512 hash; stores `poll_url`, `redirect_url`/instructions; provider webhook (`resulturl`) and poll endpoint verify hash and reference/amount before marking `paid` and moving order to `pending_restaurant`.
- **ZIPIT / direct rails:** adapter returns `503 PROVIDER_NOT_CONFIGURED` until merchant credentials and API contract are supplied. The UI disables unavailable methods.

## 6. Realtime rooms & events

| Room | Members | Events |
|---|---|---|
| `user:{userId}` | Any authenticated user | `notification`, `delivery:offer`, `order:update` |
| `restaurant:{restaurantId}` | Staff of that restaurant | `order:new`, `order:update` |
| `order:{orderId}` | Customer, assigned driver, restaurant staff, admins (membership checked) | `order:update`, `order:location` |
| `drivers:city:{cityId}` | Online drivers in city | `dispatch:waiting` (optional) |
| `admins` | Admins | `order:update`, `payment:update` |

Clients fall back to polling (`GET /orders/:id`, `GET /driver/offers`) if the socket disconnects. Location updates are relayed to the order room and persisted in `delivery_locations` for active deliveries.

## 7. Security architecture

- **Authentication:** short-lived JWT access tokens (15 min, Bearer header) + opaque refresh tokens (30 days, hashed in DB, rotated, httpOnly `SameSite=Lax` cookie scoped to `/api/auth`). Access tokens are held in memory/sessionStorage by the SPA.
- **Authorisation:** role guard (`customer`, `restaurant_owner`, `restaurant_staff`, `driver`, `admin`) plus resource scoping on every query (customer_id, restaurant_id via `restaurant_staff`, driver_id). Admin-only routes guarded separately.
- **Passwords:** bcrypt cost 12. OTPs: 6 digits, HMAC-SHA256 at rest, 10-minute expiry, max 5 attempts, single-use, request rate limited.
- **Sensitive fields:** national ID, licence number, payout details encrypted with AES-256-GCM (`ENCRYPTION_KEY`, 32-byte base64). API returns masked metadata only.
- **Input:** Zod validation for body/params/query; parameterised SQL only; upload MIME/size allowlist; CSV fields quoted.
- **Web hardening:** Helmet, strict CORS allowlist, JSON body limit, per-route rate limits (auth stricter), no stack traces in production errors.
- **Private documents:** stored outside the public upload directory; served through an authenticated route restricted to the owner and admins.
- **Audit:** admin approvals, suspensions, refunds, payouts, commission/zone changes, reassignments recorded in `audit_logs`.
- **Payments:** no card data touches Zimbabwe Super App servers (hosted checkout). Webhook hash verified; amount and reference checked; idempotent state transitions.
- **Secrets:** environment variables only; `.env` gitignored; no default production secrets.

## 8. Scalability path (100 → 100,000+ users)

| Stage | Changes |
|---|---|
| 100 users | Single API instance, PGlite or single Postgres, local uploads, in-memory Socket.IO. Current MVP. |
| 1,000 users | Managed Postgres (daily backups + PITR), Redis adapter for Socket.IO, object storage (S3/R2), 2 API replicas behind TLS load balancer, CDN for static web/uploads. |
| 10,000 users | Read replica for catalogue/analytics, Redis caching for discovery, pgBouncer pooling, background worker for notifications/payouts, partitioned orders/ledger by month. |
| 100,000+ users | Multi-AZ Postgres + read replicas, city-sharded dispatch workers, queue-based notification fan-out, dedicated dispatch service using Redis GEO, CDN image resizing, observability (OpenTelemetry, metrics, alerting). No client contract changes required. |

The stateless API, SQL-first data layer, provider abstractions and room-based realtime design avoid a rewrite at each step.

## 9. Deployment topology

- **Local:** `npm install && npm run seed && npm run dev` (PGlite + local uploads, no external services).
- **Production-like:** `docker compose up --build` (Postgres 16, Redis 7, API container, Nginx serving built web + proxying `/api`, `/socket.io`, `/uploads`).
- **Managed cloud:** API on Render/Fly.io/ECS/App Runner, managed Postgres + Redis, static web on Cloudflare Pages/Vercel/Netlify, uploads on S3/R2. See `docs/08-deployment.md`.
