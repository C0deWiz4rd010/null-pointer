import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Files that must never be precached: the worker itself, source maps and the pictures for the install dialog. */
const EXCLUDED = /(^|\/)sw\.js$|\.map$|^screens\//;

/**
 * Stable short id of a build, from file names and contents. Names alone are not enough: files from
 * `public/` and index.html keep their name when they change.
 */
export function buildVersion(files: ReadonlyArray<{ path: string; content: string | Uint8Array }>): string {
  const hash = createHash('sha256');
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    hash.update(`${file.path}\0`).update(createHash('sha256').update(file.content).digest());
  }
  return hash.digest('hex').slice(0, 10);
}

/**
 * Source of the service worker. Strategy:
 * - the app shell and all built assets are precached on install (the game works fully offline);
 * - page navigations go network-first and fall back to the cached shell, so updates show up as soon
 *   as the player is online but a challenge link (`?seed=...`) still opens offline;
 * - everything else is cache-first with a runtime cache fill;
 * - old caches are deleted on activation.
 */
export function buildServiceWorkerSource(files: readonly string[], version: string): string {
  const list = [...new Set(files.filter((f) => !EXCLUDED.test(f)))].sort();
  return `/* NULL_POINTER service worker — generated at build time, do not edit. */
const PREFIX = 'null-pointer-';
const CACHE = PREFIX + ${JSON.stringify(version)};
const PRECACHE = ${JSON.stringify(list)};
const SCOPE = self.registration.scope;
const SHELL = new URL('index.html', SCOPE).href;
// Servers often send "Vary: Origin"; script and font requests carry an Origin header the precache request did not.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new URL(path, SCOPE).href)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(SHELL, copy));
          }
          return response;
        })
        .catch(() => caches.match(SHELL, MATCH).then((cached) => cached || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request, MATCH).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
`;
}

function listRecursive(root: string, dir = root): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listRecursive(root, full));
    else out.push(relative(root, full).split(sep).join('/'));
  }
  return out;
}

/** Vite plugin: after the build, writes `sw.js` with the list of emitted files into the output folder. */
export function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'null-pointer-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files = listRecursive(outDir).filter((f) => !EXCLUDED.test(f));
      const withShell = files.includes('index.html') ? files : [...files, 'index.html'];
      // "./" resolves to the shell as well, so the bare URL works offline.
      const precache = [...withShell, './'];
      writeFileSync(join(outDir, 'sw.js'), buildServiceWorkerSource(precache, buildVersion(files.map((path) => ({ path, content: readFileSync(join(outDir, path)) })))));
    },
  };
}

