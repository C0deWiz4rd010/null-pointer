// every board and every module ability, desktop + phone
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; const lang = process.argv[3] ?? 'de'; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5323, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const url = server.resolvedUrls.local[0]; const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const MODS = ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'];
const GROUPS = ['process-tree','fork-storm','boss-systemd'];
await Promise.all([['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true }]].map(async ([name, o]) => {
  const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(url); await p.waitForFunction(() => window.__np);
  await p.evaluate((l) => { const np = window.__np; np.updateMeta((m) => ({ ...m, bounty: 99999, unlockedModules: ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'], settings: { ...m.settings, tutorialDone: true } })); np.setLanguage(l); np.setSpeed(0); np.render(); }, lang);
  await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-select.png` });
  await p.keyboard.press('1'); await p.waitForTimeout(3000);
  for (const [i, id] of GROUPS.entries()) {
    await p.evaluate(([group, i]) => { const np = window.__np; const c = np.combat; c.startCombatNode({ type: 'fight', enemyId: 'x', encounterId: group, boardId: ['page-zero','guard-page','ring-buffer','null-island'][i % 4] }, 0); const s = c.capture(); if (group === 'graveyard') { s.combat.enemies[1].hp = 0; s.combat.enemies[1].timer = 2; } if (group === 'fork-storm') for (const e of s.combat.enemies) e.timer = 0; c.load(s); if (group === 'fork-storm' || group === 'memory-leak') { c.endTurn(); } const z = c.capture(); if (i === 0) { const es = z.combat.enemies; es.push({ ...es[2], uid: 'e5', position: { q: -2, r: 0 } }, { ...es[2], uid: 'e6', position: { q: 2, r: -1 } }); es[1].hp = 12; } c.load(z); np.render(); }, [id, i]);
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${out}/${name}-${i}-${id}.png` });
  }
}));
await b.close(); await server.close(); process.exit(0);
