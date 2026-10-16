import type { CardDefinition, CardEffect, CardEffectType } from './types';

/** Effect types whose `value` grows when a card is upgraded. */
const SCALING_EFFECTS: ReadonlySet<CardEffectType> = new Set<CardEffectType>([
  'damage',
  'armor',
  'heal',
  'regen',
  'damagePerStack',
  'enemyCpuLoss',
]);

export const UPGRADE_SUFFIX = '+';

function upgradedValue(value: number): number {
  return value + Math.max(1, Math.round(value * 0.25));
}

/** True when the card has numbers to boost, or a cost that can drop. Already-upgraded cards cannot be upgraded again. */
export function canUpgrade(card: CardDefinition): boolean {
  if (card.id.endsWith(UPGRADE_SUFFIX) || card.exhaust) return false;
  return card.effects.some((e) => SCALING_EFFECTS.has(e.type)) || card.cost > 0;
}

/** Replaces the first standalone occurrence of `from` in `text`, if any. */
function patchNumber(text: string, from: number, to: number): string {
  const pattern = new RegExp(`(^|[^\\d.])${from}(?![\\d.])`);
  return pattern.test(text) ? text.replace(pattern, `$1${to}`) : text;
}

const cache = new Map<string, CardDefinition>();

/**
 * Builds the upgraded ("+") version of a card: numbers +25% (min +1) on scaling effects, or -1 CPU
 * for cards without scaling numbers. The result is memoized so identity is stable per id.
 */
export function upgradeCard(card: CardDefinition): CardDefinition {
  if (!canUpgrade(card)) return card;
  const id = `${card.id}${UPGRADE_SUFFIX}`;
  const cached = cache.get(id);
  if (cached) return cached;

  let description = card.description;
  let changed = false;
  const effects: CardEffect[] = card.effects.map((effect) => {
    if (!SCALING_EFFECTS.has(effect.type) || effect.value <= 0) return effect;
    const value = upgradedValue(effect.value);
    changed = true;
    description = patchNumber(description, effect.value, value);
    return { ...effect, value };
  });

  let cost = card.cost;
  if (!changed) {
    cost = Math.max(0, card.cost - 1);
    description = `${description} (costs ${cost} CPU)`;
  } else if (description === card.description) {
    description = `${description} (+)`;
  }

  const upgraded: CardDefinition = {
    ...card,
    id,
    name: `${card.name}+`,
    cost,
    description,
    effects,
  };
  cache.set(id, upgraded);
  return upgraded;
}
