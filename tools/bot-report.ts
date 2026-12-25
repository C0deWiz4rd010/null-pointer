import { execFile } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MODULES } from '../src/game/run/modules';
import { simulateModule, type BotKind, type ModuleSummary } from '../src/game/sim/simulate';

// Balance bot report. Usage: npm run bot -- [runs per module, default 300] [greedy|position|both]
// Every module and bot runs in a process of its own.
const [runsArg, botArg = 'both', moduleArg] = process.argv.slice(2);
const runs = Number(runsArg ?? 300);

if (moduleArg) {
  console.log(JSON.stringify(simulateModule(moduleArg, runs, botArg as BotKind)));
} else {
  const started = performance.now();
  const bots: BotKind[] = botArg === 'both' ? ['greedy', 'position'] : [botArg as BotKind];
  const viteNode = fileURLToPath(new URL('../node_modules/vite-node/vite-node.mjs', import.meta.url));
  const run = (bot: BotKind, id: string) => new Promise<ModuleSummary>((resolve, reject) => {
    execFile(process.execPath, [viteNode, 'tools/bot-report.ts', String(runs), bot, id], (error, out) => (error ? reject(error) : resolve(JSON.parse(out) as ModuleSummary)));
  });

  const jobs = bots.flatMap((bot) => MODULES.map((m) => ({ bot, id: m.id })));
  const results = new Map<string, ModuleSummary>();
  const workers = Array.from({ length: Math.max(1, Math.min(jobs.length, Math.floor(cpus().length / 2))) }, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) results.set(`${job.bot}:${job.id}`, await run(job.bot, job.id));
  });
  await Promise.all(workers);

  const pct = (v: number) => `${(v * 100).toFixed(1)} %`;
  for (const bot of bots) {
    const rows = MODULES.map((m) => results.get(`${bot}:${m.id}`)!);
    console.log(`\n${bot === 'greedy' ? 'Einfacher Bot (ignoriert das Brett)' : 'Positions-Bot'}\n`);
    console.log('| Modul | Siegquote | Kämpfe geschafft | Runden/Kampf | HP-Verlust/Kampf | ausgewichen | Hand ganz spielbar | ohne Ergebnis |');
    console.log('|---|---|---|---|---|---|---|---|');
    for (const r of rows) console.log(`| ${r.moduleId} | ${pct(r.winRate)} | ${r.avgCleared.toFixed(2)} | ${r.avgRounds.toFixed(2)} | ${r.avgHpLostPerFight.toFixed(1)} | ${pct(r.dodged)} | ${pct(r.fullHands)} | ${pct(r.stalled)} |`);
    console.log(`\nMittlere Siegquote ${pct(rows.reduce((s, r) => s + r.winRate, 0) / rows.length)}`);
  }
  console.log(`\n${runs} Läufe je Modul, ${((performance.now() - started) / 1000).toFixed(1)} s.`);
}
