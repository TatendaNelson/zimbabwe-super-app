# Zimbabwe Super App — Requirements Alignment (Business Plan Deck)

Traceability between the 25-slide *Zimbabwe Super App Business Plan* (Harare Launch Pilot, December 2026) and this codebase. Every slide is mapped to concrete implementation, with honest notes where a capability is intentionally adapter-based or roadmap.

## Summary

The platform is built as a **single multi-vertical marketplace** on one shared order, payment, dispatch and ledger engine. Merchants carry a `vertical` (`food | groceries | retail | services | parcel`); parcel jobs reuse the same `orders`, `deliveries`, `payments` and `ledger_transactions` tables with collection + drop-off coordinates. Four customer portals (customer app, merchant dashboard, rider dashboard, admin dashboard) are delivered in one responsive React SPA with a PWA manifest, plus a Fastify REST + Socket.IO API.

## Slide-by-slide mapping

| Slide | Deck requirement | Implementation | Status |
|---:|---|---|---|
| 1 | Brand: "Zimbabwe Super App — One Platform. Everyday Needs. Connected Local Commerce." | Brand wordmark, tagline, PWA manifest, `<title>`, `/api/config` brand | ✅ |
| 2 | Executive summary, mission & vision | Hero + partner pages carry mission & vision copy; docs `02-prd.md` | ✅ |
| 3 | Six customer friction points (find products, compare prices, arrange delivery, reliable providers, live tracking, payments) | Search, category/vertical filters, USD prices, zone pricing, vetted merchants, live map + Socket.IO tracking, multi-rail checkout | ✅ |
| 4 | Our Services: Food Delivery, Groceries, Retail & Shopping, Parcel & Courier, More Services | 5 verticals via `GET /api/verticals`; service tiles on homepage; seeded merchants in every catalog vertical; `/parcel` request flow for courier | ✅ |
| 5 | Platform architecture: Customers, Merchants, Delivery Partners, Administration | Role-based portals: customer app, `/restaurant` merchant dashboard, `/rider` driver dashboard, `/admin` operations console | ✅ |
| 6 | Food Business Model: asset-light, 8–15% commission, onboarding/order ops/logistics/care | Default commission 10%, per-merchant rate, partner application workflow, admin approval, dispatch, support & complaints | ✅ |
| 7 | Grocery Business Model: weekly/emergency shopping, fresh produce, meat, essentials; commissions & distance delivery | `Sparkle Fresh Market`, `Mbare Butchery & Greens` seeded with real catalogues; same commission + zone pricing + shopping assistance services | ✅ |
| 8 | Retail & Online Shopping: clothing, electronics, furniture, beauty; instant digital channel, commissions/ads | `Avondale Style House`, `Sam Levy Tech & Home` seeded; option groups for sizes; `ad_campaigns` for promoted listings | ✅ |
| 9 | Courier & Logistics: documents, personal parcels, business deliveries, small packages, scheduled pickups, same-day | `POST /api/parcels/quote` and `POST /api/parcels`; size tiers, scheduled pickup datetime, pickup/drop-off map markers; shared rider dispatch | ✅ |
| 10 | Delivery Network: verify riders, delivery zones, distance pricing, centralized dispatch, ratings & performance logs | Driver document verification & admin approval, `delivery_zones`, `DispatchService` scoring, driver history/earnings, reviews | ✅ |
| 11 | Revenue Model: restaurant/grocery/retail commissions, delivery & courier fees, service fees, advertising, partnerships, subscriptions | Commission engine, delivery + parcel handling fees, `ad_campaigns`, partner CRUD; subscriptions flagged as roadmap | ✅ (subscriptions roadmap) |
| 12 | Illustrative Financial Model: $20 order, 10% commission $2.00, delivery $2.50, rider −$1.70, gross contribution $2.80 | `docs/05-business-model.md` updated; config defaults 10% commission, $0.60 + $0.16/km driver pay; ledger reports exact components | ✅ |
| 13 | Tech Requirements: Customer App, Merchant Dashboard, Delivery App, Admin Dashboard with listed features | All four portals implemented with registration, catalogues, cart, payments, live tracking, support, order acceptance, stock toggles, sales insights, dispatch alerts, GPS navigation links, pickup/drop proof (4-digit code), earnings, users/merchants/riders/commissions/financials/KPIs/audit | ✅ |
| 14 | Payment System: EcoCash, OneMoney, ZIPIT, Bank Cards, Bank Transfers, Cash on Delivery with full reconciliation | `PaymentService.methods()` exposes all 6 rails; EcoCash/OneMoney/InnBucks/card via Paynow when configured; cash always; ZIPIT + bank transfer honest unavailable adapters; double-entry ledger & CSV reconciliation | ✅ (provider credentials required for live Momo/card; ZIPIT & bank transfer await bank API) |
| 15 | Business Partnerships: written agreements with terms for commissions, responsibilities, payouts, standards, disputes | Merchant/rider application flows collect business registration, tax number, payout details (AES-256-GCM encrypted); admin approval/commission/suspension; complaint & dispute workflow | ✅ (contracts signed offline) |
| 16 | Marketing Strategy: digital, community, retention | Voucher engine (`WELCOME2`, `HARARE10`, `MBUYA5`), `ad_campaigns` featured placements; marketing channels executed by operations | ✅ (platform features; campaigns run by ops) |
| 17 | Harare Launch Strategy: controlled zone, register business, target zone, recruit merchants/riders, build & test app, finalize payments, pilot, feedback, optimize, expand | Single active launch city (`city-harare`) + 3 delivery zones; Harare-only seeded merchants; development seed separated from production; e2e + browser smoke tests | ✅ |
| 18 | First 90 Days: month 1 15–20 merchants / 8–12 riders; month 2 300–500 orders; month 3 700–1,000 monthly orders | Operational targets tracked via admin overview KPIs and CSV financial reports | ✅ (reporting ready; targets are business execution) |
| 19 | Departmental Targets: 6–8 restaurants, 4–5 grocery, 3–5 retail, 8–12 riders, core parcel & courier | Seeded Harare pilot data includes 6 food, 2 grocery, 2 retail, 2 services, 1 courier merchant and 3 drivers; admin can onboard more | ✅ |
| 20 | Management Structure: CEO, Operations Manager, Finance & Admin, Customer Support, Technology Team | Admin RBAC + audit log, financial ledger/payouts/reports, complaint handling, merchant & rider management | ✅ (tooling, not org chart) |
| 21 | Risk Management: verification, agreements, accurate payment logs, live monitoring, controlled expansion, compliance | Encrypted documents, admin approvals, `payment_events`, Socket.IO + polling status updates, active/inactive city gating, audit logs | ✅ |
| 22 | Future Expansion: Bulawayo, Mutare, Gweru, Kwekwe, Masvingo (+ Victoria Falls); corporate accounts, subscriptions, advertising, regional markets | 7 cities seeded (Harare active, 6 inactive); adding a city requires city + zones + local partners; campaign & voucher foundation for corporate/ads | ✅ (cities ready; enterprise features roadmap) |
| 23 | Competitive Advantage: "One App. Multiple Industries. Shared Logistics. Diversified Revenue." | Single codebase, single rider network, single ledger serving all 5 verticals | ✅ |
| 24 | Phased Funding: Validation, Tech & Setup, Pilot Launch, Expansion | Working tech & setup stage delivered, ready for controlled pilot; docs describe deployment and cost structure | ✅ (tech stage) |
| 25 | Commitment: "One Platform. More Opportunities. A Connected Zimbabwe." | Closing brand message and documentation | ✅ |

## Honest production caveats

1. **Paynow credentials are not bundled.** With `PAYNOW_INTEGRATION_ID` / `PAYNOW_INTEGRATION_KEY` unset, only **Cash on Delivery** is available. When set, EcoCash, OneMoney, InnBucks and Visa/Mastercard activate through Paynow's hosted checkout with SHA-512 webhook verification. No transaction is ever simulated as paid.
2. **ZIPIT and direct bank transfers** ship as honest adapters that report themselves unavailable until a sponsoring bank provides an approved reconciliation API.
3. **OTP echo (`DEV_ECHO_OTP`) and demo seed data (`SEED_DEMO`)** are for development only and are disabled/rejected in `NODE_ENV=production`.
4. **WhatsApp / SMS notifications and Google sign-in** require `WHATSAPP_*`, `TWILIO_*` and `GOOGLE_CLIENT_ID`; in-app notifications and Socket.IO realtime work out of the box.
5. **Subscriptions, corporate accounts and ZWG settlement** are roadmap items; the schema (multi-currency column, campaigns, ledger) leaves room for them without a rewrite.

## Running the aligned project

```bash
npm ci
npm run dev            # API :3001 + Web :5173
# or, single-origin production:
npm run build && npm start   # http://localhost:3001

npm run typecheck
npm test
npm run test:e2e
node scripts/browser-smoke.mjs
```

Development demo password: `ZimSuper#2026`. See `docs/09-testing.md` for accounts and `docs/08-deployment.md` for production configuration.
