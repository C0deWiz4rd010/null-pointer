import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Serves the build like GitHub Pages: pages may be kept for ten minutes, and an update takes the old scripts away. */
async function pages(): Promise<{ url: string; update: () => void; server: Server }> {
  let version = 1;
  const server = createServer((request, response) => {
    void (async () => {
      const path = normalize(new URL(request.url ?? '/', 'http://x').pathname.replace('/null-pointer/', '') || 'index.html').replace(/^\.$/, 'index.html');
      // The main script has another name in every version.
      const real = path.replace(`-v${version}.js`, '.js');
      try {
        if (/assets.index-.*\.js$/.test(path) && real === path) throw new Error('gone');
        let body: Buffer | string = await readFile(join('node_modules/.e2e', real));
        if (/index\.html$|sw\.js$/.test(real)) body = body.toString().replace(/(assets\/index-[\w-]+)\.js/g, `$1-v${version}.js`).replace('const CACHE = PREFIX + ', `const CACHE = PREFIX + 'v${version}' + `).replace('<div id="app">', `<div id="app" data-version="${version}">`);
        response.writeHead(200, { 'content-type': TYPES[extname(real)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
        response.end(body);
      } catch {
        response.writeHead(404).end();
      }
    })();
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/null-pointer/`, update: () => { version = 2; }, server };
}

test('right after an update a returning player gets the new version, with and without a network', async ({ page, context }) => {
  const { url, update, server } = await pages();
  const version = () => page.locator('#app').getAttribute('data-version');
  const caches = () => page.evaluate(async () => (await window.caches.keys()).map((key) => /v\d/.exec(key)?.[0]));
  try {
    await page.goto(url);
    await expect(page.locator('.module-card')).toHaveCount(5);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    expect(await version()).toBe('1');

    update();
    await page.goto(`${url}?`);
    await page.goto(url);
    await expect(page.locator('.module-card')).toHaveCount(5);
    expect(await version()).toBe('2');
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect.poll(caches).toEqual(['v2']);

    await context.setOffline(true);
    await page.goto(`${url}?seed=x`);
    await expect(page.locator('.module-card')).toHaveCount(5);
    expect(await version()).toBe('2');
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
