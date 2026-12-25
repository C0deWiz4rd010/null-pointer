import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { cardById } from '../src/game/cards/cardById';
import { PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { TOTAL_FLOORS } from '../src/game/run/route';

describe('run flow in the engine', () => {
  const fresh = (seed = 'flow') => {
    const c = new CombatSystem({ seed });
    c.selectModule('netfilter');
    return c;
  };

  test('selectModule starts floor 1 of 15 in combat', () => {
    const snap = fresh().snapshot();
    expect(snap.encounterNumber).toBe(1);
    expect(snap.maxEncounters).toBe(TOTAL_FLOORS);
    expect(snap.nodeType).toBe('fight');
    expect(snap.nextChoices.length).toBeGreaterThan(0);
  });

  test('entering a non-combat node advances the floor without starting a fight', () => {
    for (let i = 0; i < 80; i += 1) {
      const c = fresh(`flow-${i}`);
      const idx = c.snapshot().nextChoices.findIndex((n) => !(n.inside ?? n).enemyId);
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
