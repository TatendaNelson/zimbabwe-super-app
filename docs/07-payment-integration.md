# Zimbabwe Super App — Payment Integration Architecture

> **Core rule: no payment is ever simulated as successful.** An order is only released to the restaurant or rider after the server receives a hash-verified status from the payment provider (signed webhook or verified poll), or after cash is handed to the rider at delivery.

## 1. Payment rails (deck: Payment System, slide 14)

| Rail | Adapter | Status | Notes |
|---|---|---|---|
| Cash on delivery | `cash` (built-in) | Always available | Payment recorded as paid by the driver on delivery with the 4-digit code |
| EcoCash | `PaynowProvider` | Available when Paynow configured | Hosted checkout via Paynow |
| OneMoney | `PaynowProvider` | Available when Paynow configured | Hosted checkout via Paynow |
| InnBucks | `PaynowProvider` | Available when Paynow configured | Hosted checkout + authorization code / deep link |
| Visa / Mastercard | `PaynowProvider` | Available when Paynow configured | Hosted checkout |
| ZIPIT | `ZipitProvider` | Honest unavailable | Requires a sponsoring bank / aggregator API contract |
| Bank transfers (EFT / RTGS) | `BankTransferProvider` | Honest unavailable | Requires a bank-approved merchant reconciliation API |

`GET /api/config` and `GET /api/payments/methods` return `{ id, label, description, provider, available, reason }`. The checkout UI disables unavailable methods and displays the exact reason. `POST /api/orders` and `POST /api/parcels` re-check `PaymentService.isMethodAvailable()` server-side, returning `400 PAYMENT_METHOD_UNAVAILABLE` for a disabled rail.

## 2. Paynow hosted checkout protocol

Implemented in `apps/api/src/services/payments/paynow.ts` against the documented Paynow HTTP interface:

1. `POST application/x-www-form-urlencoded` to `PAYNOW_INITIATE_URL` (default `https://www.paynow.co.zw/interface/initiatetransaction`) with `resulturl`, `returnurl`, `reference`, `amount`, `id`, `additionalinfo`, `authemail`, `status=Message`, and `hash`.
2. `hash = UPPERCASE(SHA512(concat(values in field order) + lowercase(integrationKey)))`, excluding the `hash` field.
3. Verify the response's `hash` using the same algorithm; reject on mismatch (`PAYMENT_PROVIDER_INVALID_RESPONSE`).
4. Store `provider_reference`, `poll_url`, `redirect_url`, `instructions`, `provider_payload` and emit a `payment_events` row of type `initiated`.
5. Redirect the customer to `browserurl` (or InnBucks deep link / authorization code).

**Result URL** `POST /api/payments/paynow/webhook` (exempt from rate limiting): parses the raw URL-encoded body, verifies the SHA-512 hash, maps Paynow status (`paid` / `awaiting delivery` / `delivered` → `paid`, `cancelled` → `cancelled`, `failed` / `error` / `refunded` → `failed`), and replies with the literal text `ok` on success or `error` on rejection.

**Return URL** `PAYNOW_RETURN_URL` (default `${APP_URL}/payment/return`) is **never** treated as proof of payment. The return page polls `POST /api/payments/:id/poll` (which calls Paynow's `pollurl` and verifies its hash) and shows the true status. If money left the customer's account but the status stays pending, support reconciles with the provider using the reference.

## 3. Server-side state machine & idempotency

`PaymentService.applyProviderStatus()` runs inside a DB transaction with `SELECT ... FOR UPDATE` on both payment and order:

- If `payment.status === 'paid'`, return immediately — webhook + poll cannot double-process.
- On `paid`: verify `amountCents` matches `payment.amount_cents` (mismatch raises `PAYMENT_AMOUNT_MISMATCH` and logs a `payment_events.amount_mismatch` row), mark `payments.status = 'paid'`, and transition `orders.status` from `pending_payment` → `pending_restaurant` (or `ready_for_pickup` for parcel jobs, then trigger dispatch), setting `payment_status = 'paid'` and emitting `payment_confirmed`.
- On `failed` / `cancelled`: mark the payment failed/cancelled and set `orders.payment_status = 'failed'` (never mark a paid order failed).
- On retry (`POST /api/orders/:id/pay`): cancel any pending payment row, create a new payment with `idempotency_key = orderId:attempt`, and generate a unique provider reference (`orderNumber-R{attempt}`).
- Notifications and realtime events are emitted only after the transaction commits.

## 4. Refunds (two-step, honest)

Online refunds are deliberately **two-step** because Paynow's refund API is not contracted yet:

1. `POST /api/admin/payments/:id/refund` (or resolving a complaint with `refundAmountCents`) creates a `refunds` row with `status = 'pending'` and checks the remaining refundable balance. No money moves and no ledger entry is created yet.
2. Finance executes the refund manually with the provider using the original reference, then calls `POST /api/admin/refunds/:id/process` with the `providerRefundRef`. This transaction marks the refund `processed`, updates `payments.status` to `refunded` or `partially_refunded`, updates the order, records `platform_refund_expense` in the double-entry ledger, notifies the customer and writes an audit log.

Cash refunds are handled directly by operations and are never recorded as online provider refunds.

## 5. Merchant & rider payouts

`GET /api/admin/payouts` reads pending `restaurant_payable` and `driver_payable` balances from the double-entry ledger. `POST /api/admin/payouts` marks those ledger entries as `paid` and records a `payouts` row and audit log **after** finance transfers the money via EcoCash, InnBucks or bank transfer. The platform does not move partner funds automatically.

## 6. Environment variables

| Variable | Purpose |
|---|---|
| `PAYNOW_INTEGRATION_ID` | Paynow merchant ID (required to enable EcoCash/OneMoney/InnBucks/card) |
| `PAYNOW_INTEGRATION_KEY` | Paynow integration key used for SHA-512 signing (keep secret) |
| `PAYNOW_INITIATE_URL` | Override initiate endpoint (sandbox/testing) |
| `PAYNOW_RESULT_URL` | Public HTTPS webhook URL, default `${API_PUBLIC_URL}/api/payments/paynow/webhook` |
| `PAYNOW_RETURN_URL` | Customer return URL, default `${APP_URL}/payment/return` |
| `JWT_SECRET`, `ENCRYPTION_KEY` | ≥ 32 chars in production; `ENCRYPTION_KEY` protects payout details |

`GET /api/admin/config-status` exposes which rails are configured, the exact webhook/return URLs, and the human-readable reason for each unavailable adapter.

## 7. Reconciliation checklist

- Compare `payments` rows (`status = 'paid'`) against Paynow's transaction statement daily.
- Investigate any `payment_events` row of type `amount_mismatch` or `initiation_failed`.
- Reconcile `ledger_entries` (`payment_clearing` debits) against settled payments; ledger debits always equal credits per transaction.
- Review `refunds` with `status = 'pending'` and settle them with the provider before marking processed.
