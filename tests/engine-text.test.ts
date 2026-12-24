import { afterEach, describe, expect, test } from 'vitest';
import type { LockReason } from '../src/game/combat/CombatSystem';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { EnemyPlan } from '../src/game/combat/enemyPlans';
import { setLang } from '../src/i18n';
import { describePlan, reasonText, statusName } from '../src/ui/engineText';

afterEach(() => setLang('en'));

const base: EnemyPlan = { label: 'X', kind: 'attack', steps: [], aim: null, cpu: 0, starved: false, phaseTwo: false, advancesPattern: false };

describe('lock reasons', () => {
  const cases: Array<[LockReason, string, string]> = [
    [{ code: 'cpu', need: 3 }, 'needs 3 CPU', 'braucht 3 CPU'],
    [{ code: 'range', min: 1, max: 1 }, 'out of range (1)', 'außer Reichweite (1)'],
    [{ code: 'range', min: 1, max: 3 }, 'out of range (1–3)', 'außer Reichweite (1–3)'],
    [{ code: 'rooted' }, 'you are rooted', 'du bist gefesselt'],
  ];
  test.each(cases)('%o', (reason, en, de) => {
    expect(reasonText(reason)).toBe(en);
    setLang('de');
    expect(reasonText(reason)).toBe(de);
  });

  test('the engine reports data, and nothing for a playable card', () => {
    const c = new CombatSystem({ seed: 'reasons' });
    const state = c.capture();
    state.combat.player.cpu = 0;
    c.load(state);
    const locked = Object.values(c.snapshot().playability).filter((p) => p.cost > 0);
    for (const p of locked) expect(p.reason).toEqual({ code: 'cpu', need: p.cost });
    expect(locked.length).toBeGreaterThan(0);
    expect(reasonText(null)).toBe('');
  });
});

describe('enemy plans', () => {
  const cases: Array<[Partial<EnemyPlan>, string, string]> = [
    [{ label: 'BRUTEFORCE', steps: [{ type: 'attack', damage: 4, hits: 2 }], aim: { mode: 'chase', range: 1 } }, 'BRUTEFORCE: 2× 4 damage · follows you, reach 2', 'BRUTEFORCE: 2× 4 Schaden · folgt dir, Reichweite 2'],
    [{ label: 'CORRUPT', steps: [{ type: 'attack', damage: 3, hits: 1 }, { type: 'status', status: 'burn', value: 2, duration: 2 }], aim: { mode: 'locked', shape: 'line', cells: [] } }, 'CORRUPT: 3 damage + Burn 2 · marked row', 'CORRUPT: 3 Schaden + Brennen 2 · markierte Reihe'],
    [{ label: 'CONTAIN', steps: [{ type: 'armor', amount: 8, denied: true }] }, 'CONTAIN: no armor (Shield Break)', 'CONTAIN: keine Rüstung (Schildbruch)'],
    [{ label: 'EXEC', steps: [{ type: 'attack', damage: 4, hits: 1 }], starved: true }, 'EXEC: 4 damage · weakened, too little CPU', 'EXEC: 4 Schaden · geschwächt, zu wenig CPU'],
    [{ label: 'KEY_EXCHANGE', starved: true }, 'KEY_EXCHANGE: fizzles, too little CPU', 'KEY_EXCHANGE: verpufft, zu wenig CPU'],
    [{ label: 'ROOTED' }, 'ROOTED: cannot move', 'ROOTED: kann sich nicht bewegen'],
    [{ label: 'IDLE' }, 'IDLE', 'IDLE'],
  ];
  test.each(cases)('%o', (part, en, de) => {
    expect(describePlan({ ...base, ...part })).toBe(en);
    setLang('de');
    expect(describePlan({ ...base, ...part })).toBe(de);
  });

  test('statuses have the names the cards use', () => {
    setLang('de');
    expect(statusName('shieldBreak')).toBe('Schildbruch');
  });
});
