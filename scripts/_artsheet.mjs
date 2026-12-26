// node scripts/_artsheet.mjs <file.ts> <export name> <out.png> <cards|relics|icons>
import { chromium } from '@playwright/test'; import { build } from 'esbuild'; import { pathToFileURL } from 'node:url'; import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs';
const [file, name, out, kind = 'cards'] = process.argv.slice(2);
const tmp = path.join(os.tmpdir(), `art-${process.pid}.mjs`);
await build({ entryPoints: [file], bundle: true, format: 'esm', outfile: tmp, logLevel: 'error' });
const all = (await import(pathToFileURL(tmp)))[name]; fs.rmSync(tmp);
const K = { cards: ['0 0 120 72', 240, 144], relics: ['0 0 64 64', 128, 128], icons: ['0 0 24 24', 72, 72] }[kind];
const pic = (p, w, h) => `<svg viewBox="${K[0]}" width=${w} height=${h}>${p.map((s) => `<path class="${s[0].toLowerCase()}${/[A-Z]/.test(s[0]) ? ' l' : ''}" d="${s.slice(2)}"/>`).join('')}</svg>`;
const sw = kind === 'icons' ? 2 : 4;
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const pg = await b.newPage({ viewport: { width: 1500, height: 600 } });
await pg.setContent(`<style>body{margin:8px;background:#ead8ae;font:11px sans-serif;display:flex;flex-wrap:wrap;gap:10px}figure{margin:0;border:1px solid #0002}svg{overflow:hidden}.i{fill:#2a1c3f}.a{fill:#c8452c}.p{fill:#ead8ae}.l{fill:none;stroke-width:${sw};stroke-linecap:round;stroke-linejoin:round}.i.l{stroke:#2a1c3f}.a.l{stroke:#c8452c}.p.l{stroke:#ead8ae}</style>` + Object.entries(all).map(([n, p]) => `<figure>${pic(p, K[1], K[2])}${pic(p, K[1] / 3, K[2] / 3)}<figcaption>${n}</figcaption></figure>`).join(''));
await pg.screenshot({ path: out, fullPage: true }); await b.close(); console.log(Object.keys(all).length, 'pictures');
