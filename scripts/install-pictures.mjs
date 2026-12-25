// Takes the pictures for the install dialog (public/screens): node scripts/install-pictures.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = 'public/screens';
mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5320, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });

const SIZES = {
  wide: { viewport: { width: 1280, height: 720 } },
  narrow: { viewport: { width: 360, height: 720 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

await Promise.all(Object.entries(SIZES).map(async ([name, options]) => {
  const page = await (await browser.newContext({ ...options, locale: 'en-US' })).newPage();
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0, fx: 'full' } })));
  const shot = (id) => page.screenshot({ path: `${out}/${name}-${id}.jpg`, type: 'jpeg', quality: 80 });
  await page.goto(`${server.resolvedUrls.local[0]}`);
  await page.waitForFunction(() => document.querySelectorAll('.module-card').length === 5 && window.__np);
  await page.waitForTimeout(1500);
  if (name === 'narrow') await shot('start');
  await page.evaluate(() => { window.__np.seedText = 'pictures'; });
  await page.keyboard.press('1');
  await page.waitForTimeout(3500);
  await shot('fight');
  if (name === 'wide') {
    await page.evaluate(() => { window.__np.appState = 'map'; window.__np.screenId = ''; window.__np.render(); });
    await page.waitForTimeout(1200);
    await shot('map');
  }
}));
await browser.close();
await server.close();
process.exit(0);
