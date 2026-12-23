import type { AppConfig } from '../config.js';
import type { Db } from '../lib/db.js';
import { toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { clamp, haversineKm, roundKm } from '../lib/geo.js';
import { newId } from '../lib/security.js';
import { harareStartOfDay, harareStartOfWeek } from '../lib/time.js';
import type { Realtime } from '../realtime.js';
import type { LedgerService } from './ledger.js';
import type { NotificationService } from './notifications.js';

export interface DispatchOffer {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  restaurantAddress: string;
  pickupSuburb: string;
  pickupLat: number;
  pickupLng: number;
  dropoffSuburb: string;
  dropoffAddress: string;
  dropoffLandmark: string | null;
  customerName: string;
  customerPhone: string | null;
  itemsSummary: string;
  itemCount: number;
  distanceToRestaurantKm: number;
  deliveryDistanceKm: number;
  driverPayCents: number;
  expiresAt: string;
  status: string;
  note: string | null;
}

export class DispatchService {
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly notifications: NotificationService,
    private readonly realtime: Realtime,
    private readonly ledger: LedgerService,
  ) {}

  startSweeper(): void {
    if (this.sweepTimer || this.config.dispatchSweepMs <= 0) return;
    this.sweepTimer = setInterval(() => {
      void this.expireStaleOffers().catch((err) => console.error('[dispatch] sweep failed', (err as Error).message));
    }, this.config.dispatchSweepMs);
    this.sweepTimer.unref?.();
  }

  stopSweeper(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  /** Scores available drivers and creates a time-limited offer for the best candidate. */
  async offerNextDriver(orderId: string): Promise<DispatchOffer | null> {
    const offered = await this.db.tx(async (tx) => {
      const orderRes = await tx.query<any>(
        `SELECT o.*, r.name AS restaurant_name, r.address_line AS restaurant_address, r.suburb AS restaurant_suburb,
                r.lat AS restaurant_lat, r.lng AS restaurant_lng, u.full_name AS customer_name, u.phone AS customer_phone
         FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = o.customer_id
         WHERE o.id = $1 FOR UPDATE OF o`,
        [orderId],
      );
      const order = orderRes.rows[0];
      if (!order) return null;
      if (!['preparing', 'ready_for_pickup'].includes(order.status) || order.driver_id) return null;
      const existing = await tx.query<any>(
        "SELECT id FROM deliveries WHERE order_id = $1 AND status IN ('offered','accepted','arrived_at_restaurant','out_for_delivery') LIMIT 1",
        [orderId],
      );
      if (existing.rows[0]) return null;

      const candidates = await tx.query<any>(
        `SELECT dp.user_id, dp.last_lat, dp.last_lng, dp.last_delivery_at, dp.approved_at, dp.created_at, dp.vehicle_type,
                u.full_name,
                (SELECT COUNT(*)::int FROM deliveries d WHERE d.driver_id = dp.user_id AND d.status IN ('accepted','arrived_at_restaurant','out_for_delivery')) AS active_count,
                EXISTS(SELECT 1 FROM deliveries d2 WHERE d2.order_id = $1 AND d2.driver_id = dp.user_id AND d2.status IN ('rejected','expired')) AS rejected_before
         FROM driver_profiles dp JOIN users u ON u.id = dp.user_id
         WHERE dp.status = 'approved' AND dp.is_online = TRUE AND u.status = 'active'
           AND dp.last_lat IS NOT NULL AND dp.last_lng IS NOT NULL`,
        [orderId],
      );

      const now = Date.now();
      const isParcel = order.vertical === 'parcel' && order.pickup_lat !== null && order.pickup_lng !== null;
      const restaurant = isParcel
        ? { lat: toNum(order.pickup_lat), lng: toNum(order.pickup_lng) }
        : { lat: toNum(order.restaurant_lat), lng: toNum(order.restaurant_lng) };
      const scored = candidates.rows
        .filter((c) => !c.rejected_before && toInt(c.active_count) < this.config.driverMaxActiveDeliveries)
        .map((c) => {
          const dist = roundKm(haversineKm({ lat: toNum(c.last_lat), lng: toNum(c.last_lng) }, restaurant));
          const proximity = clamp(dist / 10, 0, 1);
          const workload = clamp(toInt(c.active_count) / this.config.driverMaxActiveDeliveries, 0, 1);
          const idleRef = new Date(c.last_delivery_at || c.approved_at || c.created_at).getTime();
          const idleMinutes = Math.max(0, (now - idleRef) / 60_000);
          const idleScore = 1 - clamp(idleMinutes / 60, 0, 1);
          const score = 0.55 * proximity + 0.25 * workload + 0.2 * idleScore;
          return { ...c, distanceKm: dist, score };
        })
        .sort((a, b) => a.score - b.score || a.distanceKm - b.distanceKm);
      const chosen = scored[0];
      if (!chosen) return null;

      const deliveryId = newId();
      const expiresAt = new Date(now + this.config.offerTtlSeconds * 1000);
      await tx.query(
        `INSERT INTO deliveries (id, order_id, driver_id, status, offered_at, expires_at, distance_to_restaurant_km, distance_to_customer_km, driver_pay_cents)
         VALUES ($1,$2,$3,'offered',now(),$4,$5,$6,$7)`,
        [deliveryId, orderId, chosen.user_id, expiresAt.toISOString(), chosen.distanceKm, toNum(order.delivery_distance_km), toInt(order.driver_pay_cents)],
      );
      await tx.query(
        `INSERT INTO order_events (id, order_id, type, message, actor_type, metadata) VALUES ($1,$2,'dispatch_offered','Delivery offered to a nearby rider.','system',$3::jsonb)`,
        [newId(), orderId, JSON.stringify({ driverId: chosen.user_id, score: Number(chosen.score.toFixed(4)) })],
      );

      const items = await tx.query<any>('SELECT name, quantity FROM order_items WHERE order_id = $1', [orderId]);
      const itemCount = items.rows.reduce((s, i) => s + toInt(i.quantity), 0);
      const itemsSummary = isParcel && order.parcel_description ? order.parcel_description : items.rows.map((i) => `${i.quantity}× ${i.name}`).join(', ');
      return {
        driverId: chosen.user_id as string,
        offer: {
          deliveryId,
          orderId,
          orderNumber: order.order_number,
          restaurantName: isParcel ? 'Parcel collection' : order.restaurant_name,
          restaurantAddress: isParcel ? order.pickup_address_text : order.restaurant_address,
          pickupSuburb: isParcel ? order.pickup_address_text : order.restaurant_suburb,
          pickupLat: restaurant.lat,
          pickupLng: restaurant.lng,
          dropoffSuburb: order.delivery_address_text,
          dropoffAddress: order.delivery_address_text,
          dropoffLandmark: order.delivery_landmark,
          customerName: order.customer_name,
          customerPhone: order.customer_phone,
          itemsSummary,
          itemCount,
          distanceToRestaurantKm: chosen.distanceKm,
          deliveryDistanceKm: toNum(order.delivery_distance_km),
          driverPayCents: toInt(order.driver_pay_cents),
          expiresAt: expiresAt.toISOString(),
          status: 'offered',
          note: order.customer_note || null,
        } satisfies DispatchOffer,
      };
    });

    if (!offered) return null;
    this.realtime.emitToUser(offered.driverId, 'delivery:offer', offered.offer);
    await this.notifications.notify(offered.driverId, {
      title: 'New delivery offer',
      body: `${offered.offer.restaurantName} → ${offered.offer.dropoffSuburb}. Earn $${(offered.offer.driverPayCents / 100).toFixed(2)}. Accept within ${this.config.offerTtlSeconds}s.`,
      type: 'delivery_offer',
      data: { deliveryId: offered.offer.deliveryId, orderId: offered.offer.orderId },
      whatsapp: false,
    });
    return offered.offer;
  }

  async expireStaleOffers(): Promise<void> {
    const stale = await this.db.query<any>(
      "SELECT id, order_id, driver_id FROM deliveries WHERE status = 'offered' AND expires_at < now()",
    );
    for (const row of stale.rows) {
      const expired = await this.db.query<any>(
        "UPDATE deliveries SET status = 'expired', updated_at = now() WHERE id = $1 AND status = 'offered' RETURNING id, order_id",
        [row.id],
      );
      if (expired.rows[0]) {
        await this.db.query(
          "INSERT INTO order_events (id, order_id, type, message, actor_type, metadata) VALUES ($1,$2,'dispatch_expired','Delivery offer expired; searching for another rider.','system',$3::jsonb)",
          [newId(), row.order_id, JSON.stringify({ driverId: row.driver_id })],
        );
        await this.offerNextDriver(row.order_id);
      }
    }
  }

  async acceptOffer(deliveryId: string, driverId: string): Promise<any> {
    const result = await this.db.tx(async (tx) => {
      const dRes = await tx.query<any>('SELECT * FROM deliveries WHERE id = $1 FOR UPDATE', [deliveryId]);
      const delivery = dRes.rows[0];
      if (!delivery) throw notFound('Delivery offer not found.');
      if (delivery.driver_id !== driverId) throw forbidden('This offer belongs to another rider.');
      if (delivery.status !== 'offered') throw conflict('This offer is no longer active.', 'OFFER_NOT_ACTIVE');
      if (new Date(delivery.expires_at).getTime() < Date.now()) {
        await tx.query("UPDATE deliveries SET status = 'expired', updated_at = now() WHERE id = $1", [delivery.id]);
        return { expired: true, orderId: delivery.order_id };
      }
      const oRes = await tx.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [delivery.order_id]);
      const order = oRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (!['preparing', 'ready_for_pickup'].includes(order.status)) throw conflict('This order is no longer available for pickup.', 'ORDER_NOT_AVAILABLE');
      if (order.driver_id && order.driver_id !== driverId) throw conflict('This order already has a rider.', 'ORDER_ALREADY_ASSIGNED');

      await tx.query("UPDATE deliveries SET status = 'accepted', accepted_at = now(), updated_at = now() WHERE id = $1", [delivery.id]);
      await tx.query('UPDATE orders SET driver_id = $1, updated_at = now() WHERE id = $2', [driverId, order.id]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'driver_assigned','A rider accepted your order.','driver',$3,$4::jsonb)",
        [newId(), order.id, driverId, JSON.stringify({ deliveryId: delivery.id })],
      );
      const driver = await tx.query<any>('SELECT u.full_name, u.phone, dp.vehicle_type, dp.vehicle_registration FROM users u JOIN driver_profiles dp ON dp.user_id = u.id WHERE u.id = $1', [driverId]);
      return { expired: false, orderId: order.id, deliveryId: delivery.id, driver: driver.rows[0] };
    });

    if (result.expired) {
      await this.offerNextDriver(result.orderId);
      throw conflict('This offer has expired.', 'OFFER_EXPIRED');
    }
    const driver = result.driver || {};
    const customerRes = await this.db.query<any>('SELECT customer_id FROM orders WHERE id = $1', [result.orderId]);
    const customerId = customerRes.rows[0]?.customer_id;
    if (customerId) {
      await this.notifications.notify(customerId, {
        title: 'Rider assigned',
        body: `${driver.full_name || 'Your rider'} is preparing to collect your order${driver.vehicle_type ? ` (${driver.vehicle_type})` : ''}.`,
        type: 'delivery',
        data: { orderId: result.orderId, deliveryId: result.deliveryId },
        whatsapp: false,
      });
    }
    this.realtime.emitOrderUpdate(
      result.orderId,
      'order:update',
      { orderId: result.orderId, event: 'driver_assigned', driver: { id: driverId, name: driver.full_name, phone: driver.phone, vehicleType: driver.vehicle_type, vehicleRegistration: driver.vehicle_registration } },
      { userIds: [customerId, driverId] },
    );
    return { deliveryId: result.deliveryId, orderId: result.orderId, status: 'accepted' };
  }

  async rejectOffer(deliveryId: string, driverId: string, reason?: string): Promise<{ ok: true }> {
    const orderId = await this.db.tx(async (tx) => {
      const dRes = await tx.query<any>('SELECT * FROM deliveries WHERE id = $1 FOR UPDATE', [deliveryId]);
      const delivery = dRes.rows[0];
      if (!delivery) throw notFound('Delivery offer not found.');
      if (delivery.driver_id !== driverId) throw forbidden('This offer belongs to another rider.');
      if (delivery.status !== 'offered') throw conflict('This offer is no longer active.', 'OFFER_NOT_ACTIVE');
      await tx.query("UPDATE deliveries SET status = 'rejected', rejection_reason = $1, updated_at = now() WHERE id = $2", [(reason || '').slice(0, 200) || null, deliveryId]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'dispatch_rejected','A rider declined the delivery offer; searching for another rider.','driver',$3,$4::jsonb)",
        [newId(), delivery.order_id, driverId, JSON.stringify({ deliveryId, reason: reason || null })],
      );
      return delivery.order_id as string;
    });
    await this.offerNextDriver(orderId);
    return { ok: true };
  }

  private async loadDriverDelivery(tx: Db, deliveryId: string, driverId: string, lock = false): Promise<{ delivery: any; order: any }> {
    const dRes = await tx.query<any>(`SELECT * FROM deliveries WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [deliveryId]);
    const delivery = dRes.rows[0];
    if (!delivery) throw notFound('Delivery not found.');
    if (delivery.driver_id !== driverId) throw forbidden('This delivery is assigned to another rider.');
    const oRes = await tx.query<any>(`SELECT * FROM orders WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [delivery.order_id]);
    const order = oRes.rows[0];
    if (!order) throw notFound('Order not found.');
    return { delivery, order };
  }

  async markArrived(deliveryId: string, driverId: string): Promise<{ ok: true; status: string }> {
    const result = await this.db.tx(async (tx) => {
      const { delivery, order } = await this.loadDriverDelivery(tx, deliveryId, driverId, true);
      if (delivery.status !== 'accepted') throw conflict('Delivery is not in an accepted state.', 'INVALID_DELIVERY_STATE');
      await tx.query("UPDATE deliveries SET status = 'arrived_at_restaurant', arrived_at_restaurant_at = now(), updated_at = now() WHERE id = $1", [delivery.id]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'driver_arrived','Your rider has arrived at the restaurant.','driver',$3)",
        [newId(), order.id, driverId],
      );
      return { orderId: order.id, customerId: order.customer_id };
    });
    this.realtime.emitOrderUpdate(result.orderId, 'order:update', { orderId: result.orderId, event: 'driver_arrived' }, { userIds: [result.customerId, driverId] });
    return { ok: true, status: 'arrived_at_restaurant' };
  }

  async markPickedUp(deliveryId: string, driverId: string): Promise<{ ok: true; status: string }> {
    const result = await this.db.tx(async (tx) => {
      const { delivery, order } = await this.loadDriverDelivery(tx, deliveryId, driverId, true);
      if (!['accepted', 'arrived_at_restaurant'].includes(delivery.status)) throw conflict('Delivery cannot be picked up from its current state.', 'INVALID_DELIVERY_STATE');
      if (order.status !== 'ready_for_pickup') throw conflict('The restaurant has not marked this order ready for pickup yet.', 'ORDER_NOT_READY');
      await tx.query("UPDATE deliveries SET status = 'out_for_delivery', picked_up_at = now(), updated_at = now() WHERE id = $1", [delivery.id]);
      await tx.query("UPDATE orders SET status = 'out_for_delivery', picked_up_at = now(), updated_at = now() WHERE id = $1", [order.id]);
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id) VALUES ($1,$2,'picked_up','Your order has been collected and is on the way.','driver',$3)",
        [newId(), order.id, driverId],
      );
      return { orderId: order.id, customerId: order.customer_id, restaurantId: order.restaurant_id, orderNumber: order.order_number };
    });
    await this.notifications.notify(result.customerId, {
      title: 'Your order is on the way',
      body: `Order ${result.orderNumber} has been collected. Track your rider live in the app.`,
      type: 'delivery',
      data: { orderId: result.orderId },
    });
    this.realtime.emitOrderUpdate(
      result.orderId,
      'order:update',
      { orderId: result.orderId, status: 'out_for_delivery', event: 'picked_up' },
      { userIds: [result.customerId, driverId], restaurantId: result.restaurantId },
    );
    return { ok: true, status: 'out_for_delivery' };
  }

  async completeDelivery(deliveryId: string, driverId: string, code: string): Promise<{ ok: true; status: string }> {
    const result = await this.db.tx(async (tx) => {
      const { delivery, order } = await this.loadDriverDelivery(tx, deliveryId, driverId, true);
      if (delivery.status !== 'out_for_delivery') throw conflict('Delivery is not out for delivery.', 'INVALID_DELIVERY_STATE');
      if (order.status !== 'out_for_delivery') throw conflict('Order is not out for delivery.', 'INVALID_ORDER_STATE');
      if (!code || String(code).trim() !== String(order.delivery_code)) throw badRequest('INVALID_DELIVERY_CODE', 'That delivery code does not match. Ask the customer for their 4-digit code.');

      await tx.query("UPDATE deliveries SET status = 'delivered', delivered_at = now(), updated_at = now() WHERE id = $1", [delivery.id]);
      await tx.query("UPDATE orders SET status = 'delivered', delivered_at = now(), updated_at = now() WHERE id = $1", [order.id]);
      await tx.query("UPDATE driver_profiles SET total_deliveries = total_deliveries + 1, last_delivery_at = now(), updated_at = now() WHERE user_id = $1", [driverId]);

      if (order.payment_method === 'cash' && order.payment_status !== 'paid') {
        await tx.query("UPDATE orders SET payment_status = 'paid', updated_at = now() WHERE id = $1", [order.id]);
        await tx.query(
          "UPDATE payments SET status = 'paid', paid_at = now(), provider_reference = COALESCE(provider_reference, $1), updated_at = now() WHERE order_id = $2 AND provider = 'cash' AND status = 'pending'",
          [`CASH-${order.order_number}`, order.id],
        );
        const cashPayment = await tx.query<any>("SELECT id FROM payments WHERE order_id = $1 AND provider = 'cash' ORDER BY created_at DESC LIMIT 1", [order.id]);
        if (cashPayment.rows[0]) {
          await tx.query("INSERT INTO payment_events (id, payment_id, event_type, payload) VALUES ($1,$2,'cash_collected',$3::jsonb)", [
            newId(),
            cashPayment.rows[0].id,
            JSON.stringify({ collectedBy: driverId, amountCents: toInt(order.total_cents) }),
          ]);
        }
      }
      await tx.query(
        "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'delivered','Order delivered. Enjoy your meal!','driver',$3,$4::jsonb)",
        [newId(), order.id, driverId, JSON.stringify({ deliveryId: delivery.id })],
      );
      const freshOrder = (await tx.query<any>('SELECT * FROM orders WHERE id = $1', [order.id])).rows[0];
      await this.ledger.recordOrderSale(tx, freshOrder);
      return { orderId: order.id, orderNumber: order.order_number, customerId: order.customer_id, restaurantId: order.restaurant_id, totalCents: toInt(order.total_cents), driverPayCents: toInt(order.driver_pay_cents) };
    });

    await this.notifications.notify(result.customerId, {
      title: 'Delivered — enjoy your meal!',
      body: `Order ${result.orderNumber} has been delivered. Rate your restaurant and rider to help the community.`,
      type: 'delivery',
      data: { orderId: result.orderId },
    });
    await this.notifications.notify(driverId, {
      title: 'Delivery completed',
      body: `Order ${result.orderNumber} delivered. $${(result.driverPayCents / 100).toFixed(2)} added to your pending earnings.`,
      type: 'earnings',
      data: { orderId: result.orderId },
      whatsapp: false,
    });
    this.realtime.emitOrderUpdate(
      result.orderId,
      'order:update',
      { orderId: result.orderId, status: 'delivered', paymentStatus: 'paid', event: 'delivered' },
      { userIds: [result.customerId, driverId], restaurantId: result.restaurantId },
    );
    return { ok: true, status: 'delivered' };
  }

  /** Admin assigns or reassigns a specific driver. Any previous active/offered delivery is cancelled. */
  async adminAssign(orderId: string, driverId: string, adminId: string): Promise<DispatchOffer> {
    const prepared = await this.db.tx(async (tx) => {
      const orderRes = await tx.query<any>(
        `SELECT o.*, r.name AS restaurant_name, r.address_line AS restaurant_address, r.suburb AS restaurant_suburb,
                r.lat AS restaurant_lat, r.lng AS restaurant_lng, u.full_name AS customer_name, u.phone AS customer_phone
         FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = o.customer_id
         WHERE o.id = $1 FOR UPDATE OF o`,
        [orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw notFound('Order not found.');
      if (!['preparing', 'ready_for_pickup'].includes(order.status)) throw conflict('Only preparing or ready orders can be assigned to a rider.', 'ORDER_NOT_ASSIGNABLE');
      const driver = await tx.query<any>(
        `SELECT u.id, u.full_name, dp.status, dp.last_lat, dp.last_lng, dp.vehicle_type
         FROM users u JOIN driver_profiles dp ON dp.user_id = u.id WHERE u.id = $1 AND u.status = 'active'`,
        [driverId],
      );
      if (!driver.rows[0] || driver.rows[0].status !== 'approved') throw badRequest('DRIVER_NOT_AVAILABLE', 'Select an approved, active rider.');

      const previous = await tx.query<any>(
        "SELECT * FROM deliveries WHERE order_id = $1 AND status IN ('offered','accepted','arrived_at_restaurant','out_for_delivery')",
        [orderId],
      );
      for (const old of previous.rows) {
        await tx.query("UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE id = $1", [old.id]);
        await tx.query(
          "INSERT INTO order_events (id, order_id, type, message, actor_type, actor_id, metadata) VALUES ($1,$2,'driver_reassigned','Operations reassigned this delivery to another rider.','admin',$3,$4::jsonb)",
          [newId(), orderId, adminId, JSON.stringify({ previousDriverId: old.driver_id, newDriverId: driverId })],
        );
        this.realtime.emitToUser(old.driver_id, 'order:update', { orderId, event: 'delivery_reassigned' });
      }
      await tx.query('UPDATE orders SET driver_id = NULL, updated_at = now() WHERE id = $1', [orderId]);

      const isParcel = order.vertical === 'parcel' && order.pickup_lat !== null && order.pickup_lng !== null;
      const restaurant = isParcel
        ? { lat: toNum(order.pickup_lat), lng: toNum(order.pickup_lng) }
        : { lat: toNum(order.restaurant_lat), lng: toNum(order.restaurant_lng) };
      const d = driver.rows[0];
      const distance = d.last_lat !== null && d.last_lng !== null ? roundKm(haversineKm({ lat: toNum(d.last_lat), lng: toNum(d.last_lng) }, restaurant)) : 0;
      const deliveryId = newId();
      const expiresAt = new Date(Date.now() + 120_000);
      await tx.query(
        `INSERT INTO deliveries (id, order_id, driver_id, status, offered_at, expires_at, distance_to_restaurant_km, distance_to_customer_km, driver_pay_cents)
         VALUES ($1,$2,$3,'offered',now(),$4,$5,$6,$7)`,
        [deliveryId, orderId, driverId, expiresAt.toISOString(), distance, toNum(order.delivery_distance_km), toInt(order.driver_pay_cents)],
      );
      const items = await tx.query<any>('SELECT name, quantity FROM order_items WHERE order_id = $1', [orderId]);
      return {
        driverId,
        offer: {
          deliveryId,
          orderId,
          orderNumber: order.order_number,
          restaurantName: isParcel ? 'Parcel collection' : order.restaurant_name,
          restaurantAddress: isParcel ? order.pickup_address_text : order.restaurant_address,
          pickupSuburb: isParcel ? order.pickup_address_text : order.restaurant_suburb,
          pickupLat: restaurant.lat,
          pickupLng: restaurant.lng,
          dropoffSuburb: order.delivery_address_text,
          dropoffAddress: order.delivery_address_text,
          dropoffLandmark: order.delivery_landmark,
          customerName: order.customer_name,
          customerPhone: order.customer_phone,
          itemsSummary: isParcel && order.parcel_description ? order.parcel_description : items.rows.map((i) => `${i.quantity}× ${i.name}`).join(', '),
          itemCount: items.rows.reduce((s, i) => s + toInt(i.quantity), 0),
          distanceToRestaurantKm: distance,
          deliveryDistanceKm: toNum(order.delivery_distance_km),
          driverPayCents: toInt(order.driver_pay_cents),
          expiresAt: expiresAt.toISOString(),
          status: 'offered',
          note: order.customer_note || null,
        } satisfies DispatchOffer,
      };
    });

    this.realtime.emitToUser(prepared.driverId, 'delivery:offer', prepared.offer);
    await this.notifications.notify(prepared.driverId, {
      title: 'Delivery assigned by operations',
      body: `${prepared.offer.restaurantName} → ${prepared.offer.dropoffSuburb}. Earn $${(prepared.offer.driverPayCents / 100).toFixed(2)}. Please accept.`,
      type: 'delivery_offer',
      data: { deliveryId: prepared.offer.deliveryId, orderId },
      whatsapp: false,
    });
    this.realtime.emitOrderUpdate(orderId, 'order:update', { orderId, event: 'driver_offered', driverId: prepared.driverId }, {});
    return prepared.offer;
  }

  async listOffersForDriver(driverId: string): Promise<any[]> {
    await this.expireStaleOffers();
    const res = await this.db.query<any>(
      `SELECT d.*, o.order_number, o.delivery_address_text, o.delivery_landmark, o.delivery_distance_km, o.customer_note,
              r.name AS restaurant_name, r.address_line AS restaurant_address, r.suburb AS restaurant_suburb, r.lat AS restaurant_lat, r.lng AS restaurant_lng
       FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN restaurants r ON r.id = o.restaurant_id
       WHERE d.driver_id = $1 AND d.status = 'offered' AND d.expires_at > now() ORDER BY d.offered_at DESC`,
      [driverId],
    );
    const out: DispatchOffer[] = [];
    for (const row of res.rows) {
      const items = await this.db.query<any>('SELECT name, quantity FROM order_items WHERE order_id = $1', [row.order_id]);
      out.push({
        deliveryId: row.id,
        orderId: row.order_id,
        orderNumber: row.order_number,
        restaurantName: row.restaurant_name,
        restaurantAddress: row.restaurant_address,
        pickupSuburb: row.restaurant_suburb,
        pickupLat: toNum(row.restaurant_lat),
        pickupLng: toNum(row.restaurant_lng),
        dropoffSuburb: row.delivery_address_text,
        dropoffAddress: row.delivery_address_text,
        dropoffLandmark: row.delivery_landmark,
        customerName: '',
        customerPhone: null,
        itemsSummary: items.rows.map((i) => `${i.quantity}× ${i.name}`).join(', '),
        itemCount: items.rows.reduce((s, i) => s + toInt(i.quantity), 0),
        distanceToRestaurantKm: toNum(row.distance_to_restaurant_km),
        deliveryDistanceKm: toNum(row.delivery_distance_km),
        driverPayCents: toInt(row.driver_pay_cents),
        expiresAt: row.expires_at,
        status: row.status,
        note: row.customer_note || null,
      });
    }
    return out;
  }

  async activeDeliveryForDriver(driverId: string): Promise<any | null> {
    const res = await this.db.query<any>(
      `SELECT d.*, o.order_number, o.status AS order_status, o.delivery_address_text, o.delivery_landmark, o.delivery_instructions,
              o.delivery_lat, o.delivery_lng, o.delivery_distance_km, o.customer_note, o.total_cents, o.payment_method, o.delivery_code,
              r.name AS restaurant_name, r.address_line AS restaurant_address, r.suburb AS restaurant_suburb, r.lat AS restaurant_lat, r.lng AS restaurant_lng,
              cu.full_name AS customer_name, cu.phone AS customer_phone
       FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN restaurants r ON r.id = o.restaurant_id JOIN users cu ON cu.id = o.customer_id
       WHERE d.driver_id = $1 AND d.status IN ('accepted','arrived_at_restaurant','out_for_delivery')
       ORDER BY d.created_at DESC LIMIT 1`,
      [driverId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const items = await this.db.query<any>('SELECT name, quantity FROM order_items WHERE order_id = $1', [row.order_id]);
    return {
      deliveryId: row.id,
      orderId: row.order_id,
      orderNumber: row.order_number,
      status: row.status,
      orderStatus: row.order_status,
      restaurant: { name: row.restaurant_name, address: row.restaurant_address, suburb: row.restaurant_suburb, lat: toNum(row.restaurant_lat), lng: toNum(row.restaurant_lng) },
      customer: { name: row.customer_name, phone: row.customer_phone },
      dropoff: { address: row.delivery_address_text, landmark: row.delivery_landmark, instructions: row.delivery_instructions, lat: toNum(row.delivery_lat), lng: toNum(row.delivery_lng), note: row.customer_note },
      items: items.rows.map((i) => ({ name: i.name, quantity: toInt(i.quantity) })),
      distanceToRestaurantKm: toNum(row.distance_to_restaurant_km),
      deliveryDistanceKm: toNum(row.delivery_distance_km),
      driverPayCents: toInt(row.driver_pay_cents),
      totalCents: toInt(row.total_cents),
      paymentMethod: row.payment_method,
      cashToCollect: row.payment_method === 'cash' ? toInt(row.total_cents) : 0,
      expiresAt: row.expires_at,
    };
  }

  async driverHistory(driverId: string, limit = 50): Promise<any[]> {
    const res = await this.db.query<any>(
      `SELECT d.id, d.order_id, d.status, d.driver_pay_cents, d.offered_at, d.accepted_at, d.picked_up_at, d.delivered_at, d.created_at,
              o.order_number, o.total_cents, o.payment_method, r.name AS restaurant_name
       FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN restaurants r ON r.id = o.restaurant_id
       WHERE d.driver_id = $1 AND d.status IN ('delivered','rejected','expired','cancelled')
       ORDER BY d.created_at DESC LIMIT $2`,
      [driverId, limit],
    );
    return res.rows.map((r) => ({
      deliveryId: r.id,
      orderId: r.order_id,
      orderNumber: r.order_number,
      status: r.status,
      restaurantName: r.restaurant_name,
      driverPayCents: toInt(r.driver_pay_cents),
      orderTotalCents: toInt(r.total_cents),
      paymentMethod: r.payment_method,
      deliveredAt: r.delivered_at,
      createdAt: r.created_at,
    }));
  }

  async driverEarnings(driverId: string): Promise<any> {
    const dayStart = harareStartOfDay().toISOString();
    const weekStart = harareStartOfWeek().toISOString();
    const res = await this.db.query<any>(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $2 THEN driver_pay_cents ELSE 0 END),0)::int AS today_cents,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $2 THEN 1 ELSE 0 END),0)::int AS today_count,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN driver_pay_cents ELSE 0 END),0)::int AS week_cents,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN 1 ELSE 0 END),0)::int AS week_count,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN driver_pay_cents ELSE 0 END),0)::int AS lifetime_cents,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END),0)::int AS lifetime_count
       FROM deliveries WHERE driver_id = $1`,
      [driverId, dayStart, weekStart],
    );
    const row = res.rows[0] || {};
    const pending = await this.ledger.pendingPayout('driver', driverId);
    return {
      todayCents: toInt(row.today_cents),
      todayDeliveries: toInt(row.today_count),
      weekCents: toInt(row.week_cents),
      weekDeliveries: toInt(row.week_count),
      lifetimeCents: toInt(row.lifetime_cents),
      lifetimeDeliveries: toInt(row.lifetime_count),
      pendingPayoutCents: pending.totalCents,
    };
  }
}
