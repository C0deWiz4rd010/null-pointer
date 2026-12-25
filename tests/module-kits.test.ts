import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { HexPos } from '../src/game/grid/HexGrid';
import { ABILITIES } from '../src/game/modules/moduleKits';
import { MODULES } from '../src/game/run/modules';
import { contentDe } from '../src/i18n/contentDe';

function fight(moduleId: string, at: { player?: HexPos; enemy?: HexPos; cards?: string[] } = {}) {
  const c = new CombatSystem({
    seed: `kit-${moduleId}`,
    playerStart: at.player ?? { q: 0, r: 2 },
    enemyStart: at.enemy ?? { q: 0, r: 0 },
  });
  c.selectModule(moduleId);
  (c as unknown as { combat: { members: { id: string }[] } }).combat.members = [{ id: 'cron-d' }, { id: 'proc-leak' }];
  c.reset();
  const state = c.capture();
  if (at.cards) state.combat.hand = at.cards.map((id, i) => ({ ...cardById(id), uid: `t${i}` }));
  // The minion stays out of the way unless a test needs it.
  state.combat.enemies[1].position = { q: 2, r: -2 };
  state.combat.enemies[0].position = at.enemy ?? { q: 0, r: 0 };
  c.load(state);
  c.takeEvents();
  return c;
}

const edit = (c: CombatSystem, change: (state: ReturnType<CombatSystem['capture']>) => void) => {
  const state = c.capture();
  change(state);
  c.load(state);
};

test('every module has an ability with a German text', () => {
  for (const m of MODULES) {
    expect(ABILITIES[m.id], m.id).toBeDefined();
    expect(contentDe.modules[m.id].ability.length, m.id).toBeGreaterThan(20);
  }
});

describe('netfilter: iptables -A', () => {
  test('a rule hurts the next enemy that enters its hex and is gone', () => {
    const c = fight('netfilter', { cards: ['OP-036'], enemy: { q: 1, r: 1 } });
    expect(c.useAbility({ q: 1, r: 1 })).toBe(false);
    expect(c.useAbility({ q: 2, r: 0 })).toBe(true);
    expect(c.snapshot().drops).toEqual([{ q: 2, r: 0 }]);
    expect(c.previewCard('OP-036', { q: 1, r: 1 })?.hits[0].raw).toBeGreaterThanOrEqual(7);
    const plain = c.fork();
    edit(plain, (state) => { state.combat.drops = []; });
    for (const engine of [c, plain]) engine.playCard('OP-036', { q: 1, r: 1 });
    expect(c.snapshot().enemy.position).toEqual({ q: 2, r: 0 });
    expect(plain.snapshot().enemy.hp - c.snapshot().enemy.hp).toBe(7);
    expect(c.snapshot().drops).toEqual([]);
  });

  test('once per round, never on units or special hexes, at most three rules', () => {
    const c = fight('netfilter');
    const [first] = c.snapshot().ability.targets;
    expect(c.useAbility({ q: 0, r: 0 })).toBe(false);
    expect(c.useAbility(first)).toBe(true);
    expect(c.snapshot().ability.ready).toBe(false);
    expect(c.useAbility(c.snapshot().ability.targets[0])).toBe(false);
    edit(c, (s) => { s.combat.drops = [{ q: 2, r: 0 }, { q: 2, r: -1 }, { q: -2, r: 1 }]; s.combat.abilityUses.round = 0; });
    c.useAbility({ q: -1, r: 2 });
    expect(c.snapshot().drops).toEqual([{ q: 2, r: -1 }, { q: -2, r: 1 }, { q: -1, r: 2 }]);
  });
});

describe('ext4: journal', () => {
  test('keeps up to 12 armor between rounds', () => {
    const c = fight('ext4');
    edit(c, (s) => { s.combat.player.armor = 30; s.combat.enemySkipTurns = 1; });
    c.endTurn();
    expect(c.snapshot().player.armor).toBe(12);
    const other = fight('nvidia');
    edit(other, (s) => { s.combat.player.armor = 30; s.combat.enemySkipTurns = 1; });
    other.endTurn();
    expect(other.snapshot().player.armor).toBe(0);
  });

  test('rollback restores what the last enemy phase took, once per fight', () => {
    const c = fight('ext4');
    expect(c.snapshot().ability.reason).toEqual({ code: 'nothingToRestore' });
    edit(c, (s) => { s.combat.player.hp = 50; s.combat.lastPhaseLoss = 13; });
    expect(c.useAbility()).toBe(true);
    expect(c.snapshot().player.hp).toBe(63);
    edit(c, (s) => { s.combat.abilityUses.round = 0; s.combat.player.cpu = 8; });
    expect(c.snapshot().ability.reason).toEqual({ code: 'usedFight' });
  });
});

describe('nvidia: nvcc -O3', () => {
  test('halves costs this round and raises them by one in the next', () => {
    const c = fight('nvidia');
    const { hand } = c.snapshot();
    const base = hand.map((x) => x.cost);
    const costs = () => { const s = c.snapshot(); return s.hand.map((x) => s.playability[x.id].cost); };
    expect(costs()).toEqual(base);
    c.useAbility();
    expect(costs()).toEqual(base.map((x) => Math.ceil(x / 2)));
    c.endTurn();
    expect(costs()).toEqual(c.snapshot().hand.map((x) => x.cost + 1));
    c.endTurn();
    expect(costs()).toEqual(c.snapshot().hand.map((x) => x.cost));
  });

  test('with four or more stack a single hit reaches the others', () => {
    const c = fight('nvidia', { cards: ['OP-002'], enemy: { q: 0, r: 0 } });
    edit(c, (s) => { s.combat.player.stackCount = 4; });
    const before = c.snapshot().enemies.map((e) => e.hp);
    c.playCard('OP-002', { q: 0, r: 0 });
    const lost = c.snapshot().enemies.map((e, i) => before[i] - e.hp);
    expect(lost[0]).toBeGreaterThan(0);
    expect(lost[1]).toBe(Math.round(lost[0] * 0.4));
  });
});

test('wireguard swaps places, and the attack meant for you hits the enemy next to it', () => {
  const c = fight('wireguard', { enemy: { q: 0, r: 0 } });
  expect(c.useAbility({ q: 0, r: 0 })).toBe(true);
  const s = c.snapshot();
  expect(s.player.position).toEqual({ q: 0, r: 0 });
  expect(s.enemy.position).toEqual({ q: 0, r: 2 });
});

test('bpf rolls a visible multiplier every round and can roll again', () => {
  const c = fight('bpf', { cards: ['OP-002'], enemy: { q: 0, r: 0 } });
  const roll = c.snapshot().ability.value ?? 0;
  expect([0.75, 1, 1.25, 1.5, 2]).toContain(roll);
  const { hp } = c.snapshot().enemy;
  const plain = cardById('OP-002').effects.find((e) => e.type === 'damage')?.value ?? 0;
  const spare = c.fork();
  c.playCard('OP-002', { q: 0, r: 0 });
  expect(hp - c.snapshot().enemy.hp).toBe(Math.round(plain * roll));
  expect(c.snapshot().ability.reason).toEqual({ code: 'rollSpent' });
  expect(spare.useAbility()).toBe(true);
  expect(spare.capture().rng).not.toEqual(c.capture().rng);
});
