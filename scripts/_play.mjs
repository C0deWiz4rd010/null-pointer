// frames of real enemy turns: node scripts/_play.mjs <outdir>
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5324, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([['d', 1440, 900, {}], ['p', 393, 852, { hasTouch: true, isMobile: true }]].map(async ([n, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  await p.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de', tutorialDone: true } })));
  await p.goto(server.resolvedUrls.local[0] + '?seed=look'); await p.waitForSelector('.module-card'); await p.keyboard.press('3'); await p.waitForSelector('.hand-grid .card'); await p.waitForTimeout(3000);
  for (let r = 0; r < 4; r++) {
    await p.evaluate(() => { const np = window.__np, c = np.combat, s = c.capture(); s.combat.player.armor = 5; c.load(s); np.render(); });
    await p.keyboard.press('e');
    for (let f = 0; f < 4; f++) { await p.waitForTimeout(330); await p.screenshot({ path: `${out}/${n}${r}${f}.png` }); }
    await p.waitForTimeout(1500);
  }
}));
await b.close(); await server.close(); process.exit(0);
