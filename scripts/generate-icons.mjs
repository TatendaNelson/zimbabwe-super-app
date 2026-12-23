// Generates the PWA PNG icons from the Zimbabwe Super App brand mark using headless Chrome.
// Usage: node scripts/generate-icons.mjs
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'apps/web/public/icons');
mkdirSync(outDir, { recursive: true });

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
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

const FOREST = '#0E3B2E';
const MAIZE = '#F4B740';
const CREAM = '#FBF6EE';
const CLAY = '#E2542C';

/** The mark (dashed ring, Z, pin) drawn inside a 512x512 box, without a background. */
const markInner = `
  <circle cx="256" cy="256" r="196" fill="none" stroke="${MAIZE}" stroke-width="10" stroke-dasharray="4 22" stroke-linecap="round" opacity="0.75"/>
  <path d="M148 160h216L196 352h172" fill="none" stroke="${CREAM}" stroke-width="52" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="366" cy="160" r="30" fill="${CLAY}"/>
  <path d="M366 142c-10 0-18 8-18 18 0 13 18 30 18 30s18-17 18-30c0-10-8-18-18-18z" fill="${CREAM}" transform="translate(0 -3)"/>
  <circle cx="366" cy="159" r="6" fill="${CLAY}"/>
`;

function svgStandard(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="128" fill="${FOREST}"/>
    ${markInner}
  </svg>`;
}

/** Full-bleed square icon (no rounded corners) with the mark scaled into the safe zone. */
function svgFullBleed(size, scale) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="${FOREST}"/>
    <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${markInner}</g>
  </svg>`;
}

const targets = [
  { file: 'icon-192.png', size: 192, svg: svgStandard(192) },
  { file: 'icon-512.png', size: 512, svg: svgStandard(512) },
  // Maskable icons keep content within the central ~80% safe zone.
  { file: 'icon-maskable-512.png', size: 512, svg: svgFullBleed(512, 0.74) },
  // iOS applies its own rounded mask, so this one is full-bleed with slightly larger art.
  { file: 'apple-touch-icon.png', size: 180, svg: svgFullBleed(180, 0.86) },
];

const browser = await chromium.launch({ executablePath, headless: true });
try {
  for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent;display:flex;align-items:center;justify-content:center;width:${t.size}px;height:${t.size}px;overflow:hidden">${t.svg}</body></html>`,
    );
    await page.screenshot({ path: resolve(outDir, t.file), omitBackground: true, clip: { x: 0, y: 0, width: t.size, height: t.size } });
    await page.close();
    console.log(`wrote icons/${t.file} (${t.size}x${t.size})`);
  }
} finally {
  await browser.close();
}
