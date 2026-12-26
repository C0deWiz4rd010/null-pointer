import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5322, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const open = async (lang, scale, o, seed) => { const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => console.log(e.message)); await p.goto(server.resolvedUrls.local[0]); await p.waitForFunction(() => window.__np);
  await p.evaluate(([l, t, s]) => { const np = window.__np; np.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true, textScale: t } })); np.applyTextScale(t); np.setLanguage(l); np.setSpeed(0); np.combat.setSeed(s); np.combat.selectModule('ext4'); np.setState('combat'); np.render(); }, [lang, scale, seed]); return p; };
const win = (p) => p.evaluate(() => { const np = window.__np; const s = np.combat.capture(); for (const e of s.combat.enemies) e.hp = 0; np.combat.load(s); np.setState('draft'); np.setState('map'); np.render(); });
const jobs = [];
for (const [w, scale, relics] of [[900, 1.5, 0], [900, 1, 8], [870, 1.5, 0], [1100, 1, 8], [1240, 1, 8], [1024, 1.5, 4]]) jobs.push(async () => {
  const p = await open('de', scale, { viewport: { width: w, height: 800 } }, 'map-7');
  await p.evaluate(async (n) => { const np = window.__np; const s = np.combat.capture(); np.combat.load(s); for (let k=0;k<n;k+=1) np.combat.addRelic(np.combat.getRandomAvailableRelic()); np.render(); }, relics);
  await p.waitForTimeout(300); const r = await p.evaluate(() => { const x = [...document.querySelectorAll('.boot button')].at(-1).getBoundingClientRect(); return [Math.round(x.right), innerWidth, document.querySelector('.boot').offsetHeight]; }); console.log(w, scale, relics, 'last button right/window/boot height', r.join(' '));
  if (w === 900) await p.screenshot({ path: `${out}/boot-${w}-${scale}-${relics}.png` });
});
for (const [w, h, scale] of process.argv[3] ? [] : [[1440, 900, 1], [1440, 860, 1], [360, 740, 1], [360, 800, 1.5], [360, 700, 1]]) jobs.push(async () => {
  const p = await open('de', scale, w < 500 ? { viewport: { width: w, height: h }, isMobile: true, hasTouch: true } : { viewport: { width: w, height: h } }, 'map-7'); await win(p); const res = [];
  for (let i = 0; i < 13; i += 1) { await p.waitForTimeout(320); res.push(await p.evaluate(() => { const o = document.querySelector('.map-screen').parentElement; let e = o; while (e && getComputedStyle(e).overflowY === 'visible') e = e.parentElement; return `${e.scrollWidth - e.clientWidth}/${e.scrollHeight - e.clientHeight}`; }));
    if (i === 1 || i === 3) await p.screenshot({ path: `${out}/map-${w}x${h}-${scale}-${i}.png` });
    await p.evaluate(() => { const np = window.__np; np.combat.enterNode(0); }); await win(p); }
  console.log(w, h, scale, 'overflow x/y per floor', res.join(' '));
});
jobs.push(async () => { for (let k=0;k<60;k+=1) { const p = await open('de', 1, { viewport: { width: 1280, height: 720 } }, 'sig-'+k); await win(p); const at = await p.evaluate(() => window.__np.combat.snapshot().nextChoices.findIndex((n) => n.type==='signal' && n.inside.type==='fight')); if (at<0) { await p.close(); continue; } await p.waitForTimeout(200); await p.keyboard.press('abc'[at]); await p.waitForTimeout(500); console.log('toasts', await p.evaluate(() => [...document.querySelectorAll('.combat-toast')].map((x) => x.textContent).join(' || '))); await p.screenshot({ path: out+'/signal-fight.png' }); return; } });
await Promise.all(jobs.map((j) => j().catch((e) => console.log('FAIL', e.message.slice(0, 300))))); await b.close(); await server.close(); process.exit(0);
