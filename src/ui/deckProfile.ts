import type { CardDefinition } from '../game/cards/types';

/** What a card is mainly there for. */
export type CardRole = 'attack' | 'guard' | 'support';

export function roleOfCard(card: CardDefinition): CardRole {
  if (card.effects.some((e) => ['damage', 'damagePerStack', 'damagePerArmor', 'fireDrops', 'burnNow'].includes(e.type))) return 'attack';
  if (card.effects.some((e) => ['armor', 'heal', 'armorPerDrop', 'armorDouble', 'armorPerStack', 'armorByRoll', 'healLoss'].includes(e.type))) return 'guard';
  return 'support';
}

export interface DeckProfile extends Record<CardRole, number> {
  size: number;
  /** Average CPU cost. */
  cost: number;
}

export function deckProfile(deck: readonly CardDefinition[]): DeckProfile {
  const count = (role: CardRole) => deck.filter((c) => roleOfCard(c) === role).length;
  return {
    size: deck.length,
    cost: deck.reduce((sum, c) => sum + c.cost, 0) / Math.max(1, deck.length),
    attack: count('attack'),
    guard: count('guard'),
    support: count('support'),
  };
}
