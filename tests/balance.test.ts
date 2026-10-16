import { describe, expect, test } from 'vitest';
import { simulateAll } from '../src/game/sim/simulate';

/**
 * Guard rails for the greedy bot in src/game/sim/simulate.ts. The bot plays worse than a human,
 * so the bounds are intentionally wide: they catch broken balance (a module that can never win,
 * or a run that is trivially safe) rather than fine-tuning.
 */
describe('balance simulation (greedy bot)', () => {
  const summaries = simulateAll(40);

  test.each(summaries)('$moduleId stays within win-rate and pacing bounds', (s) => {
    expect(s.winRate).toBeGreaterThanOrEqual(0.03);
    expect(s.winRate).toBeLessThanOrEqual(0.85);
    expect(s.avgRounds).toBeGreaterThanOrEqual(4);
    expect(s.avgRounds).toBeLessThanOrEqual(14);
  });
});
