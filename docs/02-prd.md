# Zimbabwe Super App — Product Requirements Document (MVP, Harare)

**Document owner:** Product  
**Version:** 1.0  
**Launch market:** Harare, Zimbabwe  
**Expansion:** Bulawayo, Mutare, Gweru, Kwekwe, Masvingo, Victoria Falls, other cities  
**Primary currency:** USD (integer cents internally)

## 1. Product vision

Zimbabwe Super App is a mobile-first, multi-vertical local commerce platform for Zimbabwe. One app connects customers, restaurants, supermarkets, retail shops, service providers and delivery partners across **Food Delivery, Groceries, Retail & Shopping, Parcel & Courier, and More Services** on a single shared logistics network. Customers order in USD, pay with cash or mobile money/card where live credentials exist, and track a verified delivery in real time. Merchants run their own catalogues and orders; drivers manage offers and earnings; administrators run approvals, pricing, promotions, finance and exceptions.

**Brand:** Zimbabwe Super App — *One Platform. Everyday Needs. Connected Local Commerce.*  
**Mission:** Simplify everyday life via technology, convenience, reliable delivery, and local commerce.  
**Vision:** Zimbabwe's leading integrated commerce platform expanding across Africa.
**Personality:** warm, confident, proudly local, operationally serious.  
**Visual identity:** forest green `#0E3B2E`, terracotta `#E2542C`, maize gold `#F4B740`, cream `#FBF6EE`, ink `#15201B`; Fraunces display + Plus Jakarta Sans body; rounded cards and a rising-sun bowl mark.

## 2. Goals and success metrics

| Goal | Metric (Harare first 90 days) |
|---|---|
| Reliable order fulfilment | ≥ 95% of accepted orders delivered; < 2% failed payments |
| Fast operations | Median restaurant acceptance < 3 min; median delivery < 45 min |
| Supply liquidity | 40 approved restaurants, 60 approved drivers, ≥ 70% of orders auto-assigned |
| Demand | 1,500 monthly orders; ≥ 35% repeat customers |
| Take rate | Blended commission ≥ 15% + delivery margin |
| Trust | ≥ 4.3 average restaurant rating; < 3% refund rate |

## 3. Personas

1. **Tendai, 27, Avondale professional** — orders lunch and dinner on Android over mobile data; pays with EcoCash or cash; wants clear fees and fast tracking.
2. **Mbuya Chido, 52, restaurant owner, Milton Park** — wants more orders without hiring a call centre; needs a simple order board and control over sold-out dishes.
3. **Tapiwa, 24, motorcycle rider, Belgravia** — wants fair, transparent pay, clear pickup/drop-off details and daily earnings visibility.
4. **Rudo, 31, Zimbabwe Super App operations lead** — must approve partners, resolve exceptions, monitor city performance and reconcile money.

## 4. Scope: four connected applications

### 4.1 Customer application (web/PWA, mobile-first)

| ID | Requirement | Acceptance criterion |
|---|---|---|
| C1 | Register with phone (+263), email/password or Google | OTP-verified phone or verified Google token creates a session; unverified phone cannot order |
| C2 | Login, refresh session, logout | Access token expires in 15 min; refresh token is rotated and stored httpOnly |
| C3 | Manage addresses | Create/edit/delete addresses with city, suburb, street, landmark, notes, map pin, default |
| C4 | Discover restaurants | Approved restaurants in selected city; filters for search, cuisine, open now, rating, favourites |
| C5 | Browse categories & dishes | Categories and local dish tags surface relevant restaurants; search matches dish names |
| C6 | Restaurant profile & menu | Photos, rating, ETA, fee estimate, opening status, menu categories, options, sold-out states |
| C7 | Cart & item customisation | Quantity, required/optional options, special instructions; one restaurant per cart |
| C8 | Checkout & fees | Server-calculated subtotal, delivery fee, voucher, total; fee shown before placing order |
| C9 | Payment choice | Only methods actually available are selectable; COD works; Paynow redirect/instructions shown when configured |
| C10 | Place order & confirmation | Order number, delivery code, status timeline, estimated prep/delivery time |
| C11 | Real-time tracking | Order room updates over Socket.IO; map shows restaurant, destination and driver; polling fallback |
| C12 | Contact driver / support | `tel:` link to driver; support ticket creation tied to order |
| C13 | Cancel order | Customer may cancel while `pending_restaurant`; paid online orders create a refund record |
| C14 | Rate restaurant & driver | Only after `delivered`; one review per order; aggregates update |
| C15 | History, reorder, favourites | Reorder rebuilds cart from available items; favourites toggle persists |
| C16 | Notifications | In-app list with unread count; real-time toast/event |

### 4.2 Restaurant partner dashboard

| ID | Requirement | Acceptance criterion |
|---|---|---|
| R1 | Apply to join | Authenticated user submits name, owner, contact, location, cuisine, hours, payout details, logo/cover; status `pending` |
| R2 | Admin approval gate | Only `approved` restaurants are discoverable/orderable; rejection reason stored |
| R3 | Order board | Incoming, preparing, ready, completed tabs; sound/toast on new order over socket |
| R4 | Accept/reject | Accept sets prep minutes → `preparing` and triggers dispatch; reject requires reason → `rejected` + refund if paid |
| R5 | Status updates | Mark preparing → ready for pickup; driver pickup/delivery handled by driver app |
| R6 | Menu management | CRUD categories and items; price, image, description, availability, meal deal, popular flag, options |
| R7 | Opening hours & pause | Edit weekly hours; temporary open/closed override |
| R8 | Analytics | Today/week/month sales, orders, AOV, commission, pending payout, top items |
| R9 | Reviews | View restaurant rating and comments |
| R10 | Staff accounts | Owner creates/removes staff logins scoped to their restaurant |
| R11 | Payout visibility | View commission deductions and pending/settled payout entries |

### 4.3 Driver application

| ID | Requirement | Acceptance criterion |
|---|---|---|
| D1 | Apply | Authenticated user submits full name, phone, national ID, licence (where applicable), vehicle type/registration, photo, emergency contact, payout method, documents |
| D2 | Approval gate | Only approved, active drivers can go online and receive offers |
| D3 | Online/offline | Toggle persists; going online shares location and can trigger waiting-order dispatch |
| D4 | Offers | Nearby offers delivered by socket and pollable API; accept/reject; expired offers auto-release |
| D5 | Active delivery flow | Navigate to restaurant → arrived → confirm pickup (order must be ready) → navigate to customer → enter 4-digit delivery code → delivered |
| D6 | Earnings & history | Today/week earnings, completed deliveries, ratings, delivery list |
| D7 | Notifications | New offer, assignment, status updates |
| D8 | Vehicle support | Bicycle, motorcycle, car |

### 4.4 Super administrator dashboard

| ID | Requirement | Acceptance criterion |
|---|---|---|
| A1 | Metrics | Total orders, daily/monthly GMV and net revenue, active customers/restaurants/drivers, avg delivery time, cancellation rate, top restaurants/meals, commission revenue, 14-day chart |
| A2 | Approvals | Approve/reject restaurants and drivers; suspend/reactivate users |
| A3 | Orders & dispatch | View/filter all orders, inspect details, assign/reassign driver |
| A4 | Commissions | Default commission + per-restaurant override; snapshot per order |
| A5 | Delivery pricing | CRUD cities and delivery zones (base, per km, minimum, max distance, surge) |
| A6 | Promotions | CRUD vouchers; CRUD featured/ad campaigns |
| A7 | Support & refunds | View complaints, resolve/reject, process refunds; refund statuses are honest |
| A8 | Finance | Payments list, pending payouts by restaurant/driver, mark payouts paid, ledger view, CSV financial report |
| A9 | Audit | Key admin and financial actions written to audit log |
| A10 | Config status | Show which notification/payment providers are live vs awaiting credentials |

## 5. Business rules

1. **Order pricing (all cents):**
   - `subtotal = Σ (unit_price + option_deltas) × quantity`
   - `delivery_fee = round(max(zone.min_fee, zone.base_fee + zone.per_km × distance_km) × zone.surge)`
   - `discount = voucher rule` (never exceeds subtotal; delivery fee not discounted unless rule supports it)
   - `total = subtotal + delivery_fee − discount`
   - `commission = round(subtotal × restaurant.commission_rate)`
   - `restaurant_payout = subtotal − commission`
   - `driver_pay = driver_base + driver_per_km × (delivery_distance + 2 km pickup allowance)`
   - `platform_net = commission + delivery_fee − driver_pay − discount`
2. **Order states:** `pending_payment → pending_restaurant → preparing → ready_for_pickup → out_for_delivery → delivered`; terminal exceptions `cancelled`, `rejected`, `payment_failed`, `refunded`.
3. **Delivery states:** `offered → accepted → arrived_at_restaurant → out_for_delivery → delivered`; exceptions `rejected`, `expired`, `cancelled`.
4. **Dispatch score:** minimise `0.55 × (distance_to_restaurant / 10 km) + 0.25 × (active_deliveries / max_active) + 0.20 × (1 − idle_minutes / 60 clamped)`. Reject/expire moves to next candidate. Max active deliveries per driver defaults to 1.
5. **Payments:** online orders stay `pending_payment` until provider verification (signed webhook or poll). COD orders are `unpaid` until the driver completes delivery.
6. **Ledger:** double-entry transaction created at delivery. Platform revenue = commission + delivery margin − promo expense.
7. **Cancellation/refund:** free customer cancellation only while `pending_restaurant`. Paid online cancellations create a `refunds` row (`pending` unless provider refund API is configured). Admin marks processed when finance confirms.
8. **Access control:** customers see only their data; restaurant users only their restaurant; drivers only their offers/deliveries; admins all. Suspended accounts are denied.

## 6. Non-functional requirements

- **Performance:** API p95 < 300 ms for catalogue reads at 100k users (indexed queries, connection pooling); initial web payload < 350 KB gzipped excluding images.
- **Availability:** stateless API behind load balancer; PostgreSQL primary with PITR backups; Redis for cache/socket fan-out.
- **Security:** JWT access + rotating refresh, bcrypt(12), OTP hashing, rate limits, Helmet headers, CORS allowlist, Zod validation, parameterised SQL, RBAC scoping, encrypted ID/payout data (AES-256-GCM), private document access, audit logs.
- **Accessibility:** semantic controls, focus states, AA contrast, 44px touch targets.
- **Localisation:** en-ZW copy, USD formatting, +263 normalisation; i18n framework not required for MVP.
- **Observability:** structured request logs, health endpoint, audit log, provider config status.

## 7. Out of scope for this release

Native store binaries, ZWG checkout, grocery, in-app chat, automated Paynow refunds, restaurant self-serve ad billing, ML ranking. These are sequenced in the roadmap rather than faked.

## 8. Release criteria

- [x] Automated API tests cover auth, pricing, order lifecycle, dispatch, ledger, reviews and payment signature verification.
- [x] Web production build succeeds; customer, restaurant, driver and admin routes work against the API.
- [x] No payment method is presented as live without configuration; no fake "paid" state.
- [x] Migrations + seed command + deployment guide + API reference exist.
