import type { RngState } from '../../core/RNG';
import type { CardDefinition, FieldAddress, StatusInstance } from '../cards/types';
import { BOARDS, type FieldCellDef } from '../data/boards';
import type { Member } from '../data/encounters';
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

export type { FieldCellDef };

/** The special hexes of the first board. */
export const FIELD_CELLS = BOARDS[0].zones;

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
  /** Multiplies the damage of an enemy. */
  power: number;
  /** Position in the action list of an enemy. */
  patternStep: number;
  /** Rounds until something happens: a `fork` copies itself, a dead `revive` stands up. */
  timer: number | null;
  /** A copy, or back from the dead: beating it (again) brings no reward. */
  extra?: boolean;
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
  /** The node taken on every floor so far. */
  path: readonly number[];
  currentNode: MapNode;
  cycles: number;
  draftRerolls: number;
  /** Module card of the last reward: the next one offers another. */
  lastOffer: string | null;
  removalsThisRun: number;
  bonusMaxHp: number;
  /** HP to carry into the next combat (set by inter-combat events / rest nodes). */
  carryOverHp: number | null;
  shopStock: ShopItem[];
  relics: Relic[];
  /** Events that came up already; none comes twice in a run. */
  seenEvents: string[];
  deck: DeckCard[];
  /** Counter behind `DeckCard.uid`. */
  nextCardUid: number;
  nullDerefArmed: boolean;
  stats: RunStats;
}

/** What came of a choice in an event, in the order it happened. */
export type EventOutcome =
  | { kind: 'hp' | 'maxHp' | 'cycles'; value: number }
  | { kind: 'card' | 'removed'; card: CardDefinition }
  | { kind: 'upgraded'; from: CardDefinition; to: CardDefinition }
  | { kind: 'relic'; relic: Relic }
  | { kind: 'luck'; good: boolean };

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
  /** Who fights here, the leader first. */
  members: readonly Member[];
  boardId: string;
  enemyHpMul: number;
  minionHpMul: number;
  enemyDmgMul: number;
  player: FighterState;
  /** The leader first. The dead stay in the list with 0 HP, copies are added at the end. */
  enemies: FighterState[];
  /** The special hexes of this board. */
  zones: readonly FieldCellDef[];
  /** Hexes nobody can enter; they also stop shoves and lines of fire. */
  walls: readonly HexPos[];
  /** The part of `walls` where the board broke away. */
  holes: readonly HexPos[];
  /** This hex breaks away at the end of the round. */
  falling: HexPos | null;
  round: number;
  drawPile: DeckCard[];
  discardPile: DeckCard[];
  hand: DeckCard[];
  /** Services that run until the fight ends, oldest first. */
  heap: DeckCard[];
  selectedUid: string | null;
  enemySkipTurns: number;
  /** True right after a skipped enemy turn: the next skip attempt fizzles (no permanent lock-out). */
  enemySkipCooldown: boolean;
  /** Newest first. */
  pendingTriggers: DamageTrigger[];
  firstCardThisRound: boolean;
  cardsPlayedThisTurn: number;
  /** Copies played this round: they are not reshuffled before the next one, so no turn goes on for ever. */
  playedUids: string[];
  /** Kills `oom_killer` still has to pay for, once the next round has begun; null during the player's turn. */
  owed: number | null;
  /** The free step of this round is taken; more steps cost CPU. */
  /** Steps taken this round. */
  steps: number;
  /** Special hexes that already acted on the player this round. */
  fieldsUsed: FieldAddress[];
  /** What each enemy does next, by uid. */
  plans: Record<string, EnemyPlan>;
  /** How often the module ability was used this round and in this fight. */
  abilityUses: { round: number; fight: number };
  /** DROP rules on the board, oldest first (`netfilter.ko`). */
  drops: HexPos[];
  /** Null fields that a `leak` left behind, oldest first. */
  leaks: HexPos[];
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
    heap: [...combat.heap],
    pendingTriggers: combat.pendingTriggers.map((t) => ({ ...t })),
    fieldsUsed: [...combat.fieldsUsed],
    plans: { ...combat.plans },
    abilityUses: { ...combat.abilityUses },
    drops: [...combat.drops],
    leaks: [...combat.leaks],
    log: [...combat.log],
  };
}

export function blankStats(): RunStats {
  return { totalDamageDealt: 0, totalDamageTaken: 0, totalCardsPlayed: 0, totalRoundsSurvived: 0, enemiesDefeated: 0, highestSingleHit: 0 };
}
