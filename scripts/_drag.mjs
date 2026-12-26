// node scripts/_drag.mjs <outdir> [port]: a card in the hand of the player, over the hand and over the board
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: Number(process.argv[3] ?? 5331), fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const touch = { isMobile: true, hasTouch: true };
await Promise.all([['desk', 1440, 900, {}], ['phone', 393, 852, touch], ['land', 852, 393, touch]].map(async ([n, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  await p.addInitScript(() => { localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de', fx: 'full', speed: 0, tutorialDone: true } })); });
  await p.goto(`${server.resolvedUrls.local[0]}?seed=acts`); await p.waitForSelector('.module-card'); await p.keyboard.press('1'); await p.waitForSelector('.hand-grid .card'); await p.waitForTimeout(2500);
  await p.evaluate(() => { const np = window.__np; const s = np.combat.capture(); s.combat.enemies[0].position = { q: 1, r: 0 }; np.combat.load(s); np.render(); document.querySelector('.hand-grid .card:not(:disabled)').scrollIntoView({ inline: 'center' }); }); await p.waitForTimeout(800);
  const c = await p.locator('.hand-grid .card:not(:disabled)').first().boundingBox(); await p.mouse.move(c.x + 50, c.y + 30); await p.mouse.down(); await p.mouse.move(c.x + 40, c.y + 5, { steps: 4 }); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${n}-a.png` });
  const at = await p.evaluate(() => { const np = window.__np; return np.renderer.hexToClient({ q: 1, r: 0 }); }); await p.mouse.move(at.x, at.y, { steps: 6 }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${n}-b.png` });
}));
await b.close(); await server.close(); process.exit(0);
