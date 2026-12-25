import type { CardDefinition, CardEffect, CardEffectType } from './types';

/** Effect types whose `value` grows when a card is upgraded. */
const SCALING_EFFECTS: ReadonlySet<CardEffectType> = new Set<CardEffectType>([
  'damage',
  'armor',
  'heal',
  'regen',
  'damagePerStack',
  'enemyCpuLoss',
  'armorPerDrop',
  'fireDrops',
  'healLoss',
  'armorPerStack',
  'armorByRoll',
]);

/** `kworker` counts cards and `oom_killer` hands out one of each: they get cheaper instead. */
const SCALING_SERVICES: ReadonlySet<string> = new Set(['swapd', 'atd', 'inotify', 'cpuidle']);

/** The effects of a card and, for the text, the number of its service. */
export function numbersOf(card: CardDefinition): readonly CardEffect[] {
  return card.service ? [...card.effects, { type: 'damage', value: card.service.value }] : card.effects;
}

export const UPGRADE_SUFFIX = '+';

function upgradedValue(value: number): number {
  return value + Math.max(1, Math.round(value * 0.25));
}

/** True when the card has numbers to boost, or a cost that can drop. Already-upgraded cards cannot be upgraded again. */
export function canUpgrade(card: CardDefinition): boolean {
  if (card.id.endsWith(UPGRADE_SUFFIX) || card.exhaust) return false;
  return card.effects.some((e) => SCALING_EFFECTS.has(e.type) || e.type === 'draw') || card.cost > 0;
}

interface NumberInText {
  value: string;
  at: number;
  taken: boolean;
}

/** Every number of a text with its place. "×1.5" is one number, the full stop after "3." is not part of it. */
function numbersIn(text: string): NumberInText[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => ({ value: m[0], at: m.index, taken: false }));
}

export interface UpgradeLabels {
  /** Suffix describing a cost reduction, e.g. " (costs 1 CPU)". */
  cost: (cpu: number) => string;
  /** "card" and "cards": a card that draws more needs the other word. */
  card: readonly [one: string, many: string];
  /** Suffix used when nothing in the text changed. */
  plus: string;
}

const ENGLISH_LABELS: UpgradeLabels = { cost: (cpu) => ` (costs ${cpu} CPU)`, card: ['card', 'cards'], plus: ' (+)' };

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
  const changed = baseEffects.some((effect, i) => upgradedEffects[i] && upgradedEffects[i].value !== effect.value);
  if (!changed) return `${text}${labels.cost(newCost)}`;

  // Texts name the numbers in the order of the effects. Every number belongs to one effect only.
  const numbers = numbersIn(text);
  const patches: Array<{ at: number; from: string; to: number | string }> = [];
  const [one, many] = labels.card;
  let last = -1;
  baseEffects.forEach((effect, i) => {
    const same = numbers.filter((n) => !n.taken && n.value === String(effect.value));
    const own = same.find((n) => n.at > last) ?? same[0];
    if (!own) return;
    own.taken = true;
    last = own.at;
    const to = upgradedEffects[i]?.value ?? effect.value;
    if (to === effect.value) return;
    const single = `${own.value} ${one}`;
    const grows = effect.type === 'draw' && own.value === '1' && text.startsWith(single, own.at) && !/\p{L}/u.test(text[own.at + single.length] ?? '');
    patches.push(grows ? { at: own.at, from: single, to: `${to} ${many}` } : { at: own.at, from: own.value, to });
    // "3 damage per entry (minimum 3)": the brackets repeat the number.
    const floor = effect.type === 'damagePerStack' && numbers.find((n) => !n.taken && n.value === own.value && text[n.at + n.value.length] === ')');
    if (floor) {
      floor.taken = true;
      patches.push({ at: floor.at, from: floor.value, to });
    }
  });
  const out = patches.sort((a, b) => b.at - a.at).reduce((s, p) => s.slice(0, p.at) + p.to + s.slice(p.at + p.from.length), text);
  return out === text ? `${out}${labels.plus}` : out;
}

const cache = new Map<string, CardDefinition>();

/**
 * Builds the upgraded ("+") version of a card: numbers +25% (min +1) on scaling effects, one more card for
 * those that only draw, or -1 CPU for the rest. The result is memoized so identity is stable per id.
 */
export function upgradeCard(card: CardDefinition): CardDefinition {
  if (!canUpgrade(card)) return card;
  const id = `${card.id}${UPGRADE_SUFFIX}`;
  const cached = cache.get(id);
  if (cached) return cached;

  let changed = false;
  const effects: CardEffect[] = card.effects.map((effect) => {
    if (card.upgradesCost || !SCALING_EFFECTS.has(effect.type) || effect.value <= 0) return effect;
    changed = true;
    return { ...effect, value: upgradedValue(effect.value) };
  });

  let { service } = card;
  if (service && SCALING_SERVICES.has(service.kind)) {
    changed = true;
    service = { ...service, value: upgradedValue(service.value) };
  }
  // Whoever only draws draws more. If it got cheaper instead, two of them would draw the deck for nothing.
  const draws = changed ? -1 : effects.findIndex((e) => e.type === 'draw');
  if (draws >= 0) {
    changed = true;
    effects[draws] = { ...effects[draws], value: effects[draws].value + 1 };
  }

  const cost = changed ? card.cost : Math.max(0, card.cost - 1);
  const description = upgradeDescription(card.description, numbersOf(card), numbersOf({ ...card, effects, service }), cost);

  const upgraded: CardDefinition = {
    ...card,
    ...(service && { service }),
    id,
    name: `${card.name}+`,
    cost,
    description,
    effects,
  };
  cache.set(id, upgraded);
  return upgraded;
}
