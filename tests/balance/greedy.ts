import { describe, expect, test } from 'vitest';
import { simulateModule } from '../../src/game/sim/simulate';

/**
 * Guard rails for the greedy bot in src/game/sim/simulate.ts. The bot plays worse than a human,
 * so the bounds are intentionally wide: they catch broken balance (a module that cannot get
 * anywhere, or a run that is trivially safe) rather than fine-tuning.
 * One file per module, so that they are computed side by side.
 */
export function greedyBot(moduleId: string): void {
  describe(`balance simulation (greedy bot): ${moduleId}`, () => {
    const s = simulateModule(moduleId, 40);

    test('gets reasonably deep and is not trivially safe', () => {
      expect(s.avgCleared).toBeGreaterThanOrEqual(3);
      expect(s.winRate).toBeLessThanOrEqual(0.85);
      expect(s.avgRounds).toBeGreaterThanOrEqual(4);
      expect(s.avgRounds).toBeLessThanOrEqual(14);
    });

    test('a hand is a choice: most of them cost more than the round gives', () => {
      expect(s.fullHands).toBeLessThanOrEqual(0.5);
    });
  });
}
