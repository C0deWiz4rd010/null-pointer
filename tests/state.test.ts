import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { EngineState } from '../src/game/combat/state';
import { MODULES } from '../src/game/run/modules';

/** Plays the first affordable cards of a turn; good enough to touch most of the state. */
function playTurn(c: CombatSystem): void {
  for (let i = 0; i < 8; i += 1) {
    const snap = c.snapshot();
    const card = snap.hand.find((x) => snap.playability[x.id].canPlay);
    if (!card || snap.combatOutcome !== 'ongoing') break;
    c.selectCard(card.uid);
    const target = c.snapshot().validTargetHexes[0];
    c.playCard(card.uid, target);
  }
  c.endTurn();
}

function started(moduleId = 'nvidia', seed = 'state'): CombatSystem {
  const c = new CombatSystem();
  c.setSeed(seed);
  c.selectModule(moduleId);
  return c;
}

/** Without the grid (a fixed board with methods). */
const visible = (c: CombatSystem) => ({ ...c.snapshot(), grid: null });

describe('engine state', () => {
  test('is plain data: it survives JSON and continues with the same random numbers', () => {
    for (const mod of MODULES) {
      const c = started(mod.id);
      playTurn(c);
      const state = c.capture();
      const copy = new CombatSystem({ state: JSON.parse(JSON.stringify(state)) as EngineState });
      expect(copy.capture()).toEqual(state);
      for (let i = 0; i < 4; i += 1) {
        playTurn(c);
        playTurn(copy);
        expect(visible(copy)).toEqual(visible(c));
      }
    }
  });

  test('a fork and its original do not affect each other', () => {
    const c = started();
    const before = c.capture();
    const fork = c.fork();
    for (let i = 0; i < 5; i += 1) playTurn(fork);
    fork.addCycles(99);
    fork.addCardToDeck(cardById('OP-002'));
    expect(c.capture()).toEqual(before);
    expect(fork.capture()).not.toEqual(before);
  });

  test('loading a captured state undoes everything since, and can be repeated', () => {
    const c = started('bpf');
    const start = c.capture();
    const shown = visible(c);
    playTurn(c);
    const after = visible(c);
    for (let i = 0; i < 2; i += 1) {
      c.load(start);
      expect(visible(c)).toEqual(shown);
      playTurn(c);
      expect(visible(c)).toEqual(after);
    }
  });

  test('every card copy and fighter has its own uid', () => {
    const c = started('netfilter');
    c.addCardToDeck(cardById('OP-001'));
    const { run, combat } = c.capture();
    const deck = run.deck.map((x) => x.uid);
    expect(new Set(deck).size).toBe(deck.length);
    const piles = [...combat.drawPile, ...combat.hand, ...combat.discardPile].map((x) => x.uid);
    expect([...piles].sort()).toEqual([...deck].sort());
    expect([combat.player, ...combat.enemies].map((f) => f.uid)).toEqual(['p', ...combat.enemies.map((_, i) => `e${i + 1}`)]);
  });

  test('two copies of a card can be told apart', () => {
    const c = new CombatSystem({ seed: 'copies', deck: Array.from({ length: 5 }, () => cardById('OP-001')) });
    const [first, second] = c.snapshot().hand;
    c.selectCard(first.uid);
    c.selectCard(second.uid);
    expect(c.snapshot().selectedUid).toBe(second.uid);
    c.selectCard(second.uid);
    expect(c.snapshot().selectedUid).toBeNull();
  });

  test('the discarded, exhausted or upgraded copy is the one that was meant', () => {
    const exhaust = new CombatSystem({ seed: 'x' });
    const card = { ...cardById('OP-031'), id: 'X', exhaust: true, cost: 0 };
    const c = new CombatSystem({ seed: 'x', deck: Array.from({ length: 5 }, () => card) });
    const played = c.snapshot().hand[3];
    c.playCard(played.uid);
    expect(c.snapshot().deckContents.map((x) => x.uid)).not.toContain(played.uid);
    expect(c.snapshot().hand.map((x) => x.uid)).not.toContain(played.uid);

    const before = exhaust.snapshot().deckContents[0];
    exhaust.upgradeCardInDeck(before.id);
    expect(exhaust.snapshot().deckContents[0]).toMatchObject({ id: `${before.id}+`, uid: before.uid });
  });
});
