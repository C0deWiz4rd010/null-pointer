import { describe, expect, test } from 'vitest';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { canUpgrade, upgradeCard } from '../src/game/cards/upgrades';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { cardById } from '../src/game/cards/cardById';
import { GAME_EVENTS, cardPickOf } from '../src/game/data/events';

describe('card upgrades', () => {
  test('damage cards gain about 25% and the description follows', () => {
    const mov = cardById('OP-001');
    const up = upgradeCard(mov);
    expect(up.id).toBe('OP-001+');
    expect(up.name).toBe('MOV+');
    expect(up.effects[0].value).toBe(8);
    expect(up.description).toContain('8');
    expect(up.description).not.toBe(mov.description);
  });

  test('upgrades are memoized, resolvable by id and never stack', () => {
    const up = upgradeCard(cardById('OP-001'));
    expect(cardById('OP-001+')).toBe(up);
    expect(canUpgrade(up)).toBe(false);
    expect(upgradeCard(up)).toBe(up);
  });

  test('utility cards without scaling numbers get cheaper instead', () => {
    const poke = cardById('EX-046');
    expect(upgradeCard(poke).cost).toBe(poke.cost - 1);
  });

  test('cards that only draw draw one more at the same cost', () => {
    const up = upgradeCard(cardById('OP-044')); // RET: draw 2, cost 1
    expect(up).toMatchObject({ cost: 1, effects: [{ type: 'draw', value: 3 }] });
  });

  test('free utility cards and exhaust cards cannot be upgraded', () => {
    for (const c of CARD_LIBRARY.filter((x) => x.cost === 0 && !x.effects.some((e) => ['damage', 'armor', 'heal', 'draw', 'regen', 'enemyCpuLoss'].includes(e.type)))) expect(canUpgrade(c), c.id).toBe(false);
    expect(CARD_LIBRARY.filter((c) => c.exhaust).every((c) => !canUpgrade(c))).toBe(true);
  });

  test('every upgradable library card upgrades without losing effects', () => {
    for (const card of CARD_LIBRARY.filter(canUpgrade)) {
      const up = upgradeCard(card);
      expect(up.effects).toHaveLength(card.effects.length);
      expect(up.id).toBe(`${card.id}+`);
    }
  });
});

describe('events', () => {
  test('ids are unique and each event offers exactly options A, B and C', () => {
    expect(new Set(GAME_EVENTS.map((e) => e.id)).size).toBe(GAME_EVENTS.length);
    expect(GAME_EVENTS.length).toBeGreaterThanOrEqual(14);
    for (const ev of GAME_EVENTS) expect(ev.choices.map((c) => c.key)).toEqual(['A', 'B', 'C']);
  });

  test('every option resolves without errors and costs are covered by requiresCycles', () => {
    for (const ev of GAME_EVENTS) {
      for (const choice of ev.choices) {
        const c = new CombatSystem({ seed: `ev-${ev.id}` });
        c.selectModule('netfilter');
        c.addCycles(300);
        const spend = choice.effects.reduce((sum, e) => (e.type === 'cycles' && e.value < 0 ? sum - e.value : sum), 0);
        if (spend > 0) expect(choice.requiresCycles).toBeGreaterThanOrEqual(spend);
        const pick = cardPickOf(choice);
        expect(c.canChoose(choice)).toBe(true);
        const outcomes = c.applyEventEffects(choice.effects, pick ? c.cardsFor(pick)[0].id : undefined);
        expect(outcomes.length, `${ev.id} ${choice.key}`).toBeGreaterThanOrEqual(choice.effects.length);
        expect(c.snapshot().player.hp).toBeGreaterThan(0);
      }
    }
  });

  test('maxHp raises both max and current HP and persists into the next combat', () => {
    const c = new CombatSystem({ seed: 'maxhp' });
    c.selectModule('netfilter');
    const before = c.snapshot().player.maxHp;
    c.applyEventEffects([{ type: 'maxHp', value: 8 }]);
    expect(c.snapshot().player.maxHp).toBe(before + 8);
    c.advanceEncounter();
    expect(c.snapshot().player.maxHp).toBe(before + 8);
  });

  test('cycles, purge and upgrade effects change run state', () => {
    const c = new CombatSystem({ seed: 'effects' });
    c.selectModule('ext4');
    const deck = c.snapshot().deckSize;
    c.applyEventEffects([{ type: 'cycles', value: 40 }, { type: 'removeCard' }, { type: 'upgradeRandomCard' }], c.snapshot().deckContents[0].id);
    const snap = c.snapshot();
    expect(snap.cycles).toBe(40);
    expect(snap.deckSize).toBe(deck - 1);
    expect(snap.deckContents.some((card) => card.id.endsWith('+'))).toBe(true);
  });

  test('purging never shrinks the deck below the minimum size', () => {
    const c = new CombatSystem({ seed: 'purge' });
    c.selectModule('ext4');
    for (let i = 0; i < 20; i += 1) c.applyEventEffects([{ type: 'removeCard' }], c.snapshot().deckContents[0].id);
    expect(c.snapshot().deckSize).toBeGreaterThanOrEqual(6);
  });

  test('upgradeCardInDeck replaces exactly one copy', () => {
    const c = new CombatSystem({ seed: 'up' });
    c.selectModule('netfilter');
    const before = c.snapshot().deckContents.filter((x) => x.id === 'OP-001').length;
    expect(before).toBeGreaterThan(1);
    c.upgradeCardInDeck('OP-001');
    const after = c.snapshot().deckContents;
    expect(after.filter((x) => x.id === 'OP-001')).toHaveLength(before - 1);
    expect(after.filter((x) => x.id === 'OP-001+')).toHaveLength(1);
  });
});
