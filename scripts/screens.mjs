// Captures every screen on desktop and phone sizes through the dev hook.
// Usage: npm run screens -- [output folder, default screenshots/latest] [lang] [fx] [text scale]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = process.argv[2] ?? 'screenshots/latest';
const lang = process.argv[3] ?? 'de';
const fx = process.argv[4] ?? 'full';
const textScale = Number(process.argv[5] ?? 1);
mkdirSync(out, { recursive: true });

const server = await createServer({ server: { port: 5300, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome', args: ['--disable-gpu'] });

const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  small: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

async function capture(name, options) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => {
    if (sessionStorage.getItem('shots')) return;
    sessionStorage.setItem('shots', '1');
    localStorage.clear();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (id, wait = 350) => {
    await page.waitForTimeout(wait);
    await page.screenshot({ path: join(out, `${name}-${id}.png`) });
  };
  const app = (fn, arg) => page.evaluate(`(${fn})(window.__np, ${JSON.stringify(arg ?? null)})`);
  const force = (state) => app('(np, s) => { np.appState = s; np.screenId = ""; np.render(); }', state);

  await page.goto(url);
  await page.waitForFunction(() => window.__np);
  await app('(np, o) => { np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true, textScale: o.textScale } })); np.setLanguage(o.lang); np.setFx(o.fx); np.setSpeed(0); np.applySettings?.(); }', { lang, fx, textScale });
  await shot('01-start');
  await app('(np) => { np.seedText = "SCREENS"; }');
  await page.keyboard.press('1');
  await shot('02-combat', 3200);
  await app('(np) => { np.endTurn(); np.endTurn(); }');
  await shot('03-combat-round3', 2500);
  await page.keyboard.press('d');
  await shot('04-deck');
  await page.keyboard.press('Escape');
  await page.keyboard.press('o');
  await shot('05-settings');
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await shot('06-help');
  await page.keyboard.press('Escape');
  await app('(np) => { np.combat.enemies.forEach((e) => { e.hp = 0; }); np.combat.endTurn(); np.render(); }');
  await shot('07-draft', 900);
  await app('(np) => np.afterNode()');
  await shot('08-map', 900);
  await force('event');
  await shot('09-event');
  await force('rest');
  await shot('10-rest');
  await app('(np) => { np.combat.addCycles(120); np.combat.openShop(); }');
  await force('shop');
  await shot('11-shop');
  await force('gameover');
  await shot('12-gameover');
  await force('victory');
  await shot('13-victory');
  await context.close();
  return errors.map((e) => `${name}: ${e}`);
}

const errors = (await Promise.all(Object.entries(SIZES).map(([name, options]) => capture(name, options)))).flat();
await browser.close();
await server.close();
console.log(errors.length ? `Page errors:\n${errors.join('\n')}` : `Screens written to ${out}`);
process.exit(errors.length ? 1 : 0);
