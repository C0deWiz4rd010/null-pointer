// node scripts/_acts.mjs <outdir> [port]: a fight on the board of every act, and a card being dragged
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: Number(process.argv[3] ?? 5330), fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const touch = { isMobile: true, hasTouch: true };
await Promise.all([['desk', 1440, 900, {}], ['phone', 393, 852, touch]].map(async ([n, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  await p.addInitScript(() => { localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de', fx: 'full', speed: 0, tutorialDone: true } })); });
  await p.goto(`${server.resolvedUrls.local[0]}?seed=acts`); await p.waitForSelector('.module-card'); await p.keyboard.press('1'); await p.waitForSelector('.hand-grid .card'); await p.waitForTimeout(3000); await p.screenshot({ path: `${out}/${n}-1.png` });
  const c = await p.locator('.hand-grid .card').nth(2).boundingBox(); await p.mouse.move(c.x + 60, c.y + 40); await p.mouse.down(); await p.mouse.move(c.x + 40, c.y - 60, { steps: 4 }); const at = await p.evaluate(() => { const np = window.__np; return np.renderer.hexToClient(np.combat.snapshot().validTargetHexes[0] ?? np.combat.snapshot().enemy.position); }); await p.mouse.move(at.x, at.y, { steps: 6 }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${n}-drag.png` }); await p.keyboard.press('Escape'); await p.mouse.up();
  for (const act of [1, 2]) { await p.evaluate((a) => { const np = window.__np; const s = np.combat.capture(); const f = s.run.plan.findIndex((x) => x.act === a && x.nodes.some((k) => k.enemyId)); s.run.floorIndex = f - 1; s.run.plan[f - 1].nodes.forEach((k) => { k.next = [s.run.plan[f].nodes.findIndex((m) => m.enemyId)]; }); np.combat.load(s); np.combat.enterNode(0) ; np.beginCombat(); }, act); await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/${n}-${act + 1}.png` }); }
}));
await b.close(); await server.close(); process.exit(0);
