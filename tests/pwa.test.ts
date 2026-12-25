import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import { Installer } from '../src/pwa';
import { buildServiceWorkerSource, buildVersion } from '../tools/pwa';

const root = join(__dirname, '..');

// ── Service worker behaviour in a simulated worker scope ─────────────────────

type Handler = (event: Record<string, unknown>) => void;

class FakeCache {
  readonly entries = new Map<string, unknown>();
  readonly modes = new Set<string | undefined>();
  async addAll(requests: Array<{ url: string; cache?: string }>) { for (const { url, cache } of requests) { this.entries.set(url, `precached:${url}`); this.modes.add(cache); } }
  async put(key: string | { url: string }, value: unknown) { this.entries.set(typeof key === 'string' ? key : key.url, value); }
}

function createWorker(files: string[], version: string, options: { online?: boolean } = {}) {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, FakeCache>();
  let online = options.online ?? true;
  const calls = { skipWaiting: 0, claim: 0, fetches: [] as string[], fetchModes: [] as Array<string | undefined> };
  const matchOptions: Array<{ ignoreVary?: boolean } | undefined> = [];

  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new FakeCache());
      return stores.get(name) as FakeCache;
    },
    async keys() { return [...stores.keys()]; },
    async delete(name: string) { return stores.delete(name); },
    async match(request: string | { url: string }, options?: { ignoreVary?: boolean }) {
      matchOptions.push(options);
      const key = typeof request === 'string' ? request : request.url;
      for (const store of stores.values()) if (store.entries.has(key)) return store.entries.get(key);
      return undefined;
    },
  };

  const self = {
    registration: { scope: 'https://game.test/null-pointer/' },
    location: { origin: 'https://game.test' },
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler; },
    skipWaiting: async () => { calls.skipWaiting += 1; },
    clients: { claim: async () => { calls.claim += 1; } },
  };

  const fetchImpl = async (request: { url: string }, init?: { cache?: string }) => {
    calls.fetchModes.push(init?.cache);
    calls.fetches.push(request.url);
    if (!online) throw new Error('offline');
    const response = { ok: true, type: 'basic', url: request.url, clone() { return this; } };
    return response;
  };

  const sandbox = {
    self, caches, URL, fetch: fetchImpl,
    Response: { error: () => ({ error: true }) },
    Request: class { cache?: string; constructor(readonly url: string, init?: { cache?: string }) { this.cache = init?.cache; } },
    Promise,
  };
  vm.createContext(sandbox);
  vm.runInContext(buildServiceWorkerSource(files, version), sandbox);

  /** Runs an event handler and returns the promise handed to waitUntil / respondWith. */
  const dispatch = async (type: string, extra: Record<string, unknown> = {}) => {
    let pending: Promise<unknown> | undefined;
    const event = { ...extra, waitUntil: (p: Promise<unknown>) => { pending = p; }, respondWith: (p: Promise<unknown>) => { pending = p; } };
    handlers[type](event);
    return { handled: pending !== undefined, result: await pending };
  };

  return { stores, calls, matchOptions, dispatch, setOnline: (v: boolean) => { online = v; } };
}

const FILES = ['index.html', 'assets/index-abc.js', 'assets/pixi-def.js', 'assets/index.css', 'icons/icon-192.png', 'manifest.webmanifest', './'];

describe('service worker generation', () => {
  test('the version is stable for the same files and changes when they change', () => {
    const a = { path: 'a', content: '1' };
    const b = { path: 'b', content: '2' };
    expect(buildVersion([a, b])).toBe(buildVersion([b, a]));
    expect(buildVersion([a, b])).not.toBe(buildVersion([a, { path: 'c', content: '2' }]));
    expect(buildVersion([a, b])).not.toBe(buildVersion([a, { path: 'b', content: '3' }]));
    expect(buildVersion([a])).toMatch(/^[0-9a-f]{10}$/);
  });

  test('the generated source is valid JavaScript and skips maps and itself', () => {
    const source = buildServiceWorkerSource([...FILES, 'sw.js', 'assets/index.js.map'], 'v1');
    expect(() => new vm.Script(source)).not.toThrow();
    expect(source).not.toContain('index.js.map');
    expect(source).not.toMatch(/"sw\.js"/);
    expect(source).toContain('"assets/pixi-def.js"');
  });
});

describe('service worker behaviour', () => {
  test('install precaches the shell and assets under the worker scope, then activates immediately', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    const cache = w.stores.get('null-pointer-v1');
    expect(cache).toBeDefined();
    expect(cache?.entries.has('https://game.test/null-pointer/index.html')).toBe(true);
    expect(cache?.entries.has('https://game.test/null-pointer/assets/index-abc.js')).toBe(true);
    expect(cache?.entries.has('https://game.test/null-pointer/')).toBe(true);
    expect(w.calls.skipWaiting).toBe(1);
  });

  test('activate removes caches of older versions only', async () => {
    const w = createWorker(FILES, 'v2');
    await w.stores.set('null-pointer-v1', new FakeCache());
    await w.stores.set('some-other-app', new FakeCache());
    await w.dispatch('activate');
    expect([...w.stores.keys()].sort()).toEqual(['some-other-app']);
    expect(w.calls.claim).toBe(1);
  });

  test('assets are served from the cache without touching the network', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    const { result } = await w.dispatch('fetch', { request: { method: 'GET', url: 'https://game.test/null-pointer/assets/index-abc.js', mode: 'no-cors' } });
    expect(result).toBe('precached:https://game.test/null-pointer/assets/index-abc.js');
    expect(w.calls.fetches).toHaveLength(0);
  });

  test('unknown same-origin assets are fetched once and then cached', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    const url = 'https://game.test/null-pointer/assets/late.png';
    await w.dispatch('fetch', { request: { method: 'GET', url, mode: 'no-cors' } });
    await new Promise((r) => setTimeout(r, 0));
    expect(w.stores.get('null-pointer-v1')?.entries.has(url)).toBe(true);
    const second = await w.dispatch('fetch', { request: { method: 'GET', url, mode: 'no-cors' } });
    expect((second.result as { url?: string }).url).toBe(url);
    expect(w.calls.fetches).toHaveLength(1);
  });

  test('cache lookups ignore the Vary header (scripts send Origin, the precache request did not)', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    await w.dispatch('fetch', { request: { method: 'GET', url: 'https://game.test/null-pointer/assets/index-abc.js', mode: 'cors' } });
    w.setOnline(false);
    await w.dispatch('fetch', { request: { method: 'GET', url: 'https://game.test/null-pointer/', mode: 'navigate' } });
    expect(w.matchOptions.length).toBeGreaterThanOrEqual(2);
    for (const options of w.matchOptions) expect(options).toEqual({ ignoreVary: true });
  });

  test('navigation works offline, including challenge links with a query string', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    w.setOnline(false);
    const { result } = await w.dispatch('fetch', { request: { method: 'GET', url: 'https://game.test/null-pointer/?seed=abc&asc=2', mode: 'navigate' } });
    expect(result).toBe('precached:https://game.test/null-pointer/index.html');
  });

  test('navigation asks the server when online, not the memory of the browser', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    const { result } = await w.dispatch('fetch', { request: { method: 'GET', url: 'https://game.test/null-pointer/', mode: 'navigate' } });
    expect((result as { url: string }).url).toBe('https://game.test/null-pointer/');
    // GitHub Pages lets browsers keep a page for ten minutes. After an update its scripts are gone from the server.
    expect(w.calls.fetchModes).toEqual(['no-cache']);
    expect([...(w.stores.get('null-pointer-v1')?.modes ?? [])]).toEqual(['reload']);
    // The kept page has to fit the kept scripts, so a newer one does not replace it.
    await new Promise((r) => setTimeout(r, 0));
    expect(w.stores.get('null-pointer-v1')?.entries.get('https://game.test/null-pointer/index.html')).toBe('precached:https://game.test/null-pointer/index.html');
  });

  test('non-GET and cross-origin requests are left alone', async () => {
    const w = createWorker(FILES, 'v1');
    await w.dispatch('install');
    const post = await w.dispatch('fetch', { request: { method: 'POST', url: 'https://game.test/null-pointer/api', mode: 'cors' } });
    const foreign = await w.dispatch('fetch', { request: { method: 'GET', url: 'https://cdn.example/x.js', mode: 'cors' } });
    expect(post.handled).toBe(false);
    expect(foreign.handled).toBe(false);
  });
});

// ── Manifest, icons, document ─────────────────────────────────────────────────

describe('web app manifest', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public', 'manifest.webmanifest'), 'utf-8')) as {
    name: string; short_name: string; start_url: string; scope: string; display: string;
    theme_color: string; background_color: string;
    icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  };

  test('has everything an installable app needs', () => {
    expect(manifest.name).toBe('NULL_POINTER');
    expect(manifest.short_name.length).toBeGreaterThan(0);
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test('uses relative URLs so it works under any base path', () => {
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    for (const icon of manifest.icons) expect(icon.src.startsWith('/')).toBe(false);
  });

  test('has an id of its own: games on the same host would otherwise count as one app', () => {
    expect(new URL((manifest as unknown as { id: string }).id, 'https://host.test').pathname).toBe('/null-pointer/');
  });

  test('shows pictures in the install dialog that exist and have the stated size', () => {
    const { screenshots } = manifest as unknown as { screenshots: Array<{ src: string; sizes: string; form_factor: string }> };
    expect(new Set(screenshots.map((s) => s.form_factor))).toEqual(new Set(['wide', 'narrow']));
    for (const { src, sizes } of screenshots) {
      const jpg = readFileSync(join(root, 'public', src));
      let at = 2;
      while (jpg[at + 1] < 0xc0 || jpg[at + 1] > 0xc2) at += 2 + jpg.readUInt16BE(at + 2);
      expect(`${jpg.readUInt16BE(at + 7)}x${jpg.readUInt16BE(at + 5)}`, src).toBe(sizes);
    }
  });

  test('ships 192px, 512px and maskable icons that exist and have the stated size', () => {
    const purposes = manifest.icons.map((i) => i.purpose ?? 'any');
    expect(purposes).toContain('maskable');
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const icon of manifest.icons) {
      const file = join(root, 'public', icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      const png = readFileSync(file);
      expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(png.readUInt32BE(16)).toBe(w);
      expect(png.readUInt32BE(20)).toBe(h);
    }
  });
});

describe('index.html', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf-8');

  test('links the manifest, icons and theme colour', () => {
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="theme-color"');
    // On iPhones the installed game would otherwise lie under the clock and the notch.
    expect(html).not.toContain('viewport-fit=cover');
    expect(html).not.toContain('black-translucent');
  });

  test('has no external font or script requests (offline-safe)', () => {
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\/(?!www\.w3\.org)/);
  });

  test('referenced icon files exist', () => {
    expect(existsSync(join(root, 'public', 'favicon.png'))).toBe(true);
    expect(existsSync(join(root, 'public', 'icons', 'apple-touch-icon.png'))).toBe(true);
  });
});

describe('installing the game', () => {
  const browser = (userAgent: string, more: { touch?: number; standalone?: boolean } = {}) => Object.assign(new EventTarget(), {
    navigator: { userAgent, maxTouchPoints: more.touch ?? 0, standalone: more.standalone },
    matchMedia: () => ({ matches: false }),
  }) as unknown as Window;

  test('keeps the offer of the browser and uses it once', async () => {
    const win = browser('Mozilla/5.0 (Windows NT 10.0) Chrome/140');
    let changes = 0;
    let asked = 0;
    const installer = new Installer(() => { changes += 1; }, win);
    expect(installer.way).toBeNull();
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { asked += 1; } });
    win.dispatchEvent(offer);
    expect(offer.defaultPrevented).toBe(true);
    expect([installer.way, changes]).toEqual(['dialog', 1]);
    await installer.install();
    await installer.install();
    expect([installer.way, asked]).toEqual([null, 1]);
  });

  test('explains the way by hand on iPhones and iPads, until the game is installed', () => {
    const way = (win: Window) => new Installer(() => {}, win).way;
    expect(way(browser('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', { touch: 5 }))).toBe('by-hand');
    expect(way(browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { touch: 5 }))).toBe('by-hand');
    expect(way(browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'))).toBeNull();
    expect(way(browser('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', { touch: 5, standalone: true }))).toBeNull();
  });
});
