import { describe, expect, test } from 'vitest';
import { simulateAll } from '../src/game/sim/simulate';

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

  test('the full run can be won across the module roster', () => {
    const avgWin = summaries.reduce((sum, s) => sum + s.winRate, 0) / summaries.length;
    expect(avgWin).toBeGreaterThanOrEqual(0.05);
  });
});
