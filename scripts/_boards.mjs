// every board and every module ability, desktop + phone
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; const lang = process.argv[3] ?? 'de'; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5320, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const url = server.resolvedUrls.local[0]; const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const MODS = ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'];
const BOARDS = ['page-zero', 'guard-page', 'cache-line', 'ring-buffer', 'heap-holes', 'overflow-alley', 'swap-space', 'null-island'];
await Promise.all([['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true }]].map(async ([name, o]) => {
  const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(url); await p.waitForFunction(() => window.__np);
  await p.evaluate((l) => { const np = window.__np; np.updateMeta((m) => ({ ...m, bounty: 99999, unlockedModules: ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'], settings: { ...m.settings, tutorialDone: true } })); np.setLanguage(l); np.setSpeed(0); np.render(); }, lang);
  await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-select.png` });
  await p.keyboard.press('1'); await p.waitForTimeout(3000);
  for (const [i, id] of BOARDS.entries()) {
    const mod = MODS[i % 5];
    await p.evaluate(([board, m]) => { const np = window.__np; np.combat.selectModule(m); const c = np.combat; c.combat.boardId = board; c.reset(); const s = c.capture(); s.combat.lastPhaseLoss = 12; s.combat.player.hp -= 20; if (m === 'netfilter') s.combat.drops = [{ q: -1, r: 2 }]; c.load(s); np.render(); }, [id, mod]);
    await p.waitForTimeout(350); if (['netfilter', 'wireguard', 'nvidia'].includes(mod)) await p.keyboard.press('q'); await p.waitForTimeout(500);
    await p.screenshot({ path: `${out}/${name}-${i}-${id}-${mod}.png` });
    await p.keyboard.press('Escape');
  }
}));
await b.close(); await server.close(); process.exit(0);
