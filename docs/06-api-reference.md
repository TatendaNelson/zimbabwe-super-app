# Zimbabwe Super App — API Reference

Base URL: `http://localhost:3001` (dev) · all routes under `/api` unless noted.
Content type: `application/json` for requests and responses (uploads use `multipart/form-data`).
Auth: `Authorization: Bearer <accessToken>` (15-minute JWT). Refresh tokens live in the
`zaieats_refresh` httpOnly cookie (path `/api/auth`, SameSite=Lax, 30 days, rotated on every refresh).

## Conventions

- **Money** is always integer **cents** (USD). Field names end in `Cents`.
- **Times** are ISO-8601 strings (UTC).
- **Errors** use the envelope `{ "error": "Human readable message", "code": "MACHINE_CODE", "details"?: {...} }`
  with a matching HTTP status: `400` validation, `401` unauthenticated, `403` forbidden/role, `404` not found,
  `409` state conflict (e.g. `ORDER_NOT_READY`, `ACTIVE_DELIVERY`, `INVALID_DELIVERY_CODE`), `429` rate limited.
- **Roles** (`users.role`): `customer`, `restaurant_owner`, `restaurant_staff`, `driver`, `admin`.
  `restaurant_owner` and `restaurant_staff` are created when a restaurant application is approved; a customer
  applying as a driver is upgraded to `driver` when approved.
- **Rate limits** (per IP): register 10/min, OTP request 8/10 min, verify-otp 15/10 min, login 15/10 min,
  order create 20/min, global default `RATE_LIMIT_MAX` per minute.

### Health & config

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/health` | public | `{ ok, status, time }` — liveness probe |
| GET | `/api/config` | public | Public app config: brand, cities, payment methods (`id,label,description,provider,available,reason`), currency, support contacts |
| GET | `/api/payments/methods` | public | Same payment method list (`cash`, `ecocash`, `onemoney`, `innbucks`, `card`, `zipit`, `bank_transfer`) |
| GET | `/api/verticals` | public | `{ verticals: [{ id, label, tagline, cover, merchantCount, href? }] }` — the five service verticals |

### Auth — `/api/auth`

| Method | Path | Body / Notes |
|---|---|---|
| POST | `/register` | `{ fullName, phone, email?, password }` — creates customer, returns `{ user, accessToken }` + sets refresh cookie |
| POST | `/otp/request` | `{ phone, purpose: 'register' \| 'login' \| 'verify_phone' }` → `{ sent: true, devCode? }` (dev only echo) |
| POST | `/verify-otp` | `{ phone, code, purpose, fullName? }` → `{ user, accessToken }`; registers on first verify |
| POST | `/login` | `{ identifier (phone or email), password }` → `{ user, accessToken }` |
| POST | `/google` | `{ idToken }` → `{ user, accessToken }` (requires `GOOGLE_CLIENT_ID`) |
| POST | `/refresh` | no body — rotates cookie, returns `{ user, accessToken }`; `401` if absent/revoked |
| POST | `/logout` | revokes the refresh token, clears cookie |
| GET | `/me` | current `User` |
| PATCH | `/me` | `{ fullName?, email?, avatarUrl? }` |
| POST | `/me/phone` | `{ phone }` → sends OTP to change phone |

### Public catalogue — `/api`

| Method | Path | Notes |
|---|---|---|
| GET | `/cities` | `{ cities: [{ id, name, slug, currency, isActive, centerLat, centerLng }] }` |
| GET | `/categories` | Cuisine categories with counts |
| GET | `/restaurants` | Query: `city` (slug, default harare), `q`, `cuisine`, `open`, `deals`, `sort` (`recommended\|rating\|distance\|fee\|eta`), `lat`, `lng`. Returns `{ city, total, restaurants: RestaurantCard[] }` where each card has `id, slug, name, logoUrl, coverUrl, cuisines, rating, ratingCount, prepTimeMinutes, minOrderCents, deliveryFeeCents, distanceKm?, isOpen, isFeatured, hasDeal, tags` |
| GET | `/restaurants/:slug` | Full storefront: restaurant, `menu: [{ id, name, items: MenuItem[] }]`, `deliveryZones`, `isOpen`, `nextOpeningText`, `feeEstimateCents`, `promo` |
| GET | `/restaurant/me` etc. | See Restaurant partner section (`/api/restaurant/*`) |

### Customer account — `/api`

| Method | Path | Notes |
|---|---|---|
| GET | `/me/addresses` | `{ addresses: Address[] }` (`label, line1, suburb, city, landmark?, instructions?, lat, lng, isDefault`) |
| POST | `/me/addresses` | `{ label, line1, suburb, landmark?, instructions?, lat, lng, isDefault? }` → `{ address }` |
| PATCH | `/me/addresses/:id` | partial update |
| DELETE | `/me/addresses/:id` | removes address |
| GET | `/me/favourites` | `{ favourites: RestaurantCard[] }` |
| POST | `/me/favourites/:restaurantId` | add favourite |
| DELETE | `/me/favourites/:restaurantId` | remove favourite |
| GET | `/me/notifications` | `{ notifications: Notification[], unread: number }` |
| POST | `/me/notifications/:id/read` | mark one read |
| POST | `/me/notifications/read-all` | mark all read |
| POST | `/me/complaints` | `{ orderId?, subject, category, description }` → `{ complaint }` |
| GET | `/me/complaints` | `{ complaints: Complaint[] }` |

### Orders — `/api/orders` (customer)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/orders/quote` | `{ restaurantId, addressId, items: [{ menuItemId, quantity, optionIds?: string[], instructions? }], voucherCode? }` → `{ subtotalCents, deliveryFeeCents, discountCents, totalCents, commissionCents, restaurantPayoutCents, driverPayCents, distanceKm, etaMinutes, voucher? , lines[] }` |
| POST | `/api/orders` | same body as quote → `{ order }`. Cash orders go straight to `pending_restaurant`; online methods create a payment and return `payment.redirectUrl` (Paynow) with order `pending_payment` |
| GET | `/api/orders` | customer's orders, newest first: `{ orders: OrderSummary[] }` |
| GET | `/api/orders/:id` | full `OrderDetail`: status, items (with options), totals, restaurant, driver?, `deliveryCode?` (while preparing→out_for_delivery), timeline `events[]`, `payment?`, `delivery?`, `canReview` |
| POST | `/api/orders/:id/cancel` | `{ reason? }` — allowed while `pending_restaurant` or `preparing` (before pickup) |
| POST | `/api/orders/:id/review` | `{ rating 1–5, comment? }` → `{ review }` (delivered orders, once) |
| POST | `/api/orders/:id/pay` | re-initiate an online payment for a `pending_payment` order → `{ payment }` |

### Parcel & Courier — `/api/parcels`

| Method | Path | Notes |
|---|---|---|
| POST | `/api/parcels/quote` | `{ pickupAddress, pickupLat, pickupLng, addressId, parcelSize: 'document'\|'small'\|'medium'\|'large', description?, scheduledFor? }` → `{ quote: { distanceKm, deliveryFeeCents, handlingFeeCents, totalCents, driverPayCents, etaMinutes, zoneName, currency } }` |
| POST | `/api/parcels` | same body + `paymentMethod` → `{ order, payment, paymentError? }`; creates a `vertical = 'parcel'` order dispatched directly on the shared rider network |

`GET /api/restaurants` also accepts `vertical=food|groceries|retail|services|parcel`; `RestaurantCard` includes `vertical`.

### Payments — `/api/payments`

| Method | Path | Notes |
|---|---|---|
| POST | `/api/payments/:id/poll` | asks the provider for the latest status (Paynow poll) → `{ payment }` |
| POST | `/api/payments/resolve` | `{ reference }` → `{ payment }`; used by the return page to confirm a redirect payment |
| POST | `/api/payments/paynow/webhook` | Paynow result URL (form-encoded `status`, `reference`, `paynowreference`, `hash`). Verified with the integration key; idempotent. `GET` on the same path returns `{ configured, resultUrl }` |
| GET | `/api/payments/:id` | `{ payment }` |

Payment statuses: `pending → paid | failed | cancelled`; `paid → partially_refunded → refunded`.
`payment.redirectUrl` is only ever a real provider URL (Paynow). There is no simulated success path in production code.

### Uploads — `/api/uploads`

| Method | Path | Notes |
|---|---|---|
| POST | `/api/uploads` | multipart `file`, `kind` (`avatar\|menu\|logo\|cover\|driver-id\|driver-licence\|driver-vehicle\|driver-profile\|support`), `private=true\|false`. Images ≤ 5 MB (jpeg/png/webp); PDF allowed for private documents. Returns `{ url, id }`. Private files are served only via the authenticated route below |
| GET | `/api/uploads/private/:id` | streams a private document to its owner or an admin |

### Restaurant partner — `/api/restaurant` (role `restaurant_owner` or `restaurant_staff`)

| Method | Path | Notes |
|---|---|---|
| POST | `/apply` | `{ name, description, cuisine, phone, email, addressLine, suburb, cityId, lat, lng, logoUrl?, coverUrl?, openingHours?, payoutMethod, payoutDetails }` → `{ restaurant }` status `pending` |
| GET | `/application` | `{ restaurant }` or `{ restaurant: null }` |
| GET | `/me` | profile incl. `commissionRate`, `staffRole`, `openingHours`, `isOpenOverride`, `payoutMethod`, `payoutDetailsSaved` (never the raw details) |
| PATCH | `/me` | `description, phone, email, logoUrl, coverUrl, prepTimeMinutes, minOrderCents, deliveryRadiusKm, openingHours, isOpenOverride (true\|false\|null), payoutMethod, payoutDetails` |
| GET | `/orders?status=&limit=` | status: `new\|preparing\|ready\|out_for_delivery\|active\|completed\|cancelled\|all` |
| GET | `/orders/:id` | order detail with customer, items, money split, delivery |
| POST | `/orders/:id/accept` | `{ prepMinutes? }` — `pending_restaurant → preparing`; dispatches a rider |
| POST | `/orders/:id/reject` | `{ reason }` — `pending_restaurant → rejected` (refund path if paid online) |
| POST | `/orders/:id/ready` | `preparing → ready_for_pickup` |
| GET | `/menu` | `{ categories: [{ id, name, sortOrder, isActive, items: MenuItem[] }] }` |
| POST | `/categories` | `{ name, sortOrder? }` |
| PATCH | `/categories/:id` | `{ name?, sortOrder?, isActive? }` |
| DELETE | `/categories/:id` | `409 CATEGORY_NOT_EMPTY` if it still has items |
| POST | `/items` | `{ categoryId, name, description, priceCents, originalPriceCents?, imageUrl?, isAvailable, isMealDeal, isPopular, tags[], prepTimeMinutes, sortOrder, optionGroups: [{ name, required, minSelect, maxSelect, options: [{ name, priceDeltaCents }] }] }` |
| PATCH | `/items/:id` | partial; `optionGroups` replaces the whole set when present |
| DELETE | `/items/:id` | soft delete (hidden from menu, kept for order history) |
| GET | `/analytics` | `RestaurantAnalytics` — today/week/month sales & orders, avg order value, completion & cancellation, rating, top items (30 d), pending payout |
| GET | `/reviews` | `{ reviews: [{ id, orderNumber, rating, comment, customerName, createdAt, reply? }], summary }` |
| GET | `/payouts` | `{ pendingCents, pendingEntries: [{ id, orderId, orderNumber, amountCents, createdAt }], payouts: [{ id, amountCents, status, reference, notes, paidAt, createdAt }] }` |
| GET | `/staff` | `{ staff: StaffMember[] }` |
| POST | `/staff` | owner only — `{ fullName, email?, phone?, password, role: 'staff' \| 'manager' }` |
| DELETE | `/staff/:id` | owner only |

### Rider — `/api/driver` (role `driver`, or `customer` for `/apply`)

| Method | Path | Notes |
|---|---|---|
| POST | `/apply` | `{ fullName, nationalId, licenceNumber?, licenceExpiry?, vehicleType: 'bicycle'\|'motorcycle'\|'car', vehicleRegistration?, vehicleMakeModel?, profilePhotoUrl?, idDocumentUrl, licenceDocumentUrl?, vehicleDocumentUrl?, emergencyContactName, emergencyContactPhone, payoutMethod, payoutDetails }`. Phone must be verified. Licence/registration/documents required for motor vehicles → `{ driver }` status `pending` |
| GET | `/application` | `{ driver, user }` or `{ driver: null }` |
| GET | `/me` | `{ driver, user, earnings }` |
| PATCH | `/me` | `{ profilePhotoUrl?, emergencyContactName?, emergencyContactPhone?, payoutMethod?, payoutDetails? }` |
| POST | `/status` | `{ isOnline, lat?, lng? }` — going online requires coordinates (or a previous location); going offline with an active delivery → `409 ACTIVE_DELIVERY` |
| POST | `/location` | `{ lat, lng }` — updates live location while online |
| GET | `/offers` | `{ offers: DispatchOffer[] }` — active offers with `expiresAt`, `pickup`, `dropoff`, `driverPayCents`, `distanceKm`, `itemsSummary`, `cashToCollectCents` |
| POST | `/offers/:id/accept` | → `{ deliveryId, orderId, status: 'accepted', active }` |
| POST | `/offers/:id/reject` | `{ reason? }` — passes the offer to the next candidate |
| GET | `/active` | `{ delivery: ActiveDelivery \| null }` |
| POST | `/deliveries/:id/arrived` | `accepted → arrived_at_restaurant` |
| POST | `/deliveries/:id/picked-up` | requires order `ready_for_pickup` (`409 ORDER_NOT_READY`) → `out_for_delivery` |
| POST | `/deliveries/:id/complete` | `{ code }` — must match the customer's 4-digit code (`409 INVALID_DELIVERY_CODE`); cash orders marked paid on completion |
| GET | `/history` | past deliveries with outcome |
| GET | `/earnings` | `{ earnings: { todayCents, weekCents, lifetimeCents, pendingCents, paidCents, deliveries, avgPerDeliveryCents, rating } }` |

### Admin — `/api/admin` (role `admin`)

| Method | Path | Notes |
|---|---|---|
| GET | `/overview` | `AdminOverview` — today's/this month's GMV, commission, avg delivery time, active orders, cancellation rate, active customers (30 d), pending payouts, 14-day series, top restaurants, popular meals, platform revenue, supply counts, orders by status |
| GET | `/orders?status=&q=&limit=&offset=` | `{ orders, total }` |
| GET | `/orders/:id` | `{ order: OrderDetail }` incl. economics, payments, delivery record, events |
| POST | `/orders/:id/assign` | `{ driverId }` — only `preparing`/`ready_for_pickup`; approved active drivers; creates a 120-second offer |
| GET | `/restaurants?status=` | `{ restaurants }` |
| POST | `/restaurants/:id/approve` | `{ commissionRate? }` (0–0.5) — approves, creates owner account, emails/notifies |
| POST | `/restaurants/:id/reject` | `{ reason }` (pending only) |
| POST | `/restaurants/:id/suspend` | `{ suspend: boolean, reason? }` |
| PATCH | `/restaurants/:id/commission` | `{ commissionRate }` 0–0.5 |
| GET | `/drivers?status=` | `{ drivers }` (decrypted ID/licence for review, payout details) |
| POST | `/drivers/:id/approve` | `:id` is the user id; upgrades role to `driver` |
| POST | `/drivers/:id/reject` | `{ reason }` |
| POST | `/drivers/:id/suspend` | `{ suspend, reason? }` |
| GET | `/users?role=&status=&q=&limit=` | `{ users }` with activity |
| POST | `/users/:id/suspend` | `{ suspend, reason? }` |
| GET | `/cities` | `{ cities: [{ ...city, zones: Zone[] }] }` |
| POST | `/cities` | `{ name, slug, currency?, centerLat, centerLng, isActive? }` |
| PATCH | `/cities/:id` | `{ name?, isActive? }` — deactivating a city with restaurants → `409 CITY_HAS_RESTAURANTS` |
| POST | `/cities/:id/zones` | `{ name, baseFeeCents, perKmCents, minFeeCents, maxDistanceKm, surgeMultiplier, isActive }` |
| PATCH | `/zones/:id` | partial |
| GET | `/vouchers` | `{ vouchers }` with usage and discount given |
| POST | `/vouchers` | `{ code, description?, discountType: 'percent'\|'fixed', discountValue, minOrderCents?, maxDiscountCents?, restaurantId?, maxUses?, perUserLimit?, startsAt?, expiresAt?, firstOrderOnly?, isActive }` |
| PATCH | `/vouchers/:id` | partial (e.g. toggle `isActive`) |
| GET | `/campaigns` | `{ campaigns }` |
| POST | `/campaigns` | `{ restaurantId, type: 'featured_placement'\|'search_boost'\|'homepage_banner', startsAt, endsAt, amountCents, notes?, status? }` |
| PATCH | `/campaigns/:id` | `{ status: 'scheduled'\|'active'\|'expired'\|'cancelled' }` |
| GET | `/complaints?status=` | `{ complaints }` |
| PATCH | `/complaints/:id` | `{ status: 'open'\|'in_review'\|'resolved'\|'rejected', resolutionNote?, refundAmountCents? }` → `{ ok, refundId? }` |
| GET | `/payments?status=` | `{ payments }` |
| POST | `/payments/:id/refund` | `{ amountCents?, reason }` — creates a **pending** refund record (no money moves) |
| GET | `/refunds` | `{ refunds }` |
| POST | `/refunds/:id/process` | `{ providerRefundRef?, notes? }` — marks the refund as processed **after** money was returned via the provider/portal |
| GET | `/payouts` | `{ pending: [{ partyType, partyId, partyName, partyPhone, payoutMethod, amountCents, entries }], payouts }` |
| POST | `/payouts` | `{ partyType: 'restaurant'\|'driver', partyId, reference?, notes? }` — records a payout as paid after the manual transfer; flips ledger entries to `paid` |
| GET | `/ledger?limit=` | `{ revenue: { grossCommissionCents, deliveryMarginCents, deliverySubsidyCents, promoExpenseCents, refundExpenseCents, netRevenueCents }, transactions: LedgerTransaction[] }` |
| GET | `/reports/financial.csv?from=&to=` | CSV (UTF-8) of orders in the date range with money columns |
| GET | `/audit` | `{ logs: AuditLog[] }` — actor, action, entity, metadata, IP, time |
| GET | `/config-status` | `ConfigStatus` — environment, DB dialect, Redis, Paynow/ZIPIT/WhatsApp/SMS/Google readiness, `otpDevMode`, `seedDemoData`, pricing parameters |

## Realtime (Socket.IO)

Connect to the API origin with `auth: { token: accessToken }` (JWT). Rooms joined automatically:
`user:{userId}`; customers also join `order:{id}` via `order:subscribe`; restaurant staff join `restaurant:{restaurantId}`;
admins join `admins`; riders join `drivers:{driverId}`.

| Direction | Event | Payload |
|---|---|---|
| server → client | `order:update` | `{ orderId, status?, paymentStatus?, event?, ... }` |
| server → client | `order:location` | `{ orderId, deliveryId, lat, lng, recordedAt }` |
| server → client | `delivery:offer` | `DispatchOffer` (riders) |
| server → client | `notification` | `{ id, title, body, type, data, created_at }` |
| client → server | `order:subscribe` / `order:unsubscribe` | `{ orderId }` (ack `{ ok }`) |
| client → server | `driver:location` | `{ lat, lng }` (ack `{ ok }`) |

With `REDIS_URL` set, the Socket.IO Redis adapter is attached so multiple API instances broadcast to each other.

## Ledger accounts

Double-entry, every transaction balances (debits = credits):

| Account | Meaning |
|---|---|
| `payment_clearing` | money received from the customer (asset) |
| `restaurant_payable` | owed to the restaurant (liability) |
| `driver_payable` | owed to the rider (liability) |
| `platform_commission` | commission earned (revenue) |
| `platform_delivery_margin` | delivery fee minus rider pay, when positive (revenue) |
| `platform_delivery_subsidy` | delivery fee minus rider pay, when negative (expense) |
| `platform_promo_expense` | voucher discount funded by the platform (expense) |
| `platform_refund_expense` | refunds (expense) |

Entries created by `order_sale` start `pending` and become `paid` when an admin records the payout.

## Order & delivery status machines

```
pending_payment ──(provider confirms)──▶ pending_restaurant ──accept──▶ preparing ──ready──▶ ready_for_pickup
       │                                      │                            │                     │
   (fail/cancel)                           reject                      cancel               picked-up
       ▼                                      ▼                            ▼                     ▼
 payment_failed / cancelled               rejected                    cancelled          out_for_delivery ──complete──▶ delivered
```

Delivery: `offered → accepted → arrived_at_restaurant → out_for_delivery → delivered`; also `rejected`, `expired`, `cancelled`.
Offers expire after `OFFER_TTL_SECONDS` (45 s; 120 s for admin assignment) and roll to the next best rider.
