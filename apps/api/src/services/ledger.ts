import type { Db } from '../lib/db.js';
import { toInt } from '../lib/db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { newId } from '../lib/security.js';

export interface LedgerEntryInput {
  account: string;
  partyType: 'platform' | 'restaurant' | 'driver';
  partyId?: string | null;
  direction: 'debit' | 'credit';
  amountCents: number;
  payoutStatus?: 'not_applicable' | 'pending' | 'paid';
}

export class LedgerService {
  constructor(private readonly db: Db) {}

  private async insertEntries(
    tx: Db,
    transactionId: string,
    orderId: string | null,
    entries: LedgerEntryInput[],
  ): Promise<void> {
    const debits = entries.filter((e) => e.direction === 'debit').reduce((s, e) => s + e.amountCents, 0);
    const credits = entries.filter((e) => e.direction === 'credit').reduce((s, e) => s + e.amountCents, 0);
    if (debits !== credits) throw new Error(`Ledger transaction is unbalanced: debits=${debits} credits=${credits}`);
    for (const e of entries) {
      if (e.amountCents <= 0) continue;
      await tx.query(
        `INSERT INTO ledger_entries (id, transaction_id, order_id, account, party_type, party_id, direction, amount_cents, payout_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [newId(), transactionId, orderId, e.account, e.partyType, e.partyId || null, e.direction, e.amountCents, e.payoutStatus || 'not_applicable'],
      );
    }
  }

  /** Recognises revenue and payables for a delivered order. Idempotent per order. */
  async recordOrderSale(tx: Db, order: any): Promise<{ created: boolean; transactionId?: string }> {
    const existing = await tx.query<any>("SELECT id FROM ledger_transactions WHERE order_id = $1 AND type = 'order_sale' LIMIT 1", [order.id]);
    if (existing.rows[0]) return { created: false, transactionId: existing.rows[0].id };

    const total = toInt(order.total_cents);
    const subtotal = toInt(order.subtotal_cents);
    const deliveryFee = toInt(order.delivery_fee_cents);
    const discount = toInt(order.discount_cents);
    const commission = toInt(order.commission_cents);
    const restaurantPayable = toInt(order.restaurant_payout_cents);
    const driverPay = toInt(order.driver_pay_cents);
    const deliveryMargin = deliveryFee - driverPay;

    const entries: LedgerEntryInput[] = [
      { account: 'payment_clearing', partyType: 'platform', direction: 'debit', amountCents: total },
      { account: 'restaurant_payable', partyType: 'restaurant', partyId: order.restaurant_id, direction: 'credit', amountCents: restaurantPayable, payoutStatus: 'pending' },
      { account: 'driver_payable', partyType: 'driver', partyId: order.driver_id, direction: 'credit', amountCents: driverPay, payoutStatus: 'pending' },
      { account: 'platform_commission', partyType: 'platform', direction: 'credit', amountCents: commission },
    ];
    if (deliveryMargin > 0) entries.push({ account: 'platform_delivery_margin', partyType: 'platform', direction: 'credit', amountCents: deliveryMargin });
    if (deliveryMargin < 0) entries.push({ account: 'platform_delivery_subsidy', partyType: 'platform', direction: 'debit', amountCents: -deliveryMargin });
    if (discount > 0) entries.push({ account: 'platform_promo_expense', partyType: 'platform', direction: 'debit', amountCents: discount });

    const transactionId = newId();
    await tx.query(
      "INSERT INTO ledger_transactions (id, order_id, type, description) VALUES ($1,$2,'order_sale',$3)",
      [transactionId, order.id, `Delivered order ${order.order_number}`],
    );
    await this.insertEntries(tx, transactionId, order.id, entries);
    return { created: true, transactionId };
  }

  /** Records a completed refund. The platform refund expense is explicit; recovery from partners is a manual adjustment. */
  async recordRefund(tx: Db, input: { orderId: string; refundId: string; amountCents: number; description: string }): Promise<string> {
    const existing = await tx.query<any>("SELECT id FROM ledger_transactions WHERE refund_id = $1 AND type = 'refund' LIMIT 1", [input.refundId]);
    if (existing.rows[0]) return existing.rows[0].id;
    const transactionId = newId();
    await tx.query(
      "INSERT INTO ledger_transactions (id, order_id, refund_id, type, description) VALUES ($1,$2,$3,'refund',$4)",
      [transactionId, input.orderId, input.refundId, input.description],
    );
    await this.insertEntries(tx, transactionId, input.orderId, [
      { account: 'platform_refund_expense', partyType: 'platform', direction: 'debit', amountCents: input.amountCents },
      { account: 'payment_clearing', partyType: 'platform', direction: 'credit', amountCents: input.amountCents },
    ]);
    return transactionId;
  }

  async pendingPayout(partyType: 'restaurant' | 'driver', partyId: string): Promise<{ totalCents: number; count: number }> {
    const account = partyType === 'restaurant' ? 'restaurant_payable' : 'driver_payable';
    const res = await this.db.query<{ total: string; count: string }>(
      `SELECT COALESCE(SUM(amount_cents),0)::int AS total, COUNT(*)::int AS count
       FROM ledger_entries WHERE party_type = $1 AND party_id = $2 AND account = $3 AND payout_status = 'pending'`,
      [partyType, partyId, account],
    );
    return { totalCents: toInt(res.rows[0]?.total), count: toInt(res.rows[0]?.count) };
  }

  async pendingEntries(partyType: 'restaurant' | 'driver', partyId: string): Promise<any[]> {
    const account = partyType === 'restaurant' ? 'restaurant_payable' : 'driver_payable';
    const res = await this.db.query<any>(
      `SELECT le.*, o.order_number, o.delivered_at FROM ledger_entries le
       LEFT JOIN orders o ON o.id = le.order_id
       WHERE le.party_type = $1 AND le.party_id = $2 AND le.account = $3 AND le.payout_status = 'pending'
       ORDER BY le.created_at DESC`,
      [partyType, partyId, account],
    );
    return res.rows;
  }

  async markPayout(partyType: 'restaurant' | 'driver', partyId: string, adminId: string, input: { reference?: string; notes?: string } = {}): Promise<any> {
    if (!['restaurant', 'driver'].includes(partyType)) throw badRequest('INVALID_PARTY', 'Payout party must be restaurant or driver.');
    return this.db.tx(async (tx) => {
      const account = partyType === 'restaurant' ? 'restaurant_payable' : 'driver_payable';
      const entries = await tx.query<any>(
        `SELECT * FROM ledger_entries WHERE party_type = $1 AND party_id = $2 AND account = $3 AND payout_status = 'pending' FOR UPDATE`,
        [partyType, partyId, account],
      );
      if (entries.rows.length === 0) throw conflict('No pending payout balance for this partner.', 'NO_PENDING_PAYOUT');
      const total = entries.rows.reduce((sum, e) => sum + toInt(e.amount_cents), 0);
      if (total <= 0) throw conflict('No pending payout balance for this partner.', 'NO_PENDING_PAYOUT');
      const payoutId = newId();
      await tx.query(
        `INSERT INTO payouts (id, party_type, party_id, amount_cents, status, reference, notes, created_by, paid_at)
         VALUES ($1,$2,$3,$4,'paid',$5,$6,$7,now())`,
        [payoutId, partyType, partyId, total, input.reference || null, input.notes || null, adminId],
      );
      await tx.query(
        `UPDATE ledger_entries SET payout_status = 'paid', payout_id = $1 WHERE party_type = $2 AND party_id = $3 AND account = $4 AND payout_status = 'pending'`,
        [payoutId, partyType, partyId, account],
      );
      return (await tx.query<any>('SELECT * FROM payouts WHERE id = $1', [payoutId])).rows[0];
    });
  }

  async platformRevenue(): Promise<{ grossCommissionCents: number; deliveryMarginCents: number; deliverySubsidyCents: number; promoExpenseCents: number; refundExpenseCents: number; netRevenueCents: number }> {
    const res = await this.db.query<any>(
      `SELECT account,
              COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE -amount_cents END), 0)::int AS net
       FROM ledger_entries WHERE party_type = 'platform'
       GROUP BY account`,
    );
    const map = new Map<string, number>(res.rows.map((r) => [r.account, toInt(r.net)]));
    const grossCommissionCents = map.get('platform_commission') || 0;
    const deliveryMarginCents = map.get('platform_delivery_margin') || 0;
    const deliverySubsidyCents = -(map.get('platform_delivery_subsidy') || 0);
    const promoExpenseCents = -(map.get('platform_promo_expense') || 0);
    const refundExpenseCents = -(map.get('platform_refund_expense') || 0);
    const netRevenueCents = grossCommissionCents + deliveryMarginCents - deliverySubsidyCents - promoExpenseCents - refundExpenseCents;
    return { grossCommissionCents, deliveryMarginCents, deliverySubsidyCents, promoExpenseCents, refundExpenseCents, netRevenueCents };
  }

  async listPayouts(limit = 100): Promise<any[]> {
    const res = await this.db.query<any>(
      `SELECT p.*,
              CASE WHEN p.party_type = 'restaurant' THEN r.name ELSE u.full_name END AS party_name
       FROM payouts p
       LEFT JOIN restaurants r ON p.party_type = 'restaurant' AND r.id = p.party_id
       LEFT JOIN users u ON p.party_type = 'driver' AND u.id = p.party_id
       ORDER BY p.created_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows;
  }
}
