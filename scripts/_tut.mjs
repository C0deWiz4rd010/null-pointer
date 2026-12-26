// every tutorial step: node scripts/_tut.mjs <outdir>
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port: 5323, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
await Promise.all([['d', 1366, 768, {}], ['p', 393, 852, { hasTouch: true, isMobile: true }], ['l', 740, 360, { hasTouch: true, isMobile: true }]].map(async ([n, width, height, o]) => {
  const p = await (await b.newContext({ viewport: { width, height }, ...o })).newPage(); p.on('pageerror', (e) => console.log(n, e.message));
  await p.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de' } })));
  await p.goto(server.resolvedUrls.local[0]); await p.waitForSelector('.module-card'); await p.keyboard.press('1'); await p.waitForSelector('.tutorial-panel:not(.hidden) .action-button'); await p.waitForTimeout(2500);
  for (let i = 0; i < 11; i++) { await p.waitForTimeout(150); await p.screenshot({ path: `${out}/${n}${String(i).padStart(2, '0')}.png` }); const x = p.locator('.tutorial-actions .primary'); if (!(await x.count())) break; await x.click({ timeout: 2000 }).catch((e) => console.log(n, i, e.message.split('\n')[0])); }
}));
await b.close(); await server.close(); process.exit(0);
