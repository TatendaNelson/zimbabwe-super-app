import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { AppContext } from '../src/context.js';
import { createMemoryDb } from '../src/lib/db.js';

let app: FastifyInstance;
let ctx: AppContext;

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function login(identifier: string, password = 'ZimSuper#2026'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier, password } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().accessToken;
}

function findItem(detail: any, name: string): any {
  for (const cat of detail.menu) for (const item of cat.items) if (item.name === name) return item;
  throw new Error(`Menu item not found: ${name}`);
}

function optionId(item: any, groupName: string, optionName: string): string {
  const group = item.optionGroups.find((g: any) => g.name === groupName);
  if (!group) throw new Error(`Group not found: ${groupName}`);
  const opt = group.options.find((o: any) => o.name === optionName);
  if (!opt) throw new Error(`Option not found: ${optionName}`);
  return opt.id;
}

async function mbuyasCart(token: string): Promise<{ detail: any; addressId: string; items: any[] }> {
  const detailRes = await app.inject({ method: 'GET', url: '/api/restaurants/mbuyas-kitchen?lat=-17.797&lng=31.038' });
  expect(detailRes.statusCode, detailRes.body).toBe(200);
  const detail = detailRes.json();
  const addrRes = await app.inject({ method: 'GET', url: '/api/me/addresses', headers: auth(token) });
  const home = addrRes.json().addresses.find((a: any) => a.label === 'Home');
  const sadza = findItem(detail, 'Sadza neMuriwo');
  const beef = findItem(detail, 'Nyama yechidyo');
  return {
    detail,
    addressId: home.id,
    items: [
      {
        menuItemId: sadza.id,
        quantity: 2,
        optionIds: [optionId(sadza, 'Sadza portion', 'Regular'), optionId(sadza, 'Add a protein', 'Beef stew')],
        specialInstructions: 'Extra gravy please',
      },
      { menuItemId: beef.id, quantity: 1, optionIds: [optionId(beef, 'Choose a side', 'Sadza')] },
    ],
  };
}

beforeAll(async () => {
  const config = loadConfig(
    {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-zaieats-0123456789abcdef',
      ENCRYPTION_KEY: 'test-encryption-key-0123456789abcdef',
      DEV_ECHO_OTP: 'true',
      SEED_DEMO: 'true',
      DISPATCH_SWEEP_MS: '0',
    } as NodeJS.ProcessEnv,
    { seedDemo: true, dispatchSweepMs: 0, devEchoOtp: true, nodeEnv: 'test', isProduction: false },
  );
  const db = await createMemoryDb();
  const built = await buildApp({ config, db });
  app = built.app;
  ctx = built.ctx;
  // Opening hours depend on the wall clock in Africa/Harare; pin demo restaurants open for deterministic tests.
  await ctx.db.query("UPDATE restaurants SET is_open_override = TRUE WHERE status = 'approved'");
});

afterAll(async () => {
  await app.close();
});

describe('public catalogue', () => {
  it('serves health and lists approved Harare restaurants, featured first', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    const res = await app.inject({ method: 'GET', url: '/api/restaurants?city=harare' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBe(12);
    expect(body.restaurants.every((r: any) => r.vertical === 'food')).toBe(false);
    expect(body.restaurants[0].name).toBe("Mbuya's Kitchen");
    expect(body.restaurants[0].isFeatured).toBe(true);
    expect(body.restaurants.every((r: any) => r.slug !== 'eastgate-express')).toBe(true);
  });

  it('filters by search, cuisine, deals and computes fees for coordinates', async () => {
    const search = await app.inject({ method: 'GET', url: '/api/restaurants?city=harare&q=butter%20chicken&lat=-17.797&lng=31.038' });
    expect(search.statusCode).toBe(200);
    const names = search.json().restaurants.map((r: any) => r.name);
    expect(names).toContain('Avondale Curry House');

    const deals = await app.inject({ method: 'GET', url: '/api/restaurants?city=harare&deals=true' });
    expect(deals.json().restaurants.length).toBeGreaterThanOrEqual(4);

    const near = await app.inject({ method: 'GET', url: '/api/restaurants?city=harare&lat=-17.797&lng=31.038' });
    const mbuya = near.json().restaurants.find((r: any) => r.slug === 'mbuyas-kitchen');
    expect(mbuya.deliveryFeeCents).toBe(150);
    expect(mbuya.deliversTo).toBe(true);

    const far = await app.inject({ method: 'GET', url: '/api/restaurants?city=harare&lat=-20.1325&lng=28.6265' });
    expect(far.json().restaurants.length).toBe(0);
  });

  it('returns the restaurant menu with option groups and active vouchers', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/restaurants/mbuyas-kitchen' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.restaurant.name).toBe("Mbuya's Kitchen");
    expect(body.menu.length).toBeGreaterThanOrEqual(3);
    const sadza = findItem(body, 'Sadza neMuriwo');
    expect(sadza.optionGroups.length).toBe(2);
    expect(sadza.optionGroups.find((g: any) => g.name === 'Sadza portion').required).toBe(true);
    expect(body.vouchers.some((v: any) => v.code === 'HARARE10')).toBe(true);
    expect(body.vouchers.some((v: any) => v.code === 'MBUYA5')).toBe(true);
  });

  it('reports payment providers honestly when Paynow is not configured', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/payments/methods' });
    const methods = res.json().methods;
    const cash = methods.find((m: any) => m.id === 'cash');
    const ecocash = methods.find((m: any) => m.id === 'ecocash');
    const zipit = methods.find((m: any) => m.id === 'zipit');
    expect(cash.available).toBe(true);
    expect(ecocash.available).toBe(false);
    expect(ecocash.reason).toContain('Paynow');
    expect(zipit.available).toBe(false);
    const config = await app.inject({ method: 'GET', url: '/api/config' });
    expect(config.json().paynowConfigured).toBe(false);
    expect(config.json().otpDevMode).toBe(true);
  });
});

describe('authentication and OTP', () => {
  it('registers a customer, enforces OTP verification and rotates refresh tokens', async () => {
    const register = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { fullName: 'Ruvimbo Test', phone: '0771234567', email: 'ruvimbo.test@example.co.zw', password: 'TestPass123' },
    });
    expect(register.statusCode, register.body).toBe(201);
    const reg = register.json();
    expect(reg.phone).toBe('+263771234567');
    expect(reg.channel).toBe('dev');
    expect(reg.devCode).toMatch(/^\d{6}$/);

    const blocked = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: '0771234567', password: 'TestPass123' } });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('PHONE_NOT_VERIFIED');

    const wrong = await app.inject({ method: 'POST', url: '/api/auth/verify-otp', payload: { phone: '0771234567', code: '000000' } });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().code).toBe('OTP_INVALID');

    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify-otp', payload: { phone: '+263771234567', code: reg.devCode } });
    expect(verify.statusCode, verify.body).toBe(200);
    const verified = verify.json();
    expect(verified.user.phoneVerified).toBe(true);
    expect(verified.accessToken).toBeTruthy();
    const cookie = verify.headers['set-cookie'];
    expect(String(cookie)).toContain('zaieats_refresh=');

    const refresh = await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: String(cookie).split(';')[0] } });
    expect(refresh.statusCode, refresh.body).toBe(200);
    expect(refresh.json().accessToken).toBeTruthy();
    const newCookie = String(refresh.headers['set-cookie']).split(';')[0];
    expect(newCookie).not.toBe(String(cookie).split(';')[0]);

    const reused = await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: String(cookie).split(';')[0] } });
    expect(reused.statusCode).toBe(401);

    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'ruvimbo.test@example.co.zw', password: 'TestPass123' } });
    expect(login.statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(login.json().accessToken) });
    expect(me.json().user.fullName).toBe('Ruvimbo Test');
  });

  it('rejects duplicate accounts, bad credentials and protected routes without a token', async () => {
    const dup = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { fullName: 'Dup User', phone: '0771000010', password: 'TestPass123' } });
    expect(dup.statusCode).toBe(409);
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier: 'tendai@example.co.zw', password: 'wrong-password' } });
    expect(bad.statusCode).toBe(401);
    const noAuth = await app.inject({ method: 'GET', url: '/api/orders' });
    expect(noAuth.statusCode).toBe(401);
  });
});

describe('pricing, vouchers and COD order lifecycle', () => {
  let tendaiToken: string;
  let ownerToken: string;
  let driverToken: string;
  let adminToken: string;
  let orderId = '';

  beforeAll(async () => {
    tendaiToken = await login('tendai@example.co.zw');
    ownerToken = await login('chido@mbuya.co.zw');
    driverToken = await login('tapiwa@rider.co.zw');
    adminToken = await login('admin@zaieats.co.zw');
  });

  it('prices items, options, delivery fee, commission, driver pay and voucher on the server', async () => {
    const { addressId, items } = await mbuyasCart(tendaiToken);
    const res = await app.inject({
      method: 'POST',
      url: '/api/orders/quote',
      headers: auth(tendaiToken),
      payload: { restaurantId: 'rest-mbuya', addressId, items, voucherCode: 'HARARE10' },
    });
    expect(res.statusCode, res.body).toBe(200);
    const q = res.json().quote;
    expect(q.subtotalCents).toBe(2950);
    expect(q.deliveryFeeCents).toBe(150);
    expect(q.discountCents).toBe(295);
    expect(q.totalCents).toBe(2805);
    expect(q.commissionCents).toBe(295);
    expect(q.restaurantPayoutCents).toBe(2655);
    expect(q.driverPayCents).toBe(97);
    expect(q.platformNetCents).toBe(53);
    expect(q.voucher.code).toBe('HARARE10');
    expect(q.items[0].optionTotalCents).toBe(350);
    expect(q.items[0].lineTotalCents).toBe(2000);
  });

  it('rejects first-order vouchers for returning customers, bad quantities and missing required options', async () => {
    const { addressId, items, detail } = await mbuyasCart(tendaiToken);
    const firstOrder = await app.inject({ method: 'POST', url: '/api/orders/quote', headers: auth(tendaiToken), payload: { restaurantId: 'rest-mbuya', addressId, items, voucherCode: 'WELCOME2' } });
    expect(firstOrder.statusCode).toBe(400);
    expect(firstOrder.json().code).toBe('VOUCHER_FIRST_ORDER');

    const sadza = findItem(detail, 'Sadza neMuriwo');
    const missing = await app.inject({ method: 'POST', url: '/api/orders/quote', headers: auth(tendaiToken), payload: { restaurantId: 'rest-mbuya', addressId, items: [{ menuItemId: sadza.id, quantity: 1, optionIds: [] }] } });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().code).toBe('OPTION_REQUIRED');
  });

  it('refuses online methods that are not configured instead of faking a payment', async () => {
    const { addressId, items } = await mbuyasCart(tendaiToken);
    const res = await app.inject({ method: 'POST', url: '/api/orders', headers: auth(tendaiToken), payload: { restaurantId: 'rest-mbuya', addressId, items, paymentMethod: 'ecocash' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('PAYMENT_METHOD_UNAVAILABLE');
  });

  it('places a cash order and runs restaurant → dispatch → driver → delivery → ledger → review', async () => {
    const { addressId, items } = await mbuyasCart(tendaiToken);
    const create = await app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: auth(tendaiToken),
      payload: { restaurantId: 'rest-mbuya', addressId, items, voucherCode: 'HARARE10', paymentMethod: 'cash', customerNote: 'Please call when outside.' },
    });
    expect(create.statusCode, create.body).toBe(201);
    const created = create.json();
    orderId = created.order.id;
    expect(created.order.status).toBe('pending_restaurant');
    expect(created.order.paymentStatus).toBe('unpaid');
    expect(created.order.payment.method).toBe('cash');
    expect(created.order.deliveryCode).toMatch(/^\d{4}$/);
    expect(created.order.totalCents).toBe(2805);

    const newOrders = await app.inject({ method: 'GET', url: '/api/restaurant/orders?status=new', headers: auth(ownerToken) });
    expect(newOrders.json().orders.some((o: any) => o.id === orderId)).toBe(true);

    const accept = await app.inject({ method: 'POST', url: `/api/restaurant/orders/${orderId}/accept`, headers: auth(ownerToken), payload: { prepMinutes: 20 } });
    expect(accept.statusCode, accept.body).toBe(200);
    expect(accept.json().order.status).toBe('preparing');

    const offers = await app.inject({ method: 'GET', url: '/api/driver/offers', headers: auth(driverToken) });
    expect(offers.statusCode, offers.body).toBe(200);
    const offer = offers.json().offers.find((o: any) => o.orderId === orderId);
    expect(offer, 'expected auto-dispatch offer for online rider').toBeTruthy();
    expect(offer.driverPayCents).toBe(97);

    const accepted = await app.inject({ method: 'POST', url: `/api/driver/offers/${offer.deliveryId}/accept`, headers: auth(driverToken) });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().active.deliveryId).toBe(offer.deliveryId);
    const deliveryId = offer.deliveryId;

    let detail = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(detail.driver.fullName).toBe('Tapiwa Chirwa');
    expect(detail.deliveryRecord.status).toBe('accepted');

    const arrived = await app.inject({ method: 'POST', url: `/api/driver/deliveries/${deliveryId}/arrived`, headers: auth(driverToken) });
    expect(arrived.statusCode, arrived.body).toBe(200);

    const prematurePickup = await app.inject({ method: 'POST', url: `/api/driver/deliveries/${deliveryId}/picked-up`, headers: auth(driverToken) });
    expect(prematurePickup.statusCode).toBe(409);
    expect(prematurePickup.json().code).toBe('ORDER_NOT_READY');

    const ready = await app.inject({ method: 'POST', url: `/api/restaurant/orders/${orderId}/ready`, headers: auth(ownerToken) });
    expect(ready.statusCode, ready.body).toBe(200);
    expect(ready.json().order.status).toBe('ready_for_pickup');

    const picked = await app.inject({ method: 'POST', url: `/api/driver/deliveries/${deliveryId}/picked-up`, headers: auth(driverToken) });
    expect(picked.statusCode, picked.body).toBe(200);

    const wrongCode = await app.inject({ method: 'POST', url: `/api/driver/deliveries/${deliveryId}/complete`, headers: auth(driverToken), payload: { code: '0000' } });
    expect(wrongCode.statusCode).toBe(400);
    expect(wrongCode.json().code).toBe('INVALID_DELIVERY_CODE');

    detail = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    const code = detail.deliveryCode;
    expect(detail.status).toBe('out_for_delivery');
    const completed = await app.inject({ method: 'POST', url: `/api/driver/deliveries/${deliveryId}/complete`, headers: auth(driverToken), payload: { code } });
    expect(completed.statusCode, completed.body).toBe(200);

    detail = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(detail.status).toBe('delivered');
    expect(detail.paymentStatus).toBe('paid');
    expect(detail.payment.provider).toBe('cash');
    expect(detail.payment.status).toBe('paid');
    expect(detail.events.map((e: any) => e.type)).toEqual(expect.arrayContaining(['order_placed', 'accepted', 'driver_assigned', 'picked_up', 'delivered']));

    const ledger = await app.inject({ method: 'GET', url: '/api/admin/ledger', headers: auth(adminToken) });
    expect(ledger.statusCode, ledger.body).toBe(200);
    const tx = ledger.json().transactions.find((t: any) => t.orderId === orderId);
    expect(tx).toBeTruthy();
    const debits = tx.entries.filter((e: any) => e.direction === 'debit').reduce((s: number, e: any) => s + e.amountCents, 0);
    const credits = tx.entries.filter((e: any) => e.direction === 'credit').reduce((s: number, e: any) => s + e.amountCents, 0);
    expect(debits).toBe(credits);
    expect(tx.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: 'payment_clearing', direction: 'debit', amountCents: 2805 }),
      expect.objectContaining({ account: 'restaurant_payable', partyType: 'restaurant', direction: 'credit', amountCents: 2655, payoutStatus: 'pending' }),
      expect.objectContaining({ account: 'driver_payable', partyType: 'driver', direction: 'credit', amountCents: 97, payoutStatus: 'pending' }),
      expect.objectContaining({ account: 'platform_commission', direction: 'credit', amountCents: 295 }),
      expect.objectContaining({ account: 'platform_delivery_margin', direction: 'credit', amountCents: 53 }),
      expect.objectContaining({ account: 'platform_promo_expense', direction: 'debit', amountCents: 295 }),
    ]));

    const overview = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: auth(adminToken) });
    expect(overview.statusCode, overview.body).toBe(200);
    expect(overview.json().metrics.todayOrders).toBeGreaterThanOrEqual(1);
    expect(overview.json().metrics.platform.netRevenueCents).toBeGreaterThan(0);
    expect(overview.json().chart.length).toBe(14);

    const review = await app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/review`,
      headers: auth(tendaiToken),
      payload: { restaurantRating: 4, driverRating: 5, restaurantComment: 'Great again', driverComment: 'Quick rider' },
    });
    expect(review.statusCode, review.body).toBe(201);
    const duplicate = await app.inject({ method: 'POST', url: `/api/orders/${orderId}/review`, headers: auth(tendaiToken), payload: { restaurantRating: 5 } });
    expect(duplicate.statusCode).toBe(409);
    const rest = (await app.inject({ method: 'GET', url: '/api/restaurants/mbuyas-kitchen' })).json().restaurant;
    expect(rest.ratingCount).toBe(87);

    const payouts = await app.inject({ method: 'GET', url: '/api/admin/payouts', headers: auth(adminToken) });
    const driverPending = payouts.json().pending.find((p: any) => p.partyType === 'driver' && p.partyId === 'user-tapiwa');
    expect(driverPending.amountCents).toBeGreaterThanOrEqual(97);
    const paid = await app.inject({ method: 'POST', url: '/api/admin/payouts', headers: auth(adminToken), payload: { partyType: 'driver', partyId: 'user-tapiwa', reference: 'ECOCASH-TEST-001' } });
    expect(paid.statusCode, paid.body).toBe(201);
    const after = await app.inject({ method: 'GET', url: '/api/admin/payouts', headers: auth(adminToken) });
    expect(after.json().pending.some((p: any) => p.partyType === 'driver' && p.partyId === 'user-tapiwa')).toBe(false);
  });

  it('allows free cancellation only before the restaurant accepts', async () => {
    const { addressId, items } = await mbuyasCart(tendaiToken);
    const create = await app.inject({ method: 'POST', url: '/api/orders', headers: auth(tendaiToken), payload: { restaurantId: 'rest-mbuya', addressId, items, paymentMethod: 'cash' } });
    expect(create.statusCode, create.body).toBe(201);
    const id = create.json().order.id;
    const cancel = await app.inject({ method: 'POST', url: `/api/orders/${id}/cancel`, headers: auth(tendaiToken), payload: { reason: 'Changed my mind' } });
    expect(cancel.statusCode, cancel.body).toBe(200);
    expect(cancel.json().order.status).toBe('cancelled');
    const again = await app.inject({ method: 'POST', url: `/api/orders/${id}/cancel`, headers: auth(tendaiToken), payload: { reason: 'Again' } });
    expect(again.statusCode).toBe(409);

    const second = await app.inject({ method: 'POST', url: '/api/orders', headers: auth(tendaiToken), payload: { restaurantId: 'rest-mbuya', addressId, items, paymentMethod: 'cash' } });
    const secondId = second.json().order.id;
    const accept = await app.inject({ method: 'POST', url: `/api/restaurant/orders/${secondId}/accept`, headers: auth(ownerToken), payload: { prepMinutes: 15 } });
    expect(accept.statusCode, accept.body).toBe(200);
    const lateCancel = await app.inject({ method: 'POST', url: `/api/orders/${secondId}/cancel`, headers: auth(tendaiToken), payload: { reason: 'Too late' } });
    expect(lateCancel.statusCode).toBe(409);
    expect(lateCancel.json().code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('enforces role and resource scoping', async () => {
    const forbidden = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: auth(tendaiToken) });
    expect(forbidden.statusCode).toBe(403);
    const otherOrder = await app.inject({ method: 'GET', url: '/api/restaurant/orders/order-seed-2', headers: auth(ownerToken) });
    expect(otherOrder.statusCode).toBe(403);
    const driverAdmin = await app.inject({ method: 'GET', url: '/api/admin/users', headers: auth(driverToken) });
    expect(driverAdmin.statusCode).toBe(403);
  });
});

describe('admin approvals, configuration and reports', () => {
  it('approves pending restaurant and driver applications and activates their portals', async () => {
    const adminToken = await login('admin@zaieats.co.zw');
    const restaurants = await app.inject({ method: 'GET', url: '/api/admin/restaurants?status=pending', headers: auth(adminToken) });
    expect(restaurants.json().restaurants.map((r: any) => r.id)).toContain('rest-eastgate');

    const approveRest = await app.inject({ method: 'POST', url: '/api/admin/restaurants/rest-eastgate/approve', headers: auth(adminToken), payload: { commissionRate: 0.2 } });
    expect(approveRest.statusCode, approveRest.body).toBe(200);
    const danaiToken = await login('danai@eastgateexpress.co.zw');
    const restMe = await app.inject({ method: 'GET', url: '/api/restaurant/me', headers: auth(danaiToken) });
    expect(restMe.statusCode, restMe.body).toBe(200);
    expect(restMe.json().restaurant.status).toBe('approved');

    const drivers = await app.inject({ method: 'GET', url: '/api/admin/drivers?status=pending', headers: auth(adminToken) });
    expect(drivers.json().drivers.map((d: any) => d.userId)).toContain('user-blessmore');
    const bless = drivers.json().drivers.find((d: any) => d.userId === 'user-blessmore');
    expect(bless.nationalId).toBe('63-123456-A-42');
    expect(bless.payoutDetails.phone).toBe('+263771000032');

    const approveDriver = await app.inject({ method: 'POST', url: '/api/admin/drivers/user-blessmore/approve', headers: auth(adminToken) });
    expect(approveDriver.statusCode, approveDriver.body).toBe(200);
    const blessToken = await login('blessmore@rider.co.zw');
    const driverMe = await app.inject({ method: 'GET', url: '/api/driver/me', headers: auth(blessToken) });
    expect(driverMe.statusCode, driverMe.body).toBe(200);
    expect(driverMe.json().driver.status).toBe('approved');
  });

  it('creates vouchers, updates commission, exposes config status and exports CSV', async () => {
    const adminToken = await login('admin@zaieats.co.zw');
    const voucher = await app.inject({
      method: 'POST',
      url: '/api/admin/vouchers',
      headers: auth(adminToken),
      payload: { code: 'lunch15', description: '$1.50 lunch discount', discountType: 'fixed', discountValue: 150, minOrderCents: 1200, perUserLimit: 1, isActive: true, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() },
    });
    expect(voucher.statusCode, voucher.body).toBe(201);
    expect(voucher.json().voucher.code).toBe('LUNCH15');

    const commission = await app.inject({ method: 'PATCH', url: '/api/admin/restaurants/rest-braai/commission', headers: auth(adminToken), payload: { commissionRate: 0.17 } });
    expect(commission.statusCode, commission.body).toBe(200);

    const config = await app.inject({ method: 'GET', url: '/api/admin/config-status', headers: auth(adminToken) });
    expect(config.statusCode).toBe(200);
    expect(config.json().paynow.configured).toBe(false);
    expect(config.json().database).toBe('pglite');

    const csv = await app.inject({ method: 'GET', url: '/api/admin/reports/financial.csv', headers: auth(adminToken) });
    expect(csv.statusCode, csv.body.slice(0, 200)).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.split('\n')[0]).toContain('order_number,created_at,delivered_at');
    expect(csv.body).toContain('ZE-SEED-0001');

    const audit = await app.inject({ method: 'GET', url: '/api/admin/audit', headers: auth(adminToken) });
    expect(audit.json().logs.some((l: any) => l.action === 'restaurant.approve')).toBe(true);
    expect(ctx.db.dialect).toBe('pglite');
  });
});
