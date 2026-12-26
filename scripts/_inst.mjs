// node scripts/_inst.mjs <outdir>: start screen with the install and update buttons, note for iPhones
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5334, watch: null, hmr: false }, logLevel: 'error' }); await server.listen(); const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([['desk', 1280, 720, {}], ['phone', 393, 760, { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1' }]].map(async ([n, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, locale: 'de-DE', ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message)); p.on('requestfailed', (r) => console.log(n, r.url(), r.failure()?.errorText)); await p.goto(server.resolvedUrls.local[0]); await p.waitForSelector('.module-card'); await p.waitForFunction(() => window.__np); await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/${n}-top.png` });
  await p.evaluate(() => { window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} })); window.__np.updated = true; window.__np.renderModuleSelect(); document.querySelector('.module-select-footer').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${n}-foot.png` });
  if (n === 'phone') { await p.evaluate(() => { window.dispatchEvent(new Event('appinstalled')); document.querySelector('.install-app').click(); }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${n}-how.png` }); }
}));
await b.close(); await server.close(); process.exit(0);
