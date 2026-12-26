// node scripts/_heap.mjs <outdir>: heap, new cards in hand, draft and shop, on several windows
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5323, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([['desktop', 'de', { viewport: { width: 1440, height: 900 } }], ['laptop', 'en', { viewport: { width: 1280, height: 720 } }], ['phone', 'de', { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true }], ['small', 'en', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }], ['landscape', 'de', { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true }]].map(async ([name, lang, o]) => {
  const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(server.resolvedUrls.local[0]); await p.waitForFunction(() => window.__np);
  await p.evaluate((l) => { const np = window.__np; np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true } })); np.setLanguage(l); np.setSpeed(0); np.combat.setSeed('heap-3'); np.combat.selectModule('nvidia'); np.setState('combat');
    for (let i = 0; i < 400 && window.lib?.length !== 40; i += 1) { window.lib ??= []; for (const r of ['common', 'uncommon', 'rare']) { const c = np.combat.getRandomCardByRarity(r); if (c && (c.module || c.service || c.ephemeral) && !window.lib.some((x) => x.id === c.id)) window.lib.push(c); } }
    const s = np.combat.capture(); const heap = window.lib.filter((c) => c.service); const mods = window.lib.filter((c) => !c.service);
    s.combat.heap = heap.slice(0, 5).map((c, i) => ({ ...c, uid: 'h' + i })); s.combat.hand = [heap[0], ...mods.filter((c) => c.module), ...mods.filter((c) => c.ephemeral && !c.module)].slice(0, 6).map((c, i) => ({ ...c, uid: 'x' + i })); s.combat.player.statuses = [{ kind: 'burn', value: 3, duration: 1 }]; s.combat.player.armor = 7; s.combat.player.stackCount = 4; np.combat.load(s); np.render(); }, lang);
  await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${name}-fight.png` });
  await p.evaluate(() => { const np = window.__np; const it = window.lib.filter((c) => c.module || c.service).slice(0, 3).map((card) => ({ kind: 'card', card })); np.draftItems = [window.lib.find((c) => c.module), window.lib.find((c) => c.service), window.lib.find((c) => c.ephemeral)].map((card) => ({ kind: 'card', card })); const s = np.combat.capture(); for (const e of s.combat.enemies) e.hp = 0; np.combat.load(s); np.setState('draft'); np.render(); });
  await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}-draft.png` });
})); await b.close(); await server.close(); process.exit(0);
