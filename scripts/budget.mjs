// Size budget of the build: node scripts/budget.mjs (after `npm run build`). Fails when the game grows past what a phone should load.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const files = (function list(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? list(path) : [{ path, name, type: extname(name).slice(1), bytes: readFileSync(path) }];
  });
})(process.argv[2] ?? 'dist');

const of = (...types) => files.filter((f) => types.includes(f.type));
const sum = (list, size = (f) => f.bytes.length) => list.reduce((n, f) => n + size(f), 0);
const zipped = (f) => gzipSync(f.bytes).length;
const pictures = of('webp', 'png', 'svg');

/** What is measured, what it weighs and what it may weigh, in KB. */
const BUDGET = [
  ['scripts, gzipped', sum(of('js').filter((f) => f.name !== 'sw.js'), zipped), 360],
  ['styles, gzipped', sum(of('css'), zipped), 20],
  ['pictures', sum(pictures), 2400],
  // The boards of the acts; the larger icons in icons/ are only for installing the game.
  ['largest picture in the game', Math.max(...of('webp').map((f) => f.bytes.length)), 220],
  ['fonts', sum(of('woff2')), 220],
  // screens/ is only shown by the browser before the game is installed.
  ['everything a player loads', sum(files.filter((f) => f.type !== 'woff' && !/[\\/]screens[\\/]/.test(f.path))), 4000],
];

let over = false;
for (const [what, bytes, limit] of BUDGET) {
  const kb = bytes / KB;
  if (kb > limit) over = true;
  console.log(`${kb > limit ? 'OVER' : 'ok  '} ${what.padEnd(28)} ${kb.toFixed(0).padStart(5)} KB of ${limit} KB`);
}
if (over) {
  console.error('The build is over its size budget. Make it smaller, or raise the limit in scripts/budget.mjs with a reason.');
  process.exit(1);
}
