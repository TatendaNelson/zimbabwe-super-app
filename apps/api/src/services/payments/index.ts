import type { AppConfig } from '../../config.js';
import type { Db } from '../../lib/db.js';
import { parseJson, toInt } from '../../lib/db.js';
import { AppError, badRequest, conflict, forbidden, notFound, serviceUnavailable } from '../../lib/errors.js';
import { newId } from '../../lib/security.js';
import type { Realtime } from '../../realtime.js';
import type { DispatchService } from '../dispatch.js';
import type { NotificationService } from '../notifications.js';
import { BankTransferProvider } from './bank.js';
import { PaynowProvider, parsePaynowPayload, fieldsToObject } from './paynow.js';
import type { PaymentInitResult, PaymentMethodId, PaymentProvider, ProviderStatusResult } from './types.js';
import { ZipitProvider } from './zipit.js';

export interface PaymentMethodInfo {
  id: PaymentMethodId;
  label: string;
  description: string;
  provider: 'cash' | 'paynow' | 'zipit' | 'bank_transfer';
  available: boolean;
  reason: string | null;
}

const PAYNOW_METHODS: Record<string, { label: string; description: string }> = {
  ecocash: { label: 'EcoCash', description: 'Pay with EcoCash on Paynow’s secure checkout.' },
  onemoney: { label: 'OneMoney', description: 'Pay with OneMoney on Paynow’s secure checkout.' },
  innbucks: { label: 'InnBucks', description: 'Pay with InnBucks via Paynow hosted checkout.' },
  card: { label: 'Visa / Mastercard', description: 'Pay by card on Paynow’s secure checkout.' },
};

export class PaymentService {
  readonly paynow: PaynowProvider;
  readonly zipit: ZipitProvider;
  readonly bankTransfer: BankTransferProvider;

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly notifications: NotificationService,
    private readonly realtime: Realtime,
    paynow?: PaynowProvider,
    private readonly dispatch?: DispatchService,
  ) {
    this.paynow = paynow || new PaynowProvider(config);
    this.zipit = new ZipitProvider();
    this.bankTransfer = new BankTransferProvider();
  }

  methods(): PaymentMethodInfo[] {
    const paynowReason = this.paynow.unavailableReason();
    const list: PaymentMethodInfo[] = [
      {
        id: 'cash',
        label: 'Cash on delivery',
        description: 'Pay the rider in cash when your order arrives.',
        provider: 'cash',
        available: true,
        reason: null,
      },
    ];
    for (const [id, meta] of Object.entries(PAYNOW_METHODS)) {
      list.push({ id: id as PaymentMethodId, ...meta, provider: 'paynow', available: this.paynow.isConfigured(), reason: paynowReason });
    }
    list.push({
      id: 'zipit',
      label: 'ZIPIT',
      description: 'Bank-to-bank transfer via ZIPIT.',
      provider: 'zipit',
      available: this.zipit.isConfigured(),
      reason: this.zipit.unavailableReason(),
    });
    list.push({
      id: 'bank_transfer',
      label: 'Bank transfer',
      description: 'Direct EFT / RTGS bank transfer.',
      provider: 'bank_transfer',
      available: this.bankTransfer.isConfigured(),
      reason: this.bankTransfer.unavailableReason(),
    });
    return list;
  }

  isMethodAvailable(method: PaymentMethodId): boolean {
    return this.methods().some((m) => m.id === method && m.available);
  }

  providerFor(method: PaymentMethodId): PaymentProvider | null {
    if (method === 'zipit') return this.zipit;
    if (method === 'bank_transfer') return this.bankTransfer;
    if (method === 'ecocash' || method === 'onemoney' || method === 'innbucks' || method === 'card') return this.paynow;
    return null;
  }

  /** Calls the provider for a pending online payment row and stores redirect/poll details. */
  async startPayment(paymentId: string): Promise<any> {
    const row = await this.db.query<any>(
      `SELECT p.*, o.order_number, o.status AS order_status, u.email AS customer_email, u.phone AS customer_phone, r.name AS restaurant_name
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       JOIN users u ON u.id = p.user_id
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE p.id = $1`,
      [paymentId],
    );
    const payment = row.rows[0];
    if (!payment) throw notFound('Payment not found.');
    if (payment.status === 'paid') return this.publicPayment(payment);
    if (payment.method === 'cash') return this.publicPayment(payment);

    const provider = this.providerFor(payment.method as PaymentMethodId);
    if (!provider || !provider.isConfigured()) {
      throw serviceUnavailable(provider?.unavailableReason() || 'Payment provider is not configured.', 'PAYMENT_PROVIDER_UNAVAILABLE');
    }

    const attemptRows = await this.db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM payments WHERE order_id = $1', [payment.order_id]);
    const attempt = toInt(attemptRows.rows[0]?.count, 1);
    const reference = attempt <= 1 ? payment.order_number : `${payment.order_number}-R${attempt}`;

    try {
      const result: PaymentInitResult = await provider.initiate({
        orderId: payment.order_id,
        orderNumber: payment.order_number,
        amountCents: toInt(payment.amount_cents),
        currency: payment.currency,
        method: payment.method,
        customerEmail: payment.customer_email || '',
        customerPhone: payment.customer_phone || '',
        description: `${payment.restaurant_name} order ${payment.order_number}`,
        reference,
      });
      await this.db.query(
        `UPDATE payments SET provider_reference = COALESCE($1, provider_reference), poll_url = $2, redirect_url = $3,
           instructions = $4, provider_payload = $5::jsonb, status = 'pending', updated_at = now() WHERE id = $6`,
        [result.providerReference || null, result.pollUrl || null, result.redirectUrl || null, result.instructions || null, JSON.stringify({ ...result.payload, reference }), payment.id],
      );
      await this.db.query('INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,$3,$4::jsonb)', [
        newId(),
        payment.id,
        'initiated',
        JSON.stringify({ reference, redirectUrl: result.redirectUrl || null, hasPollUrl: Boolean(result.pollUrl) }),
      ]);
    } catch (err) {
      await this.db.query("UPDATE payments SET status = 'failed', failed_at = now(), updated_at = now() WHERE id = $1", [payment.id]);
      await this.db.query("UPDATE orders SET payment_status = 'failed', updated_at = now() WHERE id = $1 AND payment_status <> 'paid'", [payment.order_id]);
      await this.db.query('INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,$3,$4::jsonb)', [
        newId(),
        payment.id,
        'initiation_failed',
        JSON.stringify({ message: (err as Error).message }),
      ]);
      throw err;
    }

    const updated = await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [payment.id]);
    return this.publicPayment(updated.rows[0]);
  }

  /**
   * Applies a provider-verified status (from signed webhook or verified poll).
   * Idempotent: a payment already marked paid is not double-processed.
   */
  async applyProviderStatus(
    paymentId: string,
    result: ProviderStatusResult,
    eventType: 'webhook' | 'poll',
  ): Promise<{ payment: any; transitionedOrder: boolean; order?: any }> {
    const outcome = await this.db.tx(async (tx) => {
      const pRes = await tx.query<any>('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [paymentId]);
      const payment = pRes.rows[0];
      if (!payment) throw notFound('Payment not found.');
      const orderRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [payment.order_id]);
      const order = orderRes.rows[0];
      if (!order) throw notFound('Order not found.');

      if (payment.status === 'paid') {
        return { payment, transitionedOrder: false, order };
      }

      if (result.status === 'paid') {
        if (result.amountCents !== undefined && result.amountCents !== toInt(payment.amount_cents)) {
          await tx.query('INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,$3,$4::jsonb)', [
            newId(),
            payment.id,
            'amount_mismatch',
            JSON.stringify({ expected: payment.amount_cents, received: result.amountCents, raw: result.raw }),
          ]);
          throw badRequest('PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match the order total.');
        }
        await tx.query(
          `UPDATE payments SET status = 'paid', paid_at = now(), provider_reference = COALESCE($1, provider_reference), updated_at = now() WHERE id = $2`,
          [result.providerReference || null, payment.id],
        );
        await tx.query('INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,$3,$4::jsonb)', [
          newId(),
          payment.id,
          `${eventType}_paid`,
          JSON.stringify(result.raw),
        ]);
        let transitioned = false;
        if (order.status === 'pending_payment') {
          await tx.query(
            `UPDATE orders SET status = 'pending_restaurant', payment_status = 'paid', updated_at = now() WHERE id = $1`,
            [order.id],
          );
          await tx.query(
            `INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'payment_confirmed','Payment confirmed by provider.','system',NULL,$3::jsonb)`,
            [newId(), order.id, JSON.stringify({ provider: payment.provider, method: payment.method, reference: result.providerReference || null })],
          );
          transitioned = true;
        } else {
          await tx.query("UPDATE orders SET payment_status = 'paid', updated_at = now() WHERE id = $1", [order.id]);
        }
        const updatedOrder = (await tx.query<any>('SELECT * FROM orders WHERE id = $1', [order.id])).rows[0];
        const updatedPayment = (await tx.query<any>('SELECT * FROM payments WHERE id = $1', [payment.id])).rows[0];
        return { payment: updatedPayment, transitionedOrder: transitioned, order: updatedOrder };
      }

      if (result.status === 'failed' || result.status === 'cancelled') {
        const newStatus = result.status === 'cancelled' ? 'cancelled' : 'failed';
        await tx.query('UPDATE payments SET status = $1, failed_at = now(), updated_at = now() WHERE id = $2', [newStatus, payment.id]);
        await tx.query('INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,$3,$4::jsonb)', [
          newId(),
          payment.id,
          `${eventType}_${newStatus}`,
          JSON.stringify(result.raw),
        ]);
        await tx.query("UPDATE orders SET payment_status = 'failed', updated_at = now() WHERE id = $1 AND payment_status <> 'paid'", [order.id]);
        const updatedPayment = (await tx.query<any>('SELECT * FROM payments WHERE id = $1', [payment.id])).rows[0];
        const updatedOrder = (await tx.query<any>('SELECT * FROM orders WHERE id = $1', [order.id])).rows[0];
        return { payment: updatedPayment, transitionedOrder: false, order: updatedOrder };
      }
      return { payment, transitionedOrder: false, order };
    });

    if (outcome.transitionedOrder && outcome.order) {
      const order = outcome.order;
      await this.notifications.notify(order.customer_id, {
        title: 'Payment confirmed',
        body: `We received your payment for order ${order.order_number}. The restaurant has been notified.`,
        type: 'payment',
        data: { orderId: order.id, status: order.status },
      });
      await this.notifyRestaurantNewOrder(order);
      if (order.vertical === 'parcel') {
        await this.db.query("UPDATE orders SET status = 'ready_for_pickup', updated_at = now() WHERE id = $1 AND status = 'pending_restaurant'", [order.id]);
        if (this.dispatch) await this.dispatch.offerNextDriver(order.id).catch(() => null);
      }
    }
    if (outcome.payment.status === 'failed' || outcome.payment.status === 'cancelled') {
      const order = outcome.order;
      if (order) {
        await this.notifications.notify(order.customer_id, {
          title: 'Payment not completed',
          body: `Your payment for order ${order.order_number} was not completed. You can retry from your order page.`,
          type: 'payment',
          data: { orderId: order.id, status: order.status },
        });
      }
    }
    return outcome;
  }

  async notifyRestaurantNewOrder(order: any): Promise<void> {
    const staff = await this.db.query<{ user_id: string }>(
      `SELECT user_id FROM restaurant_staff WHERE restaurant_id = $1
       UNION SELECT owner_id AS user_id FROM restaurants WHERE id = $1`,
      [order.restaurant_id],
    );
    for (const member of staff.rows) {
      await this.notifications.notify(member.user_id, {
        title: 'New order received',
        body: `Order ${order.order_number} for $${(toInt(order.total_cents) / 100).toFixed(2)} is waiting for acceptance.`,
        type: 'order',
        data: { orderId: order.id },
        whatsapp: false,
      });
    }
    this.realtime.emitOrderUpdate(
      order.id,
      'order:update',
      { orderId: order.id, status: order.status, paymentStatus: order.payment_status, orderNumber: order.order_number },
      { userIds: [order.customer_id, order.driver_id], restaurantId: order.restaurant_id },
    );
  }

  async handlePaynowWebhook(rawBody: string): Promise<{ ok: boolean; paymentId?: string; status?: string }> {
    if (!this.paynow.isConfigured()) throw serviceUnavailable('Paynow is not configured.', 'PAYMENT_PROVIDER_UNAVAILABLE');
    const status = this.paynow.parseStatus(rawBody);
    const data = fieldsToObject(parsePaynowPayload(rawBody));
    const reference = data.reference || status.reference;
    if (!reference) throw badRequest('PAYMENT_REFERENCE_MISSING', 'Payment reference missing.');
    const payment = await this.findPaymentByReference(reference);
    if (!payment) throw notFound('No payment matches this provider reference.');
    const outcome = await this.applyProviderStatus(payment.id, status, 'webhook');
    return { ok: true, paymentId: outcome.payment.id, status: outcome.payment.status };
  }

  async findPaymentByReference(reference: string): Promise<any | null> {
    const result = await this.db.query<any>(
      `SELECT p.* FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.order_number = $1 OR p.provider_payload->>'reference' = $1
       ORDER BY p.created_at DESC LIMIT 1`,
      [reference],
    );
    return result.rows[0] || null;
  }

  async pollPayment(paymentId: string, actor: { id: string; role: string }): Promise<any> {
    const result = await this.db.query<any>(
      `SELECT p.*, o.customer_id FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1`,
      [paymentId],
    );
    const payment = result.rows[0];
    if (!payment) throw notFound('Payment not found.');
    if (actor.role !== 'admin' && payment.customer_id !== actor.id) throw forbidden();
    if (payment.status === 'pending' && payment.provider === 'paynow' && payment.poll_url) {
      const status = await this.paynow.poll(payment.poll_url);
      if (status.status !== 'pending') {
        await this.applyProviderStatus(payment.id, status, 'poll');
      }
    }
    const fresh = await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [paymentId]);
    return this.publicPayment(fresh.rows[0]);
  }

  publicPayment(p: any): any {
    if (!p) return null;
    return {
      id: p.id,
      orderId: p.order_id,
      provider: p.provider,
      method: p.method,
      amountCents: toInt(p.amount_cents),
      currency: p.currency,
      status: p.status,
      providerReference: p.provider_reference || null,
      redirectUrl: p.redirect_url || null,
      instructions: p.instructions || null,
      paidAt: p.paid_at || null,
      createdAt: p.created_at,
    };
  }

  /** Creates a pending refund record. Provider-side money movement is manual until a refund API is contracted. */
  async createRefundRecord(input: { paymentId: string; orderId: string; amountCents: number; reason: string; requestedBy?: string | null }): Promise<any> {
    const existing = await this.db.query<any>(
      "SELECT * FROM refunds WHERE payment_id = $1 AND status IN ('pending','processed') ORDER BY created_at DESC LIMIT 1",
      [input.paymentId],
    );
    if (existing.rows[0] && toInt(existing.rows[0].amount_cents) >= input.amountCents) return existing.rows[0];
    const id = newId();
    const amount = Math.max(1, Math.min(input.amountCents, Number.MAX_SAFE_INTEGER));
    await this.db.query(
      `INSERT INTO refunds (id, payment_id, order_id, amount_cents, reason, status, requested_by)
       VALUES ($1,$2,$3,$4,$5,'pending',$6)`,
      [id, input.paymentId, input.orderId, amount, input.reason, input.requestedBy || null],
    );
    return (await this.db.query<any>('SELECT * FROM refunds WHERE id = $1', [id])).rows[0];
  }

  async markRefundProcessed(refundId: string, adminId: string, providerRef?: string): Promise<any> {
    return this.db.tx(async (tx) => {
      const rRes = await tx.query<any>('SELECT * FROM refunds WHERE id = $1 FOR UPDATE', [refundId]);
      const refund = rRes.rows[0];
      if (!refund) throw notFound('Refund not found.');
      if (refund.status === 'processed') return refund;
      await tx.query(
        "UPDATE refunds SET status = 'processed', processed_by = $1, processed_at = now(), provider_refund_ref = COALESCE($2, provider_refund_ref) WHERE id = $3",
        [adminId, providerRef || null, refund.id],
      );
      const pRes = await tx.query<any>('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [refund.payment_id]);
      const payment = pRes.rows[0];
      const refundedTotal = await tx.query<{ total: string }>(
        "SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM refunds WHERE payment_id = $1 AND status = 'processed'",
        [payment.id],
      );
      const totalRefunded = toInt(refundedTotal.rows[0]?.total);
      const fully = totalRefunded >= toInt(payment.amount_cents);
      await tx.query('UPDATE payments SET status = $1, updated_at = now() WHERE id = $2', [fully ? 'refunded' : 'partially_refunded', payment.id]);
      const orderStatus = fully && payment.method !== 'cash' ? 'refunded' : undefined;
      if (orderStatus) {
        await tx.query("UPDATE orders SET payment_status = $1, status = CASE WHEN status IN ('pending_payment','pending_restaurant','preparing','ready_for_pickup','cancelled','rejected') THEN 'refunded' ELSE status END, updated_at = now() WHERE id = $2", [fully ? 'refunded' : 'partially_refunded', refund.order_id]);
      } else {
        await tx.query('UPDATE orders SET payment_status = $1, updated_at = now() WHERE id = $2', [fully ? 'refunded' : 'partially_refunded', refund.order_id]);
      }
      await tx.query(
        "INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,'refund_processed',$3::jsonb)",
        [newId(), payment.id, JSON.stringify({ refundId: refund.id, amountCents: refund.amount_cents, providerRefundRef: providerRef || null })],
      );
      return (await tx.query<any>('SELECT * FROM refunds WHERE id = $1', [refundId])).rows[0];
    });
  }
}

export function paymentErrorPayload(err: unknown): { error: string; code: string; orderId?: string } {
  if (err instanceof AppError) return { error: err.message, code: err.code, ...(err.details as object) };
  return { error: 'Payment could not be started. Please try again.', code: 'PAYMENT_ERROR' };
}
