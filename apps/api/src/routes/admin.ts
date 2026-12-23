import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseJson, toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit, parseWith, publicUser, requireRole, requireUser, type AuthUser } from '../lib/http.js';
import { csvEscape, decryptSensitive, newId } from '../lib/security.js';
import { harareStartOfDay, harareStartOfMonth, harareStartOfWeek } from '../lib/time.js';

async function requireAdmin(req: any, ctx: AppContext): Promise<AuthUser> {
  const user = await requireUser(req, ctx);
  requireRole(user, 'admin');
  return user;
}

function harareDayKey(input: Date | string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(input));
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}

function harareDayLabel(input: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', weekday: 'short', day: 'numeric' }).format(input);
}

const zoneSchema = z.object({
  name: z.string().trim().min(2).max(80),
  baseFeeCents: z.number().int().min(0).max(100000),
  perKmCents: z.number().int().min(0).max(100000),
  minFeeCents: z.number().int().min(0).max(100000),
  maxDistanceKm: z.number().min(0.5).max(100),
  surgeMultiplier: z.number().min(1).max(5).default(1),
  isActive: z.boolean().default(true),
});

const voucherSchema = z.object({
  code: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, dashes or underscores only.'),
  description: z.string().trim().min(3).max(160),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.number().int().min(1),
  minOrderCents: z.number().int().min(0).default(0),
  maxDiscountCents: z.number().int().min(1).nullable().optional(),
  restaurantId: z.string().nullable().optional(),
  firstOrderOnly: z.boolean().default(false),
  maxUses: z.number().int().min(1).nullable().optional(),
  perUserLimit: z.number().int().min(1).max(100).default(1),
  startsAt: z.string().optional().nullable(),
  expiresAt: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function adminRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  // ---------------- Overview / analytics ----------------
  app.get('/overview', async (req) => {
    await requireAdmin(req, ctx);
    const dayStart = harareStartOfDay().toISOString();
    const weekStart = harareStartOfWeek().toISOString();
    const monthStart = harareStartOfMonth().toISOString();

    const orders = await db.query<any>(
      `SELECT
         COUNT(*)::int AS total_orders,
         COALESCE(SUM(CASE WHEN created_at >= $1 THEN 1 ELSE 0 END),0)::int AS today_orders,
         COALESCE(SUM(CASE WHEN created_at >= $3 THEN 1 ELSE 0 END),0)::int AS month_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $1 THEN total_cents ELSE 0 END),0)::int AS today_gmv,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $2 THEN total_cents ELSE 0 END),0)::int AS week_gmv,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN total_cents ELSE 0 END),0)::int AS month_gmv,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN commission_cents ELSE 0 END),0)::int AS month_commission,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_cents ELSE 0 END),0)::int AS lifetime_gmv,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN commission_cents ELSE 0 END),0)::int AS lifetime_commission,
         COALESCE(SUM(CASE WHEN status IN ('cancelled','rejected') THEN 1 ELSE 0 END),0)::int AS cancelled_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END),0)::int AS delivered_orders,
         COALESCE(SUM(CASE WHEN status IN ('pending_restaurant','preparing','ready_for_pickup','out_for_delivery','pending_payment') THEN 1 ELSE 0 END),0)::int AS active_orders,
         AVG(CASE WHEN status = 'delivered' AND delivered_at IS NOT NULL THEN EXTRACT(EPOCH FROM (delivered_at - created_at)) / 60 END)::numeric AS avg_delivery_minutes,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN discount_cents ELSE 0 END),0)::int AS month_discounts
       FROM orders`,
      [dayStart, weekStart, monthStart],
    );
    const o = orders.rows[0] || {};
    const totalOrders = toInt(o.total_orders);
    const activeCustomers = await db.query<{ count: string }>("SELECT COUNT(DISTINCT customer_id)::int AS count FROM orders WHERE created_at >= now() - interval '30 days'");
    const restCounts = await db.query<any>("SELECT COUNT(*)::int AS total, COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END),0)::int AS approved, COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END),0)::int AS pending FROM restaurants");
    const driverCounts = await db.query<any>("SELECT COUNT(*)::int AS total, COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END),0)::int AS approved, COALESCE(SUM(CASE WHEN status = 'approved' AND is_online THEN 1 ELSE 0 END),0)::int AS online, COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END),0)::int AS pending FROM driver_profiles");
    const customerCount = await db.query<{ count: string }>("SELECT COUNT(*)::int AS count FROM users WHERE role = 'customer'");
    const revenue = await ctx.ledger.platformRevenue();
    const pendingPayout = await db.query<{ total: string }>("SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM ledger_entries WHERE payout_status = 'pending' AND account IN ('restaurant_payable','driver_payable')");
    const statusRows = await db.query<any>('SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status');

    const topRestaurants = await db.query<any>(
      `SELECT r.id, r.name, r.suburb, r.rating, COUNT(o.id)::int AS orders, COALESCE(SUM(o.total_cents),0)::int AS revenue_cents
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.status = 'delivered' AND o.delivered_at >= now() - interval '30 days'
       GROUP BY r.id, r.name, r.suburb, r.rating ORDER BY revenue_cents DESC LIMIT 5`,
    );
    const topMeals = await db.query<any>(
      `SELECT oi.name, SUM(oi.quantity)::int AS quantity, COALESCE(SUM(oi.line_total_cents),0)::int AS revenue_cents
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status = 'delivered' AND o.delivered_at >= now() - interval '30 days'
       GROUP BY oi.name ORDER BY quantity DESC, revenue_cents DESC LIMIT 6`,
    );

    // 14-day chart (Harare local dates) aggregated in JS to stay portable across Postgres/PGlite.
    const chartRows = await db.query<any>(
      "SELECT delivered_at, total_cents, commission_cents, discount_cents FROM orders WHERE status = 'delivered' AND delivered_at >= now() - interval '15 days'",
    );
    const series: Array<{ date: string; label: string; orders: number; gmvCents: number; commissionCents: number }> = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const day = new Date(now.getTime() - i * 86_400_000);
      const key = harareDayKey(day);
      const matching = chartRows.rows.filter((r) => r.delivered_at && harareDayKey(r.delivered_at) === key);
      series.push({
        date: key,
        label: harareDayLabel(day),
        orders: matching.length,
        gmvCents: matching.reduce((s, r) => s + toInt(r.total_cents), 0),
        commissionCents: matching.reduce((s, r) => s + toInt(r.commission_cents), 0),
      });
    }

    return {
      metrics: {
        totalOrders,
        todayOrders: toInt(o.today_orders),
        monthOrders: toInt(o.month_orders),
        deliveredOrders: toInt(o.delivered_orders),
        activeOrders: toInt(o.active_orders),
        cancelledOrders: toInt(o.cancelled_orders),
        cancellationRate: totalOrders ? Math.round((toInt(o.cancelled_orders) / totalOrders) * 1000) / 10 : 0,
        todayGmvCents: toInt(o.today_gmv),
        weekGmvCents: toInt(o.week_gmv),
        monthGmvCents: toInt(o.month_gmv),
        lifetimeGmvCents: toInt(o.lifetime_gmv),
        monthCommissionCents: toInt(o.month_commission),
        lifetimeCommissionCents: toInt(o.lifetime_commission),
        monthDiscountsCents: toInt(o.month_discounts),
        avgDeliveryMinutes: Math.round(toNum(o.avg_delivery_minutes, 0) * 10) / 10,
        activeCustomers: toInt(activeCustomers.rows[0]?.count),
        totalCustomers: toInt(customerCount.rows[0]?.count),
        restaurants: { total: toInt(restCounts.rows[0]?.total), approved: toInt(restCounts.rows[0]?.approved), pending: toInt(restCounts.rows[0]?.pending) },
        drivers: {
          total: toInt(driverCounts.rows[0]?.total),
          approved: toInt(driverCounts.rows[0]?.approved),
          online: toInt(driverCounts.rows[0]?.online),
          pending: toInt(driverCounts.rows[0]?.pending),
        },
        pendingPayoutsCents: toInt(pendingPayout.rows[0]?.total),
        platform: revenue,
      },
      topRestaurants: topRestaurants.rows.map((r) => ({ id: r.id, name: r.name, suburb: r.suburb, rating: toNum(r.rating), orders: toInt(r.orders), revenueCents: toInt(r.revenue_cents) })),
      topMeals: topMeals.rows.map((r) => ({ name: r.name, quantity: toInt(r.quantity), revenueCents: toInt(r.revenue_cents) })),
      chart: series,
      statusBreakdown: statusRows.rows.map((r) => ({ status: r.status, count: toInt(r.count) })),
    };
  });

  // ---------------- Orders ----------------
  app.get('/orders', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { status?: string; q?: string; limit?: string; offset?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 100));
    const offset = Math.max(0, Number(query.offset) || 0);
    const params: any[] = [limit, offset];
    let where = 'WHERE 1=1';
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where += ` AND o.status = $${params.length}`;
    }
    if (query.q) {
      params.push(`%${query.q.trim().toLowerCase()}%`);
      where += ` AND (lower(o.order_number) LIKE $${params.length} OR lower(cu.full_name) LIKE $${params.length} OR lower(r.name) LIKE $${params.length})`;
    }
    const rows = await db.query<any>(
      `SELECT o.*, cu.full_name AS customer_name, cu.phone AS customer_phone, r.name AS restaurant_name, r.suburb AS restaurant_suburb,
              du.full_name AS driver_name, d.id AS delivery_id, d.status AS delivery_status, d.expires_at AS offer_expires_at
       FROM orders o JOIN users cu ON cu.id = o.customer_id JOIN restaurants r ON r.id = o.restaurant_id
       LEFT JOIN users du ON du.id = o.driver_id LEFT JOIN deliveries d ON d.order_id = o.id
       ${where} ORDER BY o.created_at DESC LIMIT $1 OFFSET $2`,
      params,
    );
    return {
      orders: rows.rows.map((o) => ({
        id: o.id,
        orderNumber: o.order_number,
        vertical: o.vertical || 'food',
        pickupAddressText: o.pickup_address_text || null,
        status: o.status,
        paymentStatus: o.payment_status,
        paymentMethod: o.payment_method,
        totalCents: toInt(o.total_cents),
        subtotalCents: toInt(o.subtotal_cents),
        commissionCents: toInt(o.commission_cents),
        driverPayCents: toInt(o.driver_pay_cents),
        platformNetCents: toInt(o.platform_net_cents),
        customer: { id: o.customer_id, name: o.customer_name, phone: o.customer_phone },
        restaurant: { id: o.restaurant_id, name: o.restaurant_name, suburb: o.restaurant_suburb },
        driver: o.driver_id ? { id: o.driver_id, name: o.driver_name } : null,
        delivery: o.delivery_id ? { id: o.delivery_id, status: o.delivery_status, expiresAt: o.offer_expires_at } : null,
        createdAt: o.created_at,
        deliveredAt: o.delivered_at,
        cancellationReason: o.cancellation_reason,
      })),
    };
  });

  app.get('/orders/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    return { order: await ctx.orders.getOrderDetail(id, admin) };
  });

  app.post('/orders/:id/assign', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ driverId: string }>(z.object({ driverId: z.string().min(1) }), req.body);
    const offer = await ctx.dispatch.adminAssign(id, body.driverId, admin.id);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'order.assign_driver', entityType: 'order', entityId: id, metadata: { driverId: body.driverId, deliveryId: offer.deliveryId }, ip: req.ip });
    return { offer, order: await ctx.orders.getOrderDetail(id, admin) };
  });

  // ---------------- Restaurants ----------------
  app.get('/restaurants', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { status?: string };
    const params: any[] = [];
    let where = '';
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where = `WHERE r.status = $1`;
    }
    const rows = await db.query<any>(
      `SELECT r.*, c.name AS city_name, u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone, u.status AS owner_status,
              (SELECT COUNT(*)::int FROM menu_items mi WHERE mi.restaurant_id = r.id) AS menu_count,
              (SELECT COUNT(*)::int FROM orders o WHERE o.restaurant_id = r.id) AS order_count,
              (SELECT COALESCE(SUM(le.amount_cents),0)::int FROM ledger_entries le WHERE le.party_type = 'restaurant' AND le.party_id = r.id AND le.account = 'restaurant_payout' AND le.payout_status = 'pending') AS pending_payout_cents
       FROM restaurants r JOIN cities c ON c.id = r.city_id JOIN users u ON u.id = r.owner_id
       ${where} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC`,
      params,
    );
    return {
      restaurants: rows.rows.map((r) => ({
        id: r.id,
        vertical: r.vertical || 'food',
        name: r.name,
        slug: r.slug,
        description: r.description,
        cuisines: r.cuisine_types || [],
        logoUrl: r.logo_url,
        coverUrl: r.cover_url,
        phone: r.phone,
        email: r.email,
        addressLine: r.address_line,
        suburb: r.suburb,
        cityId: r.city_id,
        cityName: r.city_name,
        lat: toNum(r.lat),
        lng: toNum(r.lng),
        status: r.status,
        rejectionReason: r.rejection_reason || null,
        commissionRate: toNum(r.commission_rate),
        prepTimeMinutes: toInt(r.prep_time_minutes),
        minOrderCents: toInt(r.min_order_cents),
        deliveryRadiusKm: toNum(r.delivery_radius_km),
        rating: toNum(r.rating),
        ratingCount: toInt(r.rating_count),
        isFeatured: Boolean(r.is_featured),
        featuredUntil: r.featured_until || null,
        businessRegistration: r.business_registration || null,
        taxNumber: r.tax_number || null,
        payoutMethod: r.payout_method || null,
        payoutDetailsSaved: Boolean(r.payout_details_encrypted),
        owner: { id: r.owner_id, name: r.owner_name, email: r.owner_email, phone: r.owner_phone, status: r.owner_status },
        menuCount: toInt(r.menu_count),
        orderCount: toInt(r.order_count),
        pendingPayoutCents: toInt(r.pending_payout_cents),
        createdAt: r.created_at,
        approvedAt: r.approved_at,
      })),
    };
  });

  app.post('/restaurants/:id/approve', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ commissionRate?: number }>(z.object({ commissionRate: z.number().min(0).max(0.5).optional() }), req.body ?? {});
    const rest = await db.query<any>('SELECT * FROM restaurants WHERE id = $1', [id]);
    const r = rest.rows[0];
    if (!r) throw notFound('Restaurant not found.');
    if (r.status === 'approved') throw conflict('This restaurant is already approved.', 'ALREADY_APPROVED');
    if (r.status === 'suspended') throw conflict('Reactivate the restaurant instead of approving it again.', 'RESTAURANT_SUSPENDED');
    const rate = body.commissionRate ?? toNum(r.commission_rate, config.defaultCommissionRate);
    await db.tx(async (tx) => {
      await tx.query("UPDATE restaurants SET status = 'approved', rejection_reason = NULL, commission_rate = $1, approved_at = now(), approved_by = $2, updated_at = now() WHERE id = $3", [rate, admin.id, id]);
      await tx.query("UPDATE users SET role = 'restaurant_owner', updated_at = now() WHERE id = $1 AND role IN ('customer','restaurant_owner')", [r.owner_id]);
      const existing = await tx.query('SELECT id FROM restaurant_staff WHERE restaurant_id = $1 AND user_id = $2', [id, r.owner_id]);
      if (!existing.rows[0]) await tx.query("INSERT INTO restaurant_staff (id, restaurant_id, user_id, role) VALUES ($1,$2,$3,'owner')", [newId(), id, r.owner_id]);
    });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'restaurant.approve', entityType: 'restaurant', entityId: id, metadata: { commissionRate: rate }, ip: req.ip });
    await ctx.notifications.notify(r.owner_id, { title: 'Restaurant approved 🎉', body: `${r.name} is now live on Zimbabwe Super App. Open your partner dashboard to review your menu and start receiving orders.`, type: 'account', data: { restaurantId: id } });
    return { ok: true, status: 'approved', commissionRate: rate };
  });

  app.post('/restaurants/:id/reject', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ reason: string }>(z.object({ reason: z.string().trim().min(3).max(400) }), req.body);
    const rest = await db.query<any>('SELECT * FROM restaurants WHERE id = $1', [id]);
    const r = rest.rows[0];
    if (!r) throw notFound('Restaurant not found.');
    if (r.status !== 'pending') throw conflict('Only pending applications can be rejected.', 'INVALID_STATUS');
    await db.query("UPDATE restaurants SET status = 'rejected', rejection_reason = $1, updated_at = now() WHERE id = $2", [body.reason, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'restaurant.reject', entityType: 'restaurant', entityId: id, metadata: { reason: body.reason }, ip: req.ip });
    await ctx.notifications.notify(r.owner_id, { title: 'Restaurant application update', body: `Your application for ${r.name} needs changes: ${body.reason}`, type: 'account', data: { restaurantId: id } });
    return { ok: true, status: 'rejected' };
  });

  app.post('/restaurants/:id/suspend', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ suspend: boolean; reason?: string }>(z.object({ suspend: z.boolean(), reason: z.string().trim().max(300).optional() }), req.body);
    const rest = await db.query<any>('SELECT * FROM restaurants WHERE id = $1', [id]);
    const r = rest.rows[0];
    if (!r) throw notFound('Restaurant not found.');
    if (r.status === 'pending' || r.status === 'rejected') throw conflict('Only approved or suspended restaurants can be suspended or reactivated.', 'INVALID_STATUS');
    const next = body.suspend ? 'suspended' : 'approved';
    await db.query('UPDATE restaurants SET status = $1, rejection_reason = $2, updated_at = now() WHERE id = $3', [next, body.suspend ? body.reason || 'Suspended by Zimbabwe Super App operations' : null, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: body.suspend ? 'restaurant.suspend' : 'restaurant.reactivate', entityType: 'restaurant', entityId: id, metadata: { reason: body.reason || null }, ip: req.ip });
    await ctx.notifications.notify(r.owner_id, {
      title: body.suspend ? 'Restaurant temporarily suspended' : 'Restaurant reactivated',
      body: body.suspend ? `${r.name} has been suspended. ${body.reason || 'Contact Zimbabwe Super App operations for details.'}` : `${r.name} is live again on Zimbabwe Super App.`,
      type: 'account',
      data: { restaurantId: id },
    });
    return { ok: true, status: next };
  });

  app.patch('/restaurants/:id/commission', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ commissionRate: number }>(z.object({ commissionRate: z.number().min(0).max(0.5) }), req.body);
    const rest = await db.query<any>('SELECT id, owner_id, name, commission_rate FROM restaurants WHERE id = $1', [id]);
    if (!rest.rows[0]) throw notFound('Restaurant not found.');
    await db.query('UPDATE restaurants SET commission_rate = $1, updated_at = now() WHERE id = $2', [body.commissionRate, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'restaurant.commission_update', entityType: 'restaurant', entityId: id, metadata: { from: toNum(rest.rows[0].commission_rate), to: body.commissionRate }, ip: req.ip });
    await ctx.notifications.notify(rest.rows[0].owner_id, { title: 'Commission rate updated', body: `Your Zimbabwe Super App commission rate is now ${(body.commissionRate * 100).toFixed(1)}%. Existing orders keep their original rate.`, type: 'account', data: { restaurantId: id }, whatsapp: false });
    return { ok: true, commissionRate: body.commissionRate };
  });

  // ---------------- Drivers ----------------
  app.get('/drivers', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { status?: string };
    const params: any[] = [];
    let where = '';
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where = 'WHERE dp.status = $1';
    }
    const rows = await db.query<any>(
      `SELECT dp.*, u.full_name, u.email, u.phone, u.status AS user_status,
              (SELECT COALESCE(SUM(le.amount_cents),0)::int FROM ledger_entries le WHERE le.party_type = 'driver' AND le.party_id = dp.user_id AND le.account = 'driver_payable' AND le.payout_status = 'pending') AS pending_payout_cents
       FROM driver_profiles dp JOIN users u ON u.id = dp.user_id ${where}
       ORDER BY CASE dp.status WHEN 'pending' THEN 0 ELSE 1 END, dp.created_at DESC`,
      params,
    );
    return {
      drivers: rows.rows.map((d) => ({
        userId: d.user_id,
        fullName: d.full_name,
        email: d.email || null,
        phone: d.phone,
        userStatus: d.user_status,
        nationalId: decryptSensitive(d.national_id_encrypted, config),
        licenceNumber: decryptSensitive(d.licence_number_encrypted, config),
        licenceExpiry: d.licence_expiry || null,
        vehicleType: d.vehicle_type,
        vehicleRegistration: d.vehicle_registration || null,
        vehicleMakeModel: d.vehicle_make_model || null,
        profilePhotoUrl: d.profile_photo_url || null,
        idDocumentUrl: d.id_document_url || null,
        licenceDocumentUrl: d.licence_document_url || null,
        vehicleDocumentUrl: d.vehicle_document_url || null,
        emergencyContactName: d.emergency_contact_name,
        emergencyContactPhone: d.emergency_contact_phone,
        payoutMethod: d.payout_method,
        payoutDetails: (() => {
          const raw = decryptSensitive(d.payout_details_encrypted, config);
          if (!raw) return null;
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        })(),
        status: d.status,
        rejectionReason: d.rejection_reason || null,
        isOnline: Boolean(d.is_online),
        lastLat: d.last_lat === null ? null : toNum(d.last_lat),
        lastLng: d.last_lng === null ? null : toNum(d.last_lng),
        lastLocationAt: d.last_location_at || null,
        rating: toNum(d.rating),
        ratingCount: toInt(d.rating_count),
        totalDeliveries: toInt(d.total_deliveries),
        pendingPayoutCents: toInt(d.pending_payout_cents),
        approvedAt: d.approved_at || null,
        createdAt: d.created_at,
      })),
    };
  });

  app.post('/drivers/:id/approve', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const p = await db.query<any>('SELECT dp.*, u.full_name FROM driver_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1', [id]);
    const profile = p.rows[0];
    if (!profile) throw notFound('Driver application not found.');
    if (profile.status === 'approved') throw conflict('This rider is already approved.', 'ALREADY_APPROVED');
    if (profile.status === 'suspended') throw conflict('Reactivate the rider instead.', 'DRIVER_SUSPENDED');
    await db.tx(async (tx) => {
      await tx.query("UPDATE driver_profiles SET status = 'approved', rejection_reason = NULL, approved_at = now(), approved_by = $1, updated_at = now() WHERE user_id = $2", [admin.id, id]);
      await tx.query("UPDATE users SET role = 'driver', updated_at = now() WHERE id = $1 AND role IN ('customer','driver')", [id]);
    });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'driver.approve', entityType: 'driver', entityId: id, metadata: { fullName: profile.full_name }, ip: req.ip });
    await ctx.notifications.notify(id, { title: 'You are approved to ride with Zimbabwe Super App 🛵', body: 'Your rider account is active. Go online in the Rider app to start receiving delivery offers.', type: 'account', data: {} });
    return { ok: true, status: 'approved' };
  });

  app.post('/drivers/:id/reject', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ reason: string }>(z.object({ reason: z.string().trim().min(3).max(400) }), req.body);
    const p = await db.query<any>('SELECT dp.*, u.full_name FROM driver_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1', [id]);
    const profile = p.rows[0];
    if (!profile) throw notFound('Driver application not found.');
    if (profile.status !== 'pending') throw conflict('Only pending applications can be rejected.', 'INVALID_STATUS');
    await db.query("UPDATE driver_profiles SET status = 'rejected', rejection_reason = $1, updated_at = now() WHERE user_id = $2", [body.reason, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'driver.reject', entityType: 'driver', entityId: id, metadata: { reason: body.reason }, ip: req.ip });
    await ctx.notifications.notify(id, { title: 'Rider application update', body: `Your rider application needs changes: ${body.reason}`, type: 'account', data: {} });
    return { ok: true, status: 'rejected' };
  });

  app.post('/drivers/:id/suspend', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ suspend: boolean; reason?: string }>(z.object({ suspend: z.boolean(), reason: z.string().trim().max(300).optional() }), req.body);
    const p = await db.query<any>('SELECT dp.*, u.full_name FROM driver_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1', [id]);
    const profile = p.rows[0];
    if (!profile) throw notFound('Driver not found.');
    if (profile.status === 'pending' || profile.status === 'rejected') throw conflict('Only approved or suspended riders can be suspended or reactivated.', 'INVALID_STATUS');
    const next = body.suspend ? 'suspended' : 'approved';
    await db.query('UPDATE driver_profiles SET status = $1, is_online = CASE WHEN $1 = \'suspended\' THEN FALSE ELSE is_online END, rejection_reason = $2, updated_at = now() WHERE user_id = $3', [next, body.suspend ? body.reason || 'Suspended by Zimbabwe Super App operations' : null, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: body.suspend ? 'driver.suspend' : 'driver.reactivate', entityType: 'driver', entityId: id, metadata: { reason: body.reason || null }, ip: req.ip });
    await ctx.notifications.notify(id, {
      title: body.suspend ? 'Rider account suspended' : 'Rider account reactivated',
      body: body.suspend ? `Your rider account has been suspended. ${body.reason || 'Contact Zimbabwe Super App operations.'}` : 'Your rider account is active again. You can go online.',
      type: 'account',
      data: {},
      whatsapp: false,
    });
    return { ok: true, status: next };
  });

  // ---------------- Users ----------------
  app.get('/users', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { role?: string; q?: string; status?: string; limit?: string };
    const params: any[] = [];
    let where = 'WHERE 1=1';
    if (query.role && query.role !== 'all') {
      params.push(query.role);
      where += ` AND u.role = $${params.length}`;
    }
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where += ` AND u.status = $${params.length}`;
    }
    if (query.q) {
      params.push(`%${query.q.trim().toLowerCase()}%`);
      where += ` AND (lower(u.full_name) LIKE $${params.length} OR lower(COALESCE(u.email,'')) LIKE $${params.length} OR COALESCE(u.phone,'') LIKE $${params.length})`;
    }
    params.push(Math.min(200, Math.max(1, Number(query.limit) || 100)));
    const rows = await db.query<any>(
      `SELECT u.*,
              (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = u.id) AS order_count,
              (SELECT COALESCE(SUM(o.total_cents),0)::int FROM orders o WHERE o.customer_id = u.id AND o.status = 'delivered') AS spent_cents,
              (SELECT name FROM restaurants WHERE owner_id = u.id ORDER BY created_at ASC LIMIT 1) AS restaurant_name, dp.status AS driver_status
       FROM users u
       LEFT JOIN driver_profiles dp ON dp.user_id = u.id
       ${where} ORDER BY u.created_at DESC LIMIT $${params.length}`,
      params,
    );
    return {
      users: rows.rows.map((u) => ({
        ...publicUser(u),
        orderCount: toInt(u.order_count),
        spentCents: toInt(u.spent_cents),
        restaurantName: u.restaurant_name || null,
        driverStatus: u.driver_status || null,
      })),
    };
  });

  app.post('/users/:id/suspend', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ suspend: boolean; reason?: string }>(z.object({ suspend: z.boolean(), reason: z.string().trim().max(300).optional() }), req.body);
    const targetRes = await db.query<any>('SELECT * FROM users WHERE id = $1', [id]);
    const target = targetRes.rows[0];
    if (!target) throw notFound('User not found.');
    if (target.id === admin.id) throw forbidden('You cannot suspend your own administrator account.');
    if (target.role === 'admin' && body.suspend) {
      const admins = await db.query<{ count: string }>("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND status = 'active'");
      if (toInt(admins.rows[0]?.count) <= 1) throw conflict('You cannot suspend the last active administrator.', 'LAST_ADMIN');
    }
    const next = body.suspend ? 'suspended' : 'active';
    await db.tx(async (tx) => {
      await tx.query('UPDATE users SET status = $1, updated_at = now() WHERE id = $2', [next, id]);
      if (body.suspend) {
        await tx.query('UPDATE driver_profiles SET is_online = FALSE, updated_at = now() WHERE user_id = $1', [id]);
        await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      }
    });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: body.suspend ? 'user.suspend' : 'user.reactivate', entityType: 'user', entityId: id, metadata: { reason: body.reason || null, role: target.role }, ip: req.ip });
    await ctx.notifications.notify(id, {
      title: body.suspend ? 'Account suspended' : 'Account reactivated',
      body: body.suspend ? `Your Zimbabwe Super App account has been suspended. ${body.reason || 'Contact support for details.'}` : 'Your Zimbabwe Super App account is active again.',
      type: 'account',
      data: {},
      whatsapp: false,
    });
    return { ok: true, status: next };
  });

  // ---------------- Cities & delivery zones ----------------
  app.get('/cities', async (req) => {
    await requireAdmin(req, ctx);
    const cities = await db.query<any>('SELECT * FROM cities ORDER BY is_active DESC, name ASC');
    const zones = await db.query<any>('SELECT * FROM delivery_zones ORDER BY city_id, max_distance_km ASC');
    return {
      cities: cities.rows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        country: c.country,
        currency: c.currency,
        centerLat: toNum(c.center_lat),
        centerLng: toNum(c.center_lng),
        isActive: Boolean(c.is_active),
        zones: zones.rows
          .filter((z) => z.city_id === c.id)
          .map((z) => ({
            id: z.id,
            cityId: z.city_id,
            name: z.name,
            baseFeeCents: toInt(z.base_fee_cents),
            perKmCents: toInt(z.per_km_cents),
            minFeeCents: toInt(z.min_fee_cents),
            maxDistanceKm: toNum(z.max_distance_km),
            surgeMultiplier: toNum(z.surge_multiplier, 1),
            isActive: Boolean(z.is_active),
          })),
      })),
    };
  });

  app.post('/cities', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const body = parseWith<{ name: string; slug: string; currency?: string; centerLat: number; centerLng: number; isActive?: boolean }>(
      z.object({
        name: z.string().trim().min(2).max(80),
        slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes.'),
        currency: z.string().trim().length(3).default('USD'),
        centerLat: z.number().min(-90).max(90),
        centerLng: z.number().min(-180).max(180),
        isActive: z.boolean().default(false),
      }),
      req.body,
    );
    const existing = await db.query('SELECT id FROM cities WHERE slug = $1', [body.slug]);
    if (existing.rows[0]) throw conflict('A city with that slug already exists.', 'CITY_EXISTS');
    const id = newId();
    await db.query('INSERT INTO cities (id, name, slug, currency, center_lat, center_lng, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, body.name, body.slug, (body.currency || 'USD').toUpperCase(), body.centerLat, body.centerLng, body.isActive]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'city.create', entityType: 'city', entityId: id, metadata: { name: body.name }, ip: req.ip });
    return reply.code(201).send({ city: { id, ...body } });
  });

  app.patch('/cities/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ name?: string; isActive?: boolean }>(z.object({ name: z.string().trim().min(2).max(80).optional(), isActive: z.boolean().optional() }), req.body);
    const existing = await db.query<any>('SELECT * FROM cities WHERE id = $1', [id]);
    if (!existing.rows[0]) throw notFound('City not found.');
    if (body.isActive === false) {
      const active = await db.query<any>("SELECT id FROM restaurants WHERE city_id = $1 AND status = 'approved' LIMIT 1", [id]);
      if (active.rows[0]) throw conflict('Suspend or move the approved restaurants in this city before deactivating it.', 'CITY_HAS_RESTAURANTS');
    }
    await db.query('UPDATE cities SET name = COALESCE($1, name), is_active = COALESCE($2, is_active) WHERE id = $3', [body.name ?? null, body.isActive ?? null, id]);
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'city.update', entityType: 'city', entityId: id, metadata: body as any, ip: req.ip });
    return { ok: true };
  });

  app.post('/cities/:id/zones', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const city = await db.query('SELECT id FROM cities WHERE id = $1', [id]);
    if (!city.rows[0]) throw notFound('City not found.');
    const body = parseWith<z.infer<typeof zoneSchema>>(zoneSchema, req.body);
    const zoneId = newId();
    await db.query(
      `INSERT INTO delivery_zones (id, city_id, name, base_fee_cents, per_km_cents, min_fee_cents, max_distance_km, surge_multiplier, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [zoneId, id, body.name, body.baseFeeCents, body.perKmCents, body.minFeeCents, body.maxDistanceKm, body.surgeMultiplier, body.isActive],
    );
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'zone.create', entityType: 'delivery_zone', entityId: zoneId, metadata: { cityId: id, ...body }, ip: req.ip });
    return reply.code(201).send({ zone: { id: zoneId, cityId: id, ...body } });
  });

  app.patch('/zones/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query<any>('SELECT * FROM delivery_zones WHERE id = $1', [id]);
    const z = existing.rows[0];
    if (!z) throw notFound('Delivery zone not found.');
    const body = parseWith<Partial<z.infer<typeof zoneSchema>>>(zoneSchema.partial(), req.body);
    await db.query(
      `UPDATE delivery_zones SET name = COALESCE($1, name), base_fee_cents = COALESCE($2, base_fee_cents), per_km_cents = COALESCE($3, per_km_cents),
         min_fee_cents = COALESCE($4, min_fee_cents), max_distance_km = COALESCE($5, max_distance_km), surge_multiplier = COALESCE($6, surge_multiplier),
         is_active = COALESCE($7, is_active), updated_at = now() WHERE id = $8`,
      [body.name ?? null, body.baseFeeCents ?? null, body.perKmCents ?? null, body.minFeeCents ?? null, body.maxDistanceKm ?? null, body.surgeMultiplier ?? null, body.isActive ?? null, id],
    );
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'zone.update', entityType: 'delivery_zone', entityId: id, metadata: body as any, ip: req.ip });
    return { ok: true };
  });

  // ---------------- Vouchers ----------------
  app.get('/vouchers', async (req) => {
    await requireAdmin(req, ctx);
    const rows = await db.query<any>(
      `SELECT v.*, r.name AS restaurant_name,
              (SELECT COUNT(*)::int FROM voucher_redemptions vr WHERE vr.voucher_id = v.id) AS redemptions,
              (SELECT COALESCE(SUM(vr.discount_cents),0)::int FROM voucher_redemptions vr WHERE vr.voucher_id = v.id) AS discount_given_cents
       FROM vouchers v LEFT JOIN restaurants r ON r.id = v.restaurant_id ORDER BY v.created_at DESC`,
    );
    return {
      vouchers: rows.rows.map((v) => ({
        id: v.id,
        code: v.code,
        description: v.description,
        discountType: v.discount_type,
        discountValue: toInt(v.discount_value),
        minOrderCents: toInt(v.min_order_cents),
        maxDiscountCents: v.max_discount_cents === null ? null : toInt(v.max_discount_cents),
        restaurantId: v.restaurant_id,
        restaurantName: v.restaurant_name || null,
        firstOrderOnly: Boolean(v.first_order_only),
        maxUses: v.max_uses === null ? null : toInt(v.max_uses),
        perUserLimit: toInt(v.per_user_limit),
        usedCount: toInt(v.used_count),
        redemptions: toInt(v.redemptions),
        discountGivenCents: toInt(v.discount_given_cents),
        startsAt: v.starts_at,
        expiresAt: v.expires_at,
        isActive: Boolean(v.is_active),
        createdAt: v.created_at,
      })),
    };
  });

  app.post('/vouchers', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const body = parseWith<z.infer<typeof voucherSchema>>(voucherSchema, req.body);
    if (body.discountType === 'percent' && body.discountValue > 90) throw badRequest('INVALID_DISCOUNT', 'Percentage discounts cannot exceed 90%.');
    const code = body.code.toUpperCase();
    const existing = await db.query('SELECT id FROM vouchers WHERE upper(code) = $1', [code]);
    if (existing.rows[0]) throw conflict('A voucher with that code already exists.', 'VOUCHER_EXISTS');
    if (body.restaurantId) {
      const r = await db.query('SELECT id FROM restaurants WHERE id = $1', [body.restaurantId]);
      if (!r.rows[0]) throw badRequest('RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    const id = newId();
    await db.query(
      `INSERT INTO vouchers (id, code, description, discount_type, discount_value, min_order_cents, max_discount_cents, restaurant_id, first_order_only, max_uses, per_user_limit, starts_at, expires_at, is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12::timestamptz, now()),$13,$14,$15)`,
      [id, code, body.description, body.discountType, body.discountValue, body.minOrderCents, body.maxDiscountCents ?? null, body.restaurantId || null, body.firstOrderOnly, body.maxUses ?? null, body.perUserLimit, body.startsAt || null, body.expiresAt || null, body.isActive, admin.id],
    );
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'voucher.create', entityType: 'voucher', entityId: id, metadata: { code, discountType: body.discountType, discountValue: body.discountValue }, ip: req.ip });
    return reply.code(201).send({ voucher: { id, ...body, code } });
  });

  app.patch('/vouchers/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query<any>('SELECT * FROM vouchers WHERE id = $1', [id]);
    if (!existing.rows[0]) throw notFound('Voucher not found.');
    const body = parseWith<Partial<z.infer<typeof voucherSchema>>>(voucherSchema.partial(), req.body);
    if (body.code) {
      const dup = await db.query('SELECT id FROM vouchers WHERE upper(code) = upper($1) AND id <> $2', [body.code, id]);
      if (dup.rows[0]) throw conflict('A voucher with that code already exists.', 'VOUCHER_EXISTS');
    }
    const v = existing.rows[0];
    const type = body.discountType ?? v.discount_type;
    const value = body.discountValue ?? toInt(v.discount_value);
    if (type === 'percent' && value > 90) throw badRequest('INVALID_DISCOUNT', 'Percentage discounts cannot exceed 90%.');
    await db.query(
      `UPDATE vouchers SET code = COALESCE($1, code), description = COALESCE($2, description), discount_type = COALESCE($3, discount_type),
         discount_value = COALESCE($4, discount_value), min_order_cents = COALESCE($5, min_order_cents),
         max_discount_cents = CASE WHEN $6::boolean THEN $7 ELSE max_discount_cents END,
         restaurant_id = CASE WHEN $8::boolean THEN $9 ELSE restaurant_id END,
         first_order_only = COALESCE($10, first_order_only), max_uses = CASE WHEN $11::boolean THEN $12 ELSE max_uses END,
         per_user_limit = COALESCE($13, per_user_limit), starts_at = COALESCE($14::timestamptz, starts_at),
         expires_at = CASE WHEN $15::boolean THEN $16::timestamptz ELSE expires_at END, is_active = COALESCE($17, is_active)
       WHERE id = $18`,
      [
        body.code ? body.code.toUpperCase() : null, body.description ?? null, body.discountType ?? null, body.discountValue ?? null, body.minOrderCents ?? null,
        body.maxDiscountCents !== undefined, body.maxDiscountCents ?? null,
        body.restaurantId !== undefined, body.restaurantId || null,
        body.firstOrderOnly ?? null,
        body.maxUses !== undefined, body.maxUses ?? null,
        body.perUserLimit ?? null, body.startsAt || null,
        body.expiresAt !== undefined, body.expiresAt || null,
        body.isActive ?? null, id,
      ],
    );
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'voucher.update', entityType: 'voucher', entityId: id, metadata: { code: body.code || v.code, isActive: body.isActive }, ip: req.ip });
    return { ok: true };
  });

  // ---------------- Ad campaigns ----------------
  app.get('/campaigns', async (req) => {
    await requireAdmin(req, ctx);
    const rows = await db.query<any>(
      `SELECT c.*, r.name AS restaurant_name FROM ad_campaigns c JOIN restaurants r ON r.id = c.restaurant_id ORDER BY c.created_at DESC LIMIT 100`,
    );
    return {
      campaigns: rows.rows.map((c) => ({
        id: c.id,
        restaurantId: c.restaurant_id,
        restaurantName: c.restaurant_name,
        type: c.type,
        startsAt: c.starts_at,
        endsAt: c.ends_at,
        amountCents: toInt(c.amount_cents),
        status: c.status,
        notes: c.notes || null,
        createdAt: c.created_at,
      })),
    };
  });

  async function syncFeatured(tx: any, restaurantId: string): Promise<void> {
    const active = await tx.query(
      "SELECT MAX(ends_at) AS ends_at FROM ad_campaigns WHERE restaurant_id = $1 AND type = 'featured_placement' AND status = 'active' AND starts_at <= now() AND ends_at > now()",
      [restaurantId],
    );
    const until = active.rows[0]?.ends_at || null;
    await tx.query('UPDATE restaurants SET is_featured = $1, featured_until = $2, updated_at = now() WHERE id = $3', [Boolean(until), until, restaurantId]);
  }

  app.post('/campaigns', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const body = parseWith<{ restaurantId: string; type: 'featured_placement' | 'search_boost' | 'homepage_banner'; startsAt: string; endsAt: string; amountCents: number; notes?: string; status?: 'scheduled' | 'active' }>(
      z.object({
        restaurantId: z.string().min(1),
        type: z.enum(['featured_placement', 'search_boost', 'homepage_banner']),
        startsAt: z.string().min(10),
        endsAt: z.string().min(10),
        amountCents: z.number().int().min(0).max(10_000_000),
        notes: z.string().trim().max(400).optional(),
        status: z.enum(['scheduled', 'active']).optional(),
      }),
      req.body,
    );
    const start = new Date(body.startsAt);
    const end = new Date(body.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw badRequest('INVALID_DATES', 'The campaign end must be after its start.');
    const rest = await db.query('SELECT id, name, owner_id FROM restaurants WHERE id = $1', [body.restaurantId]);
    if (!rest.rows[0]) throw badRequest('RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    const now = new Date();
    const status = body.status || (start <= now && end > now ? 'active' : 'scheduled');
    const id = newId();
    await db.tx(async (tx) => {
      await tx.query(
        'INSERT INTO ad_campaigns (id, restaurant_id, type, starts_at, ends_at, amount_cents, status, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [id, body.restaurantId, body.type, start.toISOString(), end.toISOString(), body.amountCents, status, body.notes || null, admin.id],
      );
      await syncFeatured(tx, body.restaurantId);
    });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'campaign.create', entityType: 'ad_campaign', entityId: id, metadata: { restaurantId: body.restaurantId, type: body.type, amountCents: body.amountCents }, ip: req.ip });
    return reply.code(201).send({ campaign: { id, ...body, status } });
  });

  app.patch('/campaigns/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ status: 'scheduled' | 'active' | 'expired' | 'cancelled' }>(z.object({ status: z.enum(['scheduled', 'active', 'expired', 'cancelled']) }), req.body);
    const existing = await db.query<any>('SELECT * FROM ad_campaigns WHERE id = $1', [id]);
    if (!existing.rows[0]) throw notFound('Campaign not found.');
    await db.tx(async (tx) => {
      await tx.query('UPDATE ad_campaigns SET status = $1 WHERE id = $2', [body.status, id]);
      await syncFeatured(tx, existing.rows[0].restaurant_id);
    });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'campaign.status', entityType: 'ad_campaign', entityId: id, metadata: { status: body.status }, ip: req.ip });
    return { ok: true, status: body.status };
  });

  // ---------------- Complaints ----------------
  app.get('/complaints', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { status?: string };
    const params: any[] = [];
    let where = '';
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where = 'WHERE c.status = $1';
    }
    const rows = await db.query<any>(
      `SELECT c.*, o.order_number, o.status AS order_status, o.total_cents AS order_total_cents, o.payment_method,
              u.full_name AS customer_name, u.phone AS customer_phone, r.name AS restaurant_name
       FROM complaints c JOIN users u ON u.id = c.customer_id LEFT JOIN orders o ON o.id = c.order_id
       LEFT JOIN restaurants r ON r.id = c.restaurant_id ${where} ORDER BY CASE c.status WHEN 'open' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END, c.created_at DESC LIMIT 100`,
      params,
    );
    return {
      complaints: rows.rows.map((c) => ({
        id: c.id,
        orderId: c.order_id,
        orderNumber: c.order_number || null,
        orderStatus: c.order_status || null,
        orderTotalCents: c.order_total_cents === null ? null : toInt(c.order_total_cents),
        paymentMethod: c.payment_method || null,
        customer: { id: c.customer_id, name: c.customer_name, phone: c.customer_phone },
        restaurantName: c.restaurant_name || null,
        subject: c.subject,
        description: c.description,
        category: c.category,
        status: c.status,
        resolutionNote: c.resolution_note || null,
        refundId: c.refund_id || null,
        createdAt: c.created_at,
        resolvedAt: c.resolved_at,
      })),
    };
  });

  app.patch('/complaints/:id', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ status: 'open' | 'in_review' | 'resolved' | 'rejected'; resolutionNote?: string; refundAmountCents?: number }>(
      z.object({ status: z.enum(['open', 'in_review', 'resolved', 'rejected']), resolutionNote: z.string().trim().max(1000).optional(), refundAmountCents: z.number().int().min(1).optional() }),
      req.body,
    );
    const res = await db.query<any>('SELECT * FROM complaints WHERE id = $1', [id]);
    const complaint = res.rows[0];
    if (!complaint) throw notFound('Complaint not found.');
    let refund: any = null;
    if (body.refundAmountCents) {
      if (!complaint.order_id) throw badRequest('NO_ORDER', 'This complaint is not linked to an order, so a refund cannot be created here.');
      const pay = await db.query<any>("SELECT * FROM payments WHERE order_id = $1 AND status IN ('paid','partially_refunded') ORDER BY created_at DESC LIMIT 1", [complaint.order_id]);
      const payment = pay.rows[0];
      if (!payment) throw badRequest('NO_PAID_PAYMENT', 'This order has no paid online payment to refund. Handle cash refunds directly.');
      const refunded = await db.query<{ total: string }>("SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM refunds WHERE payment_id = $1 AND status IN ('pending','processed')", [payment.id]);
      const remaining = toInt(payment.amount_cents) - toInt(refunded.rows[0]?.total);
      if (body.refundAmountCents > remaining) throw badRequest('REFUND_EXCEEDS_BALANCE', `Only $${(remaining / 100).toFixed(2)} remains refundable on this payment.`);
      refund = await ctx.payments.createRefundRecord({ paymentId: payment.id, orderId: complaint.order_id, amountCents: body.refundAmountCents, reason: `Complaint: ${complaint.subject}`, requestedBy: admin.id });
    }
    await db.query(
      "UPDATE complaints SET status = $1, resolution_note = COALESCE($2, resolution_note), refund_id = COALESCE($3, refund_id), assigned_to = COALESCE(assigned_to, $4), resolved_at = CASE WHEN $1 IN ('resolved','rejected') THEN now() ELSE NULL END, updated_at = now() WHERE id = $5",
      [body.status, body.resolutionNote || null, refund?.id || null, admin.id, id],
    );
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'complaint.update', entityType: 'complaint', entityId: id, metadata: { status: body.status, refundId: refund?.id || null, refundAmountCents: body.refundAmountCents || null }, ip: req.ip });
    if (body.status === 'resolved' || body.status === 'rejected') {
      await ctx.notifications.notify(complaint.customer_id, {
        title: body.status === 'resolved' ? 'Support ticket resolved' : 'Support ticket update',
        body: `${complaint.subject}: ${body.resolutionNote || (body.status === 'resolved' ? 'This issue has been resolved.' : 'After review, no further action was taken.')}${refund ? ` A refund of $${(body.refundAmountCents! / 100).toFixed(2)} is pending processing.` : ''}`,
        type: 'support',
        data: { complaintId: id, orderId: complaint.order_id },
      });
    }
    return { ok: true, refundId: refund?.id || null };
  });

  // ---------------- Payments, refunds, payouts, ledger ----------------
  app.get('/payments', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { status?: string };
    const params: any[] = [];
    let where = '';
    if (query.status && query.status !== 'all') {
      params.push(query.status);
      where = 'WHERE p.status = $1';
    }
    const rows = await db.query<any>(
      `SELECT p.*, o.order_number, o.status AS order_status, r.name AS restaurant_name, u.full_name AS customer_name
       FROM payments p JOIN orders o ON o.id = p.order_id JOIN restaurants r ON r.id = o.restaurant_id JOIN users u ON u.id = p.user_id
       ${where} ORDER BY p.created_at DESC LIMIT 200`,
      params,
    );
    return {
      payments: rows.rows.map((p) => ({
        ...ctx.payments.publicPayment(p),
        orderNumber: p.order_number,
        orderStatus: p.order_status,
        restaurantName: p.restaurant_name,
        customerName: p.customer_name,
        createdAt: p.created_at,
      })),
    };
  });

  app.post('/payments/:id/refund', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ amountCents?: number; reason: string }>(z.object({ amountCents: z.number().int().min(1).optional(), reason: z.string().trim().min(3).max(400) }), req.body);
    const payRes = await db.query<any>('SELECT * FROM payments WHERE id = $1', [id]);
    const payment = payRes.rows[0];
    if (!payment) throw notFound('Payment not found.');
    if (!['paid', 'partially_refunded'].includes(payment.status)) throw conflict('Only paid payments can be refunded.', 'PAYMENT_NOT_REFUNDABLE');
    const refunded = await db.query<{ total: string }>("SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM refunds WHERE payment_id = $1 AND status IN ('pending','processed')", [id]);
    const remaining = toInt(payment.amount_cents) - toInt(refunded.rows[0]?.total);
    if (remaining <= 0) throw conflict('This payment has already been fully refunded.', 'ALREADY_REFUNDED');
    const amount = body.amountCents ?? remaining;
    if (amount > remaining) throw badRequest('REFUND_EXCEEDS_BALANCE', `Only $${(remaining / 100).toFixed(2)} remains refundable.`);
    const refund = await ctx.payments.createRefundRecord({ paymentId: id, orderId: payment.order_id, amountCents: amount, reason: body.reason, requestedBy: admin.id });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'refund.create', entityType: 'refund', entityId: refund.id, metadata: { paymentId: id, amountCents: amount, reason: body.reason }, ip: req.ip });
    return reply.code(201).send({ refund: { id: refund.id, amountCents: toInt(refund.amount_cents), status: refund.status, reason: refund.reason, createdAt: refund.created_at } });
  });

  app.get('/refunds', async (req) => {
    await requireAdmin(req, ctx);
    const rows = await db.query<any>(
      `SELECT rf.*, o.order_number, p.method, p.provider, p.amount_cents AS payment_amount_cents, u.full_name AS customer_name
       FROM refunds rf JOIN orders o ON o.id = rf.order_id JOIN payments p ON p.id = rf.payment_id JOIN users u ON u.id = o.customer_id
       ORDER BY CASE rf.status WHEN 'pending' THEN 0 ELSE 1 END, rf.created_at DESC LIMIT 100`,
    );
    return {
      refunds: rows.rows.map((r) => ({
        id: r.id,
        paymentId: r.payment_id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        customerName: r.customer_name,
        method: r.method,
        provider: r.provider,
        paymentAmountCents: toInt(r.payment_amount_cents),
        amountCents: toInt(r.amount_cents),
        reason: r.reason,
        status: r.status,
        providerRefundRef: r.provider_refund_ref || null,
        createdAt: r.created_at,
        processedAt: r.processed_at || null,
      })),
    };
  });

  app.post('/refunds/:id/process', async (req) => {
    const admin = await requireAdmin(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ providerRefundRef?: string; notes?: string }>(z.object({ providerRefundRef: z.string().trim().max(120).optional(), notes: z.string().trim().max(400).optional() }), req.body ?? {});
    const before = await db.query<any>('SELECT * FROM refunds WHERE id = $1', [id]);
    if (!before.rows[0]) throw notFound('Refund not found.');
    if (before.rows[0].status === 'processed') throw conflict('This refund has already been processed.', 'ALREADY_PROCESSED');
    const refund = await ctx.payments.markRefundProcessed(id, admin.id, body.providerRefundRef);
    await db.tx(async (tx) => {
      await ctx.ledger.recordRefund(tx, { orderId: refund.order_id, refundId: refund.id, amountCents: toInt(refund.amount_cents), description: `Refund for order (${refund.reason})` });
    });
    const order = await db.query<any>('SELECT customer_id, order_number FROM orders WHERE id = $1', [refund.order_id]);
    if (order.rows[0]) {
      await ctx.notifications.notify(order.rows[0].customer_id, {
        title: 'Refund processed',
        body: `Your refund of $${(toInt(refund.amount_cents) / 100).toFixed(2)} for order ${order.rows[0].order_number} has been processed${body.providerRefundRef ? ` (ref ${body.providerRefundRef})` : ''}.`,
        type: 'payment',
        data: { orderId: refund.order_id, refundId: refund.id },
      });
    }
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'refund.process', entityType: 'refund', entityId: id, metadata: { amountCents: toInt(refund.amount_cents), providerRefundRef: body.providerRefundRef || null, notes: body.notes || null }, ip: req.ip });
    return { refund: { id: refund.id, status: refund.status, processedAt: refund.processed_at, providerRefundRef: refund.provider_refund_ref } };
  });

  app.get('/payouts', async (req) => {
    await requireAdmin(req, ctx);
    const pending = await db.query<any>(
      `SELECT le.party_type, le.party_id,
              CASE WHEN le.party_type = 'restaurant' THEN r.name ELSE u.full_name END AS party_name,
              CASE WHEN le.party_type = 'restaurant' THEN r.phone ELSE u.phone END AS party_phone,
              CASE WHEN le.party_type = 'restaurant' THEN r.payout_method ELSE dp.payout_method END AS payout_method,
              COALESCE(SUM(le.amount_cents),0)::int AS amount_cents, COUNT(*)::int AS entries
       FROM ledger_entries le
       LEFT JOIN restaurants r ON le.party_type = 'restaurant' AND r.id = le.party_id
       LEFT JOIN users u ON le.party_type = 'driver' AND u.id = le.party_id
       LEFT JOIN driver_profiles dp ON le.party_type = 'driver' AND dp.user_id = le.party_id
       WHERE le.payout_status = 'pending' AND le.account IN ('restaurant_payable','driver_payable')
       GROUP BY le.party_type, le.party_id, r.name, u.full_name, r.phone, u.phone, r.payout_method, dp.payout_method
       ORDER BY amount_cents DESC`,
    );
    const payouts = await ctx.ledger.listPayouts(100);
    return {
      pending: pending.rows.map((p) => ({ partyType: p.party_type, partyId: p.party_id, partyName: p.party_name, partyPhone: p.party_phone, payoutMethod: p.payout_method, amountCents: toInt(p.amount_cents), entries: toInt(p.entries) })),
      payouts: payouts.map((p) => ({ id: p.id, partyType: p.party_type, partyId: p.party_id, partyName: p.party_name, amountCents: toInt(p.amount_cents), status: p.status, reference: p.reference, notes: p.notes, paidAt: p.paid_at, createdAt: p.created_at })),
    };
  });

  app.post('/payouts', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const body = parseWith<{ partyType: 'restaurant' | 'driver'; partyId: string; reference?: string; notes?: string }>(
      z.object({ partyType: z.enum(['restaurant', 'driver']), partyId: z.string().min(1), reference: z.string().trim().max(120).optional(), notes: z.string().trim().max(400).optional() }),
      req.body,
    );
    const payout = await ctx.ledger.markPayout(body.partyType, body.partyId, admin.id, { reference: body.reference, notes: body.notes });
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'payout.paid', entityType: 'payout', entityId: payout.id, metadata: { partyType: body.partyType, partyId: body.partyId, amountCents: toInt(payout.amount_cents), reference: body.reference || null }, ip: req.ip });
    // Notify the human behind the payout: the restaurant's owner account, or the rider themselves.
    const recipient =
      body.partyType === 'restaurant'
        ? (await ctx.db.query<{ owner_id: string }>('SELECT owner_id FROM restaurants WHERE id = $1', [body.partyId])).rows[0]?.owner_id
        : body.partyId;
    if (recipient) {
      await ctx.notifications.notify(recipient, {
        title: 'Payout sent',
        body: `A payout of $${(toInt(payout.amount_cents) / 100).toFixed(2)} has been marked as paid${body.reference ? ` (ref ${body.reference})` : ''}.`,
        type: 'payout',
        data: { payoutId: payout.id, amountCents: toInt(payout.amount_cents) },
      });
    }
    return reply.code(201).send({ payout: { id: payout.id, amountCents: toInt(payout.amount_cents), status: payout.status, reference: payout.reference, paidAt: payout.paid_at } });
  });

  app.get('/ledger', async (req) => {
    await requireAdmin(req, ctx);
    const query = req.query as { limit?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 60));
    const txs = await db.query<any>(
      `SELECT lt.*, o.order_number FROM ledger_transactions lt LEFT JOIN orders o ON o.id = lt.order_id ORDER BY lt.created_at DESC LIMIT $1`,
      [limit],
    );
    const ids = txs.rows.map((t) => t.id);
    const entries = ids.length ? await db.query<any>('SELECT * FROM ledger_entries WHERE transaction_id = ANY($1::text[]) ORDER BY created_at ASC', [ids]) : { rows: [] as any[] };
    return {
      revenue: await ctx.ledger.platformRevenue(),
      transactions: txs.rows.map((t) => ({
        id: t.id,
        orderId: t.order_id,
        orderNumber: t.order_number || null,
        type: t.type,
        description: t.description,
        createdAt: t.created_at,
        entries: entries.rows
          .filter((e) => e.transaction_id === t.id)
          .map((e) => ({
            id: e.id,
            account: e.account,
            partyType: e.party_type,
            partyId: e.party_id,
            direction: e.direction,
            amountCents: toInt(e.amount_cents),
            payoutStatus: e.payout_status,
          })),
      })),
    };
  });

  // ---------------- Financial report CSV ----------------
  app.get('/reports/financial.csv', async (req, reply) => {
    const admin = await requireAdmin(req, ctx);
    const query = req.query as { from?: string; to?: string };
    const from = query.from ? new Date(query.from) : new Date(Date.now() - 30 * 86_400_000);
    const to = query.to ? new Date(query.to) : new Date();
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw badRequest('INVALID_DATES', 'Use ISO dates for the report range.');
    const rows = await db.query<any>(
      `SELECT o.order_number, o.created_at, o.delivered_at, o.status, o.payment_method, o.payment_status,
              r.name AS restaurant_name, cu.full_name AS customer_name, du.full_name AS driver_name,
              o.subtotal_cents, o.delivery_fee_cents, o.discount_cents, o.total_cents, o.commission_rate, o.commission_cents,
              o.restaurant_payout_cents, o.driver_pay_cents, o.platform_net_cents, o.voucher_code
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN users cu ON cu.id = o.customer_id LEFT JOIN users du ON du.id = o.driver_id
       WHERE o.created_at >= $1 AND o.created_at <= $2 ORDER BY o.created_at ASC`,
      [from.toISOString(), to.toISOString()],
    );
    const header = ['order_number', 'created_at', 'delivered_at', 'status', 'payment_method', 'payment_status', 'restaurant', 'customer', 'driver', 'currency', 'subtotal', 'delivery_fee', 'discount', 'total', 'commission_rate', 'commission', 'restaurant_payout', 'driver_pay', 'platform_net', 'voucher_code'];
    const lines = [header.join(',')];
    for (const r of rows.rows) {
      lines.push(
        [
          r.order_number, r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at, r.delivered_at ? (r.delivered_at instanceof Date ? r.delivered_at.toISOString() : r.delivered_at) : '',
          r.status, r.payment_method, r.payment_status, r.restaurant_name, r.customer_name, r.driver_name || '', 'USD',
          (toInt(r.subtotal_cents) / 100).toFixed(2), (toInt(r.delivery_fee_cents) / 100).toFixed(2), (toInt(r.discount_cents) / 100).toFixed(2), (toInt(r.total_cents) / 100).toFixed(2),
          toNum(r.commission_rate).toFixed(4), (toInt(r.commission_cents) / 100).toFixed(2), (toInt(r.restaurant_payout_cents) / 100).toFixed(2), (toInt(r.driver_pay_cents) / 100).toFixed(2), (toInt(r.platform_net_cents) / 100).toFixed(2), r.voucher_code || '',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    await audit(ctx, { actorId: admin.id, actorRole: 'admin', action: 'report.financial_export', entityType: 'report', entityId: null, metadata: { from: from.toISOString(), to: to.toISOString(), rows: rows.rows.length }, ip: req.ip });
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="zaieats-financial-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv"`);
    return reply.send(lines.join('\n'));
  });

  app.get('/audit', async (req) => {
    await requireAdmin(req, ctx);
    const rows = await db.query<any>(
      `SELECT a.*, u.full_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 100`,
    );
    return {
      logs: rows.rows.map((a) => ({
        id: a.id,
        actorId: a.actor_id,
        actorName: a.actor_name || 'System',
        actorRole: a.actor_role,
        action: a.action,
        entityType: a.entity_type,
        entityId: a.entity_id,
        metadata: parseJson(a.metadata, {}),
        ip: a.ip,
        createdAt: a.created_at,
      })),
    };
  });

  app.get('/config-status', async (req) => {
    await requireAdmin(req, ctx);
    return {
      environment: config.nodeEnv,
      database: ctx.db.dialect,
      redis: Boolean(config.redisUrl),
      paynow: { configured: ctx.payments.paynow.isConfigured(), reason: ctx.payments.paynow.unavailableReason(), resultUrl: config.paynow.resultUrl, returnUrl: config.paynow.returnUrl },
      zipit: { configured: ctx.payments.zipit.isConfigured(), reason: ctx.payments.zipit.unavailableReason() },
      bankTransfer: { configured: ctx.payments.bankTransfer.isConfigured(), reason: ctx.payments.bankTransfer.unavailableReason() },
      whatsapp: { configured: ctx.notifications.whatsappEnabled },
      sms: { configured: ctx.notifications.twilioEnabled },
      google: { configured: Boolean(config.googleClientId) },
      otpDevMode: config.devEchoOtp,
      seedDemoData: config.seedDemo,
      pricing: {
        defaultCommissionRate: config.defaultCommissionRate,
        driverBasePayCents: config.driverBasePayCents,
        driverPerKmCents: config.driverPerKmCents,
        driverMaxActiveDeliveries: config.driverMaxActiveDeliveries,
        offerTtlSeconds: config.offerTtlSeconds,
      },
    };
  });
}
