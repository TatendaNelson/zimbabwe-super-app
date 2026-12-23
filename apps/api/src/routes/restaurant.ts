import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseJson, toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { normalizeEmail, normalizeZimbabwePhone } from '../lib/geo.js';
import { audit, parseWith, requireRole, requireUser, type AuthUser } from '../lib/http.js';
import { encryptSensitive, hashPassword, newId } from '../lib/security.js';
import { DEFAULT_HOURS, harareStartOfDay, harareStartOfMonth, harareStartOfWeek, isOpenNow, type OpeningHours } from '../lib/time.js';

const payoutMethods = ['ecocash', 'innbucks', 'bank'] as const;

const openingHoursSchema = z.record(
  z.string(),
  z.object({ open: z.string().regex(/^\d{2}:\d{2}$/).optional(), close: z.string().regex(/^\d{2}:\d{2}$/).optional(), closed: z.boolean().optional() }),
);

const applySchema = z.object({
  name: z.string().trim().min(2, 'Enter the restaurant name.').max(100),
  description: z.string().trim().max(600).default(''),
  cuisines: z.array(z.string().trim().min(1).max(30)).min(1, 'Add at least one cuisine.').max(6),
  phone: z.string().trim().min(9).max(20),
  email: z.string().trim().email('Enter a valid restaurant email.'),
  addressLine: z.string().trim().min(3, 'Enter the street address.').max(160),
  suburb: z.string().trim().min(2, 'Enter the suburb.').max(80),
  cityId: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  logoUrl: z.string().trim().max(500).optional().nullable(),
  coverUrl: z.string().trim().max(500).optional().nullable(),
  businessRegistration: z.string().trim().max(80).optional().nullable(),
  taxNumber: z.string().trim().max(60).optional().nullable(),
  payoutMethod: z.enum(payoutMethods),
  payoutDetails: z.record(z.string(), z.string().max(120)).refine((v) => Object.keys(v).length > 0, 'Add payout details.'),
  openingHours: openingHoursSchema.optional(),
});

const optionGroupSchema = z.object({
  name: z.string().trim().min(1).max(60),
  required: z.boolean().default(false),
  minSelect: z.number().int().min(0).max(10).default(0),
  maxSelect: z.number().int().min(1).max(10).default(1),
  options: z
    .array(z.object({ name: z.string().trim().min(1).max(60), priceDeltaCents: z.number().int().min(-100000).max(100000).default(0) }))
    .min(1)
    .max(15),
});

const itemSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(600).default(''),
  priceCents: z.number().int().min(0).max(10_000_000),
  originalPriceCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  isAvailable: z.boolean().default(true),
  isMealDeal: z.boolean().default(false),
  isPopular: z.boolean().default(false),
  tags: z.array(z.string().trim().max(30)).max(8).default([]),
  prepTimeMinutes: z.number().int().min(1).max(180).default(15),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  optionGroups: z.array(optionGroupSchema).max(8).default([]),
});

function slugify(name: string): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'restaurant';
  return `${base}-${newId().slice(0, 4)}`;
}

function mapHours(raw: unknown): OpeningHours {
  const parsed = parseJson<OpeningHours>(raw, {});
  return parsed && typeof parsed === 'object' ? parsed : {};
}

async function findRestaurantForUser(ctx: AppContext, userId: string): Promise<any | null> {
  const res = await ctx.db.query<any>(
    `SELECT r.*, (SELECT role FROM restaurant_staff WHERE restaurant_id = r.id AND user_id = $1 LIMIT 1) AS staff_role
     FROM restaurants r
     WHERE r.owner_id = $1 OR EXISTS (SELECT 1 FROM restaurant_staff s WHERE s.restaurant_id = r.id AND s.user_id = $1)
     ORDER BY CASE WHEN r.owner_id = $1 THEN 0 ELSE 1 END, r.created_at ASC LIMIT 1`,
    [userId],
  );
  return res.rows[0] || null;
}

async function requireRestaurant(req: any, ctx: AppContext, opts: { allowPending?: boolean; ownerOnly?: boolean } = {}): Promise<{ user: AuthUser; restaurant: any }> {
  const user = await requireUser(req, ctx);
  requireRole(user, 'restaurant_owner', 'restaurant_staff');
  const restaurant = await findRestaurantForUser(ctx, user.id);
  if (!restaurant) throw forbidden('No restaurant is linked to this account.', 'NO_RESTAURANT');
  if (!opts.allowPending && restaurant.status !== 'approved') {
    throw forbidden(restaurant.status === 'pending' ? 'Your restaurant application is still awaiting approval.' : 'This restaurant account is not active.', 'RESTAURANT_NOT_APPROVED');
  }
  if (opts.ownerOnly && restaurant.owner_id !== user.id) throw forbidden('Only the restaurant owner can do that.');
  return { user, restaurant };
}

function mapRestaurant(r: any) {
  const hours = mapHours(r.opening_hours);
  return {
    id: r.id,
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
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    status: r.status,
    rejectionReason: r.rejection_reason || null,
    commissionRate: toNum(r.commission_rate),
    prepTimeMinutes: toInt(r.prep_time_minutes),
    minOrderCents: toInt(r.min_order_cents),
    deliveryRadiusKm: toNum(r.delivery_radius_km),
    openingHours: hours,
    isOpenOverride: r.is_open_override,
    isOpen: isOpenNow(hours, r.is_open_override),
    rating: toNum(r.rating),
    ratingCount: toInt(r.rating_count),
    isFeatured: Boolean(r.is_featured),
    businessRegistration: r.business_registration || null,
    taxNumber: r.tax_number || null,
    payoutMethod: r.payout_method || null,
    payoutDetailsSaved: Boolean(r.payout_details_encrypted),
    staffRole: r.staff_role || null,
    createdAt: r.created_at,
    approvedAt: r.approved_at,
  };
}

export async function restaurantRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  // ---------- Application / onboarding ----------
  app.post('/apply', async (req, reply) => {
    const user = await requireUser(req, ctx);
    if (!['customer', 'restaurant_owner'].includes(user.role)) throw forbidden('Only customer accounts can apply to become restaurant partners.');
    const body = parseWith<z.infer<typeof applySchema>>(applySchema, req.body);
    const phone = normalizeZimbabwePhone(body.phone);
    if (!phone) throw badRequest('INVALID_PHONE', 'Enter a valid Zimbabwean phone number for the restaurant.');
    const city = await db.query('SELECT id FROM cities WHERE id = $1 AND is_active = TRUE', [body.cityId]);
    if (!city.rows[0]) throw badRequest('CITY_NOT_ACTIVE', 'Zimbabwe Super App is not accepting restaurants in that city yet.');
    const existing = await findRestaurantForUser(ctx, user.id);
    if (existing && existing.status !== 'rejected') {
      throw conflict(existing.status === 'pending' ? 'Your application is already under review.' : 'You already manage a restaurant on Zimbabwe Super App.', 'APPLICATION_EXISTS');
    }
    const details = encryptSensitive(JSON.stringify(body.payoutDetails), config);
    let restaurantId: string;
    if (existing) {
      restaurantId = existing.id;
      await db.query(
        `UPDATE restaurants SET name=$1, description=$2, cuisine_types=$3, phone=$4, email=$5, address_line=$6, suburb=$7, city_id=$8, lat=$9, lng=$10,
           logo_url=$11, cover_url=$12, business_registration=$13, tax_number=$14, payout_method=$15, payout_details_encrypted=$16,
           opening_hours=$17::jsonb, status='pending', rejection_reason=NULL, updated_at=now() WHERE id=$18`,
        [body.name, body.description, body.cuisines, phone, normalizeEmail(body.email), body.addressLine, body.suburb, body.cityId, body.lat, body.lng,
          body.logoUrl || null, body.coverUrl || null, body.businessRegistration || null, body.taxNumber || null, body.payoutMethod, details,
          JSON.stringify(body.openingHours || DEFAULT_HOURS), existing.id],
      );
    } else {
      restaurantId = newId();
      await db.query(
        `INSERT INTO restaurants (id, owner_id, name, slug, description, cuisine_types, phone, email, address_line, suburb, city_id, lat, lng,
           logo_url, cover_url, business_registration, tax_number, payout_method, payout_details_encrypted, opening_hours, status, commission_rate)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,'pending',$21)`,
        [restaurantId, user.id, body.name, slugify(body.name), body.description, body.cuisines, phone, normalizeEmail(body.email), body.addressLine, body.suburb, body.cityId, body.lat, body.lng,
          body.logoUrl || null, body.coverUrl || null, body.businessRegistration || null, body.taxNumber || null, body.payoutMethod, details,
          JSON.stringify(body.openingHours || DEFAULT_HOURS), config.defaultCommissionRate],
      );
    }
    await audit(ctx, { actorId: user.id, actorRole: user.role, action: 'restaurant.apply', entityType: 'restaurant', entityId: restaurantId, metadata: { name: body.name }, ip: req.ip });
    const fresh = await findRestaurantForUser(ctx, user.id);
    return reply.code(201).send({ application: mapRestaurant({ ...fresh, _userId: user.id }) });
  });

  app.get('/application', async (req) => {
    const user = await requireUser(req, ctx);
    const restaurant = await findRestaurantForUser(ctx, user.id);
    return { application: restaurant ? mapRestaurant({ ...restaurant, _userId: user.id }) : null };
  });

  // ---------- Profile & settings ----------
  app.get('/me', async (req) => {
    const { user, restaurant } = await requireRestaurant(req, ctx);
    return { restaurant: mapRestaurant({ ...restaurant, _userId: user.id }) };
  });

  app.patch('/me', async (req) => {
    const { user, restaurant } = await requireRestaurant(req, ctx);
    const schema = z.object({
      description: z.string().trim().max(600).optional(),
      phone: z.string().trim().min(9).max(20).optional(),
      email: z.string().trim().email().optional(),
      logoUrl: z.string().trim().max(500).nullable().optional(),
      coverUrl: z.string().trim().max(500).nullable().optional(),
      prepTimeMinutes: z.number().int().min(5).max(180).optional(),
      minOrderCents: z.number().int().min(0).max(500000).optional(),
      deliveryRadiusKm: z.number().min(1).max(30).optional(),
      openingHours: openingHoursSchema.optional(),
      isOpenOverride: z.boolean().nullable().optional(),
      payoutMethod: z.enum(payoutMethods).optional(),
      payoutDetails: z.record(z.string(), z.string().max(120)).optional(),
    });
    const body = parseWith<z.infer<typeof schema>>(schema, req.body);
    let phone: string | null = null;
    if (body.phone) {
      phone = normalizeZimbabwePhone(body.phone);
      if (!phone) throw badRequest('INVALID_PHONE', 'Enter a valid Zimbabwean phone number.');
    }
    await db.query(
      `UPDATE restaurants SET
         description = COALESCE($1, description), phone = COALESCE($2, phone), email = COALESCE($3, email),
         logo_url = CASE WHEN $4::boolean THEN $5 ELSE logo_url END, cover_url = CASE WHEN $6::boolean THEN $7 ELSE cover_url END,
         prep_time_minutes = COALESCE($8, prep_time_minutes), min_order_cents = COALESCE($9, min_order_cents), delivery_radius_km = COALESCE($10, delivery_radius_km),
         opening_hours = COALESCE($11::jsonb, opening_hours),
         is_open_override = CASE WHEN $12::boolean THEN $13 ELSE is_open_override END,
         payout_method = COALESCE($14, payout_method),
         payout_details_encrypted = COALESCE($15, payout_details_encrypted),
         updated_at = now()
       WHERE id = $16`,
      [
        body.description ?? null, phone, body.email ? normalizeEmail(body.email) : null,
        body.logoUrl !== undefined, body.logoUrl ?? null, body.coverUrl !== undefined, body.coverUrl ?? null,
        body.prepTimeMinutes ?? null, body.minOrderCents ?? null, body.deliveryRadiusKm ?? null,
        body.openingHours ? JSON.stringify(body.openingHours) : null,
        body.isOpenOverride !== undefined, body.isOpenOverride ?? null,
        body.payoutMethod ?? null, body.payoutDetails ? encryptSensitive(JSON.stringify(body.payoutDetails), config) : null,
        restaurant.id,
      ],
    );
    const fresh = await findRestaurantForUser(ctx, user.id);
    return { restaurant: mapRestaurant({ ...fresh, _userId: user.id }) };
  });

  // ---------- Orders ----------
  app.get('/orders', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const query = req.query as { status?: string; limit?: string };
    const filter = query.status || 'active';
    const filters: Record<string, string[]> = {
      new: ['pending_restaurant'],
      preparing: ['preparing'],
      ready: ['ready_for_pickup'],
      out_for_delivery: ['out_for_delivery'],
      active: ['pending_restaurant', 'preparing', 'ready_for_pickup', 'out_for_delivery'],
      completed: ['delivered'],
      cancelled: ['cancelled', 'rejected', 'refunded'],
      all: [],
    };
    const statuses = filters[filter] ?? filters.active;
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const params: any[] = [restaurant.id, limit];
    let statusSql = '';
    if (statuses.length > 0) {
      params.push(statuses);
      statusSql = ` AND o.status = ANY($3::text[])`;
    }
    const rows = await db.query<any>(
      `SELECT o.*, cu.full_name AS customer_name, cu.phone AS customer_phone, du.full_name AS driver_name, du.phone AS driver_phone,
              d.id AS delivery_id, d.status AS delivery_status, d.expires_at AS offer_expires_at
       FROM orders o JOIN users cu ON cu.id = o.customer_id LEFT JOIN users du ON du.id = o.driver_id
       LEFT JOIN deliveries d ON d.order_id = o.id
       WHERE o.restaurant_id = $1${statusSql}
       ORDER BY CASE o.status WHEN 'pending_restaurant' THEN 0 WHEN 'preparing' THEN 1 WHEN 'ready_for_pickup' THEN 2 WHEN 'out_for_delivery' THEN 3 ELSE 4 END, o.created_at DESC
       LIMIT $2`,
      params,
    );
    const ids = rows.rows.map((r) => r.id);
    const items = ids.length
      ? await db.query<any>('SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY name', [ids])
      : { rows: [] as any[] };
    return {
      orders: rows.rows.map((o) => ({
        id: o.id,
        orderNumber: o.order_number,
        status: o.status,
        paymentStatus: o.payment_status,
        paymentMethod: o.payment_method,
        totalCents: toInt(o.total_cents),
        subtotalCents: toInt(o.subtotal_cents),
        commissionCents: toInt(o.commission_cents),
        restaurantPayoutCents: toInt(o.restaurant_payout_cents),
        estimatedPrepMinutes: toInt(o.estimated_prep_minutes),
        customerNote: o.customer_note,
        deliveryAddress: o.delivery_address_text,
        deliveryLandmark: o.delivery_landmark,
        deliveryInstructions: o.delivery_instructions,
        createdAt: o.created_at,
        acceptedAt: o.accepted_at,
        readyAt: o.ready_at,
        pickedUpAt: o.picked_up_at,
        deliveredAt: o.delivered_at,
        cancellationReason: o.cancellation_reason,
        customer: { name: o.customer_name, phone: o.customer_phone },
        driver: o.driver_id ? { id: o.driver_id, name: o.driver_name, phone: o.driver_phone } : null,
        delivery: o.delivery_id ? { id: o.delivery_id, status: o.delivery_status, expiresAt: o.offer_expires_at } : null,
        items: items.rows
          .filter((i) => i.order_id === o.id)
          .map((i) => ({
            id: i.id,
            name: i.name,
            quantity: toInt(i.quantity),
            unitPriceCents: toInt(i.unit_price_cents),
            optionTotalCents: toInt(i.option_total_cents),
            lineTotalCents: toInt(i.line_total_cents),
            options: parseJson<any[]>(i.options, []),
            specialInstructions: i.special_instructions,
          })),
      })),
    };
  });

  app.get('/orders/:id', async (req) => {
    const { user } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    return { order: await ctx.orders.getOrderDetail(id, user) };
  });

  app.post('/orders/:id/accept', async (req) => {
    const { user, restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ prepMinutes?: number }>(z.object({ prepMinutes: z.number().int().min(5).max(180).optional() }), req.body ?? {});
    const prep = body.prepMinutes ?? toInt(restaurant.prep_time_minutes, 25);
    return { order: await ctx.orders.acceptOrder(id, restaurant.id, user, prep) };
  });

  app.post('/orders/:id/reject', async (req) => {
    const { user, restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ reason: string }>(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
    return { order: await ctx.orders.rejectOrder(id, restaurant.id, user, body.reason) };
  });

  app.post('/orders/:id/ready', async (req) => {
    const { user, restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    return { order: await ctx.orders.markReady(id, restaurant.id, user) };
  });

  // ---------- Menu management ----------
  app.get('/menu', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const cats = await db.query<any>('SELECT * FROM menu_categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC', [restaurant.id]);
    const items = await db.query<any>('SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC', [restaurant.id]);
    const groups = await db.query<any>('SELECT g.* FROM menu_item_option_groups g JOIN menu_items mi ON mi.id = g.menu_item_id WHERE mi.restaurant_id = $1 ORDER BY g.sort_order ASC', [restaurant.id]);
    const options = await db.query<any>('SELECT o.* FROM menu_item_options o JOIN menu_item_option_groups g ON g.id = o.group_id JOIN menu_items mi ON mi.id = g.menu_item_id WHERE mi.restaurant_id = $1 ORDER BY o.sort_order ASC', [restaurant.id]);
    return {
      categories: cats.rows.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: toInt(c.sort_order),
        isActive: Boolean(c.is_active),
        items: items.rows
          .filter((i) => i.category_id === c.id)
          .map((i) => ({
            id: i.id,
            categoryId: i.category_id,
            name: i.name,
            description: i.description,
            priceCents: toInt(i.price_cents),
            originalPriceCents: i.original_price_cents === null ? null : toInt(i.original_price_cents),
            imageUrl: i.image_url,
            isAvailable: Boolean(i.is_available),
            isMealDeal: Boolean(i.is_meal_deal),
            isPopular: Boolean(i.is_popular),
            tags: i.tags || [],
            prepTimeMinutes: toInt(i.prep_time_minutes),
            sortOrder: toInt(i.sort_order),
            optionGroups: groups.rows
              .filter((g) => g.menu_item_id === i.id)
              .map((g) => ({
                id: g.id,
                name: g.name,
                required: Boolean(g.required),
                minSelect: toInt(g.min_select),
                maxSelect: toInt(g.max_select),
                options: options.rows
                  .filter((o) => o.group_id === g.id)
                  .map((o) => ({ id: o.id, name: o.name, priceDeltaCents: toInt(o.price_delta_cents), isAvailable: Boolean(o.is_available) })),
              })),
          })),
      })),
    };
  });

  app.post('/categories', async (req, reply) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const body = parseWith<{ name: string; sortOrder?: number }>(z.object({ name: z.string().trim().min(1).max(60), sortOrder: z.number().int().min(0).max(9999).optional() }), req.body);
    const id = newId();
    await db.query('INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ($1,$2,$3,$4)', [id, restaurant.id, body.name, body.sortOrder ?? 0]);
    return reply.code(201).send({ category: { id, name: body.name, sortOrder: body.sortOrder ?? 0, isActive: true, items: [] } });
  });

  app.patch('/categories/:id', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query('SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2', [id, restaurant.id]);
    if (!existing.rows[0]) throw notFound('Menu category not found.');
    const body = parseWith<{ name?: string; sortOrder?: number; isActive?: boolean }>(
      z.object({ name: z.string().trim().min(1).max(60).optional(), sortOrder: z.number().int().min(0).max(9999).optional(), isActive: z.boolean().optional() }),
      req.body,
    );
    await db.query(
      'UPDATE menu_categories SET name = COALESCE($1, name), sort_order = COALESCE($2, sort_order), is_active = COALESCE($3, is_active) WHERE id = $4',
      [body.name ?? null, body.sortOrder ?? null, body.isActive ?? null, id],
    );
    return { ok: true };
  });

  app.delete('/categories/:id', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query('SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2', [id, restaurant.id]);
    if (!existing.rows[0]) throw notFound('Menu category not found.');
    const count = await db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM menu_items WHERE category_id = $1', [id]);
    if (toInt(count.rows[0]?.count) > 0) throw conflict('Move or delete the items in this category first.', 'CATEGORY_NOT_EMPTY');
    await db.query('DELETE FROM menu_categories WHERE id = $1', [id]);
    return { ok: true };
  });

  async function insertOptionGroups(tx: any, itemId: string, groups: z.infer<typeof optionGroupSchema>[]): Promise<void> {
    let gOrder = 0;
    for (const group of groups) {
      const groupId = newId();
      await tx.query(
        'INSERT INTO menu_item_option_groups (id, menu_item_id, name, required, min_select, max_select, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [groupId, itemId, group.name, group.required, group.minSelect, group.maxSelect, gOrder++],
      );
      let oOrder = 0;
      for (const opt of group.options) {
        await tx.query('INSERT INTO menu_item_options (id, group_id, name, price_delta_cents, sort_order) VALUES ($1,$2,$3,$4,$5)', [newId(), groupId, opt.name, opt.priceDeltaCents, oOrder++]);
      }
    }
  }

  app.post('/items', async (req, reply) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const body = parseWith<z.infer<typeof itemSchema>>(itemSchema, req.body);
    const cat = await db.query('SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2', [body.categoryId, restaurant.id]);
    if (!cat.rows[0]) throw badRequest('CATEGORY_NOT_FOUND', 'Choose a category from this restaurant’s menu.');
    if (body.originalPriceCents !== null && body.originalPriceCents !== undefined && body.originalPriceCents < body.priceCents) {
      throw badRequest('INVALID_ORIGINAL_PRICE', 'The original price must be higher than the deal price.');
    }
    const id = newId();
    await db.tx(async (tx) => {
      await tx.query(
        `INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price_cents, original_price_cents, image_url, is_available, is_meal_deal, is_popular, tags, prep_time_minutes, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [id, restaurant.id, body.categoryId, body.name, body.description, body.priceCents, body.originalPriceCents ?? null, body.imageUrl || null, body.isAvailable, body.isMealDeal, body.isPopular, body.tags, body.prepTimeMinutes, body.sortOrder],
      );
      await insertOptionGroups(tx, id, body.optionGroups);
    });
    return reply.code(201).send({ item: { id, ...body } });
  });

  app.patch('/items/:id', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query<any>('SELECT * FROM menu_items WHERE id = $1 AND restaurant_id = $2', [id, restaurant.id]);
    const item = existing.rows[0];
    if (!item) throw notFound('Menu item not found.');
    const body = parseWith<Partial<z.infer<typeof itemSchema>>>(itemSchema.partial(), req.body);
    if (body.categoryId) {
      const cat = await db.query('SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2', [body.categoryId, restaurant.id]);
      if (!cat.rows[0]) throw badRequest('CATEGORY_NOT_FOUND', 'Choose a category from this restaurant’s menu.');
    }
    const price = body.priceCents ?? toInt(item.price_cents);
    const original = body.originalPriceCents !== undefined ? body.originalPriceCents : item.original_price_cents === null ? null : toInt(item.original_price_cents);
    if (original !== null && original < price) throw badRequest('INVALID_ORIGINAL_PRICE', 'The original price must be higher than the deal price.');
    await db.tx(async (tx) => {
      await tx.query(
        `UPDATE menu_items SET
           category_id = COALESCE($1, category_id), name = COALESCE($2, name), description = COALESCE($3, description),
           price_cents = COALESCE($4, price_cents), original_price_cents = $5, image_url = CASE WHEN $6::boolean THEN $7 ELSE image_url END,
           is_available = COALESCE($8, is_available), is_meal_deal = COALESCE($9, is_meal_deal), is_popular = COALESCE($10, is_popular),
           tags = COALESCE($11, tags), prep_time_minutes = COALESCE($12, prep_time_minutes), sort_order = COALESCE($13, sort_order), updated_at = now()
         WHERE id = $14 AND restaurant_id = $15`,
        [body.categoryId ?? null, body.name ?? null, body.description ?? null, body.priceCents ?? null, original, body.imageUrl !== undefined, body.imageUrl || null,
          body.isAvailable ?? null, body.isMealDeal ?? null, body.isPopular ?? null, body.tags ?? null, body.prepTimeMinutes ?? null, body.sortOrder ?? null, id, restaurant.id],
      );
      if (body.optionGroups !== undefined) {
        await tx.query('DELETE FROM menu_item_option_groups WHERE menu_item_id = $1', [id]);
        await insertOptionGroups(tx, id, body.optionGroups);
      }
    });
    return { ok: true };
  });

  app.delete('/items/:id', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const { id } = req.params as { id: string };
    const existing = await db.query('SELECT id FROM menu_items WHERE id = $1 AND restaurant_id = $2', [id, restaurant.id]);
    if (!existing.rows[0]) throw notFound('Menu item not found.');
    await db.query('DELETE FROM menu_items WHERE id = $1', [id]);
    return { ok: true };
  });

  // ---------- Analytics, reviews, payouts ----------
  app.get('/analytics', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const dayStart = harareStartOfDay().toISOString();
    const weekStart = harareStartOfWeek().toISOString();
    const monthStart = harareStartOfMonth().toISOString();
    const stats = await db.query<any>(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $2 THEN total_cents ELSE 0 END),0)::int AS today_sales,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $2 THEN 1 ELSE 0 END),0)::int AS today_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN total_cents ELSE 0 END),0)::int AS week_sales,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $3 THEN 1 ELSE 0 END),0)::int AS week_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $4 THEN total_cents ELSE 0 END),0)::int AS month_sales,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $4 THEN 1 ELSE 0 END),0)::int AS month_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' AND delivered_at >= $4 THEN commission_cents ELSE 0 END),0)::int AS month_commission,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END),0)::int AS lifetime_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_cents ELSE 0 END),0)::int AS lifetime_sales,
         COALESCE(SUM(CASE WHEN status IN ('pending_restaurant','preparing','ready_for_pickup','out_for_delivery') THEN 1 ELSE 0 END),0)::int AS active_orders,
         COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END),0)::int AS rejected_orders
       FROM orders WHERE restaurant_id = $1`,
      [restaurant.id, dayStart, weekStart, monthStart],
    );
    const s = stats.rows[0] || {};
    const topItems = await db.query<any>(
      `SELECT oi.name, SUM(oi.quantity)::int AS quantity, SUM(oi.line_total_cents)::int AS revenue_cents
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.restaurant_id = $1 AND o.status = 'delivered' AND o.delivered_at >= now() - interval '30 days'
       GROUP BY oi.name ORDER BY quantity DESC, revenue_cents DESC LIMIT 6`,
      [restaurant.id],
    );
    const pending = await ctx.ledger.pendingPayout('restaurant', restaurant.id);
    const monthOrders = toInt(s.month_orders);
    const fresh = await db.query<any>('SELECT rating, rating_count, prep_time_minutes, is_open_override, opening_hours FROM restaurants WHERE id = $1', [restaurant.id]);
    const r = fresh.rows[0];
    return {
      today: { salesCents: toInt(s.today_sales), orders: toInt(s.today_orders) },
      week: { salesCents: toInt(s.week_sales), orders: toInt(s.week_orders) },
      month: { salesCents: toInt(s.month_sales), orders: monthOrders, commissionCents: toInt(s.month_commission), avgOrderCents: monthOrders ? Math.round(toInt(s.month_sales) / monthOrders) : 0 },
      lifetime: { salesCents: toInt(s.lifetime_sales), orders: toInt(s.lifetime_orders) },
      activeOrders: toInt(s.active_orders),
      rejectedOrders: toInt(s.rejected_orders),
      pendingPayoutCents: pending.totalCents,
      pendingPayoutEntries: pending.count,
      rating: toNum(r?.rating),
      ratingCount: toInt(r?.rating_count),
      isOpen: isOpenNow(mapHours(r?.opening_hours), r?.is_open_override),
      topItems: topItems.rows.map((i) => ({ name: i.name, quantity: toInt(i.quantity), revenueCents: toInt(i.revenue_cents) })),
    };
  });

  app.get('/reviews', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const rows = await db.query<any>(
      `SELECT rv.*, u.full_name AS customer_name, o.order_number
       FROM reviews rv JOIN users u ON u.id = rv.customer_id JOIN orders o ON o.id = rv.order_id
       WHERE rv.restaurant_id = $1 ORDER BY rv.created_at DESC LIMIT 50`,
      [restaurant.id],
    );
    return {
      reviews: rows.rows.map((r) => ({
        id: r.id,
        orderNumber: r.order_number,
        customerName: r.customer_name,
        restaurantRating: toInt(r.restaurant_rating),
        driverRating: r.driver_rating === null ? null : toInt(r.driver_rating),
        restaurantComment: r.restaurant_comment,
        createdAt: r.created_at,
      })),
    };
  });

  app.get('/payouts', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const pending = await ctx.ledger.pendingPayout('restaurant', restaurant.id);
    const entries = await ctx.ledger.pendingEntries('restaurant', restaurant.id);
    const payouts = await db.query<any>("SELECT * FROM payouts WHERE party_type = 'restaurant' AND party_id = $1 ORDER BY created_at DESC LIMIT 50", [restaurant.id]);
    return {
      pendingCents: pending.totalCents,
      pendingEntries: entries.map((e) => ({ id: e.id, orderId: e.order_id, orderNumber: e.order_number, amountCents: toInt(e.amount_cents), createdAt: e.created_at })),
      payouts: payouts.rows.map((p) => ({ id: p.id, amountCents: toInt(p.amount_cents), status: p.status, reference: p.reference, notes: p.notes, paidAt: p.paid_at, createdAt: p.created_at })),
    };
  });

  // ---------- Staff accounts ----------
  app.get('/staff', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx);
    const rows = await db.query<any>(
      `SELECT s.id, s.role, s.created_at, u.id AS user_id, u.full_name, u.email, u.phone, u.status
       FROM restaurant_staff s JOIN users u ON u.id = s.user_id WHERE s.restaurant_id = $1 ORDER BY s.role ASC, u.full_name ASC`,
      [restaurant.id],
    );
    return { staff: rows.rows.map((r) => ({ id: r.id, userId: r.user_id, role: r.role, fullName: r.full_name, email: r.email, phone: r.phone, status: r.status, createdAt: r.created_at })) };
  });

  app.post('/staff', async (req, reply) => {
    const { restaurant } = await requireRestaurant(req, ctx, { ownerOnly: true });
    const body = parseWith<{ fullName: string; email?: string; phone?: string; password: string; role?: 'staff' | 'manager' }>(
      z.object({
        fullName: z.string().trim().min(2).max(80),
        email: z.string().trim().email().optional().or(z.literal('')),
        phone: z.string().trim().min(9).max(20).optional().or(z.literal('')),
        password: z.string().min(8).max(100).regex(/[A-Za-z]/).regex(/\d/),
        role: z.enum(['staff', 'manager']).default('staff'),
      }),
      req.body,
    );
    const email = body.email ? normalizeEmail(body.email) : null;
    let phone: string | null = null;
    if (body.phone) {
      phone = normalizeZimbabwePhone(body.phone);
      if (!phone) throw badRequest('INVALID_PHONE', 'Enter a valid Zimbabwean phone number.');
    }
    if (!email && !phone) throw badRequest('CONTACT_REQUIRED', 'Add an email or phone number for the staff member.');
    const existing = await db.query<any>('SELECT id FROM users WHERE ($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND lower(email) = $2) LIMIT 1', [phone, email]);
    if (existing.rows[0]) throw conflict('A Zimbabwe Super App account already uses that email or phone.', 'ACCOUNT_EXISTS');
    const userId = newId();
    const staffId = newId();
    const passwordHash = await hashPassword(body.password);
    await db.tx(async (tx) => {
      await tx.query(
        "INSERT INTO users (id, role, full_name, email, phone, password_hash, email_verified, phone_verified) VALUES ($1,'restaurant_staff',$2,$3,$4,$5,$6,$7)",
        [userId, body.fullName, email, phone, passwordHash, Boolean(email), Boolean(phone)],
      );
      await tx.query('INSERT INTO restaurant_staff (id, restaurant_id, user_id, role) VALUES ($1,$2,$3,$4)', [staffId, restaurant.id, userId, body.role || 'staff']);
    });
    await audit(ctx, { actorId: restaurant.owner_id, actorRole: 'restaurant_owner', action: 'restaurant.staff_created', entityType: 'restaurant', entityId: restaurant.id, metadata: { userId, role: body.role || 'staff' }, ip: req.ip });
    return reply.code(201).send({ staff: { id: staffId, userId, role: body.role || 'staff', fullName: body.fullName, email, phone, status: 'active' } });
  });

  app.delete('/staff/:id', async (req) => {
    const { restaurant } = await requireRestaurant(req, ctx, { ownerOnly: true });
    const { id } = req.params as { id: string };
    const mapping = await db.query<any>('SELECT * FROM restaurant_staff WHERE id = $1 AND restaurant_id = $2', [id, restaurant.id]);
    if (!mapping.rows[0]) throw notFound('Staff member not found.');
    if (mapping.rows[0].role === 'owner') throw forbidden('The restaurant owner cannot be removed.');
    await db.tx(async (tx) => {
      await tx.query('DELETE FROM restaurant_staff WHERE id = $1', [id]);
      const others = await tx.query('SELECT 1 FROM restaurant_staff WHERE user_id = $1 LIMIT 1', [mapping.rows[0].user_id]);
      if (!others.rows[0]) await tx.query("UPDATE users SET status = 'suspended', updated_at = now() WHERE id = $1 AND role = 'restaurant_staff'", [mapping.rows[0].user_id]);
    });
    return { ok: true };
  });
}
