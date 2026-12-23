# Zimbabwe Super App — Business Model & Unit Economics

Aligned with the *Zimbabwe Super App Business Plan* (Harare Launch Pilot, December 2026).

## 1. Revenue streams (deck: Revenue Model, slide 11)

| Revenue source | How we earn | Implementation |
|---|---|---|
| Restaurant commissions | Percentage of food orders | `restaurants.commission_rate`, default 10% (8–15% band), snapshot per order |
| Grocery commissions | Percentage of grocery orders | Same merchant/commission engine, `restaurants.vertical = 'groceries'` |
| Retail commissions | Percentage of retail sales | `restaurants.vertical = 'retail'` |
| Delivery & courier fees | Customer delivery charge + parcel charges | `delivery_zones`, `services/pricing`, `POST /api/parcels` |
| Service fees | Applicable platform fees | Parcel handling fee by size, configurable |
| Advertising | Promoted merchant listings | `ad_campaigns`, `restaurants.is_featured`, admin campaign CRUD |
| Business partnerships | Commercial agreements with supermarkets, retailers, couriers & payment providers | Partner onboarding + admin settings |
| Subscriptions | Optional merchant or customer plans | Roadmap; ledger & account structure ready |

## 2. Illustrative financial model (deck: slide 12)

Assumptions: merchant commission 10%, delivery zone Harare Central ($0.80 base + $0.35/km, $1.50 minimum), driver base $0.60 + $0.16/km including a 2 km pickup allowance, no voucher.

For a $20.00 food order delivered 4.2 km:

| Line | Amount |
|---|---:|
| Customer's food order | $20.00 |
| Merchant commission (10%) | $2.00 |
| Customer delivery charge (0.80 + 0.35 × 4.2 = $2.27, rounded) | $2.50 (inner-suburb) |
| Rider payment (0.60 + 0.16 × 6.2 = $1.59) | −$1.70 (illustrative) |
| **Gross contribution** | **$2.80** |

Before processing fees, support, refunds, promos & overheads. The deck uses $2.50 delivery charge and −$1.70 rider payment for its $2.80 gross contribution example; the configurable defaults in `apps/api/src/config.ts` (commission 10%, driver base $0.60, per-km $0.16) are tuned to land close to that margin across typical Harare distances.

The double-entry ledger records `platform_commission`, `platform_delivery_margin` (or `platform_delivery_subsidy`), `platform_promo_expense` and `platform_refund_expense` separately so management can see the exact drivers of contribution margin.

## 3. Launch pricing for Harare

| Zone | Max radius | Base fee | Per km | Minimum | Surge |
|---|---:|---:|---:|---:|---:|
| Harare Central (CBD, Milton Park, Belgravia) | 5 km | $0.80 | $0.35 | $1.50 | 1.0 |
| Inner Suburbs (Avondale, Eastlea, Braeside) | 10 km | $1.20 | $0.35 | $2.00 | 1.0 |
| Greater Harare (Borrowdale, Greendale, Mabelreign) | 20 km | $1.80 | $0.40 | $2.50 | 1.0 |

- Merchants default to an 8–15 km delivery radius; admin can tune per merchant.
- Surge is a zone setting, not hard-coded.
- Driver pay defaults: $0.60 base + $0.16/km over `delivery distance + 2 km` pickup allowance.
- Parcel handling fee: document $0.00, small $0.50, medium $1.00, large $1.50, added to the distance-based delivery fee.
- Launch vouchers (development seed, configurable in admin): `WELCOME2`, `HARARE10`, `MBUYA5`.

## 4. Merchant value proposition (deck: slide 23)

- **Low inventory cost / asset-light:** partner with existing restaurants, supermarkets, shops and service providers.
- **Instant digital sales channel:** catalogues uploaded once, orders received through one dashboard.
- **Shared logistics:** one verified rider network serves food, groceries, retail, parcels and errands.
- **More merchant sales** with transparent commissions and auditable payouts.

## 5. Driver value proposition

- **Flexible rider earnings:** transparent per-delivery pay shown before accepting an offer, across every vertical.
- Bicycle, motorcycle or car; verified onboarding with documents stored encrypted.
- Daily/weekly earnings and delivery history in the rider portal.
- Payouts via EcoCash/InnBucks/bank details collected at onboarding and settled by finance from the ledger.

## 6. Cost structure (illustrative)

| Cost | Nature | Notes |
|---|---|---|
| Payment gateway fees | Variable | Paynow fees vary by method; COD has no gateway fee |
| Driver pay | Variable | Largest variable cost; delivery fee + commission must cover it on average |
| SMS/WhatsApp OTP & notifications | Variable | Twilio / WhatsApp Cloud API; in-app notifications free |
| Cloud hosting | Fixed + usage | API containers, managed PostgreSQL, Redis, object storage, CDN |
| Refunds/chargebacks | Variable | Tracked as `platform_refund_expense` |
| Support & operations | Fixed | Harare ops lead + support agents |

## 7. Unit economics guardrails

- **Contribution margin per order** = commission + delivery fee − driver pay − promo expense − payment fees.
- Flag orders with negative contribution (ledger and CSV reports expose every component).
- Target blended commission in the deck's 8–15% band; average delivery fee ≥ 80% of driver pay by month 3; promo spend ≤ 6% of GMV.
- Minimum order value per merchant discourages unprofitable small baskets.
- `GET /api/admin/ledger` and `GET /api/admin/reports/financial.csv` expose the numbers for finance review.

## 8. Rollout & growth plan (deck: slides 17–19, 22–24)

1. **Controlled Harare pilot (first 90 days):** 6–8 restaurants, 4–5 grocery partners, 3–5 retail partners, 8–12 delivery partners; 300–500 completed orders in month 2, 700–1,000 monthly orders in month 3, core parcel & courier service on shared infrastructure.
2. **Harare coverage:** all inner suburbs, featured placements, corporate accounts, subscriptions.
3. **Next Zimbabwe cities:** Bulawayo, Mutare, Gweru, Kwekwe, Masvingo, Victoria Falls (seeded inactive in `cities`; same schema, add city + zones + merchants + drivers).
4. **Long-term horizons:** corporate accounts, subscriptions, advertising, expanded retail marketplace and regional African markets.

## 9. Key risks & mitigations (deck: Risk Management, slide 21)

| Risk | Mitigation |
|---|---|
| Low initial volume | Controlled zone, dense merchant onboarding, first-order promos & referral rewards |
| Delivery delays | Live delivery monitoring, zone-based ETAs, dispatch scoring |
| Payment failures | COD first-class; Paynow hosted checkout; never fake success; hash-verified webhook/poll |
| Merchant cancellations | Written agreements, clear service standards, suspension controls |
| Stock inaccuracies | Merchant availability/sold-out toggles and stock management |
| Fraud | OTP-verified accounts, 4-digit delivery codes, audit log, payout reconciliation |
| Regulation / tax | Business registration & tax fields on merchants, compliance review before launch |
| Rider safety | Verified documents, vehicle checks, support channel |
