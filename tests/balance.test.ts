import { describe, expect, test } from 'vitest';
import { MODULES } from '../src/game/run/modules';
import { simulateAll, simulateModule } from '../src/game/sim/simulate';

/**
 * Guard rails for the greedy bot in src/game/sim/simulate.ts. The bot plays worse than a human,
 * so the bounds are intentionally wide: they catch broken balance (a module that cannot get
 * anywhere, or a run that is trivially safe) rather than fine-tuning.
 */
describe('balance simulation (greedy bot)', () => {
  const summaries = simulateAll(40);

  test.each(summaries)('$moduleId gets reasonably deep and is not trivially safe', (s) => {
    expect(s.avgCleared).toBeGreaterThanOrEqual(3);
    expect(s.winRate).toBeLessThanOrEqual(0.85);
    expect(s.avgRounds).toBeGreaterThanOrEqual(4);
    expect(s.avgRounds).toBeLessThanOrEqual(14);
  });

  test('a hand is a choice: most of them cost more than the round gives', () => {
    for (const s of summaries) expect(s.fullHands, s.moduleId).toBeLessThanOrEqual(0.5);
  });
});

/** The bot that uses the board. `npm run bot` measures it properly; this only catches a run nobody can win or lose. */
describe('balance simulation (position bot)', () => {
  test('whoever uses the board wins some runs, and not all of them', () => {
    const summaries = MODULES.map((m) => simulateModule(m.id, 3, 'position'));
    const avgWin = summaries.reduce((sum, s) => sum + s.winRate, 0) / summaries.length;
    expect(avgWin).toBeGreaterThanOrEqual(0.3);
    expect(avgWin).toBeLessThan(1);
  }, 60_000);
});
