import { chromium } from '@playwright/test'; import { createServer } from 'vite';
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5322, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([[1, [[1440,900],[1366,768],[1280,720],[1024,768],[900,700]], {}], [1, [[393,852],[360,640],[320,640],[740,360],[844,390]], { hasTouch: true, isMobile: true }], [1.5, [[1440,900],[1366,768],[1024,768]], {}], [1.5, [[393,852],[360,640]], { hasTouch: true, isMobile: true }]].map(async ([textScale, sizes, o]) => {
  const p = await (await b.newContext(o)).newPage();
  await p.addInitScript((t) => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0, lang: 'de', textScale: t } })), textScale);
  await p.goto(server.resolvedUrls.local[0]); await p.waitForSelector('.module-card'); await p.keyboard.press('1'); await p.waitForSelector('.hand-grid .card'); await p.waitForTimeout(2500);
  for (const [width, height] of sizes) for (const n of [5, 8]) {
    await p.setViewportSize({ width, height });
    await p.evaluate((k) => { const np = window.__np, c = np.combat, s = c.capture(); while (s.combat.hand.length > k) s.combat.hand.pop(); while (s.combat.hand.length < k) s.combat.hand.push({ ...s.combat.hand[0], uid: 'x' + s.combat.hand.length }); c.load(s); np.render(); }, n);
    await p.waitForTimeout(350);
    console.log(textScale, width, height, n, await p.evaluate(() => [...document.querySelectorAll('.end-turn, .undo-button, .deck-button, .log-button, .ability-button, .cpu-chip, .stat-body, .intent, .boot .icon-button')].flatMap((el) => {
      const x = el.getBoundingClientRect(), r = []; if (x.right > innerWidth + 1 || x.bottom > innerHeight + 1 || x.left < -1) r.push('OUT ' + el.className);
      if (el.matches('button')) for (const f of [0.15, 0.5, 0.85]) { const t = document.elementFromPoint(x.left + x.width * f, x.top + x.height / 2); if (!el.contains(t)) r.push(el.className.split(' ').pop() + '@' + f + ' by ' + (t?.className?.baseVal ?? t?.className)); }
      return r; }).join('; ')));
  }
}));
await b.close(); await server.close(); process.exit(0);
