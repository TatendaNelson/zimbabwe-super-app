#!/usr/bin/env node
// Zimbabwe Super App end-to-end smoke test.
// Boots the real API on a temporary database (seeded with demo data) and drives a complete
// Harare order through every actor: customer → restaurant → rider → admin finance.
//
// Usage: npm run test:e2e            (uses tsx + source, no build needed)
//        E2E_USE_DIST=1 npm run test:e2e   (runs apps/api/dist/server.js, requires `npm run build`)
//
// Nothing here touches the development database: DATA_DIR points at a throwaway temp folder.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = resolve(root, 'apps/api');
const PORT = 3900 + Math.floor(Math.random() * 80);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = mkdtempSync(join(tmpdir(), 'zaieats-e2e-'));
const DEMO_PASSWORD = 'ZimSuper#2026';
const useDist = process.env.E2E_USE_DIST === '1' && existsSync(resolve(apiDir, 'dist/server.js'));

/* ------------------------------- tiny harness ------------------------------ */

const results = [];
let currentStep = '';
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function eq(actual, expected, message) {
  if (actual !== expected) throw new Error(`${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

async function step(name, fn) {
  currentStep = name;
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    results.push({ name, ok: false, ms: Date.now() - started, error: err.message });
    console.log(`  ✗ ${name}\n      ${err.message}`);
  }
}

/* --------------------------------- server ---------------------------------- */

let serverLog = '';
let server;

function startServer() {
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR,
    APP_URL: BASE,
    API_PUBLIC_URL: BASE,
    CORS_ORIGINS: BASE,
    JWT_SECRET: 'e2e-smoke-jwt-secret-that-is-long-enough-0123456789',
    ENCRYPTION_KEY: 'e2e-smoke-encryption-key-long-enough-0123456789',
    DEV_ECHO_OTP: 'true',
    SEED_DEMO: 'true',
    RATE_LIMIT_MAX: '5000',
    LOG_LEVEL: 'warn',
    DISPATCH_SWEEP_MS: '600000',
  };
  delete env.DATABASE_URL; // force the throwaway PGlite database in DATA_DIR
  delete env.REDIS_URL;

  if (useDist) {
    server = spawn(process.execPath, [resolve(apiDir, 'dist/server.js')], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  } else {
    const tsxCli = resolve(root, 'node_modules/tsx/dist/cli.mjs');
    if (!existsSync(tsxCli)) throw new Error('tsx is not installed. Run `npm install` first.');
    server = spawn(process.execPath, [tsxCli, 'src/server.ts'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  server.stdout.on('data', (d) => (serverLog += d.toString()));
  server.stderr.on('data', (d) => (serverLog += d.toString()));
  server.on('exit', (code) => {
    if (code && code !== 0) serverLog += `\n[server exited with code ${code}]`;
  });
}

async function waitForHealth(timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* not up yet */
    }
    if (server.exitCode !== null) throw new Error(`API exited early (code ${server.exitCode}).\n${serverLog.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`API did not become healthy in ${timeoutMs}ms.\n${serverLog.slice(-2000)}`);
}

/* ---------------------------------- http ----------------------------------- */

async function call(method, path, { token, body, headers = {}, raw = false } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: raw ? '*/*' : 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data, text, headers: res.headers };
}

async function expectOk(promise, what) {
  const res = await promise;
  if (!res.ok) throw new Error(`${what} failed with ${res.status}: ${res.text.slice(0, 300)}`);
  return res.data;
}

async function login(identifier, password = DEMO_PASSWORD) {
  const res = await call('POST', '/api/auth/login', { body: { identifier, password } });
  if (!res.ok) throw new Error(`Login failed for ${identifier}: ${res.status} ${res.text.slice(0, 200)}`);
  return { ...res.data, token: res.data.accessToken };
}

/* ---------------------------------- flow ----------------------------------- */

const state = {};

async function main() {
  console.log(`\nZimbabwe Super App E2E smoke test · ${useDist ? 'built server (dist)' : 'tsx source'} · ${BASE}\n`);
  startServer();
  const health = await waitForHealth();
  console.log(`API healthy: database=${health.database}\n`);

  await step('health, public config and payment methods are served', async () => {
    eq(health.status, 'ok', 'health status');
    const cfg = await expectOk(call('GET', '/api/config', { raw: true }), 'GET /api/config');
    assert(cfg.brand?.name === 'Zimbabwe Super App' || cfg.brand?.tagline || cfg.paynowConfigured !== undefined, 'config payload looks wrong');
    const methods = await expectOk(call('GET', '/api/payments/methods'), 'GET /api/payments/methods');
    assert(Array.isArray(methods.methods) && methods.methods.length > 0, 'no payment methods returned');
    const cash = methods.methods.find((m) => m.id === 'cash');
    assert(cash && cash.available === true, 'cash on delivery must always be available');
    for (const m of methods.methods) {
      if (!m.available) assert(typeof m.reason === 'string' && m.reason.length > 0, `unavailable method ${m.id} must explain why`);
    }
    state.methods = methods.methods;
  });

  await step('customer signs up, verifies phone OTP and receives a session', async () => {
    const phone = '+263771234567';
    const reg = await call('POST', '/api/auth/register', {
      body: { fullName: 'Rudo Smoke', phone, email: 'rudo.smoke@example.co.zw', password: 'SmokeTest#2026' },
    });
    eq(reg.status, 201, 'register status');
    assert(reg.data.devCode && /^\d{6}$/.test(reg.data.devCode), 'dev OTP code should be echoed in development');
    const verified = await expectOk(
      call('POST', '/api/auth/verify-otp', { body: { phone, code: reg.data.devCode, purpose: 'verify_phone' } }),
      'verify OTP',
    );
    assert(verified.accessToken, 'no access token after OTP verification');
    eq(verified.user.role, 'customer', 'new user role');
    eq(verified.user.phoneVerified, true, 'phone verified flag');
    state.customer = { token: verified.accessToken, user: verified.user, phone };
    // Refresh-cookie session must work for the browser flow.
    const me = await expectOk(call('GET', '/api/auth/me', { token: state.customer.token }), 'GET /api/auth/me');
    eq(me.user.id, verified.user.id, 'session user id');
  });

  await step('customer adds a Harare delivery address with a landmark', async () => {
    const cities = await expectOk(call('GET', '/api/cities', { raw: true }), 'GET /api/cities');
    const harare = cities.cities.find((c) => c.slug === 'harare');
    assert(harare && harare.isActive, 'Harare must be an active city');
    state.harare = harare;
    const address = await expectOk(
      call('POST', '/api/me/addresses', {
        token: state.customer.token,
        body: {
          label: 'Home',
          cityId: harare.id,
          suburb: 'Avondale',
          street: '12 King George Road',
          landmark: 'Opposite Avondale Shops',
          instructions: 'Green gate, ring the bell',
          lat: -17.8015,
          lng: 31.0385,
          isDefault: true,
        },
      }),
      'create address',
    );
    assert(address.address?.id || address.id, 'no address id returned');
    state.addressId = address.address?.id || address.id;
  });

  await step('storefront lists open Harare restaurants with menus', async () => {
    const owner = await login('chido@mbuya.co.zw');
    await expectOk(call('PATCH', '/api/restaurant/me', { token: owner.token, body: { isOpenOverride: true } }), 'force restaurant open');
    state.owner = owner;

    const list = await expectOk(call('GET', '/api/restaurants?city=harare&lat=-17.8015&lng=31.0385', { raw: true }), 'GET /api/restaurants');
    assert(Array.isArray(list.restaurants) && list.restaurants.length >= 3, 'expected seeded restaurants in Harare');
    const mbuya = list.restaurants.find((r) => r.slug === 'mbuyas-kitchen');
    assert(mbuya && mbuya.isOpen === true, 'Mbuya\'s Kitchen should be open and listed');
    assert(mbuya.deliversTo === true, 'Mbuya\'s Kitchen should deliver to Avondale');
    assert(typeof mbuya.deliveryFeeCents === 'number' && mbuya.deliveryFeeCents > 0, 'restaurant card should include a delivery fee for the customer location');

    const detail = await expectOk(call('GET', '/api/restaurants/mbuyas-kitchen?lat=-17.8015&lng=31.0385', { raw: true }), 'GET restaurant detail');
    assert(detail.restaurant?.id, 'restaurant detail missing id');
    assert(Array.isArray(detail.menu) && detail.menu.length > 0, 'menu should have categories');
    const available = detail.menu.flatMap((c) => c.items).filter((i) => i.isAvailable);
    // Prefer a dish with no options, or only optional groups that can be skipped.
    const item =
      available.find((i) => i.optionGroups.length === 0) ||
      available.find((i) => i.optionGroups.every((g) => !g.required && (g.minSelect || 0) === 0));
    assert(item, 'no simple available menu item found');
    state.restaurant = detail.restaurant;
    state.menuItem = item;
    assert(Array.isArray(detail.vouchers), 'vouchers array missing');
  });

  await step('quote and order creation apply transparent pricing', async () => {
    const items = [{ menuItemId: state.menuItem.id, quantity: 2, specialInstructions: 'No chilli please' }];
    const quoteRes = await expectOk(
      call('POST', '/api/orders/quote', {
        token: state.customer.token,
        body: { restaurantId: state.restaurant.id, addressId: state.addressId, items },
      }),
      'quote order',
    );
    const quote = quoteRes.quote;
    assert(
      quote.subtotalCents === state.menuItem.priceCents * 2,
      `subtotal should equal 2 × item price (expected ${state.menuItem.priceCents * 2}, got ${quote.subtotalCents})`,
    );
    assert(quote.deliveryFeeCents > 0, 'delivery fee should be charged');
    eq(quote.totalCents, quote.subtotalCents + quote.deliveryFeeCents - (quote.discountCents || 0), 'total = subtotal + delivery − discount');
    assert(quote.commissionRate > 0 && quote.commissionRate <= 0.5, 'commission rate should be a sensible fraction (0–50%)');
    assert(quote.commissionCents === Math.round(quote.subtotalCents * quote.commissionRate), 'commission should be subtotal × rate');
    eq(quote.restaurantPayoutCents, quote.subtotalCents - quote.commissionCents, 'restaurant payout = subtotal − commission');

    const created = await call('POST', '/api/orders', {
      token: state.customer.token,
      body: { restaurantId: state.restaurant.id, addressId: state.addressId, items, paymentMethod: 'cash', customerNote: 'Call when outside' },
    });
    eq(created.status, 201, 'create order status');
    const order = created.data.order;
    assert(order?.id, 'order id missing');
    eq(order.status, 'pending_restaurant', 'cash order should go straight to the kitchen');
    eq(order.paymentMethod, 'cash', 'payment method');
    eq(order.paymentStatus, 'unpaid', 'cash order is unpaid until delivery');
    assert(/^ZE-/.test(order.orderNumber), 'order number should use the ZE- prefix');
    state.order = order;
  });

  await step('online payment methods are never faked when no provider is configured', async () => {
    const online = state.methods.filter((m) => m.id !== 'cash');
    const available = online.filter((m) => m.available);
    if (available.length === 0) {
      // Unconfigured providers must refuse to create an order instead of pretending it was paid.
      const attempt = await call('POST', '/api/orders', {
        token: state.customer.token,
        body: {
          restaurantId: state.restaurant.id,
          addressId: state.addressId,
          items: [{ menuItemId: state.menuItem.id, quantity: 1 }],
          paymentMethod: 'ecocash',
        },
      });
      assert(!attempt.ok, 'ecocash order must be rejected while Paynow is not configured');
      assert(attempt.status === 400 || attempt.status === 409 || attempt.status === 503, `unexpected status ${attempt.status}`);
    } else {
      console.log('      (Paynow is configured in this environment — skipping the unconfigured-provider check)');
    }
  });

  await step('restaurant accepts the order, sets prep time and marks it ready', async () => {
    const list = await expectOk(call('GET', '/api/restaurant/orders?status=new', { token: state.owner.accessToken }), 'list new orders');
    const found = list.orders.find((o) => o.id === state.order.id);
    assert(found, 'new order not visible in the kitchen board');
    const accepted = await expectOk(
      call('POST', `/api/restaurant/orders/${state.order.id}/accept`, { token: state.owner.accessToken, body: { prepMinutes: 15 } }),
      'accept order',
    );
    eq(accepted.order.status, 'preparing', 'status after accept');
    eq(accepted.order.estimatedPrepMinutes, 15, 'estimated prep minutes');
    const ready = await expectOk(call('POST', `/api/restaurant/orders/${state.order.id}/ready`, { token: state.owner.accessToken }), 'mark ready');
    eq(ready.order.status, 'ready_for_pickup', 'status after ready');
  });

  await step('rider goes online, receives the dispatch offer and accepts it', async () => {
    const driver = await login('tapiwa@rider.co.zw');
    state.driver = driver;
    await expectOk(
      call('POST', '/api/driver/status', { token: driver.accessToken, body: { isOnline: true, lat: -17.8292, lng: 31.0522 } }),
      'go online',
    );
    const offers = await expectOk(call('GET', '/api/driver/offers', { token: driver.accessToken }), 'list offers');
    const offer = offers.offers.find((o) => o.orderId === state.order.id);
    assert(offer, 'no dispatch offer for the ready order');
    assert(typeof offer.deliveryId === 'string' && offer.expiresAt, 'offer should include deliveryId and expiry');
    assert(typeof offer.driverPayCents === 'number' && offer.driverPayCents > 0, 'offer should show rider pay');
    state.offer = offer;
    const accepted = await expectOk(call('POST', `/api/driver/offers/${offer.deliveryId}/accept`, { token: driver.accessToken }), 'accept offer');
    eq(accepted.status, 'accepted', 'offer accept status');
    assert(accepted.active && accepted.active.deliveryId === offer.deliveryId, 'active delivery should be returned after accepting');
    state.deliveryId = offer.deliveryId;
  });

  await step('rider collects and delivers only with the customer’s 4-digit code', async () => {
    const { token } = state.driver;
    // Picking up before the order is ready is impossible; it is ready now.
    await expectOk(call('POST', `/api/driver/deliveries/${state.deliveryId}/arrived`, { token }), 'mark arrived');
    await expectOk(call('POST', `/api/driver/deliveries/${state.deliveryId}/picked-up`, { token }), 'mark picked up');

    const detail = await expectOk(call('GET', `/api/orders/${state.order.id}`, { token: state.customer.token }), 'customer order detail');
    eq(detail.order.status, 'out_for_delivery', 'order status after pickup');
    assert(detail.order.deliveryCode && /^\d{4}$/.test(detail.order.deliveryCode), 'customer should see a 4-digit delivery code');
    eq(detail.order.driver.id, state.driver.user.id, 'driver assigned to order');

    const wrong = await call('POST', `/api/driver/deliveries/${state.deliveryId}/complete`, { token, body: { code: '0000' } });
    assert(!wrong.ok && (wrong.data?.code === 'INVALID_DELIVERY_CODE' || wrong.status === 400), 'wrong delivery code must be rejected');

    await expectOk(call('POST', `/api/driver/deliveries/${state.deliveryId}/complete`, { token, body: { code: detail.order.deliveryCode } }), 'complete delivery');
    const after = await expectOk(call('GET', `/api/orders/${state.order.id}`, { token: state.customer.token }), 'order detail after delivery');
    eq(after.order.status, 'delivered', 'order status after delivery');
    eq(after.order.paymentStatus, 'paid', 'cash order should be marked paid on delivery');
    assert(after.order.deliveredAt, 'deliveredAt should be set');

    const earnings = await expectOk(call('GET', '/api/driver/earnings', { token }), 'driver earnings');
    assert(earnings.earnings.todayCents >= offerPay(state.offer), 'rider earnings should include this delivery');
  });

  await step('customer rates the restaurant and rider; notifications were recorded', async () => {
    const review = await expectOk(
      call('POST', `/api/orders/${state.order.id}/review`, {
        token: state.customer.token,
        body: { restaurantRating: 5, driverRating: 5, restaurantComment: 'Hot, fast and delicious.', driverComment: 'Very polite rider.' },
      }),
      'submit review',
    );
    assert(review.review?.id || review.id || review.ok, 'review response missing');
    const notes = await expectOk(call('GET', '/api/me/notifications', { token: state.customer.token }), 'notifications');
    assert(Array.isArray(notes.notifications) && notes.notifications.length >= 2, 'customer should have order notifications');
    const history = await expectOk(call('GET', '/api/driver/history', { token: state.driver.token }), 'driver history');
    assert(history.deliveries.some((d) => d.orderId === state.order.id && d.status === 'delivered'), 'delivery should appear in rider history');
  });

  await step('role-based access control blocks cross-portal requests', async () => {
    const asCustomer = await call('GET', '/api/admin/overview', { token: state.customer.token });
    eq(asCustomer.status, 403, 'customer calling admin endpoint');
    const asDriver = await call('GET', '/api/restaurant/orders', { token: state.driver.token });
    eq(asDriver.status, 403, 'driver calling restaurant endpoint');
    const anon = await call('GET', '/api/orders');
    eq(anon.status, 401, 'anonymous order list');
    const asOwner = await call('GET', '/api/admin/ledger', { token: state.owner.token });
    eq(asOwner.status, 403, 'restaurant owner calling admin endpoint');
  });

  await step('admin sees the order in the ledger with balanced double-entry postings', async () => {
    const admin = await login('admin@zaieats.co.zw');
    state.admin = admin;

    const overview = await expectOk(call('GET', '/api/admin/overview', { token: admin.accessToken }), 'admin overview');
    assert(overview.metrics.totalOrders >= 1, 'overview should count orders');
    assert(overview.metrics.monthGmvCents >= state.order.totalCents, 'month GMV should include our order');

    const ledger = await expectOk(call('GET', '/api/admin/ledger?limit=50', { token: admin.accessToken }), 'admin ledger');
    const tx = ledger.transactions.find((t) => t.orderId === state.order.id && t.type === 'order_sale');
    assert(tx, 'ledger transaction for the delivered order not found');
    const debits = tx.entries.filter((e) => e.direction === 'debit').reduce((s, e) => s + e.amountCents, 0);
    const credits = tx.entries.filter((e) => e.direction === 'credit').reduce((s, e) => s + e.amountCents, 0);
    eq(debits, credits, 'ledger transaction must balance (debits = credits)');
    const clearing = tx.entries.find((e) => e.account === 'payment_clearing');
    assert(clearing && clearing.direction === 'debit', 'ledger should debit payment clearing');
    eq(clearing.amountCents, state.order.totalCents, 'payment clearing debit should equal the order total');
    const accounts = new Set(tx.entries.map((e) => e.account));
    for (const required of ['payment_clearing', 'restaurant_payable', 'driver_payable', 'platform_commission']) {
      assert(accounts.has(required), `ledger missing account ${required}`);
    }
    const payable = tx.entries.find((e) => e.account === 'restaurant_payable');
    eq(payable.amountCents, state.order.restaurantPayoutCents, 'restaurant payable equals restaurant payout');
    eq(payable.payoutStatus, 'pending', 'restaurant payable should start pending');
    assert(typeof ledger.revenue.grossCommissionCents === 'number' && typeof ledger.revenue.netRevenueCents === 'number', 'revenue summary missing');
  });

  await step('admin settles rider and restaurant payouts, clearing pending ledger entries', async () => {
    const admin = state.admin.accessToken;
    const payouts = await expectOk(call('GET', '/api/admin/payouts', { token: admin }), 'admin payouts');
    const driverPending = payouts.pending.find((p) => p.partyType === 'driver' && p.partyId === state.driver.user.id);
    const restaurantPending = payouts.pending.find((p) => p.partyType === 'restaurant' && p.partyId === state.restaurant.id);
    assert(driverPending && driverPending.amountCents >= state.offer.driverPayCents, 'rider pending payout missing');
    assert(restaurantPending && restaurantPending.amountCents >= state.order.restaurantPayoutCents, 'restaurant pending payout missing');

    const paidDriver = await expectOk(
      call('POST', '/api/admin/payouts', { token: admin, body: { partyType: 'driver', partyId: state.driver.user.id, reference: 'E2E-RIDER-001', notes: 'Smoke test payout' } }),
      'pay rider',
    );
    assert(paidDriver.payout?.id || paidDriver.ok || paidDriver.id, 'payout response missing');
    await expectOk(
      call('POST', '/api/admin/payouts', { token: admin, body: { partyType: 'restaurant', partyId: state.restaurant.id, reference: 'E2E-REST-001' } }),
      'pay restaurant',
    );

    const after = await expectOk(call('GET', '/api/admin/ledger?limit=50', { token: admin }), 'ledger after payout');
    const tx = after.transactions.find((t) => t.orderId === state.order.id && t.type === 'order_sale');
    const driverEntry = tx.entries.find((e) => e.account === 'driver_payable');
    const restaurantEntry = tx.entries.find((e) => e.account === 'restaurant_payable');
    eq(driverEntry.payoutStatus, 'paid', 'rider payable should be marked paid');
    eq(restaurantEntry.payoutStatus, 'paid', 'restaurant payable should be marked paid');
    const history = await expectOk(call('GET', '/api/admin/payouts', { token: admin }), 'payout history');
    assert(history.payouts.some((p) => p.reference === 'E2E-RIDER-001'), 'payout history should include the rider payout reference');
  });

  await step('admin exports the financial CSV and the audit log records sensitive actions', async () => {
    const admin = state.admin.accessToken;
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const csv = await call('GET', `/api/admin/reports/financial.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { token: admin, raw: true });
    eq(csv.status, 200, 'CSV export status');
    assert(/text\/csv/.test(csv.headers.get('content-type') || ''), 'CSV content type');
    const lines = csv.text.trim().split(/\r?\n/);
    assert(lines[0].startsWith('order_number,created_at'), 'CSV header row');
    const row = lines.find((l) => l.startsWith(`${state.order.orderNumber},`));
    assert(row, 'CSV should include our order');
    const cols = row.split(',');
    eq(cols[13], (state.order.totalCents / 100).toFixed(2), 'CSV total column');

    const audit = await expectOk(call('GET', '/api/admin/audit', { token: admin }), 'audit log');
    const actions = audit.logs.map((l) => l.action);
    assert(actions.includes('payout.paid'), 'audit log should contain payout.paid');
    assert(actions.includes('report.financial_export'), 'audit log should contain report.financial_export');
    const payoutLog = audit.logs.find((l) => l.action === 'payout.paid');
    assert(payoutLog.actorName && payoutLog.entityId, 'audit entry should record actor and entity');
  });

  await step('complaint can be filed by the customer and resolved by support', async () => {
    const complaint = await expectOk(
      call('POST', '/api/me/complaints', {
        token: state.customer.token,
        body: { orderId: state.order.id, subject: 'Missing drink', description: 'The mango juice was not in the bag, everything else was great.', category: 'missing_item' },
      }),
      'create complaint',
    );
    const complaintId = complaint.complaint?.id || complaint.id;
    assert(complaintId, 'complaint id missing');
    const resolved = await expectOk(
      call('PATCH', `/api/admin/complaints/${complaintId}`, {
        token: state.admin.accessToken,
        body: { status: 'resolved', resolutionNote: 'Apologised and credited the customer.' },
      }),
      'resolve complaint',
    );
    assert(resolved.ok, 'complaint update should return ok');
  });

  await step('admin configuration and cities endpoints respond for the ops console', async () => {
    const admin = state.admin.accessToken;
    const cfg = await expectOk(call('GET', '/api/admin/config-status', { token: admin }), 'config status');
    assert(typeof cfg.environment === 'string' && typeof cfg.paynow.configured === 'boolean', 'config status shape');
    assert(cfg.pricing && typeof cfg.pricing.defaultCommissionRate === 'number', 'pricing defaults missing');
    const cities = await expectOk(call('GET', '/api/admin/cities', { token: admin }), 'admin cities');
    assert(cities.cities.some((c) => c.slug === 'harare' && Array.isArray(c.zones) && c.zones.length > 0), 'Harare should have delivery zones');
    const vouchers = await expectOk(call('GET', '/api/admin/vouchers', { token: admin }), 'admin vouchers');
    assert(Array.isArray(vouchers.vouchers) && vouchers.vouchers.length > 0, 'seeded vouchers expected');
  });

  await step('five service verticals and a parcel/courier job on the shared rider network', async () => {
    const verticals = await expectOk(call('GET', '/api/verticals'), 'GET /api/verticals');
    eq(verticals.verticals.length, 5, 'service verticals count');
    const groceries = await expectOk(call('GET', '/api/restaurants?vertical=groceries'), 'groceries catalogue');
    assert(groceries.restaurants.length >= 2 && groceries.restaurants.every((r) => r.vertical === 'groceries'), 'groceries vertical filter');

    const parcelBody = {
      pickupAddress: 'Eastgate Mall, Robert Mugabe Road, Harare Central',
      pickupLat: -17.8295,
      pickupLng: 31.052,
      addressId: state.addressId,
      parcelSize: 'small',
      description: 'Sealed A4 documents',
    };
    const quote = await expectOk(call('POST', '/api/parcels/quote', { token: state.customer.token, body: parcelBody }), 'parcel quote');
    assert(quote.quote.totalCents > 0 && quote.quote.distanceKm > 0, 'parcel quote must include positive distance and total');
    const parcel = await expectOk(call('POST', '/api/parcels', { token: state.customer.token, body: { ...parcelBody, paymentMethod: 'cash' } }), 'create parcel order');
    eq(parcel.order.vertical, 'parcel', 'parcel order vertical');
    eq(parcel.order.status, 'ready_for_pickup', 'parcel dispatched without a merchant prep step');
    const offers = await expectOk(call('GET', '/api/driver/offers', { token: state.driver.token }), 'driver offers after parcel request');
    assert(offers.offers.some((o) => o.orderId === parcel.order.id), 'parcel job should be offered to the online driver');
  });

  await step('built web app is served from the API origin when available', async () => {
    if (!existsSync(resolve(root, 'apps/web/dist/index.html'))) {
      console.log('      (apps/web/dist not built — skipping single-origin SPA check)');
      return;
    }
    const home = await fetch(`${BASE}/`);
    eq(home.status, 200, 'GET / status');
    const html = await home.text();
    assert(/<div id="root">/.test(html) && /Zimbabwe Super App/.test(html), 'index.html should be the built SPA shell');
    const deep = await fetch(`${BASE}/orders/does-not-exist`);
    eq(deep.status, 200, 'SPA fallback status for client-side route');
    assert(/<div id="root">/.test(await deep.text()), 'SPA fallback should return index.html');
    const missingApi = await call('GET', '/api/definitely-not-a-route');
    eq(missingApi.status, 404, 'unknown API route must stay a JSON 404');
    eq(missingApi.data?.code, 'NOT_FOUND', 'unknown API route error code');
    const manifest = await fetch(`${BASE}/manifest.webmanifest`);
    eq(manifest.status, 200, 'manifest status');
    const icon = await fetch(`${BASE}/icons/icon-192.png`);
    eq(icon.status, 200, 'PWA icon status');
    eq(icon.headers.get('content-type'), 'image/png', 'PWA icon content type');
  });
}

function offerPay(offer) {
  return offer.driverPayCents;
}

/* ---------------------------------- run ------------------------------------ */

main()
  .catch((err) => {
    failed += 1;
    console.error(`\nFatal error during "${currentStep}": ${err.message}\n`);
    if (serverLog) console.error(serverLog.slice(-3000));
  })
  .finally(async () => {
    if (server && server.exitCode === null) {
      server.kill();
      await new Promise((r) => setTimeout(r, 600));
      if (server.exitCode === null) server.kill('SIGKILL');
    }
    try {
      rmSync(DATA_DIR, { recursive: true, force: true });
    } catch {
      /* temp dir cleanup is best-effort */
    }
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${passed}/${results.length} steps passed${failed ? ` · ${failed} failed` : ' · all good'}`);
    if (failed) {
      console.log('\nRecent server log:\n' + serverLog.slice(-2500));
      process.exitCode = 1;
    }
  });
