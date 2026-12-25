import { describe, expect, test } from 'vitest';
import { CARD_LIBRARY, startingDeckForModule } from '../src/game/cards/CardLibrary';
import { MODULES } from '../src/game/run/modules';

describe('card library integrity', () => {
  test('ids are unique', () => {
    const ids = CARD_LIBRARY.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('has roughly 90 cards across the three rarities', () => {
    expect(CARD_LIBRARY.length).toBeGreaterThanOrEqual(90);
    for (const rarity of ['common', 'uncommon', 'rare'] as const) {
      expect(CARD_LIBRARY.filter((c) => c.rarity === rarity).length).toBeGreaterThanOrEqual(10);
    }
  });

  test('every card is well-formed', () => {
    for (const c of CARD_LIBRARY) {
      expect(c.cost, c.id).toBeGreaterThanOrEqual(0);
      expect(c.effects.length > 0 || c.service !== undefined, c.id).toBe(true);
      expect(c.description.length, c.id).toBeGreaterThan(5);
      if (c.target === 'enemy' || c.target === 'aoe') expect(c.range, c.id).toBeDefined();
      if (c.range) expect(c.range.min, c.id).toBeLessThanOrEqual(c.range.max);
      for (const e of c.effects) expect(Number.isFinite(e.value), c.id).toBe(true);
    }
  });

  test('every module starting deck resolves and has 10 cards', () => {
    for (const m of MODULES) expect(startingDeckForModule(m.id)).toHaveLength(10);
  });

  test('the previously unused conditions now appear on a card', () => {
    const used = new Set(CARD_LIBRARY.flatMap((c) => c.effects.map((e) => e.condition?.kind)));
    expect(used.has('playerHpBelow')).toBe(true);
    expect(used.has('stackAtLeast')).toBe(true);
  });
});
