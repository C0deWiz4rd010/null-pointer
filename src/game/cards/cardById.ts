import { CARD_LIBRARY } from './CardLibrary';
import type { CardDefinition } from './types';
import { UPGRADE_SUFFIX, upgradeCard } from './upgrades';

/** Resolves a card id, including upgraded ones ("OP-001+"). Throws for unknown ids. */
export function cardById(cardId: string): CardDefinition {
  if (cardId.endsWith(UPGRADE_SUFFIX)) return upgradeCard(cardById(cardId.slice(0, -UPGRADE_SUFFIX.length)));
  const card = CARD_LIBRARY.find((c) => c.id === cardId);
  if (!card) throw new Error(`Unknown card: ${cardId}`);
  return card;
}
