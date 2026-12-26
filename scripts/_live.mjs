// node scripts/_live.mjs <profile dir> <out png>: opens the published game twice in the same browser profile
import { chromium } from '@playwright/test';
const URL_ = 'https://c0dewiz4rd010.github.io/null-pointer/';
const c = await chromium.launchPersistentContext(process.argv[2], { channel: 'chrome', headless: true, args: ['--disable-gpu'], viewport: { width: 1280, height: 720 } });
const p = c.pages()[0] ?? await c.newPage(); const bad = [];
p.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); }); p.on('pageerror', (e) => bad.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
await p.goto(URL_); await p.waitForSelector('.module-card'); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForTimeout(6000);
const look = () => p.evaluate(async () => ({ script: [...document.scripts].map((s) => s.src.split('/').pop()).join(), caches: await caches.keys(), files: (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).length))).join(), update: !!document.querySelector('.load-update'), install: !!document.querySelector('.install-app'), lessons: document.body.textContent.includes('Tutorial') }));
console.log('visit', JSON.stringify(await look()));
const cdp = await c.newCDPSession(p); console.log('app id', (await cdp.send('Page.getAppId')).appId, 'errors', JSON.stringify((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors));
await c.setOffline(true); await p.goto(`${URL_}?seed=x`); await p.waitForSelector('.module-card'); await p.keyboard.press('1'); await p.waitForSelector('.hand-grid .card', { timeout: 15000 }).catch(() => console.log('no fight offline')); await p.waitForTimeout(3000); await p.screenshot({ path: process.argv[3] }); console.log('offline fight', await p.locator('.hand-grid .card').count(), 'cards'); console.log('problems', bad.filter((b) => !/ERR_INTERNET/.test(b)).join('\n') || 'none');
await c.close();
