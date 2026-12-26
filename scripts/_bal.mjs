// node vite-node scripts/_bal.mjs <runs per module> [hp2,dmg2,hp3,dmg3 ...]: position bot, every module and variant in processes of its own
import { execFile } from 'node:child_process';
import { simulateRun } from '../src/game/sim/simulate.ts'; import { ACT_SCALE } from '../src/game/run/RunPlan.ts';
const a = process.argv.slice(2); const M = ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'];
const setup = (v) => { if (v === 'now') return; const [h2, d2, h3, d3] = v.split(',').map(Number); Object.assign(ACT_SCALE[1], { hp: h2, dmg: d2 }); Object.assign(ACT_SCALE[2], { hp: h3, dmg: d3 }); };
if (a[0] === 'job') { setup(a[1]); const r = []; for (let i = +a[3]; i < +a[4]; i += 1) { const x = simulateRun(a[2], `v-${a[2]}-${i}`, undefined, undefined, 'position'); r.push([x.won, x.cleared, x.stalled, x.rounds.reduce((p, q) => p + q, 0)]); } console.log(JSON.stringify(r)); }
else {
  const n = +a[0]; const vs = a.length > 1 ? a.slice(1) : ['now']; const size = 10; const jobs = [];
  for (const v of vs) for (const m of M) for (let i = 0; i < n; i += size) jobs.push([v, m, i, Math.min(n, i + size)]);
  const res = {}; await Promise.all(Array.from({ length: 16 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) { const out = await new Promise((ok, no) => execFile(process.execPath, ['node_modules/vite-node/vite-node.mjs', 'scripts/_bal.mjs', 'job', ...j.map(String)], (e, o) => (e ? no(e) : ok(JSON.parse(o))))); (res[`${j[0]}|${j[1]}`] ??= []).push(...out); } }));
  for (const v of vs) { const w = M.map((m) => res[`${v}|${m}`]); const all = w.flat(); const h = {}; for (const x of all) if (!x[0]) h[x[1]] = (h[x[1]] ?? 0) + 1;
    console.log(v, M.map((m, i) => `${m} ${Math.round(w[i].filter((x) => x[0]).length / n * 100)}%`).join(' '), `| mean ${Math.round(all.filter((x) => x[0]).length / all.length * 100)}% stalled ${all.filter((x) => x[2]).length} rounds/run ${Math.round(all.reduce((p, x) => p + x[3], 0) / all.length)}`, 'lost after', JSON.stringify(h)); }
}
