import { CARD_LIBRARY } from '../game/cards/CardLibrary';
import type { CardDefinition } from '../game/cards/types';
import { UPGRADE_SUFFIX } from '../game/cards/upgrades';

/** How a blow gets from the attacker to its target. */
export type StrikeForm = 'slash' | 'packet' | 'ember' | 'chain' | 'shove' | 'drain' | 'plates' | 'blast';

/** What the player's own figure shows when a card is played. */
export type CastForm = 'charge' | 'guard' | 'surge' | 'blast';

/** Cards with a picture of their own, at most twelve: the rare ones that a run is built around. */
export const SIGNATURES = {
  'EX-035': 'forkBomb',
  'EX-028': 'rowhammer',
  'EX-030': 'meltdown',
  'EX-027': 'heartbleed',
  'EX-025': 'segfault',
  'EX-024': 'overflow',
  'EX-040': 'logicBomb',
  'EX-038': 'race',
  'EX-041': 'rootShell',
  'EX-020': 'heapSpray',
  'SC-003': 'kill',
  'EX-033': 'overvolt',
} as const;

export type Signature = (typeof SIGNATURES)[keyof typeof SIGNATURES];

export interface Recipe {
  form: StrikeForm;
  cast: CastForm | null;
  /** Radius of the blast in hexes; 0 for everything else. */
  radius: number;
  signature: Signature | null;
}

const PLAIN: Recipe = { form: 'packet', cast: null, radius: 0, signature: null };

/** The effect of a card follows from its data, so a new card never comes without one. */
export function recipeOf(card: CardDefinition): Recipe {
  const has = (...types: string[]) => card.effects.some((e) => types.includes(e.type));
  const puts = (status: string) => card.effects.some((e) => e.type === 'applyStatus' && e.target !== 'self' && e.status === status);
  const area = card.target === 'aoe';
  const form: StrikeForm = area || has('fireDrops') ? 'blast'
    : has('push') ? 'shove'
      : has('pull', 'skipEnemyTurn', 'swap') || puts('root') ? 'chain'
        : puts('burn') || has('burnNow') ? 'ember'
          : has('damagePerStack', 'stackPop') ? 'plates'
            : has('enemyCpuLoss') ? 'drain'
              : (card.range?.max ?? 0) <= 1 ? 'slash' : 'packet';
  const cast: CastForm | null = area ? 'blast'
    : has('onNextPlayDamage') ? 'charge'
      : has('armor', 'armorPerDrop', 'armorDouble', 'armorPerStack', 'armorByRoll') ? 'guard'
        : card.service || has('setDrop', 'fireDrops', 'gainCpu', 'draw', 'stackPush', 'cleanse') && card.target !== 'enemy' ? 'surge' : null;
  const signature = (SIGNATURES as Partial<Record<string, Signature>>)[card.id.replace(UPGRADE_SUFFIX, '')] ?? null;
  return { form, cast, radius: area ? card.radius ?? 1 : 0, signature };
}

const known = new Map<string, Recipe>();

/** The recipe behind a card id; ids the library does not know look plain. */
export function recipeById(cardId: string): Recipe {
  const id = cardId.replace(UPGRADE_SUFFIX, '');
  let recipe = known.get(id);
  if (!recipe) {
    const card = CARD_LIBRARY.find((c) => c.id === id);
    recipe = card ? recipeOf(card) : PLAIN;
    known.set(id, recipe);
  }
  return recipe;
}

export type HitLevel = 'light' | 'medium' | 'heavy' | 'lethal';

/** How much a hit weighs, for the eye and the ear. */
export function hitLevel(net: number, hpAfter: number, maxHp: number): HitLevel {
  if (net > 0 && hpAfter <= 0) return 'lethal';
  if (net >= 12 || net >= maxHp * 0.25) return 'heavy';
  return net >= 6 ? 'medium' : 'light';
}

/** What a hit does to the picture. `stop`: ms everything stands still; `push`: how far the body and the camera give way. */
export const IMPACT: Record<HitLevel, { stop: number; push: number; parts: number; shake: number }> = {
  light: { stop: 0, push: 0.08, parts: 6, shake: 0 },
  medium: { stop: 45, push: 0.14, parts: 10, shake: 0 },
  heavy: { stop: 80, push: 0.24, parts: 16, shake: 3 },
  lethal: { stop: 120, push: 0.3, parts: 20, shake: 5 },
};
