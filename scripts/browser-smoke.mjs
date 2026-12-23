#!/usr/bin/env node
// Zimbabwe Super App browser smoke test.
// Boots the real API (throwaway database, demo seed) which also serves the built web app
// (apps/web/dist), then drives real Chrome through all four portals:
//   customer (login → browse → add to basket → cash checkout → live tracking)
//   restaurant (accept order → mark ready)
//   rider (go online → accept offer → arrive → pickup → complete with the customer's code)
//   admin (every console page renders without errors)
//
// Usage: npm run build && node scripts/browser-smoke.mjs
// Requires Chrome or Edge installed (set CHROME_PATH to override).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = resolve(root, 'apps/api');
const distIndex = resolve(root, 'apps/web/dist/index.html');
const shotsDir = resolve(root, 'data/screenshots');
const PORT = 4040 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = mkdtempSync(join(tmpdir(), 'zaieats-browser-'));
const PASSWORD = 'ZimSuper#2026';

if (!existsSync(distIndex)) {
  console.error('apps/web/dist is missing. Run `npm run build` first.');
  process.exit(1);
}

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge binary found. Set CHROME_PATH and try again.');
  process.exit(1);
}

/* ------------------------------- tiny harness ------------------------------ */

const results = [];
let currentStep = '';
let failed = 0;
const consoleErrors = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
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
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✗ ${name}\n      ${String(err.message).split('\n')[0]}`);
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
    JWT_SECRET: 'browser-smoke-jwt-secret-that-is-long-enough-0123456789',
    ENCRYPTION_KEY: 'browser-smoke-encryption-key-long-enough-0123456789',
    DEV_ECHO_OTP: 'true',
    SEED_DEMO: 'true',
    RATE_LIMIT_MAX: '8000',
    LOG_LEVEL: 'warn',
    DISPATCH_SWEEP_MS: '600000',
  };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  const tsxCli = resolve(root, 'node_modules/tsx/dist/cli.mjs');
  server = spawn(process.execPath, [tsxCli, 'src/server.ts'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => (serverLog += d.toString()));
  server.stderr.on('data', (d) => (serverLog += d.toString()));
}

async function waitForHealth(timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    if (server.exitCode !== null) throw new Error(`API exited early.\n${serverLog.slice(-1500)}`);
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`API did not become healthy.\n${serverLog.slice(-1500)}`);
}

/* --------------------------------- helpers --------------------------------- */

function watch(page, label) {
  page.on('pageerror', (err) => consoleErrors.push(`[${label}] pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Anonymous visitors get a 401 from /api/auth/refresh on first load — that is expected.
    if (/status of 40[13]/.test(text)) return;
    consoleErrors.push(`[${label}] console: ${text}`);
  });
}

async function shot(page, name) {
  await page.screenshot({ path: join(shotsDir, name), fullPage: false });
}

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Phone number or email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
}

/* ---------------------------------- flow ----------------------------------- */

const state = {};

async function main() {
  mkdirSync(shotsDir, { recursive: true });
  console.log(`\nZimbabwe Super App browser smoke test · ${BASE} · Chrome: ${executablePath}\n`);
  startServer();
  await waitForHealth();

  // Make sure the demo kitchen is open regardless of the time of day.
  const ownerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'chido@mbuya.co.zw', password: PASSWORD }),
  }).then((r) => r.json());
  await fetch(`${BASE}/api/restaurant/me`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerLogin.accessToken}` },
    body: JSON.stringify({ isOpenOverride: true }),
  });

  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    /* ------------------------------ customer ------------------------------ */
    const customerCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const customer = await customerCtx.newPage();
    watch(customer, 'customer');

    await step('customer signs in through the login form', async () => {
      await login(customer, 'tendai@example.co.zw');
      await customer.getByRole('button', { name: 'Account menu' }).waitFor({ timeout: 15_000 });
      const url = new URL(customer.url());
      assert(url.pathname === '/', `expected to land on home after login, got ${url.pathname}`);
    });

    await step('home page lists Harare kitchens and a card opens the storefront', async () => {
      await customer.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await customer.getByRole('heading', { name: 'Merchants worth ordering from' }).waitFor({ timeout: 20_000 });
      // The list renders after the /api/restaurants call resolves; wait for real cards.
      const cards = customer.locator('a[href^="/restaurant/"]');
      await cards.first().waitFor({ timeout: 20_000 });
      await customer.waitForFunction(() => document.querySelectorAll('a[href^="/restaurant/"]').length >= 3, null, { timeout: 20_000 });
      const count = await cards.count();
      assert(count >= 3, `expected several restaurant cards, found ${count}`);
      await shot(customer, '01-home.png');
      await cards.first().click();
      await customer.waitForURL(/\/restaurant\/[a-z0-9-]+/, { timeout: 15_000 });
      await customer.locator('h1').first().waitFor({ timeout: 15_000 });
    });

    await step('service verticals filter merchants and parcel courier quote renders', async () => {
      await customer.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await customer.getByRole('heading', { name: 'One app, everyday needs' }).waitFor({ timeout: 20_000 });
      const verticals = await fetch(`${BASE}/api/verticals`).then((r) => r.json());
      assert(verticals.verticals.length === 5, `expected 5 service verticals, got ${verticals.verticals.length}`);
      await customer.goto(`${BASE}/?vertical=groceries`, { waitUntil: 'domcontentloaded' });
      await customer.getByRole('heading', { name: 'Groceries near you' }).waitFor({ timeout: 20_000 });
      await customer.locator('a[href^="/restaurant/"]').first().waitFor({ timeout: 20_000 });
      await shot(customer, '01b-groceries.png');
      await customer.goto(`${BASE}/parcel`, { waitUntil: 'domcontentloaded' });
      await customer.getByRole('heading', { name: 'Send it across Harare today.' }).waitFor({ timeout: 20_000 });
      await customer.getByText('Route distance').first().waitFor({ timeout: 20_000 });
      await shot(customer, '01c-parcel.png');
    });

    await step('customer adds a dish to the basket', async () => {
      await customer.goto(`${BASE}/restaurant/mbuyas-kitchen`, { waitUntil: 'domcontentloaded' });
      await customer.locator('h1', { hasText: 'Mbuya' }).waitFor({ timeout: 20_000 });
      await shot(customer, '02-restaurant.png');

      const addButtons = customer.locator('button[aria-label^="Add "]');
      const total = await addButtons.count();
      assert(total > 0, 'no add-to-basket buttons found on the menu');
      let added = false;
      for (let i = 0; i < Math.min(total, 18) && !added; i++) {
        const btn = addButtons.nth(i);
        if (!(await btn.isVisible().catch(() => false))) continue;
        await btn.click({ timeout: 4000 }).catch(() => {});
        await customer.waitForTimeout(400);
        const dialog = customer.locator('[role="dialog"]');
        if (await dialog.count()) {
          // This dish needs choices — close the customiser and try a simpler dish.
          await customer.keyboard.press('Escape');
          await customer.waitForTimeout(250);
          if (await dialog.count()) {
            const close = dialog.locator('button[aria-label="Close"]');
            if (await close.count()) await close.first().click().catch(() => {});
            await customer.waitForTimeout(250);
          }
          continue;
        }
        const label = await customer.locator('button[aria-label^="Basket,"]').first().getAttribute('aria-label');
        if (label && !/,\s*0 items/.test(label)) added = true;
      }
      assert(added, 'could not add any dish to the basket');
    });

    await step('basket drawer leads to checkout and a cash order is placed', async () => {
      await customer.locator('button[aria-label^="Basket,"]').first().click();
      await customer.getByRole('button', { name: 'Go to checkout' }).click();
      await customer.waitForURL(/\/checkout$/, { timeout: 15_000 });

      const placeButton = customer.getByRole('button', { name: /Place order · pay .* cash on delivery/ });
      await placeButton.waitFor({ timeout: 20_000 });
      await customer.waitForTimeout(600);
      await shot(customer, '03-checkout.png');
      assert(await placeButton.isEnabled(), 'place order button is disabled (address, phone verification or quote problem)');
      await placeButton.click();

      await customer.waitForURL(/\/orders\/[a-z0-9-]+/, { timeout: 30_000 });
      const orderLine = customer.locator('p', { hasText: /Order\s+ZE-/ }).first();
      await orderLine.waitFor({ timeout: 20_000 });
      state.orderNumber = (await orderLine.innerText()).replace(/^Order\s+/i, '').trim();
      assert(/^ZE-/.test(state.orderNumber), `unexpected order number: ${state.orderNumber}`);
      await shot(customer, '04-order-tracking.png');
    });

    /* ----------------------------- restaurant ----------------------------- */
    const restaurantCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const restaurant = await restaurantCtx.newPage();
    watch(restaurant, 'restaurant');

    await step('restaurant partner sees the new order, accepts it and marks it ready', async () => {
      await login(restaurant, 'chido@mbuya.co.zw');
      assert(new URL(restaurant.url()).pathname === '/restaurant/orders', `partner landed on ${restaurant.url()}`);
      const card = restaurant.locator('article').filter({ hasText: `#${state.orderNumber}` }).first();
      await card.waitFor({ timeout: 25_000 });
      await shot(restaurant, '05-restaurant-orders.png');

      await card.getByRole('button', { name: 'Accept order' }).click();
      await restaurant.getByRole('button', { name: /^Accept · \d+ min$/ }).click();

      const readyButton = restaurant.getByRole('button', { name: 'Mark as ready for pickup' }).first();
      await readyButton.waitFor({ timeout: 20_000 });
      await readyButton.click();
      await restaurant.getByText('Packed and waiting for the rider to collect.').first().waitFor({ timeout: 20_000 });
      await shot(restaurant, '06-restaurant-ready.png');
    });

    /* -------------------------------- rider -------------------------------- */
    const riderCtx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      geolocation: { latitude: -17.8292, longitude: 31.0522 },
      permissions: ['geolocation'],
    });
    const rider = await riderCtx.newPage();
    watch(rider, 'rider');

    await step('rider goes online, accepts the offer and collects the order', async () => {
      await login(rider, 'tapiwa@rider.co.zw');
      assert(new URL(rider.url()).pathname === '/rider', `rider landed on ${rider.url()}`);
      await rider.getByRole('button', { name: /Go (online|offline)/ }).first().waitFor({ timeout: 25_000 });
      await shot(rider, '07-rider-offline.png');

      // The seeded rider may already be online — only toggle when offline.
      const goOnline = rider.getByRole('button', { name: 'Go online' });
      if (await goOnline.count()) {
        await goOnline.first().click();
      }
      await rider.getByText('You’re online').first().waitFor({ timeout: 25_000 });

      const accept = rider.getByRole('button', { name: /^Accept · \$/ }).first();
      await accept.waitFor({ timeout: 40_000 });
      await shot(rider, '08-rider-offer.png');
      await accept.click();

      const arrived = rider.getByRole('button', { name: 'I’ve arrived at the restaurant' });
      await arrived.waitFor({ timeout: 25_000 });
      await arrived.click();

      const pickup = rider.getByRole('button', { name: 'Confirm pickup — start delivery' });
      await pickup.waitFor({ timeout: 25_000 });
      await pickup.click();

      await rider.locator('input[autocomplete="one-time-code"]').waitFor({ timeout: 25_000 });
      await shot(rider, '09-rider-delivering.png');
    });

    await step('customer tracking shows the handover code and the rider completes the delivery', async () => {
      await customer.reload({ waitUntil: 'domcontentloaded' });
      await customer.getByRole('heading', { name: 'Give this 4-digit code to your rider at the door' }).waitFor({ timeout: 20_000 });
      const code = await customer.evaluate(() => {
        const heading = [...document.querySelectorAll('h2')].find((el) => el.textContent.includes('Give this 4-digit code'));
        const section = heading?.closest('section');
        return section ? [...section.querySelectorAll('.font-mono')].map((el) => el.textContent.trim()).join('') : '';
      });
      assert(/^\d{4}$/.test(code), `expected a 4-digit handover code, got "${code}"`);
      state.deliveryCode = code;
      await shot(customer, '10-tracking-with-code.png');

      await rider.locator('input[autocomplete="one-time-code"]').fill(code);
      await rider.getByRole('button', { name: 'Complete delivery' }).click();
      await rider.getByText(/Delivery completed/).first().waitFor({ timeout: 20_000 });

      await customer.reload({ waitUntil: 'domcontentloaded' });
      await customer.locator('h1', { hasText: 'Mbuya' }).waitFor({ timeout: 20_000 });
      await customer.getByText('Delivered').first().waitFor({ timeout: 20_000 });
      await shot(customer, '11-order-delivered.png');
    });

    /* -------------------------------- admin -------------------------------- */
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const admin = await adminCtx.newPage();
    watch(admin, 'admin');

    await step('admin console renders every page without errors', async () => {
      await login(admin, 'admin@zaieats.co.zw');
      assert(new URL(admin.url()).pathname === '/admin', `admin landed on ${admin.url()}`);
      await admin.getByRole('heading', { name: 'Operations overview' }).waitFor({ timeout: 25_000 });
      await admin.waitForTimeout(700);
      await shot(admin, '12-admin-overview.png');

      const pages = [
        ['/admin/orders', 'Orders'],
        ['/admin/restaurants', 'Merchants'],
        ['/admin/drivers', 'Riders'],
        ['/admin/users', 'Customers'],
        ['/admin/complaints', 'Complaints'],
        ['/admin/payments', 'Payments'],
        ['/admin/payouts', 'Payouts'],
        ['/admin/ledger', 'Ledger'],
        ['/admin/reports', 'Financial reports'],
        ['/admin/cities', 'Cities'],
        ['/admin/vouchers', 'Vouchers'],
        ['/admin/campaigns', 'Ad campaigns'],
        ['/admin/audit', 'Audit log'],
        ['/admin/config', 'Configuration status'],
      ];
      const problems = [];
      for (const [path, heading] of pages) {
        await admin.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
        try {
          await admin.locator('h1', { hasText: heading }).waitFor({ timeout: 15_000 });
        } catch {
          problems.push(`${path}: heading "${heading}" did not render`);
          continue;
        }
        await admin.waitForTimeout(900);
        const retry = admin.getByRole('button', { name: 'Try again' });
        if ((await retry.count()) > 0) problems.push(`${path}: page shows an error state`);
        if (path === '/admin/orders' || path === '/admin/ledger' || path === '/admin/config') {
          await shot(admin, `13-admin-${path.split('/').pop()}.png`);
        }
      }
      assert(problems.length === 0, problems.join(' | '));
    });

    await step('admin order detail shows the delivered order and its money trail', async () => {
      await admin.goto(`${BASE}/admin/orders`, { waitUntil: 'domcontentloaded' });
      await admin.locator('h1', { hasText: 'Orders' }).waitFor({ timeout: 15_000 });
      const row = admin.getByRole('button', { name: 'View' }).first();
      await row.waitFor({ timeout: 20_000 });
      await row.click();
      await admin.getByText('Order economics').waitFor({ timeout: 15_000 });
      await shot(admin, '14-admin-order-detail.png');
    });

    /* -------------------------------- mobile ------------------------------- */
    await step('mobile layout has no horizontal overflow on home and storefront', async () => {
      const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const mobile = await mobileCtx.newPage();
      watch(mobile, 'mobile');
      await mobile.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await mobile.getByRole('heading', { name: 'Merchants worth ordering from' }).waitFor({ timeout: 20_000 });
      await mobile.waitForTimeout(500);
      const homeOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await shot(mobile, '15-mobile-home.png');
      assert(homeOverflow <= 1, `home page overflows horizontally by ${homeOverflow}px`);

      await mobile.goto(`${BASE}/restaurant/mbuyas-kitchen`, { waitUntil: 'domcontentloaded' });
      await mobile.locator('h1', { hasText: 'Mbuya' }).waitFor({ timeout: 20_000 });
      await mobile.waitForTimeout(500);
      const storeOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await shot(mobile, '16-mobile-storefront.png');
      assert(storeOverflow <= 1, `storefront overflows horizontally by ${storeOverflow}px`);
      await mobileCtx.close();
    });

    await step('no uncaught exceptions or unexpected console errors were logged', async () => {
      const unique = [...new Set(consoleErrors)];
      assert(unique.length === 0, unique.slice(0, 6).join(' | '));
    });
  } finally {
    await browser.close();
  }
}

/* ---------------------------------- run ------------------------------------ */

main()
  .catch((err) => {
    failed += 1;
    console.error(`\nFatal error during "${currentStep}": ${err.message}\n`);
    if (serverLog) console.error(serverLog.slice(-2000));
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
      /* best effort */
    }
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n${passed}/${results.length} browser steps passed${failed ? ` · ${failed} failed` : ' · all good'}`);
    if (consoleErrors.length) {
      console.log('\nConsole issues seen:');
      for (const line of [...new Set(consoleErrors)].slice(0, 15)) console.log('  - ' + line);
    }
    console.log(`Screenshots saved to ${shotsDir}`);
    if (failed) {
      console.log('\nRecent server log:\n' + serverLog.slice(-2000));
      process.exitCode = 1;
    }
  });
