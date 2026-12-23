import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { createMemoryDb } from '../src/lib/db.js';
import { generatePaynowHash, parsePaynowPayload, PaynowProvider, verifyPaynowHash, type PaynowFields } from '../src/services/payments/paynow.js';

const KEY = 'test-paynow-integration-key';

let app: FastifyInstance;
let config: AppConfig;
let tendaiToken = '';
let ownerToken = '';
let failInitiate = false;
let pollStatus = 'Paid';
let lastReference = '';
let lastAmount = '';
const calls: Array<{ url: string; body: string }> = [];

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function signFields(fields: Array<[string, string]>): string {
  const withHash: PaynowFields = [...fields, ['hash', generatePaynowHash(fields, KEY)]];
  return new URLSearchParams(withHash).toString();
}

const mockFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, body });
  if (url === config.paynow.initiateUrl) {
    if (failInitiate) throw new Error('simulated network outage');
    const params = new URLSearchParams(body);
    lastReference = params.get('reference') || '';
    lastAmount = params.get('amount') || '';
    return new Response(
      signFields([
        ['status', 'Ok'],
        ['browserurl', 'https://paynow.test/checkout/abc123'],
        ['pollurl', 'https://paynow.test/poll/abc123'],
        ['paynowreference', 'PN-TEST-0001'],
        ['instructions', 'Approve the payment on your phone.'],
      ]),
      { status: 200, headers: { 'content-type': 'application/x-www-form-urlencoded' } },
    );
  }
  if (url.startsWith('https://paynow.test/poll/')) {
    return new Response(
      signFields([
        ['reference', lastReference],
        ['paynowreference', 'PN-TEST-0001'],
        ['amount', lastAmount],
        ['status', pollStatus],
        ['pollurl', url],
      ]),
      { status: 200, headers: { 'content-type': 'application/x-www-form-urlencoded' } },
    );
  }
  throw new Error(`Unexpected fetch URL in test: ${url}`);
};

async function login(identifier: string, password = 'ZimSuper#2026'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { identifier, password } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
  return res.json().accessToken;
}

async function createOnlineOrder(token: string, method: 'ecocash' | 'card' | 'innbucks') {
  const detail = (await app.inject({ method: 'GET', url: '/api/restaurants/mbuyas-kitchen' })).json();
  const sadza = detail.menu.flatMap((c: any) => c.items).find((i: any) => i.name === 'Sadza neMuriwo');
  const regular = sadza.optionGroups.find((g: any) => g.name === 'Sadza portion').options.find((o: any) => o.name === 'Regular');
  const addresses = (await app.inject({ method: 'GET', url: '/api/me/addresses', headers: auth(token) })).json().addresses;
  const home = addresses.find((a: any) => a.label === 'Home');
  return app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: auth(token),
    payload: { restaurantId: 'rest-mbuya', addressId: home.id, items: [{ menuItemId: sadza.id, quantity: 1, optionIds: [regular.id] }], paymentMethod: method },
  });
}

beforeAll(async () => {
  config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-zaieats-0123456789abcdef',
    ENCRYPTION_KEY: 'test-encryption-key-0123456789abcdef',
    DEV_ECHO_OTP: 'true',
    SEED_DEMO: 'true',
    PAYNOW_INTEGRATION_ID: '1234',
    PAYNOW_INTEGRATION_KEY: KEY,
    PAYNOW_INITIATE_URL: 'https://paynow.test/initiate',
    DISPATCH_SWEEP_MS: '0',
  } as NodeJS.ProcessEnv);
  const paynow = new PaynowProvider(config, mockFetch);
  const db = await createMemoryDb();
  const built = await buildApp({ config, paynow, db });
  app = built.app;
  await built.ctx.db.query("UPDATE restaurants SET is_open_override = TRUE WHERE status = 'approved'");
  tendaiToken = await login('tendai@example.co.zw');
  ownerToken = await login('chido@mbuya.co.zw');
});

afterAll(async () => {
  await app.close();
});

describe('Paynow hash utilities', () => {
  it('matches the documented SHA-512 scheme and rejects tampering', () => {
    const expected = createHash('sha512').update('abc' + 'mykey').digest('hex').toUpperCase();
    expect(generatePaynowHash([['field', 'abc']], 'MYKEY')).toBe(expected);
    const fields: PaynowFields = [
      ['reference', 'ZE-1'],
      ['amount', '10.00'],
      ['status', 'Paid'],
    ];
    fields.push(['hash', generatePaynowHash(fields, KEY)]);
    expect(verifyPaynowHash(fields, KEY)).toBe(true);
    const tampered = fields.map(([k, v]) => (k === 'amount' ? [k, '1.00'] : [k, v])) as PaynowFields;
    expect(verifyPaynowHash(tampered, KEY)).toBe(false);
    expect(parsePaynowPayload('a=hello+world&b=%24&c=x')).toEqual([['a', 'hello world'], ['b', '$'], ['c', 'x']]);
  });
});

describe('Paynow online checkout, webhook and polling', () => {
  it('advertises EcoCash, InnBucks and card as available when configured', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/payments/methods' });
    const methods = res.json().methods;
    for (const id of ['ecocash', 'innbucks', 'card']) {
      const m = methods.find((x: any) => x.id === id);
      expect(m.available, id).toBe(true);
      expect(m.provider).toBe('paynow');
    }
    expect(methods.find((x: any) => x.id === 'zipit').available).toBe(false);
  });

  it('initiates a signed Paynow request and keeps the order pending until a verified webhook', async () => {
    calls.length = 0;
    failInitiate = false;
    const res = await createOnlineOrder(tendaiToken, 'ecocash');
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.paymentError).toBeUndefined();
    expect(body.order.status).toBe('pending_payment');
    expect(body.order.paymentStatus).toBe('pending');
    expect(body.order.payment.status).toBe('pending');
    expect(body.order.payment.redirectUrl).toBe('https://paynow.test/checkout/abc123');
    expect(body.order.payment.instructions).toContain('Approve');
    const orderId = body.order.id;
    const orderNumber = body.order.orderNumber;
    expect(body.order.totalCents).toBe(800);

    // The initiation request carried a valid SHA-512 hash over the encoded fields.
    const initCall = calls.find((c) => c.url === config.paynow.initiateUrl);
    expect(initCall).toBeTruthy();
    const rawPairs: PaynowFields = initCall!.body.split('&').map((pair) => {
      const i = pair.indexOf('=');
      return [pair.slice(0, i), pair.slice(i + 1)];
    });
    const sentHash = rawPairs.find(([k]) => k === 'hash')?.[1];
    expect(sentHash).toBe(generatePaynowHash(rawPairs.filter(([k]) => k !== 'hash'), KEY));
    expect(rawPairs.find(([k]) => k === 'reference')?.[1]).toBe(orderNumber);
    expect(rawPairs.find(([k]) => k === 'amount')?.[1]).toBe('8.00');

    // Restaurant cannot see an unpaid online order yet.
    const before = await app.inject({ method: 'GET', url: '/api/restaurant/orders?status=new', headers: auth(ownerToken) });
    expect(before.json().orders.some((o: any) => o.id === orderId)).toBe(false);

    // Tampered webhook is rejected and leaves the order untouched.
    const tampered = signFields([['reference', orderNumber], ['paynowreference', 'PN-TEST-0001'], ['amount', '8.00'], ['status', 'Paid'], ['pollurl', 'https://paynow.test/poll/abc123']]);
    const tamperedFields = parsePaynowPayload(tampered).map(([k, v]) => (k === 'amount' ? [k, '1.00'] : [k, v])) as PaynowFields;
    const tamperedRes = await app.inject({ method: 'POST', url: '/api/payments/paynow/webhook', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(tamperedFields).toString() });
    expect(tamperedRes.statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order.status).toBe('pending_payment');

    // Valid webhook marks the payment paid and releases the order to the restaurant.
    const webhookBody = signFields([['reference', orderNumber], ['paynowreference', 'PN-TEST-0001'], ['amount', '8.00'], ['status', 'Paid'], ['pollurl', 'https://paynow.test/poll/abc123']]);
    const webhook = await app.inject({ method: 'POST', url: '/api/payments/paynow/webhook', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: webhookBody });
    expect(webhook.statusCode, webhook.body).toBe(200);
    expect(webhook.body).toBe('ok');

    const after = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(after.status).toBe('pending_restaurant');
    expect(after.paymentStatus).toBe('paid');
    expect(after.payment.status).toBe('paid');
    expect(after.events.filter((e: any) => e.type === 'payment_confirmed').length).toBe(1);

    const visible = await app.inject({ method: 'GET', url: '/api/restaurant/orders?status=new', headers: auth(ownerToken) });
    expect(visible.json().orders.some((o: any) => o.id === orderId)).toBe(true);

    // Replaying the webhook is idempotent.
    const replay = await app.inject({ method: 'POST', url: '/api/payments/paynow/webhook', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: webhookBody });
    expect(replay.statusCode).toBe(200);
    const replayed = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(replayed.events.filter((e: any) => e.type === 'payment_confirmed').length).toBe(1);
  });

  it('rejects a hash-valid webhook whose amount does not match, then settles via verified polling', async () => {
    calls.length = 0;
    const res = await createOnlineOrder(tendaiToken, 'card');
    expect(res.statusCode, res.body).toBe(201);
    const order = res.json().order;
    const orderId = order.id;
    const orderNumber = order.orderNumber;
    expect(order.payment.method).toBe('card');
    expect(order.payment.status).toBe('pending');

    const wrongAmount = signFields([['reference', orderNumber], ['paynowreference', 'PN-TEST-0001'], ['amount', '0.01'], ['status', 'Paid'], ['pollurl', 'https://paynow.test/poll/abc123']]);
    const mismatch = await app.inject({ method: 'POST', url: '/api/payments/paynow/webhook', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: wrongAmount });
    expect(mismatch.statusCode).toBe(400);
    let detail = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(detail.status).toBe('pending_payment');
    expect(detail.payment.status).toBe('pending');

    pollStatus = 'Paid';
    const poll = await app.inject({ method: 'POST', url: `/api/payments/${order.payment.id}/poll`, headers: auth(tendaiToken) });
    expect(poll.statusCode, poll.body).toBe(200);
    expect(poll.json().payment.status).toBe('paid');
    detail = (await app.inject({ method: 'GET', url: `/api/orders/${orderId}`, headers: auth(tendaiToken) })).json().order;
    expect(detail.status).toBe('pending_restaurant');
    expect(detail.paymentStatus).toBe('paid');
  });

  it('does not fake success when the provider is unreachable; the customer can retry', async () => {
    failInitiate = true;
    const res = await createOnlineOrder(tendaiToken, 'ecocash');
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.paymentError).toContain('simulated network outage');
    expect(body.order.status).toBe('pending_payment');
    expect(body.order.paymentStatus).toBe('failed');
    expect(body.order.payment.status).toBe('failed');
    const orderId = body.order.id;

    failInitiate = false;
    const retry = await app.inject({ method: 'POST', url: `/api/orders/${orderId}/pay`, headers: auth(tendaiToken) });
    expect(retry.statusCode, retry.body).toBe(200);
    expect(retry.json().payment.status).toBe('pending');
    expect(retry.json().payment.redirectUrl).toBe('https://paynow.test/checkout/abc123');
    expect(retry.json().order.paymentStatus).toBe('pending');
    // Retry uses a new reference so Paynow does not reject a duplicate reference.
    expect(lastReference).toContain('-R2');
  });
});
