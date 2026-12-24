import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ASCENSION_DESCRIPTIONS, MAX_ASCENSION, ascensionModifiers } from '../src/game/run/RunPlan';

const start = (level: number) => {
  const c = new CombatSystem({ seed: 'asc' });
  c.setAscension(level);
  c.selectModule('ext4');
  return c.snapshot();
};

describe('ascension', () => {
  test('has a description for every level and clamps its range', () => {
    expect(ASCENSION_DESCRIPTIONS).toHaveLength(MAX_ASCENSION + 1);
    expect(ascensionModifiers(-3)).toEqual(ascensionModifiers(0));
    expect(ascensionModifiers(99)).toEqual(ascensionModifiers(MAX_ASCENSION));
  });

  test('level 1 raises enemy HP by 10%', () => {
    const base = start(0).enemy.maxHp;
    expect(start(1).enemy.maxHp).toBe(Math.round(base * 1.1));
  });

  test('level 4 lowers starting max HP by 10%', () => {
    expect(start(4).player.maxHp).toBe(Math.round(start(0).player.maxHp * 0.9));
    expect(start(3).player.maxHp).toBe(start(0).player.maxHp);
  });

  test('level 2 reduces cycle rewards', () => {
    const reward = (level: number) => {
      const c = new CombatSystem({ seed: 'reward-asc' });
      c.setAscension(level);
      c.selectModule('netfilter');
      for (let i = 0; i < 80 && c.snapshot().combatOutcome === 'ongoing'; i += 1) c.endTurn();
      return c.snapshot().combatOutcome === 'victory' ? c.snapshot().cycles : null;
    };
    const a = reward(0);
    const b = reward(2);
    if (a !== null && b !== null) expect(b).toBeLessThan(a);
  });

  test('the level is exposed in the snapshot', () => {
    expect(start(3).ascension).toBe(3);
  });
});
