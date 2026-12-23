import type { AppConfig } from '../config.js';
import type { Db } from '../lib/db.js';
import { parseJson, toInt, toNum } from '../lib/db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { haversineKm, roundKm, etaMinutes } from '../lib/geo.js';
import { isOpenNow, type OpeningHours } from '../lib/time.js';

export interface ZoneRow {
  id: string;
  city_id: string;
  name: string;
  base_fee_cents: number;
  per_km_cents: number;
  min_fee_cents: number;
  max_distance_km: number | string;
  surge_multiplier: number | string;
}

export interface CartInputItem {
  menuItemId: string;
  quantity: number;
  optionIds?: string[];
  specialInstructions?: string;
}

export interface PricedOption {
  groupId: string;
  groupName: string;
  optionId: string;
  name: string;
  priceDeltaCents: number;
}

export interface PricedItem {
  menuItemId: string;
  name: string;
  unitPriceCents: number;
  optionTotalCents: number;
  quantity: number;
  options: PricedOption[];
  lineTotalCents: number;
  specialInstructions: string | null;
  imageUrl: string | null;
  categoryId: string;
}

export interface QuoteResult {
  restaurantId: string;
  restaurantName: string;
  restaurantOpen: boolean;
  currency: string;
  items: PricedItem[];
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  deliveryDistanceKm: number;
  zoneId: string;
  zoneName: string;
  commissionRate: number;
  commissionCents: number;
  restaurantPayoutCents: number;
  driverPayCents: number;
  platformNetCents: number;
  estimatedPrepMinutes: number;
  estimatedDeliveryMinutes: number;
  voucher: { id: string; code: string; description: string } | null;
  address: { id: string; label: string; suburb: string; street: string; landmark: string | null; cityId: string };
}

export function computeDeliveryFee(zone: Pick<ZoneRow, 'base_fee_cents' | 'per_km_cents' | 'min_fee_cents' | 'surge_multiplier'>, distanceKm: number): number {
  const raw = toInt(zone.base_fee_cents) + toNum(zone.per_km_cents) * distanceKm;
  const fee = Math.max(toInt(zone.min_fee_cents), raw);
  const surge = Math.max(1, toNum(zone.surge_multiplier, 1));
  return Math.round(fee * surge);
}

export function computeDriverPay(distanceKm: number, config: Pick<AppConfig, 'driverBasePayCents' | 'driverPerKmCents'>): number {
  // Includes a 2 km pickup allowance from the driver's typical position to the restaurant.
  return Math.round(config.driverBasePayCents + config.driverPerKmCents * (distanceKm + 2));
}

export async function findZoneForDistance(db: Db, cityId: string, distanceKm: number): Promise<ZoneRow | null> {
  const zones = await db.query<ZoneRow>(
    'SELECT * FROM delivery_zones WHERE city_id = $1 AND is_active = TRUE ORDER BY max_distance_km ASC',
    [cityId],
  );
  for (const zone of zones.rows) {
    if (distanceKm <= toNum(zone.max_distance_km) + 0.0001) return zone;
  }
  return null;
}

export async function computeVoucherDiscount(
  db: Db,
  input: { code: string; userId: string; restaurantId: string; subtotalCents: number; deliveryFeeCents: number },
): Promise<{ voucher: any; discountCents: number }> {
  const code = input.code.trim().toUpperCase();
  const result = await db.query<any>('SELECT * FROM vouchers WHERE upper(code) = $1', [code]);
  const voucher = result.rows[0];
  if (!voucher || !voucher.is_active) throw badRequest('VOUCHER_INVALID', 'This voucher code is not valid.');
  const now = new Date();
  if (new Date(voucher.starts_at) > now) throw badRequest('VOUCHER_NOT_STARTED', 'This voucher is not active yet.');
  if (voucher.expires_at && new Date(voucher.expires_at) < now) throw badRequest('VOUCHER_EXPIRED', 'This voucher has expired.');
  if (voucher.restaurant_id && voucher.restaurant_id !== input.restaurantId) {
    throw badRequest('VOUCHER_RESTAURANT', 'This voucher is not valid for this restaurant.');
  }
  if (input.subtotalCents < toInt(voucher.min_order_cents)) {
    throw badRequest('VOUCHER_MIN_ORDER', `This voucher needs a minimum food subtotal of $${(toInt(voucher.min_order_cents) / 100).toFixed(2)}.`);
  }
  if (voucher.max_uses !== null && toInt(voucher.used_count) >= toInt(voucher.max_uses)) {
    throw badRequest('VOUCHER_EXHAUSTED', 'This voucher has reached its usage limit.');
  }
  const usedByUser = await db.query<{ count: string }>(
    'SELECT COUNT(*)::int AS count FROM voucher_redemptions WHERE voucher_id = $1 AND user_id = $2',
    [voucher.id, input.userId],
  );
  if (toInt(usedByUser.rows[0]?.count) >= toInt(voucher.per_user_limit, 1)) {
    throw badRequest('VOUCHER_USED', 'You have already used this voucher.');
  }
  if (voucher.first_order_only) {
    const prior = await db.query<{ count: string }>(
      `SELECT COUNT(*)::int AS count FROM orders WHERE customer_id = $1 AND status NOT IN ('cancelled','rejected','payment_failed')`,
      [input.userId],
    );
    if (toInt(prior.rows[0]?.count) > 0) throw badRequest('VOUCHER_FIRST_ORDER', 'This voucher is only valid on your first order.');
  }
  let discount: number;
  if (voucher.discount_type === 'percent') {
    discount = Math.floor((input.subtotalCents * toInt(voucher.discount_value)) / 100);
    if (voucher.max_discount_cents !== null) discount = Math.min(discount, toInt(voucher.max_discount_cents));
  } else {
    discount = toInt(voucher.discount_value);
  }
  discount = Math.max(0, Math.min(discount, input.subtotalCents));
  return { voucher, discountCents: discount };
}

export async function priceCart(
  db: Db,
  config: Pick<AppConfig, 'driverBasePayCents' | 'driverPerKmCents' | 'defaultCommissionRate'>,
  input: { restaurantId: string; userId: string; addressId: string; items: CartInputItem[]; voucherCode?: string | null; requireOpen?: boolean },
): Promise<QuoteResult> {
  if (!input.items || input.items.length === 0) throw badRequest('CART_EMPTY', 'Your cart is empty.');
  if (input.items.length > 40) throw badRequest('CART_TOO_LARGE', 'Too many different items in one order.');

  const restResult = await db.query<any>('SELECT * FROM restaurants WHERE id = $1', [input.restaurantId]);
  const restaurant = restResult.rows[0];
  if (!restaurant || restaurant.status !== 'approved') throw notFound('Restaurant not found or not accepting orders.');
  const open = isOpenNow(parseJson<OpeningHours>(restaurant.opening_hours, {}), restaurant.is_open_override);
  if (input.requireOpen && !open) throw badRequest('RESTAURANT_CLOSED', `${restaurant.name} is currently closed.`);

  const addrResult = await db.query<any>('SELECT * FROM addresses WHERE id = $1 AND user_id = $2', [input.addressId, input.userId]);
  const address = addrResult.rows[0];
  if (!address) throw badRequest('ADDRESS_NOT_FOUND', 'Select a valid delivery address.');
  if (address.city_id !== restaurant.city_id) throw badRequest('OUT_OF_RANGE', 'This restaurant does not deliver to your city.');

  const distanceKm = roundKm(
    haversineKm({ lat: toNum(restaurant.lat), lng: toNum(restaurant.lng) }, { lat: toNum(address.lat), lng: toNum(address.lng) }),
  );
  if (distanceKm > toNum(restaurant.delivery_radius_km, 8)) {
    throw badRequest('OUT_OF_RANGE', `${restaurant.name} only delivers within ${toNum(restaurant.delivery_radius_km, 8)} km of the restaurant.`);
  }
  const zone = await findZoneForDistance(db, address.city_id, distanceKm);
  if (!zone) throw badRequest('OUT_OF_RANGE', 'Your address is outside our delivery zones.');

  const itemIds = [...new Set(input.items.map((i) => i.menuItemId))];
  const menuRows = await db.query<any>(
    `SELECT mi.*, mc.name AS category_name FROM menu_items mi
     JOIN menu_categories mc ON mc.id = mi.category_id
     WHERE mi.restaurant_id = $1 AND mi.id = ANY($2::text[])`,
    [input.restaurantId, itemIds],
  );
  const menuById = new Map<string, any>(menuRows.rows.map((r) => [r.id, r]));

  const groupRows = await db.query<any>(
    `SELECT g.* FROM menu_item_option_groups g
     JOIN menu_items mi ON mi.id = g.menu_item_id
     WHERE mi.restaurant_id = $1 AND mi.id = ANY($2::text[]) ORDER BY g.sort_order ASC`,
    [input.restaurantId, itemIds],
  );
  const optionRows = await db.query<any>(
    `SELECT o.* FROM menu_item_options o
     JOIN menu_item_option_groups g ON g.id = o.group_id
     JOIN menu_items mi ON mi.id = g.menu_item_id
     WHERE mi.restaurant_id = $1 AND mi.id = ANY($2::text[]) ORDER BY o.sort_order ASC`,
    [input.restaurantId, itemIds],
  );
  const groupsByItem = new Map<string, any[]>();
  for (const g of groupRows.rows) {
    if (!groupsByItem.has(g.menu_item_id)) groupsByItem.set(g.menu_item_id, []);
    groupsByItem.get(g.menu_item_id)!.push({ ...g, options: optionRows.rows.filter((o) => o.group_id === g.id) });
  }

  const pricedItems: PricedItem[] = [];
  for (const item of input.items) {
    const quantity = Math.trunc(Number(item.quantity));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) throw badRequest('INVALID_QUANTITY', 'Item quantity must be between 1 and 50.');
    const menuItem = menuById.get(item.menuItemId);
    if (!menuItem) throw badRequest('ITEM_NOT_FOUND', 'An item in your cart is no longer on this restaurant’s menu.');
    if (!menuItem.is_available) throw badRequest('ITEM_UNAVAILABLE', `${menuItem.name} is currently unavailable.`);

    const groups: any[] = groupsByItem.get(menuItem.id) || [];
    const selectedIds = new Set((item.optionIds || []).filter(Boolean));
    const pricedOptions: PricedOption[] = [];
    let optionTotal = 0;

    for (const group of groups) {
      const validOptions = group.options.filter((o: any) => o.is_available);
      const selected = validOptions.filter((o: any) => selectedIds.has(o.id));
      const min = group.required ? Math.max(1, toInt(group.min_select)) : toInt(group.min_select);
      const max = Math.max(min, toInt(group.max_select, 1));
      if (selected.length < min) throw badRequest('OPTION_REQUIRED', `Choose ${group.required ? 'a' : 'at least ' + min} ${group.name} for ${menuItem.name}.`);
      if (selected.length > max) throw badRequest('TOO_MANY_OPTIONS', `Choose at most ${max} for ${group.name}.`);
      for (const opt of selected) {
        optionTotal += toInt(opt.price_delta_cents);
        pricedOptions.push({
          groupId: group.id,
          groupName: group.name,
          optionId: opt.id,
          name: opt.name,
          priceDeltaCents: toInt(opt.price_delta_cents),
        });
      }
    }
    // Reject unknown/unavailable option ids rather than silently dropping them.
    const knownOptionIds = new Set<string>(groups.flatMap((g) => g.options.filter((o: any) => o.is_available).map((o: any) => o.id)));
    for (const id of selectedIds) if (!knownOptionIds.has(id)) throw badRequest('OPTION_INVALID', 'A selected option is no longer available.');

    const unit = toInt(menuItem.price_cents);
    const lineTotal = (unit + optionTotal) * quantity;
    pricedItems.push({
      menuItemId: menuItem.id,
      name: menuItem.name,
      unitPriceCents: unit,
      optionTotalCents: optionTotal,
      quantity,
      options: pricedOptions,
      lineTotalCents: lineTotal,
      specialInstructions: item.specialInstructions?.trim() ? item.specialInstructions.trim().slice(0, 300) : null,
      imageUrl: menuItem.image_url || null,
      categoryId: menuItem.category_id,
    });
  }

  const subtotalCents = pricedItems.reduce((sum, i) => sum + i.lineTotalCents, 0);
  if (subtotalCents < toInt(restaurant.min_order_cents)) {
    throw badRequest('MIN_ORDER', `${restaurant.name} has a minimum order of $${(toInt(restaurant.min_order_cents) / 100).toFixed(2)}.`);
  }
  const deliveryFeeCents = computeDeliveryFee(zone, distanceKm);
  let discountCents = 0;
  let voucherOut: QuoteResult['voucher'] = null;
  if (input.voucherCode && input.voucherCode.trim()) {
    const applied = await computeVoucherDiscount(db, {
      code: input.voucherCode,
      userId: input.userId,
      restaurantId: input.restaurantId,
      subtotalCents,
      deliveryFeeCents,
    });
    discountCents = applied.discountCents;
    voucherOut = { id: applied.voucher.id, code: applied.voucher.code, description: applied.voucher.description };
  }
  const totalCents = Math.max(0, subtotalCents + deliveryFeeCents - discountCents);
  const commissionRate = toNum(restaurant.commission_rate, config.defaultCommissionRate);
  const commissionCents = Math.round(subtotalCents * commissionRate);
  const restaurantPayoutCents = subtotalCents - commissionCents;
  const driverPayCents = computeDriverPay(distanceKm, config);
  const platformNetCents = commissionCents + deliveryFeeCents - driverPayCents - discountCents;
  const estimatedPrepMinutes = toInt(restaurant.prep_time_minutes, 25);
  const estimatedDeliveryMinutes = estimatedPrepMinutes + etaMinutes(distanceKm, 'motorcycle') + 5;

  return {
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    restaurantOpen: open,
    currency: 'USD',
    items: pricedItems,
    subtotalCents,
    deliveryFeeCents,
    discountCents,
    totalCents,
    deliveryDistanceKm: distanceKm,
    zoneId: zone.id,
    zoneName: zone.name,
    commissionRate,
    commissionCents,
    restaurantPayoutCents,
    driverPayCents,
    platformNetCents,
    estimatedPrepMinutes,
    estimatedDeliveryMinutes,
    voucher: voucherOut,
    address: {
      id: address.id,
      label: address.label,
      suburb: address.suburb,
      street: address.street,
      landmark: address.landmark,
      cityId: address.city_id,
    },
  };
}
