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

export interface UpgradeLabels {
  /** Suffix describing a cost reduction, e.g. " (costs 1 CPU)". */
  cost: (cpu: number) => string;
  /** Suffix used when nothing in the text changed. */
  plus: string;
}

const ENGLISH_LABELS: UpgradeLabels = { cost: (cpu) => ` (costs ${cpu} CPU)`, plus: ' (+)' };

/**
 * Text of an upgraded card, derived from the text of its base card: every number that grew is
 * replaced in place. Works for any language because it only touches numbers.
 */
export function upgradeDescription(
  text: string,
  baseEffects: readonly CardEffect[],
  upgradedEffects: readonly CardEffect[],
  newCost: number,
  labels: UpgradeLabels = ENGLISH_LABELS,
): string {
  let out = text;
  let changed = false;
  baseEffects.forEach((effect, i) => {
    const up = upgradedEffects[i];
    if (up && up.value !== effect.value) {
      changed = true;
      out = patchNumber(out, effect.value, up.value);
    }
  });
  if (!changed) return `${out}${labels.cost(newCost)}`;
  return out === text ? `${out}${labels.plus}` : out;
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

  let changed = false;
  const effects: CardEffect[] = card.effects.map((effect) => {
    if (!SCALING_EFFECTS.has(effect.type) || effect.value <= 0) return effect;
    changed = true;
    return { ...effect, value: upgradedValue(effect.value) };
  });

  const cost = changed ? card.cost : Math.max(0, card.cost - 1);
  const description = upgradeDescription(card.description, card.effects, effects, cost);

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
