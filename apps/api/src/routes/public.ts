import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseJson, toInt, toNum } from '../lib/db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { haversineKm, roundKm, etaMinutes, isValidLatLng } from '../lib/geo.js';
import { parseWith } from '../lib/http.js';
import { isOpenNow, type OpeningHours } from '../lib/time.js';
import { computeDeliveryFee, findZoneForDistance, type ZoneRow } from '../services/pricing.js';

const listQuerySchema = z.object({
  city: z.string().trim().default('harare'),
  vertical: z.enum(['food', 'groceries', 'retail', 'services', 'parcel']).optional(),
  q: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(40).optional(),
  open: z.enum(['true', 'false']).optional(),
  deals: z.enum(['true', 'false']).optional(),
  sort: z.enum(['recommended', 'rating', 'eta', 'fee']).default('recommended'),
  lat: z.string().optional(),
  lng: z.string().optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
});

function coordsFromQuery(query: { lat?: string; lng?: string }): { lat: number; lng: number } | null {
  if (query.lat === undefined || query.lng === undefined) return null;
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  return isValidLatLng(lat, lng) ? { lat, lng } : null;
}

function feeFor(restaurant: any, zones: ZoneRow[], coords: { lat: number; lng: number } | null) {
  if (!coords) return { distanceKm: null, deliveryFeeCents: null, etaMinutes: toInt(restaurant.prep_time_minutes, 25) + 20, deliversTo: true, zoneName: null };
  const distanceKm = roundKm(haversineKm({ lat: toNum(restaurant.lat), lng: toNum(restaurant.lng) }, coords));
  const deliversTo = distanceKm <= toNum(restaurant.delivery_radius_km, 8);
  const zone = [...zones].sort((a, b) => toNum(a.max_distance_km) - toNum(b.max_distance_km)).find((z) => distanceKm <= toNum(z.max_distance_km) + 0.0001);
  const fee = zone ? computeDeliveryFee(zone, distanceKm) : null;
  return {
    distanceKm,
    deliveryFeeCents: deliversTo ? fee : null,
    etaMinutes: toInt(restaurant.prep_time_minutes, 25) + etaMinutes(distanceKm, 'motorcycle'),
    deliversTo: Boolean(deliversTo && fee !== null),
    zoneName: zone?.name || null,
  };
}

function cardFromRow(r: any, zones: ZoneRow[], coords: { lat: number; lng: number } | null) {
  const open = isOpenNow(parseJson<OpeningHours>(r.opening_hours, {}), r.is_open_override);
  const fee = feeFor(r, zones, coords);
  return {
    id: r.id,
    vertical: r.vertical || 'food',
    name: r.name,
    slug: r.slug,
    description: r.description,
    cuisines: r.cuisine_types || [],
    logoUrl: r.logo_url,
    coverUrl: r.cover_url,
    suburb: r.suburb,
    addressLine: r.address_line,
    citySlug: r.city_slug,
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    rating: toNum(r.rating),
    ratingCount: toInt(r.rating_count),
    prepTimeMinutes: toInt(r.prep_time_minutes, 25),
    minOrderCents: toInt(r.min_order_cents),
    deliveryRadiusKm: toNum(r.delivery_radius_km, 8),
    isOpen: open,
    isFeatured: Boolean(r.is_featured),
    hasDeals: Boolean(r.has_deals),
    popularItems: parseJson<Array<{ name: string; image: string | null }>>(r.popular_items, []),
    ...fee,
  };
}

export async function publicRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  app.get('/cities', async () => {
    const res = await db.query<any>('SELECT id, name, slug, country, currency, center_lat, center_lng, is_active FROM cities ORDER BY is_active DESC, name ASC');
    return {
      cities: res.rows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        country: c.country,
        currency: c.currency,
        centerLat: toNum(c.center_lat),
        centerLng: toNum(c.center_lng),
        isActive: Boolean(c.is_active),
      })),
    };
  });

  app.get('/categories', async () => {
    const res = await db.query<any>(
      `SELECT unnest(cuisine_types) AS cuisine, COUNT(*)::int AS count
       FROM restaurants WHERE status = 'approved' GROUP BY cuisine ORDER BY count DESC, cuisine ASC`,
    );
    const collections = [
      { slug: 'sadza-traditional', label: 'Sadza & Traditional', emoji: '🍲', description: 'Home-style sadza, dovi and relishes', filter: { cuisine: 'Zimbabwean' } },
      { slug: 'braai', label: 'Braai & Grill', emoji: '🔥', description: 'Flame-grilled meat and boerewors', filter: { cuisine: 'Braai' } },
      { slug: 'deals', label: 'Meal Deals', emoji: '🏷️', description: 'Combos and family feasts that save you money', filter: { deals: 'true' } },
      { slug: 'pizza', label: 'Pizza', emoji: '🍕', description: 'Stone-baked pizzas for sharing', filter: { cuisine: 'Pizza' } },
      { slug: 'burgers', label: 'Burgers', emoji: '🍔', description: 'Stacked burgers and loaded fries', filter: { cuisine: 'Burgers' } },
      { slug: 'curry', label: 'Curry & Indian', emoji: '🍛', description: 'Rich curries, naan and rice', filter: { cuisine: 'Indian' } },
      { slug: 'breakfast', label: 'Breakfast & Coffee', emoji: '☕', description: 'All-day breakfast and proper coffee', filter: { cuisine: 'Café' } },
      { slug: 'chicken', label: 'Chicken', emoji: '🍗', description: 'Peri-peri, grilled and stewed chicken', filter: { q: 'chicken' } },
    ];
    return {
      collections,
      cuisines: res.rows.map((r) => ({ name: r.cuisine, count: toInt(r.count) })),
    };
  });

  app.get('/restaurants', async (req) => {
    const query = parseWith<z.infer<typeof listQuerySchema>>(listQuerySchema, req.query);
    const coords = coordsFromQuery(query);
    const cityRes = await db.query<any>('SELECT * FROM cities WHERE slug = $1 AND is_active = TRUE', [query.city]);
    const city = cityRes.rows[0];
    if (!city) throw notFound('We have not launched in that city yet.');
    const zones = (await db.query<ZoneRow>('SELECT * FROM delivery_zones WHERE city_id = $1 AND is_active = TRUE', [city.id])).rows;
    const q = query.q?.toLowerCase().trim();

    const rows = await db.query<any>(
      `SELECT r.*, c.slug AS city_slug,
              COALESCE((SELECT json_agg(json_build_object('name', mi.name, 'image', mi.image_url) ORDER BY mi.sort_order)
                        FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.is_popular AND mi.is_available), '[]'::json) AS popular_items,
              EXISTS(SELECT 1 FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.is_meal_deal AND mi.is_available) AS has_deals
       FROM restaurants r JOIN cities c ON c.id = r.city_id
       WHERE r.status = 'approved' AND r.city_id = $1`,
      [city.id],
    );

    let cards = rows.rows.map((r) => cardFromRow(r, zones, coords));
    if (query.vertical) cards = cards.filter((c) => c.vertical === query.vertical);
    if (q) {
      const matchingItems = await db.query<any>(
        `SELECT DISTINCT mi.restaurant_id FROM menu_items mi JOIN menu_categories mc ON mc.id = mi.category_id
         WHERE mc.restaurant_id IN (SELECT id FROM restaurants WHERE city_id = $1 AND status = 'approved') AND (lower(mi.name) LIKE $2 OR lower(mi.description) LIKE $2)`,
        [city.id, `%${q}%`],
      );
      const itemRestaurants = new Set(matchingItems.rows.map((r) => r.restaurant_id));
      cards = cards.filter((c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.cuisines.some((x: string) => x.toLowerCase().includes(q)) || itemRestaurants.has(c.id));
    }
    if (query.cuisine) {
      const needle = query.cuisine.toLowerCase();
      cards = cards.filter((c) => c.cuisines.some((x: string) => x.toLowerCase().includes(needle)));
    }
    if (query.open === 'true') cards = cards.filter((c) => c.isOpen);
    if (query.deals === 'true') cards = cards.filter((c) => c.hasDeals);
    if (coords) cards = cards.filter((c) => c.deliversTo);

    const sort = query.sort;
    cards.sort((a, b) => {
      if (sort === 'rating') return b.rating - a.rating || b.ratingCount - a.ratingCount;
      if (sort === 'eta') return (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999);
      if (sort === 'fee') return (a.deliveryFeeCents ?? 999999) - (b.deliveryFeeCents ?? 999999);
      return Number(b.isFeatured) - Number(a.isFeatured) || Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating;
    });

    const limit = Math.min(50, Math.max(1, Number(query.limit) || 24));
    const offset = Math.max(0, Number(query.offset) || 0);
    return { city: { id: city.id, name: city.name, slug: city.slug, currency: city.currency }, total: cards.length, restaurants: cards.slice(offset, offset + limit) };
  });

  app.get('/restaurants/:slug', async (req) => {
    const params = parseWith<{ slug: string }>(z.object({ slug: z.string().min(1) }), req.params);
    const query = req.query as { lat?: string; lng?: string };
    const coords = coordsFromQuery(query);
    const res = await db.query<any>(
      `SELECT r.*, c.slug AS city_slug, c.name AS city_name, c.currency,
              COALESCE((SELECT json_agg(json_build_object('name', mi.name, 'image', mi.image_url) ORDER BY mi.sort_order)
                        FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.is_popular AND mi.is_available), '[]'::json) AS popular_items,
              EXISTS(SELECT 1 FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.is_meal_deal AND mi.is_available) AS has_deals
       FROM restaurants r JOIN cities c ON c.id = r.city_id WHERE r.slug = $1 AND r.status = 'approved'`,
      [params.slug],
    );
    const row = res.rows[0];
    if (!row) throw notFound('Restaurant not found.');
    const zones = (await db.query<ZoneRow>('SELECT * FROM delivery_zones WHERE city_id = $1 AND is_active = TRUE', [row.city_id])).rows;
    const card = cardFromRow(row, zones, coords);

    const cats = await db.query<any>('SELECT * FROM menu_categories WHERE restaurant_id = $1 AND is_active = TRUE ORDER BY sort_order ASC, name ASC', [row.id]);
    const items = await db.query<any>('SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC', [row.id]);
    const groups = await db.query<any>(
      `SELECT g.* FROM menu_item_option_groups g JOIN menu_items mi ON mi.id = g.menu_item_id WHERE mi.restaurant_id = $1 ORDER BY g.sort_order ASC`,
      [row.id],
    );
    const options = await db.query<any>(
      `SELECT o.* FROM menu_item_options o JOIN menu_item_option_groups g ON g.id = o.group_id JOIN menu_items mi ON mi.id = g.menu_item_id WHERE mi.restaurant_id = $1 ORDER BY o.sort_order ASC`,
      [row.id],
    );
    const menu = cats.rows
      .map((cat) => ({
        id: cat.id,
        name: cat.name,
        items: items.rows
          .filter((i) => i.category_id === cat.id)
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
            prepTimeMinutes: toInt(i.prep_time_minutes, 15),
            optionGroups: groups.rows
              .filter((g) => g.menu_item_id === i.id)
              .map((g) => ({
                id: g.id,
                name: g.name,
                required: Boolean(g.required),
                minSelect: toInt(g.min_select),
                maxSelect: toInt(g.max_select, 1),
                options: options.rows
                  .filter((o) => o.group_id === g.id)
                  .map((o) => ({ id: o.id, name: o.name, priceDeltaCents: toInt(o.price_delta_cents), isAvailable: Boolean(o.is_available) })),
              })),
          })),
      }))
      .filter((cat) => cat.items.length > 0);

    const voucherRes = await db.query<any>(
      `SELECT code, description, discount_type, discount_value, min_order_cents, max_discount_cents, restaurant_id, first_order_only, expires_at
       FROM vouchers WHERE is_active = TRUE AND (restaurant_id IS NULL OR restaurant_id = $1)
         AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR used_count < max_uses)
       ORDER BY restaurant_id NULLS LAST, min_order_cents ASC LIMIT 6`,
      [row.id],
    );

    return {
      restaurant: {
        ...card,
        phone: row.phone,
        openingHours: parseJson(row.opening_hours, {}),
        isOpenOverride: row.is_open_override,
        deliveryRadiusKm: toNum(row.delivery_radius_km, 8),
        minOrderCents: toInt(row.min_order_cents),
        currency: row.currency,
      },
      menu,
      vouchers: voucherRes.rows.map((v) => ({
        code: v.code,
        description: v.description,
        discountType: v.discount_type,
        discountValue: toInt(v.discount_value),
        minOrderCents: toInt(v.min_order_cents),
        maxDiscountCents: v.max_discount_cents === null ? null : toInt(v.max_discount_cents),
        restaurantId: v.restaurant_id,
        firstOrderOnly: Boolean(v.first_order_only),
        expiresAt: v.expires_at,
      })),
    };
  });
}
