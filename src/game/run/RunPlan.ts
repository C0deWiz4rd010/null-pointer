import type { RNG } from '../../core/RNG';
import { BOARDS } from '../data/boards';
import type { EnemyTier } from '../combat/enemies';

/** `cache`: a store with a gift; `signal`: nobody knows what it is until they go there. */
export type NodeType = 'fight' | 'elite' | 'event' | 'rest' | 'shop' | 'boss' | 'cache' | 'signal';

export interface MapNode {
  type: NodeType;
  /** Who leads the enemies; set for combat nodes (fight / elite / boss). */
  enemyId?: string;
  /** The whole group (see encounters.ts). */
  encounterId?: string;
  /** The board of this fight (see boards.ts). */
  boardId?: string;
  /** What a signal turns out to be. */
  inside?: MapNode;
  /** The nodes of the next floor it leads to; empty for a boss. */
  next?: number[];
}

export interface FloorPlan {
  /** 0-based act index. */
  act: number;
  /** 0-based floor within the act; the last floor of an act is the boss. */
  actFloor: number;
  nodes: MapNode[];
}

/** Per-act multipliers applied to every enemy (on top of the per-tier ones). */
export const ACT_SCALE: ReadonlyArray<{ hp: number; dmg: number }> = [
  { hp: 1, dmg: 1 },
  { hp: 1.25, dmg: 1.15 },
  { hp: 1.65, dmg: 1.5 },
];

export const TIER_SCALE: Record<EnemyTier, { hp: number; dmg: number }> = {
  normal: { hp: 1, dmg: 1 },
  elite: { hp: 1.3, dmg: 1.1 },
  boss: { hp: 1.35, dmg: 1.05 },
};

/**
 * Gives every fight a board. The opening fight keeps the first one, and no board comes back before
 * all others were seen. Uses its own random numbers, so enemies and routes of a seed stay the same.
 */
export function assignBoards(plan: FloorPlan[], rng: RNG): FloorPlan[] {
  let bag: string[] = [];
  return plan.map((floor, at) => ({
    ...floor,
    nodes: floor.nodes.map(function give(node: MapNode): MapNode {
      if (node.inside) return { ...node, inside: give(node.inside) };
      if (!node.enemyId) return node;
      if (at === 0) return { ...node, boardId: BOARDS[0].id };
      if (bag.length === 0) bag = rng.shuffle(BOARDS.slice(1).map((b) => b.id));
      return { ...node, boardId: bag.pop() };
    }),
  }));
}

export const MAX_ASCENSION = 5;

/** Human-readable modifiers per ascension level (cumulative). */
export const ASCENSION_DESCRIPTIONS: readonly string[] = [
  'Standard difficulty.',
  'Enemies have +10% HP.',
  'Combat rewards pay 20% fewer cycles.',
  'Enemies deal +10% damage.',
  'You start with 10% less max HP.',
  'Elites and bosses have +15% HP; post-combat repair is halved.',
];

export interface AscensionModifiers {
  enemyHpMul: number;
  eliteHpMul: number;
  enemyDmgMul: number;
  cycleMul: number;
  maxHpMul: number;
  repairMul: number;
}

export function ascensionModifiers(level: number): AscensionModifiers {
  const l = Math.max(0, Math.min(MAX_ASCENSION, Math.floor(level)));
  return {
    enemyHpMul: l >= 1 ? 1.1 : 1,
    eliteHpMul: l >= 5 ? 1.15 : 1,
    enemyDmgMul: l >= 3 ? 1.1 : 1,
    cycleMul: l >= 2 ? 0.8 : 1,
    maxHpMul: l >= 4 ? 0.9 : 1,
    repairMul: l >= 5 ? 0.5 : 1,
  };
}

/** Cycles (currency) awarded for winning a combat of the given tier. */
export function cycleReward(tier: EnemyTier, rng: RNG, multiplier = 1): number {
  const base = { normal: 14, elite: 30, boss: 60 }[tier];
  return Math.round((base + rng.int(0, 6)) * multiplier);
}
