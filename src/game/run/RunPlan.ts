import type { RNG } from '../../core/RNG';
import { BOARDS } from '../data/boards';
import type { EnemyTier } from '../combat/enemies';

export type NodeType = 'fight' | 'elite' | 'event' | 'rest' | 'shop' | 'boss';

export interface MapNode {
  type: NodeType;
  /** Set for combat nodes (fight / elite / boss). */
  enemyId?: string;
  /** The minion that accompanies this fight (see MINIONS in enemies.ts). */
  minionId?: string;
  /** The board of this fight (see boards.ts). */
  boardId?: string;
}

export interface FloorPlan {
  /** 0-based act index. */
  act: number;
  /** 0-based floor within the act; the last floor of an act is the boss. */
  actFloor: number;
  nodes: MapNode[];
}

export const ACTS = 3;
export const FLOORS_PER_ACT = 4; // three choice floors + one boss floor
export const TOTAL_FLOORS = ACTS * FLOORS_PER_ACT;

export interface EnemyRef {
  id: string;
  tier: EnemyTier;
}

/** Per-act multipliers applied to every enemy (on top of the per-tier ones). */
export const ACT_SCALE: ReadonlyArray<{ hp: number; dmg: number }> = [
  { hp: 1, dmg: 1 },
  { hp: 1.2, dmg: 1.15 },
  { hp: 1.45, dmg: 1.3 },
];

export const TIER_SCALE: Record<EnemyTier, { hp: number; dmg: number }> = {
  normal: { hp: 1, dmg: 1 },
  elite: { hp: 1.3, dmg: 1.1 },
  boss: { hp: 1.35, dmg: 1.05 },
};

/** Minions that can appear per act (later acts add nastier ones). */
export const MINION_POOLS: ReadonlyArray<readonly string[]> = [
  ['proc-leak'],
  ['proc-leak', 'zombie-proc'],
  ['zombie-proc', 'fork-bomb'],
];

/** Fixed boss of each act (ids must exist in the enemy registry). */
export const ACT_BOSSES: readonly string[] = ['gc-daemon', 'systemd', 'kernel-panic'];

const NODE_WEIGHTS: Record<Exclude<NodeType, 'boss'>, number> = {
  fight: 45,
  elite: 12,
  event: 20,
  rest: 12,
  shop: 11,
};

function pickWeighted<T extends string>(rng: RNG, weights: Record<T, number>): T {
  const entries = Object.entries(weights) as Array<[T, number]>;
  let roll = rng.float() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) {
    roll -= w;
    if (roll < 0) return key;
  }
  return entries[entries.length - 1][0];
}

/**
 * Gives every fight a board. The opening fight keeps the first one, and no board comes back before
 * all others were seen. Uses its own random numbers, so enemies and routes of a seed stay the same.
 */
export function assignBoards(plan: FloorPlan[], rng: RNG): FloorPlan[] {
  let bag: string[] = [];
  return plan.map((floor, at) => ({
    ...floor,
    nodes: floor.nodes.map((node) => {
      if (!node.enemyId) return node;
      if (at === 0) return { ...node, boardId: BOARDS[0].id };
      if (bag.length === 0) bag = rng.shuffle(BOARDS.slice(1).map((b) => b.id));
      return { ...node, boardId: bag.pop() };
    }),
  }));
}

/**
 * Builds the full run plan: 3 acts x (3 choice floors + boss). The very first floor is a fixed
 * fight so every run opens in combat. Deterministic for a given RNG.
 */
export function generateRunPlan(rng: RNG, enemies: readonly EnemyRef[]): FloorPlan[] {
  const normals = enemies.filter((e) => e.tier === 'normal').map((e) => e.id);
  const elites = enemies.filter((e) => e.tier === 'elite').map((e) => e.id);
  const plan: FloorPlan[] = [];

  for (let act = 0; act < ACTS; act += 1) {
    const usedNormals = new Set<string>();
    const pickNormal = (): string => {
      const fresh = normals.filter((id) => !usedNormals.has(id));
      const id = rng.pick(fresh.length > 0 ? fresh : normals);
      usedNormals.add(id);
      return id;
    };

    for (let actFloor = 0; actFloor < FLOORS_PER_ACT; actFloor += 1) {
      if (actFloor === FLOORS_PER_ACT - 1) {
        plan.push({ act, actFloor, nodes: [{ type: 'boss', enemyId: ACT_BOSSES[act], minionId: rng.pick(MINION_POOLS[act]) }] });
        continue;
      }
      if (act === 0 && actFloor === 0) {
        plan.push({ act, actFloor, nodes: [{ type: 'fight', enemyId: pickNormal(), minionId: rng.pick(MINION_POOLS[act]) }] });
        continue;
      }

      const nodeCount = rng.int(2, 3);
      const types: Array<Exclude<NodeType, 'boss'>> = [];
      for (let i = 0; i < nodeCount; i += 1) {
        const weights = { ...NODE_WEIGHTS };
        // Rest/shop only after the first floor of an act; elites not on the opening floor.
        if (actFloor === 0) { weights.rest = 0; weights.shop = 0; weights.elite = 0; }
        // No duplicate non-combat types on one floor.
        for (const t of types) if (t !== 'fight') weights[t] = 0;
        types.push(pickWeighted(rng, weights));
      }
      // Guarantee a way forward through combat on every floor.
      if (!types.some((t) => t === 'fight' || t === 'elite')) types[0] = 'fight';
      // The floor before the boss always offers a recovery option.
      if (actFloor === FLOORS_PER_ACT - 2 && !types.some((t) => t === 'rest' || t === 'shop')) {
        types[types.length - 1] = rng.float() < 0.5 ? 'rest' : 'shop';
        if (!types.some((t) => t === 'fight' || t === 'elite')) types[0] = 'fight';
      }

      // Nobody can afford a shop after a single fight. Swapping it afterwards (instead of using
      // weight 0) keeps every other floor of a seed unchanged.
      if (act === 0 && actFloor === 1) {
        const at = types.indexOf('shop');
        if (at !== -1) types[at] = types.includes('rest') ? 'event' : 'rest';
      }

      plan.push({
        act,
        actFloor,
        nodes: types.map((type): MapNode => {
          if (type === 'fight') return { type, enemyId: pickNormal(), minionId: rng.pick(MINION_POOLS[act]) };
          if (type === 'elite') return { type, enemyId: rng.pick(elites), minionId: rng.pick(MINION_POOLS[act]) };
          return { type };
        }),
      });
    }
  }
  return plan;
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
