// node scripts/_stage.mjs <outdir> [port]: start screen, lessons, bestiary, boss entrance, phase two and end screens
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: Number(process.argv[3] ?? 5326), fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const touch = { isMobile: true, hasTouch: true };
const ALL = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', 'ssh-agent', 'dockerd', 'systemd', 'proc-leak', 'fork-bomb', 'service'];
const WANT = (process.env.ONLY ?? "").split(",").filter(Boolean); await Promise.all([["desktop", "de", 1440, 900, {}], ['laptop', 'en', 1280, 720, {}], ['phone', 'de', 393, 852, touch], ['small', 'en', 360, 740, touch], ['land', 'de', 852, 393, touch]].filter((w) => !WANT.length || WANT.includes(w[0])).map(async ([n, lang, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  const shot = async (id) => { await p.screenshot({ path: `${out}/${n}-${id}.png` }); const wide = await p.evaluate(() => [...document.querySelectorAll('.module-select-screen *, .bestiary *, .tutorial-panel *, .outcome-screen *, .boss-entrance *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).slice(0, 3).map((e) => String(e.className?.baseVal ?? e.className))); if (wide.length) console.log(n, id, 'too wide', JSON.stringify(wide)); };
  await p.addInitScript(([l, seen]) => { if (!localStorage.getItem('null_pointer.meta')) localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: l }, seen })); }, [lang, ALL]);
  await p.goto(server.resolvedUrls.local[0]); await p.waitForSelector('.module-card'); await p.waitForTimeout(1200); await shot('01-start');
  await p.keyboard.press('4'); await p.waitForTimeout(700); await shot('02-locked');
  await p.keyboard.press('b'); await p.waitForTimeout(500); await shot('03-beasts');
  await p.evaluate(() => window.__np.showBeast('kernel-panic')); await p.waitForTimeout(400); await shot('04-boss-page');
  await p.keyboard.press('Escape'); await p.keyboard.press('1'); await p.keyboard.press('1'); await p.waitForTimeout(2600); await shot('05-lesson1');
  await p.evaluate(() => { const np = window.__np; np.perform(() => np.combat.endTurn(), 3000, true); }); await p.waitForTimeout(3600); await shot('06-failed');
  for (let i = 1; i < 6; i += 1) { await p.evaluate(() => window.__np.nextLesson()); await p.waitForTimeout(1300); await shot(`07-lesson${i + 1}`); }
  await p.locator('.tutorial-actions .leave').click(); await p.waitForTimeout(1500); await shot('08-run');
  await p.evaluate(() => { const np = window.__np; np.combat.setSeed('stage'); np.combat.selectModule('netfilter'); for (let i = 0; i < 40; i += 1) { const s = np.combat.snapshot(); if (s.enemyTier === 'boss') break; const { choices } = s.route; const c = np.combat.capture(); c.run.floorIndex = 4; c.run.path = s.route.plan.slice(0, 5).map(() => 0); break; } });
  await p.evaluate(() => { const np = window.__np; const s = np.combat.capture(); s.combat.members = [{ id: 'kernel-panic' }]; np.combat.load(s); np.combat.reset?.(); np.render(); np.entrance.show(np.combat.snapshot()); });
  await p.waitForTimeout(900); await shot('09-entrance'); await p.waitForTimeout(2300);
  await p.evaluate(() => { const np = window.__np; const s = np.combat.capture(); s.combat.enemies[0].phaseTwo = true; s.combat.enemies[0].hp = Math.round(s.combat.enemies[0].maxHp * 0.4); np.combat.load(s); np.render(); }); await p.waitForTimeout(1600); await shot('10-rage');
  await p.evaluate(() => { const np = window.__np; const s = np.combat.capture(); s.combat.player.hp = 1; np.combat.load(s); np.setSpeed(0); np.combat.player.armor = 0; }); for (let i = 0; i < 8; i += 1) { if (await p.locator('.last-blow').count()) break; await p.evaluate(() => { const np = window.__np; np.combat.player.hp = Math.min(np.combat.player.hp, 1); np.perform(() => np.combat.endTurn(), 3000, true); }); await p.waitForTimeout(300); }
  await p.waitForTimeout(900); await shot('11-defeat');
  await p.evaluate(async () => { const np = window.__np; const lib = (await import(new URL('src/game/data/relics.ts', location.href).pathname)).RELIC_LIBRARY; lib.slice(0, 6).forEach((r) => np.combat.addRelic(r)); np.appState = 'victory'; np.screenId = ''; np.render(); }); await p.waitForTimeout(3200); await shot('12-victory');
}));
await b.close(); await server.close(); process.exit(0);
