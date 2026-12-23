import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { isValidLatLng, normalizeZimbabwePhone } from '../lib/geo.js';
import { parseWith, publicUser, requireUser } from '../lib/http.js';
import { newId } from '../lib/security.js';
import { issueOtp } from '../services/otp.js';

const addressSchema = z.object({
  label: z.string().trim().min(1).max(30).default('Home'),
  cityId: z.string().min(1),
  suburb: z.string().trim().min(2, 'Enter your suburb.').max(80),
  street: z.string().trim().min(2, 'Enter your street or building.').max(160),
  landmark: z.string().trim().max(160).optional().nullable(),
  instructions: z.string().trim().max(500).optional().nullable(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isDefault: z.boolean().optional(),
});

const complaintSchema = z.object({
  orderId: z.string().optional().nullable(),
  subject: z.string().trim().min(3, 'Add a short subject.').max(120),
  description: z.string().trim().min(10, 'Tell us what happened (at least 10 characters).').max(2000),
  category: z.enum(['order_issue', 'missing_item', 'late_delivery', 'payment', 'driver', 'restaurant', 'other']).default('order_issue'),
});

function mapAddress(a: any) {
  return {
    id: a.id,
    label: a.label,
    cityId: a.city_id,
    cityName: a.city_name || undefined,
    suburb: a.suburb,
    street: a.street,
    landmark: a.landmark || null,
    instructions: a.instructions || null,
    lat: toNum(a.lat),
    lng: toNum(a.lng),
    isDefault: Boolean(a.is_default),
  };
}

export async function customerRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  app.patch('/me', async (req) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<{ fullName?: string; avatarUrl?: string | null }>(
      z.object({ fullName: z.string().trim().min(2).max(80).optional(), avatarUrl: z.string().trim().max(500).optional().nullable() }),
      req.body,
    );
    if (body.fullName !== undefined) await db.query('UPDATE users SET full_name = $1, updated_at = now() WHERE id = $2', [body.fullName, user.id]);
    if (body.avatarUrl !== undefined) await db.query('UPDATE users SET avatar_url = $1, updated_at = now() WHERE id = $2', [body.avatarUrl || null, user.id]);
    const fresh = await db.query<any>('SELECT * FROM users WHERE id = $1', [user.id]);
    return { user: publicUser(fresh.rows[0]) };
  });

  app.post('/me/phone', { config: { rateLimit: { max: 8, timeWindow: '10 minutes' } } }, async (req) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<{ phone: string }>(z.object({ phone: z.string().trim().min(9).max(20) }), req.body);
    const phone = normalizeZimbabwePhone(body.phone);
    if (!phone) throw badRequest('INVALID_PHONE', 'Enter a valid Zimbabwean mobile number, e.g. 0771 234 567.');
    const existing = await db.query<any>('SELECT id FROM users WHERE phone = $1 AND id <> $2', [phone, user.id]);
    if (existing.rows[0]) throw conflict('That phone number is already linked to another account.', 'PHONE_IN_USE');
    await db.query('UPDATE users SET phone = $1, phone_verified = FALSE, updated_at = now() WHERE id = $2', [phone, user.id]);
    const otp = await issueOtp(ctx, phone, 'verify_phone');
    return { phone, channel: otp.channel, devCode: otp.devCode, expiresInSeconds: otp.expiresInSeconds };
  });

  // ---------- Addresses ----------
  app.get('/me/addresses', async (req) => {
    const user = await requireUser(req, ctx);
    const res = await db.query<any>(
      `SELECT a.*, c.name AS city_name FROM addresses a JOIN cities c ON c.id = a.city_id
       WHERE a.user_id = $1 ORDER BY a.is_default DESC, a.created_at DESC`,
      [user.id],
    );
    return { addresses: res.rows.map(mapAddress) };
  });

  app.post('/me/addresses', async (req, reply) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof addressSchema>>(addressSchema, req.body);
    if (!isValidLatLng(body.lat, body.lng)) throw badRequest('INVALID_COORDINATES', 'Drop a pin on the map to set your location.');
    const city = await db.query('SELECT id FROM cities WHERE id = $1 AND is_active = TRUE', [body.cityId]);
    if (!city.rows[0]) throw badRequest('CITY_NOT_ACTIVE', 'Choose a city where Zimbabwe Super App is active.');
    const count = await db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM addresses WHERE user_id = $1', [user.id]);
    if (toInt(count.rows[0]?.count) >= 12) throw badRequest('ADDRESS_LIMIT', 'You can save up to 12 addresses.');
    const makeDefault = Boolean(body.isDefault) || toInt(count.rows[0]?.count) === 0;
    const id = newId();
    await db.tx(async (tx) => {
      if (makeDefault) await tx.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1', [user.id]);
      await tx.query(
        `INSERT INTO addresses (id, user_id, label, city_id, suburb, street, landmark, instructions, lat, lng, is_default)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [id, user.id, body.label, body.cityId, body.suburb, body.street, body.landmark || null, body.instructions || null, body.lat, body.lng, makeDefault],
      );
    });
    const row = (await db.query<any>('SELECT a.*, c.name AS city_name FROM addresses a JOIN cities c ON c.id = a.city_id WHERE a.id = $1', [id])).rows[0];
    return reply.code(201).send({ address: mapAddress(row) });
  });

  app.patch('/me/addresses/:id', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query<any>('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [id, user.id]);
    const a = existing.rows[0];
    if (!a) throw notFound('Address not found.');
    const body = parseWith<Partial<z.infer<typeof addressSchema>>>(addressSchema.partial(), req.body);
    const merged = {
      label: body.label ?? a.label,
      city_id: body.cityId ?? a.city_id,
      suburb: body.suburb ?? a.suburb,
      street: body.street ?? a.street,
      landmark: body.landmark !== undefined ? body.landmark : a.landmark,
      instructions: body.instructions !== undefined ? body.instructions : a.instructions,
      lat: body.lat ?? toNum(a.lat),
      lng: body.lng ?? toNum(a.lng),
      is_default: body.isDefault ?? Boolean(a.is_default),
    };
    if (body.cityId) {
      const city = await db.query('SELECT id FROM cities WHERE id = $1 AND is_active = TRUE', [body.cityId]);
      if (!city.rows[0]) throw badRequest('CITY_NOT_ACTIVE', 'Choose a city where Zimbabwe Super App is active.');
    }
    await db.tx(async (tx) => {
      if (body.isDefault) await tx.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1 AND id <> $2', [user.id, id]);
      await tx.query(
        `UPDATE addresses SET label=$1, city_id=$2, suburb=$3, street=$4, landmark=$5, instructions=$6, lat=$7, lng=$8, is_default=$9, updated_at=now() WHERE id=$10 AND user_id=$11`,
        [merged.label, merged.city_id, merged.suburb, merged.street, merged.landmark || null, merged.instructions || null, merged.lat, merged.lng, merged.is_default, id, user.id],
      );
    });
    const row = (await db.query<any>('SELECT a.*, c.name AS city_name FROM addresses a JOIN cities c ON c.id = a.city_id WHERE a.id = $1', [id])).rows[0];
    return { address: mapAddress(row) };
  });

  app.delete('/me/addresses/:id', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query<any>('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [id, user.id]);
    if (!existing.rows[0]) throw notFound('Address not found.');
    await db.tx(async (tx) => {
      await tx.query('DELETE FROM addresses WHERE id = $1 AND user_id = $2', [id, user.id]);
      if (existing.rows[0].is_default) {
        const next = await tx.query<any>('SELECT id FROM addresses WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [user.id]);
        if (next.rows[0]) await tx.query('UPDATE addresses SET is_default = TRUE WHERE id = $1', [next.rows[0].id]);
      }
    });
    return { ok: true };
  });

  // ---------- Favourites ----------
  app.get('/me/favourites', async (req) => {
    const user = await requireUser(req, ctx);
    const res = await db.query<any>(
      `SELECT r.id, r.name, r.slug, r.description, r.cuisine_types, r.logo_url, r.cover_url, r.suburb, r.rating, r.rating_count,
              r.prep_time_minutes, r.min_order_cents, r.is_open_override, r.opening_hours, r.is_featured, f.created_at AS favourited_at
       FROM favourites f JOIN restaurants r ON r.id = f.restaurant_id
       WHERE f.user_id = $1 AND r.status = 'approved' ORDER BY f.created_at DESC`,
      [user.id],
    );
    return {
      restaurantIds: res.rows.map((r) => r.id),
      restaurants: res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        description: r.description,
        cuisines: r.cuisine_types || [],
        logoUrl: r.logo_url,
        coverUrl: r.cover_url,
        suburb: r.suburb,
        rating: toNum(r.rating),
        ratingCount: toInt(r.rating_count),
        prepTimeMinutes: toInt(r.prep_time_minutes),
        minOrderCents: toInt(r.min_order_cents),
        isFeatured: Boolean(r.is_featured),
      })),
    };
  });

  app.post('/me/favourites/:restaurantId', async (req) => {
    const user = await requireUser(req, ctx);
    const { restaurantId } = req.params as { restaurantId: string };
    const rest = await db.query("SELECT id FROM restaurants WHERE id = $1 AND status = 'approved'", [restaurantId]);
    if (!rest.rows[0]) throw notFound('Restaurant not found.');
    await db.query('INSERT INTO favourites (user_id, restaurant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, restaurantId]);
    return { ok: true, favourited: true };
  });

  app.delete('/me/favourites/:restaurantId', async (req) => {
    const user = await requireUser(req, ctx);
    const { restaurantId } = req.params as { restaurantId: string };
    await db.query('DELETE FROM favourites WHERE user_id = $1 AND restaurant_id = $2', [user.id, restaurantId]);
    return { ok: true, favourited: false };
  });

  // ---------- Notifications ----------
  app.get('/me/notifications', async (req) => {
    const user = await requireUser(req, ctx);
    const res = await db.query<any>('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
    const unread = await db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]);
    return {
      unreadCount: toInt(unread.rows[0]?.count),
      notifications: res.rows.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        type: n.type,
        data: n.data || {},
        channel: n.channel,
        deliveryStatus: n.delivery_status,
        readAt: n.read_at,
        createdAt: n.created_at,
      })),
    };
  });

  app.post('/me/notifications/:id/read', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    await db.query('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL', [id, user.id]);
    return { ok: true };
  });

  app.post('/me/notifications/read-all', async (req) => {
    const user = await requireUser(req, ctx);
    await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
    return { ok: true };
  });

  // ---------- Support complaints ----------
  app.post('/me/complaints', async (req, reply) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof complaintSchema>>(complaintSchema, req.body);
    let restaurantId: string | null = null;
    if (body.orderId) {
      const order = await db.query<any>('SELECT id, customer_id, restaurant_id FROM orders WHERE id = $1', [body.orderId]);
      if (!order.rows[0] || order.rows[0].customer_id !== user.id) throw notFound('Order not found.');
      restaurantId = order.rows[0].restaurant_id;
    }
    const id = newId();
    await db.query(
      'INSERT INTO complaints (id, order_id, customer_id, restaurant_id, subject, description, category) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id, body.orderId || null, user.id, restaurantId, body.subject, body.description, body.category],
    );
    return reply.code(201).send({ complaint: { id, status: 'open', subject: body.subject, createdAt: new Date().toISOString() } });
  });

  app.get('/me/complaints', async (req) => {
    const user = await requireUser(req, ctx);
    const res = await db.query<any>(
      `SELECT c.*, o.order_number FROM complaints c LEFT JOIN orders o ON o.id = c.order_id WHERE c.customer_id = $1 ORDER BY c.created_at DESC LIMIT 50`,
      [user.id],
    );
    return {
      complaints: res.rows.map((c) => ({
        id: c.id,
        orderId: c.order_id,
        orderNumber: c.order_number || null,
        subject: c.subject,
        description: c.description,
        category: c.category,
        status: c.status,
        resolutionNote: c.resolution_note || null,
        createdAt: c.created_at,
        resolvedAt: c.resolved_at,
      })),
    };
  });
}
