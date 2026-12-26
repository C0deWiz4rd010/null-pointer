// node scripts/_les.mjs <outdir> [port]: every lesson with normal and large letters
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: Number(process.argv[3] ?? 5327), fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const touch = { isMobile: true, hasTouch: true };
await Promise.all([['desk', 1440, 900, {}, 1], ['laptop', 1280, 720, {}, 1], ['laptopbig', 1280, 720, {}, 1.5], ['small', 360, 740, touch, 1], ['smallbig', 360, 740, touch, 1.5], ['landbig', 740, 360, touch, 1.5]].map(async ([n, width, height, o, textScale]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  await p.addInitScript((s) => { localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de', fx: 'low', speed: 0, textScale: s } })); }, textScale);
  await p.goto(server.resolvedUrls.local[0]); await p.waitForSelector('.module-card'); await p.evaluate(() => window.__np.startLessons(null)); await p.waitForTimeout(1200);
  for (const i of [2, 5]) { await p.evaluate((x) => { const np = window.__np; np.lesson.index = x; np.enterLesson(); }, i); await p.waitForTimeout(700); await p.screenshot({ path: `${out}/${n}-${i + 1}.png` }); }
}));
await b.close(); await server.close(); process.exit(0);
