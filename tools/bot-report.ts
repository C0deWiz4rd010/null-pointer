import { simulateAll } from '../src/game/sim/simulate';

// Balance bot report. Usage: npm run bot -- [runs per module, default 300]
const runs = Number(process.argv[2] ?? 300);
const started = performance.now();
const rows = simulateAll(runs);
console.log(`| Modul | Siegquote | Kämpfe geschafft | Runden/Kampf | HP-Verlust/Kampf |`);
console.log(`|---|---|---|---|---|`);
for (const r of rows) {
  console.log(`| ${r.moduleId} | ${(r.winRate * 100).toFixed(1)} % | ${r.avgCleared.toFixed(2)} | ${r.avgRounds.toFixed(2)} | ${r.avgHpLostPerFight.toFixed(1)} |`);
}
const mean = rows.reduce((s, r) => s + r.winRate, 0) / rows.length;
console.log(`\nMittlere Siegquote ${(mean * 100).toFixed(1)} % bei ${runs} Läufen je Modul (${((performance.now() - started) / 1000).toFixed(1)} s).`);
