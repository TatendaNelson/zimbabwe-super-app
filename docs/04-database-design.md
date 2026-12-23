# Zimbabwe Super App — Database Design

**Engine:** PostgreSQL 15+ (production), PGlite 0.6 (embedded PostgreSQL for local development and tests).  
**Source of truth:** `db/migrations/001_init.sql`. All IDs are application-generated UUID strings; all money is integer cents.

## 1. Entity groups

| Group | Tables | Notes |
|---|---|---|
| Geography | `cities`, `delivery_zones` | Harare active at launch; other cities seeded inactive. Zone defines base fee, per-km, minimum, max radius, surge. |
| Identity | `users`, `otp_codes`, `refresh_tokens` | Role on user; unique phone; case-insensitive unique email; refresh tokens hashed and rotated. |
| Customer | `addresses`, `favourites` | Landmark, instructions, coordinates, default flag. |
| Restaurant | `restaurants`, `restaurant_staff`, `menu_categories`, `menu_items`, `menu_item_option_groups`, `menu_item_options` | Commission rate per restaurant; payout details encrypted; menu options priced as deltas. |
| Promotions | `vouchers`, `ad_campaigns` | Percent/fixed vouchers with caps, limits and optional restaurant scope. |
| Orders | `orders`, `order_items`, `order_events` | Price and commission snapshots stored on order; timeline in events. |
| Delivery | `deliveries`, `delivery_locations`, `driver_profiles` | One delivery per order; offers have expiry; live location history. |
| Payments | `payments`, `payment_events`, `refunds` | Provider + method split; idempotency key; verified state transitions. |
| Finance | `payouts`, `ledger_transactions`, `ledger_entries` | Double-entry ledger; payable entries track payout status. |
| Trust & ops | `reviews`, `complaints`, `notifications`, `uploaded_files`, `audit_logs`, `platform_settings` | Reviews one per order; private files access-controlled. |

## 2. Key relationships

```
cities 1──* delivery_zones
cities 1──* restaurants *──1 users (owner)
restaurants 1──* restaurant_staff *──1 users
restaurants 1──* menu_categories 1──* menu_items 1──* option_groups 1──* options
users(customer) 1──* addresses
users(customer) 1──* orders *──1 restaurants
orders 1──* order_items
orders 1──* order_events
orders 1──0..1 deliveries *──1 users(driver)
deliveries 1──* delivery_locations
orders 1──* payments 1──* payment_events
payments 1──* refunds
orders 1──0..1 ledger_transactions 1──* ledger_entries *──0..1 payouts
orders 1──0..1 reviews
orders 1──* complaints
users 1──* notifications
users 1──0..1 driver_profiles
```

## 3. Order state model

```
pending_payment ──(verified online payment)──► pending_restaurant
pending_restaurant ──restaurant accept──► preparing ──ready──► ready_for_pickup
ready_for_pickup ──driver confirms pickup──► out_for_delivery ──delivery code──► delivered
pending_payment / pending_restaurant / preparing / ready_for_pickup ──cancel/reject──► cancelled | rejected
pending_payment ──initiation failure──► payment_failed
delivered ──processed refund──► refunded
```

Delivery state model:

```
offered ──accept──► accepted ──arrive──► arrived_at_restaurant ──pickup──► out_for_delivery ──complete──► delivered
offered ──reject/expire──► rejected | expired
accepted/arrived/out_for_delivery ──admin reassign/cancel──► cancelled
```

Invariants enforced in service transactions:

- `order.total_cents = subtotal + delivery_fee − discount`
- `order.restaurant_payout_cents = subtotal − commission`
- `order.platform_net_cents = commission + delivery_fee − driver_pay − discount`
- A paid online order cannot move to `pending_restaurant` without a verified payment event.
- `orders.delivered_at` is set exactly once; ledger creation is idempotent per order.
- Cash payment becomes `paid` only on delivery completion.
- Driver cannot complete delivery without the order's 4-digit delivery code.

## 4. Ledger model

At delivery, one `ledger_transactions` row (`order_sale`) is created with entries:

| Account | Direction | Amount | Party |
|---|---|---|---|
| `payment_clearing` | debit | `total` | platform |
| `restaurant_payable` | credit | `subtotal − commission` | restaurant (payout pending) |
| `driver_payable` | credit | `driver_pay` | driver (payout pending) |
| `platform_commission` | credit | `commission` | platform |
| `platform_delivery_margin` | credit | `delivery_fee − driver_pay` (if positive) | platform |
| `platform_delivery_subsidy` | debit | `driver_pay − delivery_fee` (if positive) | platform |
| `platform_promo_expense` | debit | `discount` | platform |

Debits equal credits because `total + discount = subtotal + delivery_fee`. Platform net revenue equals commission + delivery margin − delivery subsidy − promo expense.

Refund transactions reverse the relevant proportion: `refund` type, debit `restaurant_payable`/`driver_payable`/platform revenue as applicable, credit `refund_clearing`.

## 5. Indexing & performance

- Discovery: `restaurants(city_id, status)`, `menu_items(restaurant_id)`, `menu_items(category_id)`.
- Order boards: `orders(restaurant_id, status, created_at DESC)`, `orders(customer_id, created_at DESC)`, `orders(driver_id, created_at DESC)`, `orders(status)`.
- Dispatch: `driver_profiles(status, is_online)`, `deliveries(status, expires_at)`, `deliveries(driver_id, status)`.
- Finance: `ledger_entries(party_type, party_id, payout_status)`, `payments(order_id)`.
- Analytics queries aggregate by `orders.created_at` and `status='delivered'`; at scale add monthly partitions and materialised daily rollups.

## 6. Sensitive data

| Field | Storage |
|---|---|
| Passwords | bcrypt hash (cost 12) |
| OTP codes | HMAC-SHA256, single-use, 10-minute expiry |
| Refresh tokens | SHA-256 hash only |
| National ID / licence number | AES-256-GCM ciphertext (`*_encrypted`) |
| Restaurant/driver payout details | AES-256-GCM ciphertext (`payout_details_encrypted`) |
| Driver ID/licence/vehicle documents | Private upload directory, served via authenticated route |

## 7. Migrations and backups

- Migrations are plain SQL files in `db/migrations`, applied in lexical order by `lib/migrate.ts` and recorded in `schema_migrations`.
- Local PGlite data lives in `data/pgdata`; delete with `npm run reset` only in development.
- Production: managed PostgreSQL with daily snapshots + point-in-time recovery; run migrations as a pre-deploy job; test restores quarterly.
- PGlite is for local/test only; it is not a production multi-user database.
