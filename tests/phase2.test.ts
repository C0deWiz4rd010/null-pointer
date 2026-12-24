import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { cardById } from '../src/game/cards/cardById';

const close = { playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: -1 } };
const bossHex = (c: CombatSystem) => ({ ...c.snapshot().enemy.position });

describe('phase 2 balance rules', () => {
  test('vulnerable stacks are capped', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('OP-003')), ...close });
    for (let i = 0; i < 4; i += 1) combat.playCard('OP-003', bossHex(combat));
    const vuln = combat.snapshot().enemy.statuses.find((s) => s.kind === 'vulnerable');
    expect(vuln?.value).toBe(2);
  });

  test('enemy skip does not stack within a round', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('OP-019')), ...close });
    combat.playCard('OP-019', bossHex(combat));
    combat.playCard('OP-019', bossHex(combat));
    expect(combat.snapshot().log.some((l) => l.includes('Interrupt redundant'))).toBe(true);
  });

  test('the round after a skipped enemy turn is immune to skips', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('OP-019')), ...close });
    combat.playCard('OP-019', bossHex(combat));
    combat.endTurn(); // enemy halted
    expect(combat.snapshot().log.some((l) => l.includes('All enemies halted'))).toBe(true);
    combat.playCard('OP-019', bossHex(combat));
    expect(combat.snapshot().log.some((l) => l.includes('Interrupt resisted'))).toBe(true);
  });

  test('a drained kernel.panic deals reduced damage', () => {
    const run = (drain: boolean) => {
      const combat = new CombatSystem({
        deck: Array(5).fill(cardById(drain ? 'OP-013' : 'OP-018')),
        encounterId: 'kernel-panic',
        playerStart: { q: 0, r: 0 },
        enemyStart: { q: 0, r: -1 },
      });
      // Advance to a round where full damage is meaningfully large.
      for (let i = 0; i < 3; i += 1) combat.endTurn();
      if (drain) {
        for (let i = 0; i < 3; i += 1) combat.playCard('OP-013', bossHex(combat)); // 3 x -3 CPU
      }
      const before = combat.snapshot().player.hp;
      combat.endTurn();
      return before - combat.snapshot().player.hp;
    };
    expect(run(true)).toBeLessThan(run(false));
  });
});

describe('draft generation', () => {
  test('first-encounter drafts offer 3 distinct non-rare, non-exhaust cards', () => {
    for (let i = 0; i < 25; i += 1) {
      const combat = new CombatSystem({ seed: `draft-${i}` });
      const items = combat.getDraftItems();
      expect(items).toHaveLength(3);
      const cards = items.map((it) => (it.kind === 'card' ? it.card : null));
      expect(cards.every((c) => c !== null && c.rarity !== 'rare' && !c.exhaust)).toBe(true);
      expect(new Set(cards.map((c) => c!.id)).size).toBe(3);
    }
  });

  test('drafts are deterministic for a seed', () => {
    const ids = (seed: string) =>
      new CombatSystem({ seed }).getDraftItems().map((it) => (it.kind === 'card' ? it.card.id : it.relic.id));
    expect(ids('same')).toEqual(ids('same'));
  });
});
