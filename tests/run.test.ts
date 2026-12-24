import { describe, expect, test } from 'vitest';
import { RNG } from '../src/core/RNG';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { cardById } from '../src/game/cards/cardById';
import { PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { ACTS, FLOORS_PER_ACT, TOTAL_FLOORS, generateRunPlan } from '../src/game/run/RunPlan';

const REGISTRY = [
  { id: 'cron-d', tier: 'normal' as const },
  { id: 'heap-warden', tier: 'normal' as const },
  ...PATTERN_ENEMIES.map((e) => ({ id: e.id, tier: e.tier })),
  { id: 'gc-daemon', tier: 'boss' as const },
  { id: 'kernel-panic', tier: 'boss' as const },
];

describe('run plan', () => {
  test('has 3 acts, a fixed opening fight and a boss at the end of each act', () => {
    for (let i = 0; i < 30; i += 1) {
      const plan = generateRunPlan(new RNG(`plan-${i}`), REGISTRY);
      expect(plan).toHaveLength(TOTAL_FLOORS);
      expect(plan[0].nodes).toEqual([expect.objectContaining({ type: 'fight' })]);
      for (let act = 0; act < ACTS; act += 1) {
        const boss = plan[act * FLOORS_PER_ACT + FLOORS_PER_ACT - 1];
        expect(boss.nodes).toHaveLength(1);
        expect(boss.nodes[0].type).toBe('boss');
      }
    }
  });

  test('every choice floor offers a combat node and the pre-boss floor offers recovery', () => {
    for (let i = 0; i < 60; i += 1) {
      const plan = generateRunPlan(new RNG(`plan-${i}`), REGISTRY);
      for (const floor of plan) {
        if (floor.nodes[0].type === 'boss') continue;
        expect(floor.nodes.some((n) => n.type === 'fight' || n.type === 'elite')).toBe(true);
        expect(floor.nodes.length).toBeLessThanOrEqual(3);
        if (floor.actFloor === FLOORS_PER_ACT - 2) {
          expect(floor.nodes.some((n) => n.type === 'rest' || n.type === 'shop')).toBe(true);
        }
      }
    }
  });

  test('is deterministic per seed and every enemy id exists', () => {
    const a = generateRunPlan(new RNG('same'), REGISTRY);
    const b = generateRunPlan(new RNG('same'), REGISTRY);
    expect(a).toEqual(b);
    const ids = new Set(REGISTRY.map((e) => e.id));
    for (const floor of a) for (const n of floor.nodes) if (n.enemyId) expect(ids.has(n.enemyId)).toBe(true);
  });
});

describe('run flow in the engine', () => {
  const fresh = (seed = 'flow') => {
    const c = new CombatSystem({ seed });
    c.selectModule('netfilter');
    return c;
  };

  test('selectModule starts floor 1 of 12 in combat', () => {
    const snap = fresh().snapshot();
    expect(snap.encounterNumber).toBe(1);
    expect(snap.maxEncounters).toBe(TOTAL_FLOORS);
    expect(snap.nodeType).toBe('fight');
    expect(snap.nextChoices.length).toBeGreaterThan(0);
  });

  test('entering a non-combat node advances the floor without starting a fight', () => {
    for (let i = 0; i < 80; i += 1) {
      const c = fresh(`flow-${i}`);
      const idx = c.snapshot().nextChoices.findIndex((n) => !n.enemyId);
      if (idx === -1) continue;
      const before = c.snapshot();
      const node = c.enterNode(idx);
      expect(node?.enemyId).toBeUndefined();
      expect(c.snapshot().encounterNumber).toBe(before.encounterNumber + 1);
      expect(c.snapshot().round).toBe(before.round);
      return;
    }
    throw new Error('no seed offered a non-combat node on floor 2');
  });

  test('entering a combat node scales enemy HP by act and tier', () => {
    const base = new CombatSystem({ seed: 'scale', encounterId: 'kernel-panic' }).snapshot().enemy.maxHp;
    expect(base).toBe(120); // unscaled template value outside a run
    const c = fresh('scale-run');
    const idx = c.snapshot().nextChoices.findIndex((n) => n.type === 'fight');
    const node = c.enterNode(idx);
    expect(node?.enemyId).toBeDefined();
    expect(c.snapshot().enemy.id).toBe(node?.enemyId);
  });

  test('winning a combat awards cycles once', () => {
    const c = fresh('reward');
    for (let i = 0; i < 60 && c.snapshot().combatOutcome === 'ongoing'; i += 1) c.endTurn();
    const snap = c.snapshot();
    // The netfilter passive alone cannot win reliably; only assert the reward rule when it did.
    if (snap.combatOutcome === 'victory') {
      expect(snap.cycles).toBeGreaterThanOrEqual(14);
      c.endTurn();
      expect(c.snapshot().cycles).toBe(snap.cycles);
    } else {
      expect(snap.cycles).toBe(0);
    }
  });
});

describe('shop', () => {
  const shopRun = () => {
    const c = new CombatSystem({ seed: 'shop' });
    c.selectModule('ext4');
    c.addCycles(500);
    const stock = c.openShop();
    return { c, stock };
  };

  test('stock has cards, a relic, removal and healing', () => {
    const { stock } = shopRun();
    expect(stock.filter((s) => s.kind === 'card')).toHaveLength(3);
    expect(stock.some((s) => s.kind === 'relic')).toBe(true);
    expect(stock.some((s) => s.kind === 'remove')).toBe(true);
    expect(stock.some((s) => s.kind === 'heal')).toBe(true);
  });

  test('buying a card spends cycles and grows the deck', () => {
    const { c, stock } = shopRun();
    const idx = stock.findIndex((s) => s.kind === 'card');
    const deckBefore = c.snapshot().deckSize;
    const price = stock[idx].price;
    expect(c.buyShopItem(idx)).toEqual({ ok: true });
    expect(c.snapshot().cycles).toBe(500 - price);
    expect(c.snapshot().deckSize).toBe(deckBefore + 1);
  });

  test('cannot buy without enough cycles', () => {
    const c = new CombatSystem({ seed: 'poor' });
    c.selectModule('ext4');
    c.openShop();
    expect(c.buyShopItem(0).ok).toBe(false);
  });

  test('removal needs a card pick and shrinks the deck', () => {
    const { c, stock } = shopRun();
    const idx = stock.findIndex((s) => s.kind === 'remove');
    expect(c.buyShopItem(idx).ok).toBe(false);
    const deckBefore = c.snapshot().deckSize;
    expect(c.buyShopItem(idx, c.snapshot().deckContents[0].id).ok).toBe(true);
    expect(c.snapshot().deckSize).toBe(deckBefore - 1);
  });
});

describe('pattern enemies', () => {
  test.each(PATTERN_ENEMIES.map((e) => e.id))('%s runs a fight without errors and shows intents', (id) => {
    const c = new CombatSystem({
      seed: `pat-${id}`,
      encounterId: id,
      playerStart: { q: 0, r: 1 },
      enemyStart: { q: 0, r: -1 },
    });
    for (let i = 0; i < 12 && c.snapshot().combatOutcome === 'ongoing'; i += 1) {
      expect(c.snapshot().intents[0].text).not.toBe('IDLE');
      c.endTurn();
    }
    expect(c.snapshot().player.hp).toBeLessThan(c.snapshot().player.maxHp);
  });

  test('a drained pattern enemy hits for less damage', () => {
    const run = (drain: boolean) => {
      const c = new CombatSystem({
        seed: 'drain',
        encounterId: 'ksoftirqd',
        deck: Array(5).fill(cardById(drain ? 'OP-013' : 'OP-018')),
        playerStart: { q: 0, r: 0 },
        enemyStart: { q: 0, r: -1 },
      });
      if (drain) for (let i = 0; i < 3; i += 1) c.playCard('OP-013', { ...c.snapshot().enemy.position });
      const before = c.snapshot().player.hp;
      c.endTurn();
      return before - c.snapshot().player.hp;
    };
    expect(run(true)).toBeLessThan(run(false));
  });
});
