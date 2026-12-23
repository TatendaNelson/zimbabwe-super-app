# Zimbabwe Super App — Testing Guide

## 1. Automated test layers

| Layer | Command | What it covers |
|---|---|---|
| TypeScript typecheck | `npm run typecheck` | API + web type safety |
| Unit / integration tests | `npm test` | Vitest suite against in-memory DB: auth & OTP, RBAC, catalogue, pricing, vouchers, full COD order lifecycle, dispatch, delivery code, double-entry ledger, payouts, refunds, Paynow hash/signature/webhook/poll/failure cases (19 tests) |
| End-to-end API smoke | `npm run test:e2e` | Boots the real API with PGlite, registers a customer, places a cash order, restaurant accept/ready, driver online/accept/arrived/picked-up/complete with code, admin overview/ledger/payout checks, complaint, review, plus a parcel/courier job on the shared rider network (18 steps) |
| Browser smoke | `npm run test:browser` | Real headless Chrome via `playwright-core` against the built SPA + API: customer login → home → service verticals & parcel quote → storefront → basket → checkout → place order → tracking; restaurant accept/ready; rider accept/arrived/pickup/code; admin checks; mobile overflow. Screenshots in `data/screenshots/` (12 steps) |

## 2. What the tests assert

- **Money:** all amounts are integer cents; order quote subtotal, commission, delivery fee, driver pay and voucher discount are computed server-side, never trusted from the client.
- **Ledger integrity:** every `ledger_transactions` entry has equal debits and credits.
- **Payment honesty:** no status is marked paid from a redirect; Paynow webhooks and polls require a valid SHA-512 signature; amount mismatch is rejected.
- **Dispatch & delivery:** 4-digit delivery code required at drop-off; `ORDER_NOT_READY`, `ORDER_NOT_ASSIGNABLE`, `ACTIVE_DELIVERY`, `INVALID_DELIVERY_CODE` enforced.
- **Role isolation:** customers, restaurant staff, riders and admins only see their own data; admin audit log records sensitive actions.

## 3. Manual QA checklist (Harare pilot)

1. **Customer:** register with phone OTP, verify phone, add address, browse all 5 service verticals, filter by vertical/cuisine/deals, add items with options, apply voucher, quote, place COD order, track live, rate order.
2. **Parcel & Courier:** open `/parcel`, pick collection point and drop-off, select size, get live quote, submit COD request, confirm rider offer includes pickup location and 4-digit code.
3. **Merchant dashboard:** sign in as a merchant, accept order, mark ready, toggle sold-out items, inspect insights and payouts.
4. **Rider dashboard:** go online, accept offer, navigate, arrive, pick up, complete with 4-digit code, check earnings.
5. **Admin:** approve a pending merchant and rider, adjust commission, view ledger/reports, export CSV, process refund two-step, record payout, inspect audit log, review config status.
6. **Payments (when Paynow configured):** start EcoCash/OneMoney/InnBucks/card payment, verify webhook marks order paid, verify redirect alone does not, verify retry creates a new reference, verify refund flow.
7. **Offline / low bandwidth:** confirm offline banner, cached shell, error/loading/empty states and retry actions.

## 4. Demo accounts (development seed only)

Password for all seeded accounts: `ZimSuper#2026`.

| Role | Email |
|---|---|
| Admin | `admin@zaieats.co.zw` |
| Customer | `tendai@example.co.zw` |
| Restaurant owner (Food) | `chido@mbuya.co.zw` |
| Restaurant staff | `staff@mbuya.co.zw` |
| Grocery owner | `tatenda@sparklefresh.co.zw` |
| Retail owner | `tereza@stylehouse.co.zw` |
| Services owner | `precious@cleangolaundry.co.zw` |
| Approved rider (online) | `tapiwa@rider.co.zw` |
| Approved rider (offline) | `rutendo@rider.co.zw` |

OTP codes are echoed on screen in development (`DEV_ECHO_OTP=true`). Set `SEED_DEMO=false` and `DEV_ECHO_OTP=false` in production.
