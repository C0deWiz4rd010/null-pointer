import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ENEMIES } from '../src/game/combat/enemies';
import { planKind, planText, type EnemyPlan } from '../src/game/combat/enemyPlans';
import { parseRunSave } from '../src/game/run/runSave';

const base: EnemyPlan = { label: 'X', kind: 'idle', steps: [], aim: null, cpu: 0, starved: false, phaseTwo: false, advancesPattern: false };

describe('enemy plans', () => {
  test('the category follows the most important step', () => {
    const attack = { type: 'attack', damage: 4, hits: 1 } as const;
    const burn = { type: 'status', status: 'burn', value: 1, duration: 2 } as const;
    expect(planKind([burn, attack])).toBe('attack');
    expect(planKind([burn])).toBe('debuff');
    expect(planKind([{ type: 'heal', amount: 3 }])).toBe('defend');
    expect(planKind([{ type: 'advance' }])).toBe('move');
    expect(planKind([])).toBe('idle');
  });

  test.each([
    [{ label: 'IRQ_STORM', steps: [{ type: 'attack', damage: 3, hits: 4 }] }, 'IRQ_STORM :: 4x3 damage'],
    [{ label: 'EXEC', steps: [{ type: 'attack', damage: 4, hits: 1 }], starved: true, phaseTwo: true }, 'EXEC :: 4 damage [STARVED] [PHASE 2]'],
    [{ label: 'KEY_EXCHANGE', starved: true }, 'KEY_EXCHANGE :: fizzles (drained)'],
    [{ label: 'ROOTED' }, 'ROOTED :: advance denied'],
    [{ label: 'BRUTEFORCE', steps: [{ type: 'attack', damage: 4, hits: 2 }], aim: { mode: 'chase', range: 1 } }, 'BRUTEFORCE :: 2x4 damage @ chase 2'],
    [{ label: 'TUNNEL', steps: [{ type: 'attack', damage: 9, hits: 1 }], aim: { mode: 'locked', shape: 'line', cells: [] } }, 'TUNNEL :: 9 damage @ line'],
  ] as Array<[Partial<EnemyPlan>, string]>)('text %#', (part, text) => {
    expect(planText({ ...base, ...part })).toBe(text);
  });

  test.each(ENEMIES.map((e) => e.id))('%s does exactly what it announced, for 12 rounds', (id) => {
    const c = new CombatSystem({ seed: `plan-${id}`, encounterId: id, deck: Array.from({ length: 6 }, () => cardById('OP-018')) });
    const kinds = new Set<string>();
    for (let round = 0; round < 12; round += 1) {
      const e = c as unknown as { player: { hp: number }; enemies: Array<{ hp: number; maxHp: number }> };
      e.player.hp = 80; // outlive the test
      e.enemies[0].hp = Math.round(e.enemies[0].maxHp * (round < 6 ? 0.9 : 0.4)); // and see both phases
      const announced = c.snapshot().intents;
      c.takeEvents();
      c.endTurn();
      const actions = c.takeEvents().flatMap((e) => (e.type === 'action' ? [{ uid: e.target, label: e.label, kind: e.kind }] : []));
      // The second enemy may see the player moved or weakened by the first; the first one is exact.
      kinds.add(announced[0].kind);
      if (announced[0].label === 'HALTED') { expect(actions).toEqual([]); continue; }
      expect(actions[0]).toEqual({ uid: announced[0].uid, label: announced[0].label, kind: announced[0].kind });
    }
    expect(kinds.has('attack') || kinds.has('debuff')).toBe(true);
  });
});

test('runs saved under other rules are not continued', () => {
  const save = new CombatSystem().serializeRun();
  expect(parseRunSave(save)).not.toBeNull();
  expect(parseRunSave({ ...save, rules: save.rules + 1 })).toBeNull();
  const { rules: _rules, ...old } = save;
  expect(parseRunSave(old)).toBeNull(); // saves without a number are from rules 1
});
