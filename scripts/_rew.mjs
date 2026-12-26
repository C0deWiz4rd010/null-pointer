// node scripts/_rew.mjs <outdir> [port]: reward, event, rest, shop, pick and reveal screens on several windows
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: Number(process.argv[3] ?? 5324), fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const touch = { isMobile: true, hasTouch: true };
const WINDOWS = [
  ['desktop', 'de', { viewport: { width: 1440, height: 900 } }],
  ['phone', 'de', { viewport: { width: 393, height: 852 }, ...touch }],
  ['small', 'en', { viewport: { width: 360, height: 740 }, ...touch }],
  ['landscape', 'de', { viewport: { width: 852, height: 393 }, ...touch }],
];
await Promise.all(WINDOWS.map(async ([name, lang, options]) => {
  const p = await (await b.newContext(options)).newPage();
  p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForFunction(() => window.__np);
  await p.evaluate(async (l) => {
    const np = window.__np;
    np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true } }));
    np.setLanguage(l); np.setSpeed(0);
    np.combat.setSeed('rew-1'); np.combat.selectModule('ext4'); np.combat.addCycles(140);
    np.setState('combat');
    const s = np.combat.capture(); s.combat.player.hp = 41; np.combat.load(s); np.render();
    window.lib = (await import(new URL('src/game/data/relics.ts', location.href).pathname)).RELIC_LIBRARY;
    window.ev = (await import(new URL('src/game/data/events.ts', location.href).pathname)).GAME_EVENTS;
    window.go = (st) => { np.revealed = null; np.cardPick = null; np.appState = st; np.screenId = ''; np.render(); };
    window.boss = (from) => window.lib.filter((r) => r.tier === 'boss').slice(from, from + 3).map((relic) => ({ kind: 'relic', relic }));
    window.cards = () => np.combat.getDraftItems().filter((i) => i.kind === 'card');
  }, lang);
  const shot = async (id, fn) => {
    await p.evaluate(fn);
    await p.waitForTimeout(1700);
    await p.screenshot({ path: `${out}/${name}-${id}.png` });
    const wide = await p.evaluate(() => [...document.querySelectorAll('.outcome-screen *, .run-bar, .run-bar *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).slice(0, 3).map((e) => String(e.className?.baseVal ?? e.className)));
    if (wide.length) console.log(name, id, 'too wide:', JSON.stringify(wide));
  };
  await shot('boss', () => { window.__np.draftItems = [...window.cards().slice(0, 2), ...window.boss(0)]; window.go('draft'); });
  await shot('boss2', () => { window.__np.draftItems = [...window.cards().slice(0, 2), ...window.boss(3)]; window.go('draft'); });
  await shot('draft', () => { const np = window.__np; np.combat.addRelic(window.lib[0]); np.combat.addRelic(window.boss(0)[0].relic); np.draftItems = window.cards().slice(0, 3); window.go('draft'); });
  await shot('event', () => { window.__np.currentEvent = window.ev.find((e) => e.id === 'fsck'); window.go('event'); });
  await shot('pick', () => { window.__np.pickEventChoice(2); });
  await shot('remove', () => { const np = window.__np; np.chooseCard(np.combat.cardsFor('removeCard')[0].id); });
  await shot('reveal', () => { const np = window.__np; np.cardPick.apply(np.cardPick.chosen); });
  await shot('reveal3', () => { const np = window.__np; np.revealed = [{ kind: 'luck', good: true }, { kind: 'relic', relic: window.lib[3] }, { kind: 'maxHp', value: -6 }, { kind: 'cycles', value: 40 }]; np.screenId = ''; np.render(); });
  await shot('rest', () => { window.go('rest'); });
  await shot('compare', () => { const np = window.__np; np.pickCardFor('upgradeCard', () => {}); np.chooseCard(np.combat.upgradeableCards()[1].id); });
  await shot('shop', () => { window.__np.combat.openShop(); window.go('shop'); });
  await shot('map', () => { window.go('map'); });
}));
await b.close();
await server.close();
process.exit(0);
