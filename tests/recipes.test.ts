import { describe, expect, test } from 'vitest';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { cardById } from '../src/game/cards/cardById';
import { IMPACT, SIGNATURES, hitLevel, recipeById, recipeOf } from '../src/renderer/recipes';

describe('effect recipes', () => {
  test('the way of a blow follows from the data of the card', () => {
    const forms = Object.fromEntries([['OP-001', 'slash'], ['OP-016', 'packet'], ['OP-002', 'ember'], ['OP-019', 'chain'], ['OP-047', 'chain'], ['OP-036', 'shove'], ['OP-045', 'plates'], ['OP-013', 'drain'], ['OP-020', 'blast']]);
    for (const [id, form] of Object.entries(forms)) expect(recipeById(id).form, id).toBe(form);
  });

  test('cards without a target show something on the own figure', () => {
    const silent = CARD_LIBRARY.filter((c) => c.target === 'none' && recipeOf(c).cast === null).map((c) => c.name);
    // Healing cards have their own rising lights.
    expect(silent.every((name) => cardById(CARD_LIBRARY.find((c) => c.name === name)!.id).effects.some((e) => ['heal', 'regen', 'healLoss'].includes(e.type))), silent.join()).toBe(true);
  });

  test('at most twelve cards have a picture of their own, and all of them exist', () => {
    const ids = Object.keys(SIGNATURES);
    expect(ids.length).toBeLessThanOrEqual(12);
    for (const id of ids) expect(recipeById(id).signature, cardById(id).name).not.toBeNull();
    expect(new Set(Object.values(SIGNATURES)).size).toBe(ids.length);
  });

  test('an upgraded card looks like the plain one, an unknown id is no error', () => {
    expect(recipeById('EX-030+')).toBe(recipeById('EX-030'));
    expect(recipeById('nothing')).toMatchObject({ form: 'packet', signature: null });
  });

  test('blasts know their reach', () => {
    for (const card of CARD_LIBRARY.filter((c) => c.target === 'aoe')) expect(recipeOf(card)).toMatchObject({ form: 'blast', cast: 'blast', radius: card.radius });
  });
});

describe('hit levels', () => {
  test('grow with the damage and end with the last blow', () => {
    expect([hitLevel(3, 50, 100), hitLevel(6, 50, 100), hitLevel(12, 50, 100), hitLevel(3, 0, 100)]).toEqual(['light', 'medium', 'heavy', 'lethal']);
    expect(hitLevel(8, 20, 28)).toBe('heavy');
    expect(hitLevel(0, 0, 100)).toBe('light');
    expect(Object.values(IMPACT).map((i) => i.stop)).toEqual([0, 45, 80, 120]);
  });
});
