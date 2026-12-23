# Zimbabwe Super App — Talabat Feature Analysis & Zimbabwe Adaptation

> Research basis: publicly observable Talabat web/app listings, help-centre and app-store descriptions, plus public Zimbabwean market observations (December 2026). No Talabat source code, trademarks, imagery or proprietary assets are used. Zimbabwe Super App is an independent brand and implementation.

## 1. Why Talabat works

Talabat's advantage is not any single screen. It is a tight operating loop:

1. **Demand aggregation** — a dense restaurant catalogue, strong search/category discovery, personalised home feed and frequent vouchers bring customers back.
2. **Supply density** — restaurant self-onboarding and self-service menus keep selection fresh without headcount-heavy operations.
3. **Logistics control** — dispatch assigns orders to riders, tracks them, and exposes ETAs to customers and support.
4. **Trust systems** — ratings, order issue reporting, refunds and 24/7 help reduce the risk of trying a new restaurant.
5. **Monetisation beyond commission** — delivery fees, sponsored placements, advertising, subscriptions (Talabat Pro-style bundles) and promotional slots.
6. **Operational leverage** — one admin/ops back office sees orders, riders, restaurants, payments and exceptions in real time.

The lesson for Zimbabwe is to replicate the **operating loop**, not the surface styling.

## 2. Feature-by-feature comparison

| Capability | Publicly observable Talabat pattern | Zimbabwe Super App Harare MVP | Zimbabwe adaptation / improvement |
|---|---|---|---|
| Customer registration | Phone/email sign-in, OTP, social login | Phone (+263) + OTP, email/password, Google ID token (when configured) | Phone-first because mobile numbers are the primary identity; email optional. |
| Address management | Saved pinned addresses, labels, notes | Saved addresses with suburb, street, landmark, instructions, map pin, default flag | Landmarks are first-class: "opposite OK Mart, Avondale" is often more useful than a street number. |
| Discovery | Search, cuisine categories, restaurant cards, ratings, fees, offers | Search restaurants/dishes, categories, cuisine filters, open-now, rating, delivery estimate, featured placements | Lightweight cards, compressed imagery and pagination for low-bandwidth links. |
| Restaurant page & menu | Cover, rating, ETA, menu sections, item options | Full menu with categories, options/modifiers, meal deals, sold-out states, special instructions | Local dish taxonomy (sadza, braai, dovi, muboora, chicken, combos) and USD prices. |
| Cart & checkout | Persistent cart, minimum order, vouchers, fee breakdown, payment choice | Server-priced cart preview, voucher validation, distance-based fee, COD and online methods | All totals re-calculated on the server; no client-trusted prices. |
| Payments | Cards, wallets, cash in select markets | Cash on delivery (live) + Paynow hosted checkout for EcoCash/InnBucks/cards when credentials are configured; ZIPIT adapter slot | Never marks an online order paid without a verified provider status/hash. Payment methods are shown only when actually available. |
| Order tracking | Status timeline, rider location, ETA | Socket.IO order room, live status timeline, driver GPS map, delivery code | Tracking degrades gracefully to polling; driver location updates are low-frequency (~10s). |
| Dispatch | Nearest-rider assignment with ETA/workload | Scored dispatch: proximity 55%, workload 25%, idle time 20%; offers with expiry, reject/next-candidate flow, admin reassignment | Bicycle, motorcycle and car modes; pickup allowance in driver pay; city-agnostic. |
| Driver onboarding | Documents, approval, vehicle details | Profile, national ID/licence details encrypted, vehicle and documents, admin approval, online/offline toggle | Emergency contact and payout details collected; documents stored privately. |
| Restaurant onboarding | Application, menu, approval, dashboard | Full application, encrypted payout details, admin approval, menu/category management, images, opening hours, staff accounts | Owners can run day-to-day operations without calling support. |
| Restaurant order flow | Incoming → accept → prepare → ready | Incoming queue, accept with prep time, reject with reason, preparing, ready for pickup, auto-dispatch | Prep-time changes are pushed to the customer. |
| Restaurant analytics | Sales, payouts, commission | Today/week/month sales, AOV, commission, pending payout, top items, reviews | Commission rate snapshot stored on each order for auditability. |
| Reviews | Restaurant and rider ratings | Post-delivery restaurant + driver ratings, one review per order, aggregate updates | Reviews only after a delivered order. |
| Promotions | Vouchers, discounts, sponsored listings | Percentage/fixed vouchers with caps and limits, featured restaurant placements, ad campaign records | Platform-funded vouchers are visible as a ledger expense; no hidden margin. |
| Support & refunds | Help centre, issue reporting, refunds | Support tickets, admin resolution, refund records; online refunds flagged manual unless provider API supports them | Honest refund states instead of instant fake refunds. |
| Admin | Ops console, approvals, reports | Approvals, users, live orders, reassignment, zones, commissions, vouchers, campaigns, complaints, payments, payouts, CSV reports, audit log | Single console for Harare launch and multi-city expansion. |
| Notifications | Push, email, SMS | In-app + WebSocket notifications; WhatsApp Cloud API and Twilio SMS adapters when configured; dev OTP only outside production | WhatsApp is central to Zimbabwean commerce, so it is a first-class outbox channel. |

## 3. What to replicate conceptually

- The browse → restaurant → cart → checkout → track → rate loop.
- Restaurant self-service and admin approval gates.
- Rider dispatch as an explicit, observable state machine.
- Transparent fee breakdown before payment.
- Commission configuration per restaurant.
- An ops console that can intervene when automation stalls.

## 4. What to improve for Zimbabwe

| Local reality | Product response |
|---|---|
| Cash still dominates | COD works end-to-end with no online dependency. Cash is recorded as collected only when the driver completes delivery. |
| Mobile money is fragmented | One payment abstraction; Paynow is the first live-capable gateway. Direct EcoCash/InnBucks/ZIPIT APIs are adapter slots that require merchant onboarding — not fabricated endpoints. |
| WhatsApp is the default inbox | Transactional notifications have a WhatsApp adapter; in-app notifications always work. |
| Addresses are landmark-based | Suburb + landmark + free-text instructions + optional pin. |
| Bandwidth is expensive | Small JS bundle, compressed local images, system-font fallback, skeleton states, no autoplay video, pollable APIs if sockets drop. |
| Delivery economics are tight | Zone-based minimum fees, per-km pricing, surge multiplier, driver base + per-km pay, and platform subsidy visibility. |
| Restaurants are small operators | Staff accounts, simple order board, no mandatory hardware, meal deals, one-tap open/close override. |
| Trust in online prepayment is low | Delivery code confirmation, verified payment status, auditable ledger, visible refund state. |

## 5. Features deliberately deferred beyond the Harare MVP

- Native app-store binaries (the MVP is an installable PWA; an Expo React Native shell can consume the same API).
- Grocery/retail verticals and multi-store baskets.
- Rider tipping in-app (cash tips still work).
- ZWG settlement and multi-currency FX quoting.
- Live rider navigation turn-by-turn (deep links to Google Maps/geo URI are provided).
- Automated provider refunds for Paynow (manual finance workflow until refund API access is confirmed).
- Machine-learned ranking; MVP uses deterministic featured/rating/distance ordering.
