import type { AppConfig } from '../config.js';
import type { Db } from '../lib/db.js';
import { parseJson, toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { generateDeliveryCode, newId, orderNumber } from '../lib/security.js';
import { etaMinutes, haversineKm, isValidLatLng, roundKm } from '../lib/geo.js';
import type { Realtime } from '../realtime.js';
import type { DispatchService } from './dispatch.js';
import type { NotificationService } from './notifications.js';
import type { PaymentService } from './payments/index.js';
import { computeDeliveryFee, computeDriverPay, findZoneForDistance, priceCart, type CartInputItem, type QuoteResult } from './pricing.js';

export interface ParcelInput {
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  addressId: string;
  parcelSize: 'document' | 'small' | 'medium' | 'large';
  description?: string | null;
  scheduledFor?: string | null;
  paymentMethod: string;
}

const PARCEL_HANDLING_CENTS: Record<ParcelInput['parcelSize'], number> = {
  document: 0,
  small: 50,
  medium: 100,
  large: 150,
};

const PARCEL_SIZE_LABEL: Record<ParcelInput['parcelSize'], string> = {
  document: 'Document Collection',
  small: 'Small Parcel',
  medium: 'Medium Parcel',
  large: 'Large Parcel',
};

export interface Actor {
  id: string;
  role: string;
  name?: string;
}

export class OrdersService {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly notifications: NotificationService,
    private readonly realtime: Realtime,
    private readonly payments: PaymentService,
    private readonly dispatch: DispatchService,
  ) {}

  async quote(userId: string, input: { restaurantId: string; addressId: string; items: CartInputItem[]; voucherCode?: string | null }): Promise<QuoteResult> {
    return priceCart(this.db, this.config, { ...input, userId, requireOpen: false });
  }

  async createOrder(userId: string, input: { restaurantId: string; addressId: string; items: CartInputItem[]; voucherCode?: string | null; paymentMethod: string; customerNote?: string | null }): Promise<{ order: any; payment: any | null; paymentError?: string }> {
    const method = input.paymentMethod as any;
    if (!this.payments.isMethodAvailable(method)) {
      const info = this.payments.methods().find((m) => m.id === method);
      throw badRequest('PAYMENT_METHOD_UNAVAILABLE', info?.reason || 'That payment method is not available yet.');
    }
    if (input.paymentMethod === 'zipit') throw badRequest('PAYMENT_METHOD_UNAVAILABLE', 'ZIPIT is not configured yet.');

    const quote = await priceCart(this.db, this.config, {
      restaurantId: input.restaurantId,
      userId,
      addressId: input.addressId,
      items: input.items,
      voucherCode: input.voucherCode,
      requireOpen: true,
    });

    const customer = await this.db.query<any>('SELECT id, full_name, email, phone, phone_verified, status FROM users WHERE id = $1', [userId]);
    const user = customer.rows[0];
    if (!user || user.status !== 'active') throw forbidden('Your account is not active.');
    if (!user.phone || !user.phone_verified) throw badRequest('PHONE_VERIFICATION_REQUIRED', 'Verify your phone number before placing an order.');

    const isCash = method === 'cash';
    const provider = isCash ? 'cash' : 'paynow';
    const orderId = newId();
    const paymentId = newId();
    const number = orderNumber();
    const deliveryCode = generateDeliveryCode();
    const addressText = `${quote.address.street}, ${quote.address.suburb}`;
    const addrRes = await this.db.query<any>('SELECT lat, lng, instructions FROM addresses WHERE id = $1 AND user_id = $2', [quote.address.id, userId]);
    const addr = addrRes.rows[0];
    if (!addr) throw badRequest('ADDRESS_NOT_FOUND', 'Select a valid delivery address.');

    await this.db.tx(async (tx) => {
      await tx.query(
        `INSERT INTO orders (id, order_number, customer_id, restaurant_id, address_id, status, subtotal_cents, delivery_fee_cents, discount_cents, total_cents,
           currency, commission_rate, commission_cents, restaurant_payout_cents, driver_pay_cents, platform_net_cents,
           payment_method, payment_status, voucher_id, voucher_code, delivery_distance_km, estimated_prep_minutes, estimated_delivery_minutes,
           delivery_lat, delivery_lng, delivery_address_text, delivery_landmark, delivery_instructions, customer_note, delivery_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)`,
        [
          orderId, number, userId, quote.restaurantId, quote.address.id, isCash ? 'pending_restaurant' : 'pending_payment',
          quote.subtotalCents, quote.deliveryFeeCents, quote.discountCents, quote.totalCents, quote.currency,
          quote.commissionRate, quote.commissionCents, quote.restaurantPayoutCents, quote.driverPayCents, quote.platformNetCents,
          method, isCash ? 'unpaid' : 'pending', quote.voucher?.id || null, quote.voucher?.code || null,
          quote.deliveryDistanceKm, quote.estimatedPrepMinutes, quote.estimatedDeliveryMinutes,
          toNum(addr.lat), toNum(addr.lng), addressText, quote.address.landmark, addr.instructions || null,
          input.customerNote?.trim() ? input.customerNote.trim().slice(0, 500) : null, deliveryCode,
        ],
      );

      for (const item of quote.items) {
        await tx.query(
          `INSERT INTO order_items (id, order_id, menu_item_id, name, unit_price_cents, quantity, options, option_total_cents, line_total_cents, special_instructions, image_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,
          [newId(), orderId, item.menuItemId, item.name, item.unitPriceCents, item.quantity, JSON.stringify(item.options), item.optionTotalCents, item.lineTotalCents, item.specialInstructions, item.imageUrl],
        );
      }

      if (quote.voucher) {
        await tx.query('UPDATE vouchers SET used_count = used_count + 1 WHERE id = $1', [quote.voucher.id]);
        await tx.query('INSERT INTO voucher_redemptions (id, voucher_id, user_id, order_id, discount_cents) VALUES ($1,$2,$3,$4,$5)', [newId(), quote.voucher.id, userId, orderId, quote.discountCents]);
      }

      await tx.query(
        `INSERT INTO payments (id, order_id, user_id, provider, method, amount_cents, currency, status, instructions, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9)`,
        [paymentId, orderId, userId, provider, method, quote.totalCents, quote.currency, isCash ? 'Pay the rider in cash when your order arrives.' : null, `${orderId}:1`],
      );

      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'order_placed','Order placed and sent to the restaurant.','customer',$3)",
        [newId(), orderId, userId],
      );
    });

    let payment: any = null;
    let paymentError: string | undefined;
    if (isCash) {
      payment = this.payments.publicPayment((await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0]);
      const order = (await this.db.query<any>('SELECT * FROM orders WHERE id = $1', [orderId])).rows[0];
      await this.payments.notifyRestaurantNewOrder(order);
    } else {
      try {
        payment = await this.payments.startPayment(paymentId);
      } catch (err) {
        paymentError = (err as Error).message;
        payment = this.payments.publicPayment((await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0]);
      }
    }

    const detail = await this.getOrderDetail(orderId, { id: userId, role: 'customer' });
    return { order: detail, payment, paymentError };
  }

  /** Prices a parcel/courier job on the shared delivery network. */
  async quoteParcel(userId: string, input: Omit<ParcelInput, 'paymentMethod'>): Promise<{
    distanceKm: number;
    deliveryFeeCents: number;
    handlingFeeCents: number;
    totalCents: number;
    driverPayCents: number;
    etaMinutes: number;
    zoneName: string;
    currency: string;
  }> {
    const userRes = await this.db.query<any>('SELECT id, phone, phone_verified, status FROM users WHERE id = $1', [userId]);
    const user = userRes.rows[0];
    if (!user || user.status !== 'active') throw forbidden('Your account is not active.');
    if (!user.phone || !user.phone_verified) throw badRequest('PHONE_VERIFICATION_REQUIRED', 'Verify your phone number before requesting a courier.');
    if (!isValidLatLng(input.pickupLat, input.pickupLng)) throw badRequest('INVALID_PICKUP', 'Select a valid pickup location on the map.');
    if (!input.pickupAddress?.trim()) throw badRequest('PICKUP_REQUIRED', 'Enter the collection address.');

    const addrRes = await this.db.query<any>('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [input.addressId, userId]);
    const address = addrRes.rows[0];
    if (!address) throw badRequest('ADDRESS_NOT_FOUND', 'Select a valid drop-off address.');

    const distanceKm = roundKm(haversineKm({ lat: toNum(input.pickupLat), lng: toNum(input.pickupLng) }, { lat: toNum(address.lat), lng: toNum(address.lng) }));
    if (distanceKm < 0.1) throw badRequest('SAME_LOCATION', 'Pickup and drop-off cannot be the same address.');
    const zone = await findZoneForDistance(this.db, address.city_id, distanceKm);
    if (!zone) throw badRequest('OUT_OF_RANGE', 'This route is outside our delivery zones.');
    const deliveryFeeCents = computeDeliveryFee(zone, distanceKm);
    const handlingFeeCents = PARCEL_HANDLING_CENTS[input.parcelSize];
    const driverPayCents = computeDriverPay(distanceKm, this.config);
    return {
      distanceKm,
      deliveryFeeCents,
      handlingFeeCents,
      totalCents: deliveryFeeCents + handlingFeeCents,
      driverPayCents,
      etaMinutes: etaMinutes(distanceKm, 'motorcycle') + 10,
      zoneName: zone.name,
      currency: 'USD',
    };
  }

  /** Creates a real parcel/courier order using the same orders, payments, dispatch and ledger pipeline. */
  async createParcelOrder(userId: string, input: ParcelInput): Promise<{ order: any; payment: any | null; paymentError?: string }> {
    const method = input.paymentMethod as any;
    if (!this.payments.isMethodAvailable(method)) {
      const info = this.payments.methods().find((m) => m.id === method);
      throw badRequest('PAYMENT_METHOD_UNAVAILABLE', info?.reason || 'That payment method is not available yet.');
    }
    const quote = await this.quoteParcel(userId, input);
    const courierRes = await this.db.query<any>("SELECT * FROM restaurants WHERE id = 'rest-courier' AND status = 'approved'");
    const courier = courierRes.rows[0];
    if (!courier) throw notFound('Courier service is not available.');

    const addrRes = await this.db.query<any>('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [input.addressId, userId]);
    const address = addrRes.rows[0];
    const isCash = method === 'cash';
    const provider = isCash ? 'cash' : 'paynow';
    const orderId = newId();
    const paymentId = newId();
    const number = orderNumber();
    const deliveryCode = generateDeliveryCode();
    const dropoffText = `${address.street}, ${address.suburb}`;
    const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : null;
    if (scheduledFor && (Number.isNaN(scheduledFor.getTime()) || scheduledFor.getTime() < Date.now() - 60_000)) {
      throw badRequest('INVALID_SCHEDULE', 'Choose a future scheduled pickup time.');
    }

    // Parcel jobs are dispatched directly to the shared rider network — no merchant prep step.
    await this.db.tx(async (tx) => {
      await tx.query(
        `INSERT INTO orders (id, order_number, customer_id, restaurant_id, address_id, vertical, status,
           subtotal_cents, delivery_fee_cents, discount_cents, total_cents, currency,
           commission_rate, commission_cents, restaurant_payout_cents, driver_pay_cents, platform_net_cents,
           payment_method, payment_status, delivery_distance_km, estimated_prep_minutes, estimated_delivery_minutes,
           delivery_lat, delivery_lng, delivery_address_text, delivery_instructions, delivery_code,
           pickup_address_text, pickup_lat, pickup_lng, parcel_description, parcel_size, scheduled_for)
         VALUES ($1,$2,$3,'rest-courier',$4,'parcel',$5,$6,$7,0,$8,'USD',0,0,0,$9,$10,$11,$12,$13,10,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
        [
          orderId, number, userId, address.id, isCash ? 'ready_for_pickup' : 'pending_payment',
          quote.handlingFeeCents, quote.deliveryFeeCents, quote.totalCents, quote.driverPayCents,
          quote.totalCents - quote.driverPayCents, method, isCash ? 'unpaid' : 'pending',
          quote.distanceKm, quote.etaMinutes, toNum(address.lat), toNum(address.lng), dropoffText,
          address.instructions || null, deliveryCode, input.pickupAddress.trim(), toNum(input.pickupLat), toNum(input.pickupLng),
          input.description?.trim().slice(0, 500) || null, input.parcelSize, scheduledFor?.toISOString() || null,
        ],
      );
      await tx.query(
        `INSERT INTO order_items (id, order_id, menu_item_id, name, unit_price_cents, quantity, options, option_total_cents, line_total_cents, special_instructions)
         VALUES ($1,$2,NULL,$3,$4,1,'[]'::jsonb,0,$4,$5)`,
        [newId(), orderId, PARCEL_SIZE_LABEL[input.parcelSize], quote.handlingFeeCents, input.description?.trim().slice(0, 500) || null],
      );
      await tx.query(
        `INSERT INTO payments (id, order_id, user_id, provider, method, amount_cents, currency, status, instructions, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,'USD','pending',$7,$8)`,
        [paymentId, orderId, userId, provider, method, quote.totalCents, isCash ? 'Pay the rider in cash when your parcel is delivered.' : null, `${orderId}:1`],
      );
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'order_placed','Parcel collection requested.','customer',$3)",
        [newId(), orderId, userId],
      );
    });

    let payment: any = null;
    let paymentError: string | undefined;
    if (isCash) {
      payment = this.payments.publicPayment((await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0]);
      const order = (await this.db.query<any>('SELECT * FROM orders WHERE id = $1', [orderId])).rows[0];
      await this.payments.notifyRestaurantNewOrder(order);
      await this.dispatch.offerNextDriver(orderId).catch(() => null);
    } else {
      try {
        payment = await this.payments.startPayment(paymentId);
      } catch (err) {
        paymentError = (err as Error).message;
        payment = this.payments.publicPayment((await this.db.query<any>('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0]);
      }
    }
    return { order: await this.getOrderDetail(orderId, { id: userId, role: 'customer' }), payment, paymentError };
  }

  async retryPayment(orderId: string, userId: string): Promise<any> {
    const orderRes = await this.db.query<any>('SELECT * FROM orders WHERE id = $1 AND customer_id = $2', [orderId, userId]);
    const order = orderRes.rows[0];
    if (!order) throw notFound('Order not found.');
    if (order.payment_method === 'cash') throw badRequest('PAYMENT_NOT_REQUIRED', 'This is a cash on delivery order.');
    if (order.status !== 'pending_payment') throw conflict('This order is not awaiting payment.', 'ORDER_NOT_AWAITING_PAYMENT');
    if (order.payment_status === 'paid') throw conflict('This order is already paid.', 'ORDER_ALREADY_PAID');

    const countRes = await this.db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM payments WHERE order_id = $1', [orderId]);
    const attempt = toInt(countRes.rows[0]?.count) + 1;
    await this.db.query("UPDATE payments SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status = 'pending'", [orderId]);
    const paymentId = newId();
    await this.db.query(
      `INSERT INTO payments (id, order_id, user_id, provider, method, amount_cents, currency, status, idempotency_key)
       VALUES ($1,$2,$3,'paynow',$4,$5,$6,'pending',$7)`,
      [paymentId, orderId, userId, order.payment_method, order.total_cents, order.currency, `${orderId}:${attempt}`],
    );
    await this.db.query("UPDATE orders SET payment_status = 'pending', updated_at = now() WHERE id = $1", [orderId]);
    return this.payments.startPayment(paymentId);
  }

  async cancelOrder(orderId: string, actor: Actor, reason: string): Promise<any> {
    const result = await this.db.tx(async (tx) => {
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      const isAdmin = actor.role === 'admin';
      if (!isAdmin && order.customer_id !== actor.id) throw forbidden();
      const cancellable = isAdmin
        ? ['pending_payment', 'pending_restaurant', 'preparing', 'ready_for_pickup']
        : ['pending_restaurant'];
      if (!cancellable.includes(order.status)) {
        throw conflict(
          isAdmin ? 'This order can no longer be cancelled from the admin console.' : 'This order can no longer be cancelled online. Please contact support.',
          'ORDER_NOT_CANCELLABLE',
        );
      }
      const cleanReason = (reason || '').trim().slice(0, 300) || 'Cancelled by customer';
      await tx.query(
        "UPDATE orders SET status = 'cancelled', cancelled_at = now(), cancellation_reason = $1, cancelled_by = $2, updated_at = now() WHERE id = $3",
        [cleanReason, actor.id, orderId],
      );
      await tx.query(
        "UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status IN ('offered','accepted','arrived_at_restaurant')",
        [orderId],
      );
      await tx.query("UPDATE payments SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status = 'pending'", [orderId]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'cancelled',$3,$4,$5,$6::jsonb)",
        [newId(), orderId, `Order cancelled: ${cleanReason}`, isAdmin ? 'admin' : 'customer', actor.id, JSON.stringify({ reason: cleanReason })],
      );

      let refund: any = null;
      if (order.payment_status === 'paid' && order.payment_method !== 'cash') {
        const payRes = await tx.query<any>("SELECT * FROM payments WHERE order_id = $1 AND status = 'paid' ORDER BY created_at DESC LIMIT 1", [orderId]);
        const paid = payRes.rows[0];
        if (paid) {
          refund = { id: newId(), amountCents: toInt(paid.amount_cents) };
          await tx.query(
            "INSERT INTO refunds (id, payment_id, order_id, amount_cents, reason, status, requested_by) VALUES ($1,$2,$3,$4,$5,'pending',$6)",
            [refund.id, paid.id, orderId, refund.amountCents, `Order cancelled: ${cleanReason}`, actor.id],
          );
          await tx.query(
            "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'refund_requested','A refund request was created for your payment.','system',NULL)",
            [newId(), orderId],
          );
        }
      }
      return { order, refund, cleanReason };
    });

    const order = result.order;
    const staff = await this.db.query<{ user_id: string }>(
      `SELECT user_id FROM restaurant_staff WHERE restaurant_id = $1 UNION SELECT owner_id AS user_id FROM restaurants WHERE id = $1`,
      [order.restaurant_id],
    );
    for (const member of staff.rows) {
      await this.notifications.notify(member.user_id, {
        title: 'Order cancelled',
        body: `Order ${order.order_number} was cancelled: ${result.cleanReason}`,
        type: 'order',
        data: { orderId, status: 'cancelled' },
        whatsapp: false,
      });
    }
    await this.notifications.notify(order.customer_id, {
      title: 'Order cancelled',
      body: result.refund
        ? `Order ${order.order_number} was cancelled. Your refund of $${(result.refund.amountCents / 100).toFixed(2)} is pending processing.`
        : `Order ${order.order_number} was cancelled.`,
      type: 'order',
      data: { orderId, status: 'cancelled' },
    });
    if (order.driver_id) {
      await this.notifications.notify(order.driver_id, {
        title: 'Delivery cancelled',
        body: `Order ${order.order_number} was cancelled by operations.`,
        type: 'delivery',
        data: { orderId },
        whatsapp: false,
      });
    }
    this.realtime.emitOrderUpdate(orderId, 'order:update', { orderId, status: 'cancelled', paymentStatus: result.refund ? 'refund_pending' : 'unpaid' }, { userIds: [order.customer_id, order.driver_id], restaurantId: order.restaurant_id });
    return this.getOrderDetail(orderId, actor);
  }

  async acceptOrder(orderId: string, restaurantId: string, actor: Actor, prepMinutes: number): Promise<any> {
    await this.db.tx(async (tx) => {
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE', [orderId, restaurantId]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'pending_restaurant') throw conflict('Only new orders can be accepted.', 'INVALID_ORDER_STATE');
      const prep = Math.max(5, Math.min(180, Math.trunc(prepMinutes)));
      await tx.query("UPDATE orders SET status = 'preparing', accepted_at = now(), estimated_prep_minutes = $1, updated_at = now() WHERE id = $2", [prep, orderId]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'accepted',$3,'restaurant',$4,$5::jsonb)",
        [newId(), orderId, `Restaurant accepted your order. Estimated prep time: ${prep} minutes.`, actor.id, JSON.stringify({ prepMinutes: prep })],
      );
    });
    const order = (await this.db.query<any>('SELECT * FROM orders WHERE id = $1', [orderId])).rows[0];
    await this.notifications.notify(order.customer_id, {
      title: 'Order accepted',
      body: `Your order ${order.order_number} is being prepared. Estimated prep time: ${order.estimated_prep_minutes} minutes.`,
      type: 'order',
      data: { orderId, status: 'preparing' },
    });
    this.realtime.emitOrderUpdate(orderId, 'order:update', { orderId, status: 'preparing', estimatedPrepMinutes: toInt(order.estimated_prep_minutes) }, { userIds: [order.customer_id, order.driver_id], restaurantId });
    await this.dispatch.offerNextDriver(orderId);
    return this.getOrderDetail(orderId, actor);
  }

  async rejectOrder(orderId: string, restaurantId: string, actor: Actor, reason: string): Promise<any> {
    const cleanReason = (reason || '').trim().slice(0, 300);
    if (cleanReason.length < 3) throw badRequest('REASON_REQUIRED', 'Tell the customer why the order cannot be accepted.');
    const result = await this.db.tx(async (tx) => {
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE', [orderId, restaurantId]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'pending_restaurant') throw conflict('Only new orders can be rejected.', 'INVALID_ORDER_STATE');
      await tx.query(
        "UPDATE orders SET status = 'rejected', cancelled_at = now(), cancellation_reason = $1, cancelled_by = $2, updated_at = now() WHERE id = $3",
        [cleanReason, actor.id, orderId],
      );
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'rejected',$3,'restaurant',$4,$5::jsonb)",
        [newId(), orderId, `Restaurant could not accept this order: ${cleanReason}`, actor.id, JSON.stringify({ reason: cleanReason })],
      );
      let refund: any = null;
      if (order.payment_status === 'paid' && order.payment_method !== 'cash') {
        const payRes = await tx.query<any>("SELECT * FROM payments WHERE order_id = $1 AND status = 'paid' ORDER BY created_at DESC LIMIT 1", [orderId]);
        const paid = payRes.rows[0];
        if (paid) {
          refund = { id: newId(), amountCents: toInt(paid.amount_cents) };
          await tx.query(
            "INSERT INTO refunds (id, payment_id, order_id, amount_cents, reason, status, requested_by) VALUES ($1,$2,$3,$4,$5,'pending',$6)",
            [refund.id, paid.id, orderId, refund.amountCents, `Restaurant rejected order: ${cleanReason}`, actor.id],
          );
          await tx.query(
            "INSERT INTO order_events (id, order_id, type, message, actor_type) VALUES ($1,$2,'refund_requested','A refund request was created for your payment.','system')",
            [newId(), orderId],
          );
        }
      } else if (order.payment_status === 'pending') {
        await tx.query("UPDATE payments SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status = 'pending'", [orderId]);
        await tx.query("UPDATE orders SET payment_status = 'failed', updated_at = now() WHERE id = $1", [orderId]);
      }
      return { order, refund };
    });
    await this.notifications.notify(result.order.customer_id, {
      title: 'Order could not be accepted',
      body: result.refund
        ? `Order ${result.order.order_number} was rejected: ${cleanReason}. A refund of $${(result.refund.amountCents / 100).toFixed(2)} is pending processing.`
        : `Order ${result.order.order_number} was rejected: ${cleanReason}.`,
      type: 'order',
      data: { orderId, status: 'rejected' },
    });
    this.realtime.emitOrderUpdate(orderId, 'order:update', { orderId, status: 'rejected', reason: cleanReason }, { userIds: [result.order.customer_id], restaurantId });
    return this.getOrderDetail(orderId, actor);
  }

  async markReady(orderId: string, restaurantId: string, actor: Actor): Promise<any> {
    const result = await this.db.tx(async (tx) => {
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE', [orderId, restaurantId]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'preparing') throw conflict('Only preparing orders can be marked ready.', 'INVALID_ORDER_STATE');
      await tx.query("UPDATE orders SET status = 'ready_for_pickup', ready_at = now(), updated_at = now() WHERE id = $1", [orderId]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'ready_for_pickup','Order is ready for pickup.','restaurant',$3)",
        [newId(), orderId, actor.id],
      );
      return order;
    });
    await this.notifications.notify(result.customer_id, {
      title: 'Order ready for pickup',
      body: `Order ${result.order_number} is ready. Your rider will collect it shortly.`,
      type: 'order',
      data: { orderId, status: 'ready_for_pickup' },
      whatsapp: false,
    });
    this.realtime.emitOrderUpdate(orderId, 'order:update', { orderId, status: 'ready_for_pickup' }, { userIds: [result.customer_id, result.driver_id], restaurantId });
    await this.dispatch.offerNextDriver(orderId);
    return this.getOrderDetail(orderId, actor);
  }

  async createReview(orderId: string, userId: string, input: { restaurantRating: number; driverRating?: number | null; restaurantComment?: string | null; driverComment?: string | null }): Promise<any> {
    const result = await this.db.tx(async (tx) => {
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 AND customer_id = $2', [orderId, userId]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'delivered') throw badRequest('ORDER_NOT_DELIVERED', 'You can review an order after it has been delivered.');
      const existing = await tx.query('SELECT id FROM reviews WHERE order_id = $1 AND customer_id = $2', [orderId, userId]);
      if (existing.rows[0]) throw conflict('You have already reviewed this order.', 'REVIEW_EXISTS');
      const id = newId();
      await tx.query(
        `INSERT INTO reviews (id, order_id, customer_id, restaurant_id, driver_id, restaurant_rating, driver_rating, restaurant_comment, driver_comment)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, orderId, userId, order.restaurant_id, order.driver_id, input.restaurantRating, input.driverRating ?? null, input.restaurantComment?.trim().slice(0, 1000) || null, input.driverComment?.trim().slice(0, 1000) || null],
      );
      await this.recalculateRestaurantRating(tx, order.restaurant_id, input.restaurantRating);
      if (order.driver_id && input.driverRating) await this.recalculateDriverRating(tx, order.driver_id, input.driverRating);
      return { id, orderId, restaurantId: order.restaurant_id, driverId: order.driver_id };
    });
    return result;
  }

  /** Incremental aggregate so imported/baseline rating counts (if any) are preserved. */
  private async recalculateRestaurantRating(tx: Db, restaurantId: string, newRating: number): Promise<void> {
    await tx.query(
      `UPDATE restaurants
       SET rating = ROUND(((rating * rating_count) + $2) / (rating_count + 1), 2),
           rating_count = rating_count + 1, updated_at = now()
       WHERE id = $1`,
      [restaurantId, newRating],
    );
  }

  private async recalculateDriverRating(tx: Db, driverId: string, newRating: number): Promise<void> {
    await tx.query(
      `UPDATE driver_profiles
       SET rating = ROUND(((rating * rating_count) + $2) / (rating_count + 1), 2),
           rating_count = rating_count + 1, updated_at = now()
       WHERE user_id = $1`,
      [driverId, newRating],
    );
  }

  async getOrderDetail(orderId: string, actor: Actor): Promise<any> {
    const res = await this.db.query<any>(
      `SELECT o.*, r.name AS restaurant_name, r.logo_url AS restaurant_logo, r.cover_url AS restaurant_cover, r.address_line AS restaurant_address,
              r.suburb AS restaurant_suburb, r.phone AS restaurant_phone, r.lat AS restaurant_lat, r.lng AS restaurant_lng,
              cu.full_name AS customer_name, cu.phone AS customer_phone, cu.email AS customer_email,
              du.full_name AS driver_name, du.phone AS driver_phone, dp.vehicle_type AS driver_vehicle_type, dp.vehicle_registration AS driver_vehicle_registration,
              dp.rating AS driver_rating
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       JOIN users cu ON cu.id = o.customer_id
       LEFT JOIN users du ON du.id = o.driver_id
       LEFT JOIN driver_profiles dp ON dp.user_id = o.driver_id
       WHERE o.id = $1`,
      [orderId],
    );
    const o = res.rows[0];
    if (!o) throw notFound('Order not found.');
    if (actor.role !== 'admin' && o.customer_id !== actor.id && o.driver_id !== actor.id) {
      const staff = await this.db.query(
        `SELECT 1 FROM restaurant_staff WHERE restaurant_id = $1 AND user_id = $2 UNION SELECT 1 FROM restaurants WHERE id = $1 AND owner_id = $2`,
        [o.restaurant_id, actor.id],
      );
      if (staff.rows.length === 0) throw forbidden('You do not have access to this order.');
    }
    const items = await this.db.query<any>('SELECT * FROM order_items WHERE order_id = $1 ORDER BY name', [orderId]);
    const events = await this.db.query<any>('SELECT * FROM order_events WHERE order_id = $1 ORDER BY created_at ASC', [orderId]);
    const payments = await this.db.query<any>('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC', [orderId]);
    const delivery = await this.db.query<any>('SELECT * FROM deliveries WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1', [orderId]);
    const review = await this.db.query<any>('SELECT * FROM reviews WHERE order_id = $1 LIMIT 1', [orderId]);
    const isCustomerOrAdmin = actor.role === 'admin' || actor.id === o.customer_id;
    const latestPayment = payments.rows[0];

    return {
      id: o.id,
      orderNumber: o.order_number,
      vertical: o.vertical || 'food',
      pickupAddressText: o.pickup_address_text || null,
      pickupLat: o.pickup_lat !== null && o.pickup_lat !== undefined ? toNum(o.pickup_lat) : null,
      pickupLng: o.pickup_lng !== null && o.pickup_lng !== undefined ? toNum(o.pickup_lng) : null,
      parcelDescription: o.parcel_description || null,
      parcelSize: o.parcel_size || null,
      scheduledFor: o.scheduled_for || null,
      status: o.status,
      paymentStatus: o.payment_status,
      paymentMethod: o.payment_method,
      currency: o.currency,
      subtotalCents: toInt(o.subtotal_cents),
      deliveryFeeCents: toInt(o.delivery_fee_cents),
      discountCents: toInt(o.discount_cents),
      totalCents: toInt(o.total_cents),
      voucherCode: o.voucher_code || null,
      commissionRate: toNum(o.commission_rate),
      commissionCents: toInt(o.commission_cents),
      restaurantPayoutCents: toInt(o.restaurant_payout_cents),
      driverPayCents: toInt(o.driver_pay_cents),
      platformNetCents: toInt(o.platform_net_cents),
      deliveryDistanceKm: toNum(o.delivery_distance_km),
      estimatedPrepMinutes: toInt(o.estimated_prep_minutes),
      estimatedDeliveryMinutes: toInt(o.estimated_delivery_minutes),
      deliveryCode: isCustomerOrAdmin ? o.delivery_code : undefined,
      delivery: {
        addressText: o.delivery_address_text,
        landmark: o.delivery_landmark,
        instructions: o.delivery_instructions,
        lat: toNum(o.delivery_lat),
        lng: toNum(o.delivery_lng),
      },
      customerNote: o.customer_note,
      createdAt: o.created_at,
      acceptedAt: o.accepted_at,
      readyAt: o.ready_at,
      pickedUpAt: o.picked_up_at,
      deliveredAt: o.delivered_at,
      cancelledAt: o.cancelled_at,
      cancellationReason: o.cancellation_reason,
      restaurant: {
        id: o.restaurant_id,
        name: o.restaurant_name,
        logoUrl: o.restaurant_logo,
        coverUrl: o.restaurant_cover,
        addressLine: o.restaurant_address,
        suburb: o.restaurant_suburb,
        phone: o.restaurant_phone,
        lat: toNum(o.restaurant_lat),
        lng: toNum(o.restaurant_lng),
      },
      customer: {
        id: o.customer_id,
        fullName: o.customer_name,
        phone: actor.role === 'admin' || actor.id === o.customer_id || actor.id === o.driver_id || actor.role.startsWith('restaurant') ? o.customer_phone : null,
      },
      driver: o.driver_id
        ? {
            id: o.driver_id,
            fullName: o.driver_name,
            phone: o.driver_phone,
            vehicleType: o.driver_vehicle_type,
            vehicleRegistration: o.driver_vehicle_registration,
            rating: toNum(o.driver_rating),
          }
        : null,
      items: items.rows.map((i) => ({
        id: i.id,
        menuItemId: i.menu_item_id,
        name: i.name,
        unitPriceCents: toInt(i.unit_price_cents),
        optionTotalCents: toInt(i.option_total_cents),
        quantity: toInt(i.quantity),
        options: parseJson<any[]>(i.options, []),
        lineTotalCents: toInt(i.line_total_cents),
        specialInstructions: i.special_instructions,
        imageUrl: i.image_url,
      })),
      events: events.rows.map((e) => ({ id: e.id, type: e.type, message: e.message, actorType: e.actor_type, createdAt: e.created_at, metadata: parseJson(e.metadata, {}) })),
      payment: latestPayment ? this.payments.publicPayment(latestPayment) : null,
      payments: isCustomerOrAdmin ? payments.rows.map((p) => this.payments.publicPayment(p)) : undefined,
      deliveryRecord: delivery.rows[0]
        ? {
            id: delivery.rows[0].id,
            driverId: delivery.rows[0].driver_id,
            status: delivery.rows[0].status,
            expiresAt: delivery.rows[0].expires_at,
            acceptedAt: delivery.rows[0].accepted_at,
            arrivedAt: delivery.rows[0].arrived_at_restaurant_at,
            pickedUpAt: delivery.rows[0].picked_up_at,
            deliveredAt: delivery.rows[0].delivered_at,
          }
        : null,
      review: review.rows[0]
        ? {
            id: review.rows[0].id,
            restaurantRating: toInt(review.rows[0].restaurant_rating),
            driverRating: review.rows[0].driver_rating === null ? null : toInt(review.rows[0].driver_rating),
            restaurantComment: review.rows[0].restaurant_comment,
            driverComment: review.rows[0].driver_comment,
            createdAt: review.rows[0].created_at,
          }
        : null,
    };
  }

  async listCustomerOrders(userId: string, limit = 50): Promise<any[]> {
    const res = await this.db.query<any>(
      `SELECT o.*, r.name AS restaurant_name, r.slug AS restaurant_slug, r.logo_url AS restaurant_logo, r.suburb AS restaurant_suburb, r.cover_url AS restaurant_cover,
              du.full_name AS driver_name,
              (SELECT COUNT(*)::int FROM reviews rv WHERE rv.order_id = o.id) AS has_review,
              (SELECT COALESCE(SUM(quantity),0)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
              (SELECT string_agg(name, ', ' ORDER BY name) FROM (SELECT DISTINCT name FROM order_items WHERE order_id = o.id LIMIT 3) x) AS items_preview
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id LEFT JOIN users du ON du.id = o.driver_id
       WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT $2`,
      [userId, limit],
    );
    return res.rows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      vertical: o.vertical || 'food',
      status: o.status,
      paymentStatus: o.payment_status,
      paymentMethod: o.payment_method,
      totalCents: toInt(o.total_cents),
      itemCount: toInt(o.item_count),
      itemsPreview: o.items_preview || '',
      hasReview: toInt(o.has_review) > 0,
      restaurant: { id: o.restaurant_id, name: o.restaurant_name, slug: o.restaurant_slug, logoUrl: o.restaurant_logo, suburb: o.restaurant_suburb, coverUrl: o.restaurant_cover },
      driverName: o.driver_name || null,
      createdAt: o.created_at,
      deliveredAt: o.delivered_at,
      deliveryCode: o.delivery_code,
    }));
  }
}
