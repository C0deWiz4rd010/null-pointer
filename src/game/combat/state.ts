import type { RngState } from '../../core/RNG';
import type { CardDefinition, FieldAddress, StatusInstance } from '../cards/types';
import type { Relic } from '../data/relics';
import type { HexPos } from '../grid/HexGrid';
import type { FloorPlan, MapNode } from '../run/RunPlan';
import type { EnemyPlan } from './enemyPlans';

export interface RunStats {
  totalDamageDealt: number;
  totalDamageTaken: number;
  totalCardsPlayed: number;
  totalRoundsSurvived: number;
  enemiesDefeated: number;
  highestSingleHit: number;
}

export interface FieldCellDef {
  address: FieldAddress;
  pos: HexPos;
  description: string;
}

export const FIELD_CELLS: FieldCellDef[] = [
  { address: '0x0D', pos: { q: -1, r: 0 }, description: 'CR :: on entry push all enemies 1 hex, restore 2 HP' },
  { address: '0x0A', pos: { q: 1, r: 0 }, description: 'LF :: on entry advance 1 extra step, gain 1 CPU' },
  { address: '0x80', pos: { q: 0, r: -1 }, description: 'HIGH BIT :: while occupied costs×2 and effects×2' },
  { address: '0x00', pos: { q: 0, r: 0 }, description: 'NULL PTR :: first card played here each round fizzles, its CPU is refunded; an enemy shoved in loses all CPU' },
  { address: '0xFF', pos: { q: 1, r: -1 }, description: 'OVERFLOW :: +50% damage dealt and taken, 4 damage on leaving or at the end of the turn' },
  { address: '0x7F', pos: { q: -1, r: 1 }, description: 'DEL :: first card played here each combat is permanently deleted' },
];

export interface FighterState {
  /** Unique within a combat ("p", "e1", ...); `id` is the kind of fighter and may repeat. */
  uid: string;
  id: string;
  name: string;
  archetype: string;
  hp: number;
  maxHp: number;
  armor: number;
  cpu: number;
  cpuMax: number;
  position: HexPos;
  statuses: StatusInstance[];
  stackCount: number;
  phaseTwo?: boolean;
}

// ── Cards ─────────────────────────────────────────────────────────────────────

/** One physical copy of a card. Copies are never changed in place, so states can share them. */
export type DeckCard = CardDefinition & { readonly uid: string };

export type ShopItem =
  | { kind: 'card'; card: CardDefinition; price: number }
  | { kind: 'relic'; relic: Relic; price: number }
  | { kind: 'remove'; price: number }
  | { kind: 'heal'; amount: number; price: number };

// ── State ─────────────────────────────────────────────────────────────────────

/** Everything that outlives a fight. */
export interface RunState {
  seed: string;
  /** Increments on every save/restore so a resumed run draws a fresh, deterministic RNG stream. */
  resumeCount: number;
  moduleId: string;
  ascension: number;
  plan: FloorPlan[];
  floorIndex: number;
  currentNode: MapNode;
  cycles: number;
  draftRerolls: number;
  removalsThisRun: number;
  bonusMaxHp: number;
  /** HP to carry into the next combat (set by inter-combat events / rest nodes). */
  carryOverHp: number | null;
  shopStock: ShopItem[];
  relics: Relic[];
  deck: DeckCard[];
  /** Counter behind `DeckCard.uid`. */
  nextCardUid: number;
  nullDerefArmed: boolean;
  stats: RunStats;
}

export interface DamageTrigger {
  kind: 'damageMultiplier';
  value: number;
  /** Comes from the round roll of `bpf.o` and is replaced by the next one. */
  roll?: boolean;
}

/** `half`: cards cost half this round; `plusOne`: the round after that. */
export type CostMode = 'normal' | 'half' | 'plusOne';

/** Everything that starts over with each fight. */
export interface CombatState {
  enemyId: string;
  minionId: string;
  enemyHpMul: number;
  minionHpMul: number;
  enemyDmgMul: number;
  player: FighterState;
  /** The main enemy first, then its minions. The dead stay in the list with 0 HP. */
  enemies: FighterState[];
  /** The special hexes of this board. */
  zones: readonly FieldCellDef[];
  round: number;
  drawPile: DeckCard[];
  discardPile: DeckCard[];
  hand: DeckCard[];
  selectedUid: string | null;
  enemySkipTurns: number;
  /** True right after a skipped enemy turn: the next skip attempt fizzles (no permanent lock-out). */
  enemySkipCooldown: boolean;
  /** Position in the main enemy's action list. */
  patternStep: number;
  /** Newest first. */
  pendingTriggers: DamageTrigger[];
  firstCardThisRound: boolean;
  cardsPlayedThisTurn: number;
  /** The free step of this round is taken; more steps cost CPU. */
  stepUsed: boolean;
  /** Special hexes that already acted on the player this round. */
  fieldsUsed: FieldAddress[];
  /** What each enemy does next, by uid. */
  plans: Record<string, EnemyPlan>;
  /** How often the module ability was used this round and in this fight. */
  abilityUses: { round: number; fight: number };
  /** DROP rules on the board, oldest first (`netfilter.ko`). */
  drops: HexPos[];
  costMode: CostMode;
  /** HP the player lost in the last enemy phase. */
  lastPhaseLoss: number;
  watchdogArmed: boolean;
  swapArmed: boolean;
  jitArmed: boolean;
  /** 0x7F deletes at most one card per combat. */
  delFieldArmed: boolean;
  victoryClaimed: boolean;
  /** Newest entry first. */
  log: string[];
}

/** The complete, copyable state of the engine: plain data, no functions or shared mutable parts. */
export interface EngineState {
  run: RunState;
  combat: CombatState;
  rng: RngState;
  metaRng: RngState;
}

export function cloneFighter(fighter: FighterState): FighterState {
  return {
    ...fighter,
    position: { ...fighter.position },
    statuses: fighter.statuses.map((s) => ({ ...s })),
  };
}

/** Cards, relics and floor plans are immutable and stay shared between copies. */
export function cloneRun(run: RunState): RunState {
  return {
    ...run,
    currentNode: { ...run.currentNode },
    shopStock: [...run.shopStock],
    relics: [...run.relics],
    deck: [...run.deck],
    stats: { ...run.stats },
  };
}

export function cloneCombat(combat: CombatState): CombatState {
  return {
    ...combat,
    player: cloneFighter(combat.player),
    enemies: combat.enemies.map(cloneFighter),
    drawPile: [...combat.drawPile],
    discardPile: [...combat.discardPile],
    hand: [...combat.hand],
    pendingTriggers: combat.pendingTriggers.map((t) => ({ ...t })),
    fieldsUsed: [...combat.fieldsUsed],
    plans: { ...combat.plans },
    abilityUses: { ...combat.abilityUses },
    drops: [...combat.drops],
    log: [...combat.log],
  };
}

export function blankStats(): RunStats {
  return { totalDamageDealt: 0, totalDamageTaken: 0, totalCardsPlayed: 0, totalRoundsSurvived: 0, enemiesDefeated: 0, highestSingleHit: 0 };
}
