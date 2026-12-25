import { expect, test } from 'vitest';
import { MODULES } from '../../src/game/run/modules';
import { simulateModule } from '../../src/game/sim/simulate';

/** The bot that uses the board. `npm run bot` measures it properly; this only catches a run nobody can win or lose. */
test('position bot: whoever uses the board wins some runs, and not all of them', () => {
  const summaries = MODULES.map((m) => simulateModule(m.id, 3, 'position'));
  const avgWin = summaries.reduce((sum, s) => sum + s.winRate, 0) / summaries.length;
  expect(avgWin).toBeGreaterThanOrEqual(0.3);
  expect(avgWin).toBeLessThan(1);
}, 60_000);

test('every module has a greedy bot of its own', () => {
  const files = Object.keys(import.meta.glob('./greedy-*.test.ts'));
  expect(files.map((f) => f.slice('./greedy-'.length, -'.test.ts'.length)).sort()).toEqual(MODULES.map((m) => m.id).sort());
});
