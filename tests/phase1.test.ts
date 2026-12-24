import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { RELIC_LIBRARY } from '../src/game/data/relics';
import { cardById } from '../src/game/cards/cardById';

const relic = (id: string) => {
  const r = RELIC_LIBRARY.find((x) => x.id === id);
  if (!r) throw new Error(`missing relic ${id}`);
  return r;
};

describe('phase 1 engine fixes', () => {
  test('HP carries over between encounters', () => {
    const combat = new CombatSystem();
    const maxHp = combat.snapshot().player.maxHp;
    combat.applyEventDamage(30);
    combat.advanceEncounter();
    expect(combat.snapshot().player.hp).toBe(maxHp - 30);
  });

  test('advancing without events keeps current HP instead of restoring full HP', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('SC-022')) });
    combat.playCard('SC-022'); // malloc: -6 HP
    const hpAfter = combat.snapshot().player.hp;
    expect(hpAfter).toBeLessThan(combat.snapshot().player.maxHp);
    combat.advanceEncounter();
    expect(combat.snapshot().player.hp).toBe(hpAfter);
  });

  test('netfilter passive damages enemies at the start of each round', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('OP-018')) });
    const before = combat.snapshot().enemy.hp;
    combat.endTurn();
    expect(combat.snapshot().enemy.hp).toBeLessThan(before);
  });

  test('self damage triggers NULL_DEREFERENCE instead of killing the player', () => {
    const combat = new CombatSystem({ deck: Array(5).fill(cardById('SC-022')) });
    combat.addRelic(relic('null_dereference'));
    combat.applyEventDamage(combat.snapshot().player.maxHp - 5); // leaves 5 HP
    combat.advanceEncounter();
    combat.playCard('SC-022');
    const snap = combat.snapshot();
    expect(snap.player.hp).toBe(1);
    expect(snap.combatOutcome).toBe('ongoing');
  });

  test('fullReset keeps the selected module and its own starting deck', () => {
    const combat = new CombatSystem();
    combat.selectModule('ext4');
    combat.fullReset();
    const snap = combat.snapshot();
    expect(snap.selectedModuleId).toBe('ext4');
    expect(snap.player.hp).toBe(120);
  });

  test('rollInt is seeded and in range', () => {
    const a = new CombatSystem({ seed: 'x' });
    const b = new CombatSystem({ seed: 'x' });
    for (let i = 0; i < 20; i += 1) {
      const v = a.rollInt(5);
      expect(v).toBe(b.rollInt(5));
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(5);
    }
  });
});
