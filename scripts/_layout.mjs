// the fight in every window shape: node scripts/_layout.mjs <outdir> [name filter]
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; const only = process.argv[3]; mkdirSync(out, { recursive: true });
// Methods the renderer does not have yet are replaced by empty ones.
const shim = { name: 'shim', transform(code, id) { if (id.replace(/\\/g, '/').includes('/renderer/PixiRenderer.ts')) return code + '\nfor (const m of ["showEvent","resetFight","setActive","onHexHold"]) if (!(m in PixiRenderer.prototype)) PixiRenderer.prototype[m] = () => {};'; } };
const server = await createServer({ plugins: [shim], resolve: { preserveSymlinks: true }, server: { port: 5321, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const url = server.resolvedUrls.local[0]; const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const touch = { isMobile: true, hasTouch: true };
const SHAPES = [['d1440', 1440, 900], ['d1366', 1366, 768], ['d1280', 1280, 720], ['d1100', 1100, 800], ['tablet', 768, 1024, touch], ['p393', 393, 852, touch], ['p360', 360, 640, touch], ['p320', 320, 640, touch], ['land', 740, 360, touch], ['land844', 844, 390, touch], ['p393big', 393, 852, touch, 1.5], ['d1366big', 1366, 768, {}, 1.5]].filter((s) => !only || only.split(',').includes(s[0]));
await Promise.all(SHAPES.map(async ([name, width, height, o = {}, scale = 1]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto(url); await p.waitForFunction(() => window.__np);
  await p.waitForTimeout(1500);
  await p.evaluate((sc) => { const np = window.__np; np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true } })); np.setLanguage('de'); np.setSpeed(0); np.setTextScale(sc); }, scale);
  await p.keyboard.press('1'); await p.waitForTimeout(3200);
  await p.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(await p.evaluate(() => {
    const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const bad = [];
    for (const c of document.querySelectorAll('.hand-grid .card')) { const f = c.querySelector('.card-foot'), d = c.querySelector('.card-desc'); const cr = c.getBoundingClientRect(); if (d.clientHeight && d.scrollHeight > d.clientHeight + 1) bad.push('desc ' + c.dataset.cardUid); if (f.offsetTop + f.offsetHeight > c.offsetHeight + 1) bad.push('foot ' + c.dataset.cardUid); }
    for (const el of document.querySelectorAll('.hand-panel button, .boot button, .intent, .stat-body')) { const x = el.getBoundingClientRect(); if (el.closest('.hand-grid')) continue; if (x.width && (x.right > innerWidth + 1 || x.bottom > innerHeight + 1 || x.left < -1)) bad.push('out ' + el.className); }
    return { hand: Math.round(innerHeight - r('.hand-panel').top), stat: Math.round(r('.stat-card').bottom), top: Math.round(r('.overlay-top').bottom), bad };
  })));
  const card = p.locator('.hand-grid .card:not([disabled])').first();
  if (await card.count()) { await card.click({ timeout: 3000 }).catch((e) => console.log(name, 'click', e.message.split('\n')[0])); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${name}-sel.png` }); }
}));
await b.close(); await server.close(); process.exit(0);
