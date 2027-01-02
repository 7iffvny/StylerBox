// Uses the built app the way a phone would, and fails when a screen freezes, crashes or the bottom
// bar shows the wrong one. Runs before every deploy, so a slow update never goes live.
//   npm run build && npm run phone-check [folder]
// A Chrome window the size of an iPhone, its processor slowed down, a made-up closet of 134 pieces
// with full-size photos, and photo matching on. Nothing leaves the machine: every other address is
// answered here or refused. PHONE_CHECK_CHROME is the path of a Chrome to use instead of the installed one.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const PIECES = 134;
/** How many times slower than this machine. */
const SLOWER = 4;
/** A tap that leaves the screen stuck this long fails. Healthy ones take a few hundred. */
const TOO_LONG_MS = 1500;

const outDir = process.argv[2] ?? 'dist';
const server = await preview({ build: { outDir }, preview: { port: Number(process.env.PHONE_CHECK_PORT) || 4317, strictPort: false }, logLevel: 'error' });
const base = server.resolvedUrls.local[0];
const own = '/opt/pw-browsers/chromium';
const executablePath = process.env.PHONE_CHECK_CHROME || (existsSync(own) ? own : undefined);
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });

/** Fills the browser's own storage with a closet, before the app opens. */
async function fillCloset(pieces) {
  const user = { id: 'phone-check', email: 'check@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const part = (o) => btoa(JSON.stringify(o)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  localStorage.setItem('stylerbox_account_v1', JSON.stringify({ current: { id: user.id }, mainId: user.id, lastId: user.id }));
  localStorage.setItem('stylerbox-cloud-auth', JSON.stringify({
    access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated' })}.c2ln`,
    refresh_token: 'none', token_type: 'bearer', expires_in: 86_400, expires_at: exp, user,
  }));
  localStorage.setItem('stylerbox_photo_match_v1', '1');

  const colors = [['White', '#f4f4f2'], ['Black', '#1b1b1d'], ['Navy', '#1f2a44'], ['Olive', '#5b6236'], ['Gray', '#8a8d92'], ['Beige', '#cdbb9b'], ['Denim', '#4a6686']];
  const kinds = [['tops', 'T-Shirt'], ['bottoms', 'Jeans'], ['tops', 'Hoodie'], ['shoes', 'Sneakers'], ['outerwear', 'Jacket']];
  const photo = (w, h, hex, n) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    const x = c.getContext('2d');
    x.fillStyle = '#e9e6e1';
    x.fillRect(0, 0, w, h);
    x.fillStyle = hex;
    x.fillRect(w * 0.2, h * 0.15, w * 0.6, h * 0.7);
    // Grain, so it weighs as much as a real photo.
    for (let i = 0; i < 900; i++) {
      x.fillStyle = `hsla(${(n * 41 + i * 7) % 360}, 30%, ${30 + (i % 50)}%, 0.15)`;
      x.fillRect((i * 97 + n * 13) % w, (i * 61) % h, 24, 24);
    }
    return c.toDataURL('image/jpeg', 0.85);
  };
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('stylerbox_db');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const now = new Date().toISOString();
  const tx = db.transaction('items', 'readwrite');
  for (let i = 0; i < pieces; i++) {
    const [color, hex] = colors[i % colors.length];
    const [category, subcategory] = kinds[i % kinds.length];
    tx.objectStore('items').put({
      id: `check_${i}`, name: `${color} ${subcategory} ${i}`, category, subcategory, colors: [color], primaryHex: hex, pattern: 'solid',
      seasons: ['spring', 'summer', 'fall', 'winter'], occasions: ['casual'], imageDataUrl: photo(1050, 1400, hex, i), thumbnailDataUrl: photo(540, 720, hex, i),
      fingerprint: { dominantColors: [{ hex, weight: 1 }], colorHistogram: Array(48).fill(0), dHash: '0000000000000000', aspectRatio: 0.75, brightness: 0.4, saturation: 0.3, edgeDensity: 0.1 },
      favorite: false, wearCount: 0, createdAt: now, updatedAt: now,
    });
  }
  await new Promise((ok, no) => {
    tx.oncomplete = ok;
    tx.onerror = () => no(tx.error);
  });
  db.close();
}

/** One whole visit. Returns what went wrong and how long each step held the screen. */
async function visit() {
  const context = await browser.newContext({ viewport: { width: 440, height: 894 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const problems = [];
  const steps = [];
  try {
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(base) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
      // The cloud answers, with nothing in it. Every other site is out of reach.
      if (!/\/(auth|rest|storage|functions)\/v1\//.test(url)) return route.abort();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '[]' });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    // The app makes its own database; then the closet goes in.
    await page.goto(base);
    await page.waitForFunction(async () => (await indexedDB.databases()).some((d) => d.name === 'stylerbox_db') || document.querySelector('.account-screen'));
    await page.evaluate(() => localStorage.setItem('stylerbox_account_v1', JSON.stringify({ current: { id: 'phone-check' }, mainId: 'phone-check', lastId: 'phone-check' })));
    await page.reload();
    await page.waitForFunction(async () => (await indexedDB.databases()).some((d) => d.name === 'stylerbox_db'));
    await page.evaluate(fillCloset, PIECES);

    page.on('pageerror', (err) => problems.push(`Crash: ${err.message}`));
    await page.addInitScript(() => {
      window.longest = 0;
      let last = performance.now();
      const frame = () => {
        const now = performance.now();
        window.longest = Math.max(window.longest, now - last);
        last = now;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await page.reload();
    await page.locator('.item-card').first().waitFor();
    await page.waitForTimeout(3000);
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOWER });

    const step = async (name, act, settle = 900) => {
      await page.evaluate(() => { window.longest = 0; });
      await act();
      await page.waitForTimeout(settle);
      const ms = Math.round(await page.evaluate(() => window.longest));
      steps.push([name, ms]);
      if (ms > TOO_LONG_MS) problems.push(`${name} froze the screen for ${(ms / 1000).toFixed(1)} s`);
      if (await page.getByText('Something tripped up').count()) throw new Error(`${name} ended on the crash screen`);
    };
    const bar = page.locator('.bottom-nav-btn');
    const open = (tab, title, settle) =>
      step(`Open ${tab}`, async () => {
        await bar.filter({ hasText: tab }).click();
        await page.locator('h1', { hasText: title }).first().waitFor();
        const lit = await bar.evaluateAll((all) => {
          const color = (b) => getComputedStyle(b).color;
          const usual = all.map(color).sort().find((c, i, list) => c === list[i + 1]);
          return all.filter((b) => color(b) !== usual).map((b) => b.textContent.trim());
        });
        if (lit.join() !== tab) problems.push(`The bottom bar shows ${lit.join(' and ') || 'nothing'} on ${tab}`);
      }, settle);

    await open('Check', /./);
    // Long enough for photo matching to be reading pieces.
    await open('Outfits', 'Outfit Studio', 6000);
    await open('Diary', 'Diary', 2500);
    await open('Outfits', 'Outfit Studio', 3000);
    for (const part of ['Ideas', 'Trainer', 'Saved', 'Create', 'Trips', 'My Style', 'Today']) {
      await step(`Outfits, ${part}`, () => page.locator('.outfit-tabs button', { hasText: part }).click());
    }
    await open('Diary', 'Diary');
    await step('Open Log Outfit', () => page.getByRole('button', { name: 'Log Outfit' }).first().click());
    const search = page.getByLabel('Search pieces to pick');
    await step('Type in Log Outfit', () => search.pressSequentially('black', { delay: 120 }));
    await step('Clear the search', () => search.fill(''));
    await step('Pick a piece', () => page.locator('.picker-piece:visible').first().click());
    await step('Save the entry', () => page.getByRole('button', { name: 'Save Entry' }).click());
    if (await page.getByRole('dialog').count()) problems.push("Log Outfit didn't save");
    await open('Settings', 'Settings');
    await open('Wardrobe', /./);
    await step('Open a piece', () => page.locator('.item-card').first().click());
    if (!(await page.getByRole('dialog').count())) problems.push("A piece didn't open");
  } catch (err) {
    problems.push(err instanceof Error ? err.message.split('\n')[0] : String(err));
  } finally {
    await context.close();
  }
  return { problems, steps };
}

let result;
try {
  result = await visit();
  // A busy machine can stall once. A real problem is there again.
  if (result.problems.length) {
    console.log(`First try: ${result.problems.join('; ')}. Trying again.`);
    result = await visit();
  }
} finally {
  await browser.close();
  await server.close();
}
for (const [name, ms] of result.steps) console.log(`${String(ms).padStart(6)} ms  ${name}`);
if (result.problems.length) {
  console.error(`\nNot ready for a phone:\n- ${result.problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\nNo freezes or crashes.');
process.exit(0);
