// node scripts/_map.mjs <outdir> [seed]: the route on every window size, at the start, in the middle and at an act's end
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; const seed = process.argv[3] ?? 'map-7'; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5321, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([['desktop', 'de', { viewport: { width: 1440, height: 900 } }], ['laptop', 'en', { viewport: { width: 1280, height: 720 } }], ['phone', 'de', { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true }], ['small', 'en', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }], ['landscape', 'de', { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true }]].map(async ([name, lang, o]) => {
  const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(server.resolvedUrls.local[0]); await p.waitForFunction(() => window.__np);
  await p.evaluate(([l, s]) => { const np = window.__np; np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true } })); np.setLanguage(l); np.setSpeed(0); np.combat.setSeed(s); np.combat.selectModule('ext4'); np.setState('combat'); np.render(); }, [lang, seed]);
  const shot = async (steps, tag) => {
    await p.evaluate((n) => { const np = window.__np; for (let i = 0; i < n; i += 1) np.combat.enterNode(np.combat.snapshot().nextChoices.length - 1); const s = np.combat.capture(); for (const e of s.combat.enemies) e.hp = 0; np.combat.load(s); np.setState('draft'); np.setState('map'); np.render(); }, steps);
    await p.waitForTimeout(500);
    if (tag === 'b' && name === 'desktop') await p.locator('.map-node').first().hover();
    await p.waitForTimeout(250); await p.screenshot({ path: `${out}/${name}-${tag}.png` });
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) console.log(name, tag, 'wider by', wide);
  };
  await shot(0, 'a'); await shot(1, 'b'); if (name === 'desktop' || name === 'phone') await shot(3, 'c');
}));
await b.close(); await server.close(); process.exit(0);
