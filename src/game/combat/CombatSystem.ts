import { RNG } from '../../core/RNG';
import { burnTicks, cooledBurn } from './burn';
import { HexGrid, sameHex, type HexPos } from '../grid/HexGrid';
import { CARD_LIBRARY, startingDeck, startingDeckForModule } from '../cards/CardLibrary';
import { cardById } from '../cards/cardById';
import type { CardCondition, CardDefinition, CardEffect, CardEffectType, FieldAddress, ServiceKind, StatusInstance, StatusKind } from '../cards/types';
import { canUpgrade, upgradeCard } from '../cards/upgrades';
import { GAME_EVENTS, cardPickOf, type CardPick, type EventChoice, type EventEffect, type GameEvent as StoryEvent } from '../data/events';
import { RELIC_LIBRARY, type Relic, type RelicId, type RelicTier } from '../data/relics';
import { applyEvent, type Cause, type EventBody, type GameEvent, type MoveKind } from './events';
import { haltedPlan, isHostile, planAction, planText, settlePlan, type Aim, type EnemyPlan } from './enemyPlans';
import {
  ENEMIES,
  FALL_DAMAGE,
  FORK_ROUNDS,
  GUARD_SHARE,
  LAST_HEXES,
  MAX_FORKS,
  MAX_LEAKS,
  MINIONS,
  RESTART_ROUNDS,
  REVIVE_HP,
  REVIVE_ROUNDS,
  SERVICE_SHARE,
  templateOf,
  type EnemyRole,
  type EnemyTemplate,
  type EnemyTier,
} from './enemies';
import {
  blankStats,
  cloneCombat,
  cloneFighter,
  cloneRun,
  type CombatState,
  type DeckCard,
  type EngineState,
  type FieldCellDef,
  type FighterState,
  type RunState,
  type RunStats,
  type ShopItem,
  type EventOutcome,
} from './state';
import {
  ACT_SCALE,
  MAX_ASCENSION,
  TIER_SCALE,
  ascensionModifiers,
  cycleReward,
  assignBoards,
  type FloorPlan,
  type MapNode,
  type NodeType,
} from '../run/RunPlan';
import { generateRunPlan, reachable } from '../run/route';
import { ABILITIES, DROP_DAMAGE, JOURNAL_ARMOR, MAX_DROPS, PARALLEL_SHARE, PARALLEL_STACK, ROLLBACK_MAX, VERIFIER_ROLLS, type Ability } from '../modules/moduleKits';
import { boardById, fieldAt } from '../data/boards';
import { ENCOUNTERS, findEncounter, type Member } from '../data/encounters';
import { MODULES } from '../run/modules';
import { RULES_VERSION } from '../run/rules';
import { parseRunSave, type RunSave } from '../run/runSave';

/** Why a card or an ability cannot be used right now. The interface puts it into words. */
export type LockReason =
  | { code: 'over' | 'rooted' | 'noHex' | 'noTarget' | 'usedRound' | 'usedFight' | 'nothingToRestore' | 'rollSpent' }
  /** `cpuDoubled`: field 0x80 is what makes it this expensive. */
  | { code: 'cpu' | 'cpuDoubled'; need: number }
  /** No enemy between these distances. */
  | { code: 'range'; min: number; max: number };

export interface CardPlayability {
  canPlay: boolean;
  reason: LockReason | null;
  /** What the card costs right now. */
  cost: number;
}

// ── Draft Items ────────────────────────────────────────────────────────────────

export type DraftItem =
  | { kind: 'card'; card: CardDefinition }
  | { kind: 'relic'; relic: Relic };

// ── Combat Snapshot ───────────────────────────────────────────────────────────

/** An announced plan with the enemy it belongs to and its text in the log language. */
export interface EnemyIntent extends EnemyPlan {
  uid: string;
  text: string;
  /** Would it reach the player if the turn ended now? */
  lands: boolean;
  /** Damage it would do then, all hits together, before the player's armor. */
  total: number;
  /** HP the player would lose to it then, after armor. */
  net: number;
  /** What standing on each of `aim.cells` would cost (fixed attacks only). */
  damageAt: number[];
}

export interface CombatSnapshot {
  round: number;
  player: FighterState;
  enemy: FighterState;
  enemies: FighterState[];
  hand: DeckCard[];
  drawPileCount: number;
  discardPileCount: number;
  /** Services that run until the fight ends, oldest first. */
  heap: DeckCard[];
  deckSize: number;
  log: string[];
  /** `uid` of the selected card in `hand`. */
  selectedUid: string | null;
  /** What each living enemy does next, in turn order. */
  intents: EnemyIntent[];
  grid: HexGrid;
  canEndTurn: boolean;
  playability: Record<string, CardPlayability>;
  validTargetHexes: HexPos[];
  fieldCells: readonly FieldCellDef[];
  playerFieldAddress: FieldAddress | null;
  enemyFieldAddress: FieldAddress | null;
  combatOutcome: 'ongoing' | 'victory' | 'defeat';
  playerStackCount: number;
  relics: Relic[];
  encounterNumber: number;
  maxEncounters: number;
  runStats: RunStats;
  deckContents: DeckCard[];
  enemyIntroText: string;
  cardsPlayedThisTurn: number;
  selectedModuleId: string;
  cycles: number;
  act: number;
  nodeType: NodeType;
  enemyTier: EnemyTier;
  /** Percent that others take off every blow on an enemy, by uid. */
  guarded: Record<string, number>;
  holes: readonly HexPos[];
  falling: HexPos | null;
  /** What the player loses on the hex that breaks away, before armor. */
  fallDamage: number;
  nextChoices: MapNode[];
  /** The whole way through the run, and the node taken on every floor so far. */
  route: { plan: readonly FloorPlan[]; path: readonly number[] };
  shopStock: ShopItem[];
  ascension: number;
  /** Hexes the player can step to right now, and what a step costs (0 for the first one each round). */
  stepTargets: HexPos[];
  stepCost: number;
  ability: AbilityState;
  /** DROP rules on the board. */
  drops: HexPos[];
}

export interface AbilityState extends Ability {
  moduleId: string;
  ready: boolean;
  /** Why it cannot be used right now. */
  reason: LockReason | null;
  /** Hexes it can be aimed at. */
  targets: HexPos[];
  /** The number behind it: rolled multiplier, HP to restore, rules on the board. */
  value: number | null;
}

// ── Internal interfaces ────────────────────────────────────────────────────────

interface EffectContext {
  effectMul?: number;
  totalDmgMul?: number;
  targetHex?: HexPos;
  primaryTarget?: FighterState;
  aoeEnemies?: FighterState[];
  /** The damage multiplier the card used up. */
  roll?: number;
  /** Uid of the card that acts. */
  cardUid?: string;
  /** Single hits also reach the other enemies (`nvidia.ko` with enough stack). */
  parallel?: boolean;
}


type CombatSetup = Pick<CombatState, 'members' | 'boardId' | 'enemyHpMul' | 'minionHpMul' | 'enemyDmgMul'>;

interface CombatSystemOptions {
  /** Continue from a captured state; the options that set up a run are then ignored. */
  state?: EngineState;
  ascension?: number;
  deck?: CardDefinition[];
  /** An encounter, or a single enemy that then comes with the first minion. */
  encounterId?: string;
  seed?: string;
  playerStart?: HexPos;
  enemyStart?: HexPos;
  boardId?: string;
}

const BASE_PLAYER = {
  id: 'segment-0x00',
  name: 'Segment_0x00',
  archetype: 'kernel module',
  hp: 80,
  maxHp: 80,
  armor: 0,
  cpu: 8,
  cpuMax: 8,
};

const NETFILTER_DROP_DAMAGE = 3;
const MAX_VULNERABLE_STACKS = 2;
const DRAFT_RARITY_WEIGHT: Record<'common' | 'uncommon' | 'rare', number> = { common: 60, uncommon: 30, rare: 10 };
const DRAFT_RARE_MIN_ENCOUNTER = 2;
const DRAFT_EXHAUST_MIN_ENCOUNTER = 3;
/** More cards than this never fit into the hand. */
export const HAND_LIMIT = 10;
/** The oldest service makes room for a sixth one. */
export const HEAP_SLOTS = 5;
/** Which card of a round `kworker` pays for. */
const KWORKER_CARD = 4;
const DRAFT_REROLL_BASE = 25;
const DRAFT_REROLL_STEP = 15;
const DEFAULT_SEED = 'NULL_POINTER_VERTICAL_SLICE';
/** Global enemy damage tuning (all enemies, before act/tier scaling). */
const ENEMY_DAMAGE_BASE = 0.75;
/** Entries the stack holds, and what everyone on and next to the player takes when it overflows. */
const MAX_STACK = 8;
const STACK_OVERFLOW_DAMAGE = 20;
/** Marked hexes can be left, so they hit harder than an attack that follows. */
const LOCKED_DAMAGE = 1.5;
/** From the round after this one, every enemy attack gains 1 damage per round. */
const CALM_ROUNDS = 7;
const EXTRA_STEP_COST = 2;
/** Per push step that something blocks. */
const COLLISION_DAMAGE = 4;
const COLLISION_MAX = 8;
const OVERFLOW_MUL = 1.5;
const OVERFLOW_DAMAGE = 4;
const POST_COMBAT_REPAIR = 0.1;
/** What the field 0x80 doubles. Cards without any of it cost what they always cost there. */
const DOUBLED_EFFECTS: ReadonlySet<CardEffectType> = new Set<CardEffectType>([
  'damage', 'heal', 'gainCpu', 'armor', 'enemyCpuLoss', 'applyStatus', 'regen', 'stackPop', 'damagePerStack', 'armorPerDrop',
  'fireDrops', 'damagePerArmor', 'armorDouble', 'healLoss', 'armorPerStack', 'burnNow', 'armorByRoll',
]);
const MIN_DECK_SIZE = 6;
const KERNEL_PATCH_ARMOR = 2;
const BARE_METAL_ARMOR = 6;
const OPEN_PORT_ARMOR = 3;
const OPEN_PORT_CYCLES = 150;
const OVERCOMMIT_TOLL = 2;
/** Relics a boss leaves to choose from. */
const BOSS_RELICS = 3;
const MAX_HP_RELICS: Partial<Record<RelicId, number>> = { redundant_array: 12, bare_metal: -15, golden_image: -10, huge_pages: 30 };
/** What a relic switches off is no longer offered. */
const SWITCHED_OFF: Partial<Record<RelicId, readonly RelicId[]>> = { root_shell: ['heat_sink'], golden_image: ['data_miner', 'open_port'] };
const ACT_TRANSITION_HEAL = 0.3;
const REST_HEAL_FRACTION = 0.3;
const SHOP_PRICE = { common: 35, uncommon: 60, rare: 100, relic: { common: 120, rare: 165 }, removeBase: 50, removeStep: 25, healAmount: 25, healPrice: 30 };


/** Areas that always lie around the player: there is nothing to aim at. */
export const aroundPlayer = (card: CardDefinition): boolean => card.target === 'aoe' && card.range?.max === 0;

// ── Combat System ─────────────────────────────────────────────────────────────

export class CombatSystem {
  private gridCache: HexGrid | null = null;

  private readonly playerStart: HexPos;

  private readonly enemyStartOverride?: HexPos;

  private run: RunState;

  private combat: CombatState;

  /** Shuffles, draws, drafts and events. */
  private rng: RNG;

  /** Rewards and shops, so they do not depend on how a fight went. */
  private metaRng: RNG;

  private events: GameEvent[] = [];

  private nextSeq = 0;

  private origin: { actor: string | null; cause: Cause } = { actor: null, cause: { kind: 'rule', id: 'setup' } };

  constructor(options: CombatSystemOptions = {}) {
    this.playerStart = options.playerStart ?? { q: 0, r: 2 };
    this.enemyStartOverride = options.enemyStart;
    if (options.state) {
      this.run = cloneRun(options.state.run);
      this.combat = cloneCombat(options.state.combat);
      this.rng = RNG.fromState(options.state.rng);
      this.metaRng = RNG.fromState(options.state.metaRng);
      return;
    }

    const seed = options.seed ?? DEFAULT_SEED;
    this.rng = new RNG(seed);
    this.metaRng = new RNG(`${seed}:meta`);
    this.run = {
      seed,
      resumeCount: 0,
      moduleId: 'netfilter',
      ascension: clampAscension(options.ascension ?? 0),
      plan: [],
      floorIndex: 0,
      path: [0],
      currentNode: { type: 'fight' },
      cycles: 0,
      draftRerolls: 0,
      lastOffer: null,
      removalsThisRun: 0,
      bonusMaxHp: 0,
      carryOverHp: null,
      shopStock: [],
      seenEvents: [],
      relics: [],
      deck: [],
      nextCardUid: 1,
      nullDerefArmed: true,
      stats: blankStats(),
    };
    this.run.plan = this.buildPlan();
    this.run.deck = (options.deck ?? startingDeck()).map((c) => this.newCopy(c));
    this.combat = this.freshCombat({
      members: membersOf(options.encounterId),
      boardId: boardById(options.boardId).id,
      enemyHpMul: 1,
      minionHpMul: 1,
      enemyDmgMul: 1,
    });
    this.openCombat();
  }

  // Shorthands for the parts of the state that nearly every rule touches.
  private get player(): FighterState { return this.combat.player; }

  private get enemies(): FighterState[] { return this.combat.enemies; }

  private get enemy(): FighterState { return this.combat.enemies[0]; }

  get currentEnemyTemplate(): EnemyTemplate {
    return templateOf(this.combat.members[0].id);
  }

  // ── State copies ───────────────────────────────────────────────────────────

  /** An independent copy of the complete state (undo, previews, bots). */
  capture(): EngineState {
    return { run: cloneRun(this.run), combat: cloneCombat(this.combat), rng: this.rng.getState(), metaRng: this.metaRng.getState() };
  }

  /** Continues from a captured state, random numbers included. The given state stays untouched. */
  load(state: EngineState): void {
    this.run = cloneRun(state.run);
    this.combat = cloneCombat(state.combat);
    this.rng = RNG.fromState(state.rng);
    this.metaRng = RNG.fromState(state.metaRng);
    this.events = [];
  }

  /** A second engine in the same state; whatever happens to one does not affect the other. */
  fork(): CombatSystem {
    return new CombatSystem({ state: this.capture(), playerStart: this.playerStart, enemyStart: this.enemyStartOverride });
  }

  private newCopy(card: CardDefinition): DeckCard {
    const uid = `c${this.run.nextCardUid}`;
    this.run.nextCardUid += 1;
    return { ...card, uid };
  }

  snapshot(): CombatSnapshot {
    const selectedCard = this.combat.hand.find((c) => c.uid === this.combat.selectedUid) ?? null;


    return {
      round: this.combat.round,
      player: cloneFighter(this.player),
      enemy: cloneFighter(this.enemy),
      enemies: this.enemies.map((e) => cloneFighter(e)),
      hand: [...this.combat.hand],
      drawPileCount: this.combat.drawPile.length,
      discardPileCount: this.combat.discardPile.length,
      heap: [...this.combat.heap],
      deckSize: this.run.deck.length,
      log: [...this.combat.log],
      selectedUid: selectedCard?.uid ?? null,
      intents: this.enemyIntents(),
      grid: this.grid,
      canEndTurn: this.outcome === 'ongoing',
      playability: Object.fromEntries(this.combat.hand.map((card) => [card.id, this.evaluateCardPlayability(card)])),
      validTargetHexes: selectedCard ? this.getValidTargets(selectedCard) : [],
      fieldCells: this.combat.zones,
      playerFieldAddress: this.getFieldAddress(this.player.position),
      enemyFieldAddress: this.getFieldAddress(this.enemy.position),
      combatOutcome: this.outcome,
      playerStackCount: this.player.stackCount,
      relics: [...this.run.relics],
      encounterNumber: (this.run.floorIndex + 1),
      maxEncounters: this.run.plan.length,
      runStats: { ...this.run.stats },
      deckContents: [...this.run.deck],
      enemyIntroText: this.currentEnemyTemplate.intro,
      cardsPlayedThisTurn: this.combat.cardsPlayedThisTurn,
      selectedModuleId: this.run.moduleId,
      cycles: this.run.cycles,
      act: this.run.plan[Math.min(this.run.floorIndex, this.run.plan.length - 1)]?.act ?? 0,
      nodeType: this.run.currentNode.type,
      enemyTier: this.currentEnemyTemplate.tier,
      nextChoices: this.reachable().map((i) => this.run.plan[this.run.floorIndex + 1].nodes[i]),
      route: { plan: this.run.plan, path: [...this.run.path] },
      shopStock: [...this.run.shopStock],
      ascension: this.run.ascension,
      stepTargets: this.stepTargets(),
      stepCost: this.stepCost(),
      ability: this.abilityState(),
      drops: this.combat.drops,
      guarded: Object.fromEntries(this.enemies.filter((e) => e.hp > 0 && this.shareOf(e) < 1).map((e) => [e.uid, Math.round((1 - this.shareOf(e)) * 100)])),
      holes: this.combat.holes,
      falling: this.combat.falling,
      fallDamage: this.combat.falling ? this.damageOn(this.combat.falling, FALL_DAMAGE) : 0,
    };
  }

  // ── Events ─────────────────────────────────────────────────────────────────

  /** Everything that happened in this fight since the last call. */
  takeEvents(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** Shows events that another copy of this fight already went through (animated playback). */
  replay(events: readonly GameEvent[]): void {
    for (const event of events) applyEvent(this.combat, event);
  }

  /** Changes the fight by recording and applying an event; actor and cause come from `withActor`. */
  private emit(body: EventBody): void {
    applyEvent(this.combat, body);
    this.events.push({ ...body, seq: this.nextSeq, ...this.origin });
    this.nextSeq += 1;
  }

  /** Every event inside `run` counts as done by `actor` because of `cause`. Calls can be nested. */
  private withActor<T>(actor: FighterState | null, cause: Cause, run: () => T): T {
    const outer = this.origin;
    this.origin = { actor: actor?.uid ?? null, cause };
    try {
      return run();
    } finally {
      this.origin = outer;
    }
  }

  private heal(target: FighterState, amount: number): number {
    const healed = Math.min(amount, target.maxHp - target.hp);
    if (healed > 0) this.emit({ type: 'heal', target: target.uid, at: { ...target.position }, amount: healed, hpAfter: target.hp + healed });
    return Math.max(0, healed);
  }

  private setArmor(target: FighterState, armor: number): void {
    if (armor !== target.armor) this.emit({ type: 'armor', target: target.uid, delta: armor - target.armor, armorAfter: armor });
  }

  private changeCpu(target: FighterState, delta: number): void {
    const cpu = Math.max(0, Math.min(target.cpuMax, target.cpu + delta));
    if (cpu !== target.cpu) this.emit({ type: 'cpu', target: target.uid, delta: cpu - target.cpu, cpuAfter: cpu });
  }

  private setStack(count: number): void {
    const { uid, stackCount } = this.player;
    if (count !== stackCount) this.emit({ type: 'stack', target: uid, delta: count - stackCount, stackAfter: count });
  }

  /** `path` leads from the current hex to the new one. Returns whether the fighter moved. */
  private moveFighter(target: FighterState, how: MoveKind, path: HexPos[]): boolean {
    if (path.length < 2) return false;
    this.emit({ type: 'move', target: target.uid, how, path });
    if (!this.isPlayer(target)) {
      if (roleOf(target) === 'leak' && (how === 'step' || how === 'lunge')) this.leak(path[0]);
      this.triggerDrops(target, path);
    }
    return true;
  }

  /** One hex towards `to`. Enemies walk around fields that hurt them if they can. */
  private stepFighter(target: FighterState, how: MoveKind, to: HexPos, detour = false): boolean {
    const avoid = this.isPlayer(target) ? [] : this.combat.zones.filter((z) => z.address === '0xFF' || z.address === '0x80').map((z) => z.pos);
    const next = this.grid.closerStep(target.position, to, this.occupiedHexes(target), avoid, detour);
    return next !== null && this.moveFighter(target, how, [target.position, next]);
  }

  /** Shoves an enemy straight away from the player. Whatever stops it hurts both sides. */
  private pushEnemy(enemy: FighterState, steps: number): boolean {
    const { path, blocked, obstacle } = this.grid.push(this.player.position, enemy.position, steps, this.occupiedHexes(enemy));
    const moved = this.moveFighter(enemy, 'push', path);
    if (blocked > 0) {
      const damage = Math.min(COLLISION_MAX, blocked * COLLISION_DAMAGE);
      const other = this.enemies.find((e) => e !== enemy && e.hp > 0 && obstacle && sameHex(e.position, obstacle));
      this.pushLog(`COLLISION :: ${enemy.name} slams into ${other?.name ?? 'the edge of memory'}.`);
      this.withActor(null, { kind: 'rule', id: 'collision' }, () => {
        this.applyDamage(enemy, damage);
        if (other) this.applyDamage(other, damage);
      });
    }
    return moved;
  }

  /** The hexes of this fight without its walls. */
  get grid(): HexGrid {
    const { walls } = this.combat;
    if (this.gridCache?.walls !== walls) this.gridCache = new HexGrid(2, walls);
    return this.gridCache;
  }

  private changeBoard(zones: readonly FieldCellDef[], walls: readonly HexPos[] = this.combat.walls): void {
    const { holes, falling } = this.combat;
    this.emit({ type: 'board', zones, walls, holes, falling });
  }

  /** Puts `address` on every one of `cells`; whatever was there is gone. */
  private writeFields(address: FieldAddress, cells: readonly HexPos[]): void {
    const rest = this.combat.zones.filter((z) => !cells.some((cell) => sameHex(cell, z.pos)));
    this.changeBoard([...rest, ...cells.map((cell) => fieldAt(address, cell))]);
  }

  /** An enemy leaves a null field on the plain hex it walked off. */
  private leak(from: HexPos): void {
    if (this.getFieldAddress(from) !== null) return;
    const isNull = (at: HexPos) => this.getFieldAddress(at) === '0x00';
    const leaks = [...this.combat.leaks.filter(isNull), { ...from }];
    const dry = leaks.splice(0, Math.max(0, leaks.length - MAX_LEAKS));
    this.combat.leaks = leaks;
    this.changeBoard([...this.combat.zones.filter((z) => !dry.some((at) => sameHex(at, z.pos))), fieldAt('0x00', from)]);
  }

  /** The announced hex breaks away; whoever stands on it gets hurt and climbs to the next one. */
  private breakAway(): void {
    const at = this.combat.falling;
    if (!at) return;
    this.withActor(null, { kind: 'rule', id: 'fall' }, () => {
      const victims = [this.player, ...this.enemies].filter((f) => f.hp > 0 && sameHex(f.position, at));
      for (const victim of victims) this.applyDamage(victim, FALL_DAMAGE);
      const zones = this.combat.zones.filter((z) => !sameHex(z.pos, at));
      this.emit({ type: 'board', zones, walls: [...this.combat.walls, at], holes: [...this.combat.holes, at], falling: null });
      this.emit({ type: 'drops', drops: this.combat.drops.filter((drop) => !sameHex(drop, at)) });
      this.pushLog(`UNMAPPED :: hex ${this.formatPos(at)} broke away.`);
      for (const victim of victims.filter((f) => f.hp > 0)) {
        const next = this.freeHexNear(at);
        if (next) this.moveFighter(victim, 'push', [at, next]);
      }
    });
  }

  /** `kernel.panic` in phase two: the hex at the edge that is closest to the player goes next. */
  private announceFall(): void {
    const { walls, zones, holes } = this.combat;
    if (!this.enemies.some((e) => e.hp > 0 && e.phaseTwo && templateOf(e.id).behavior === 'panicker') || this.grid.cells.length <= LAST_HEXES) return;
    const middle = { q: 0, r: 0 };
    const edge = this.grid.cells.filter((cell) => this.grid.distance(cell, middle) === 2 && new HexGrid(2, [...walls, cell]).connected);
    if (edge.length === 0) return;
    const falling = edge.reduce((best, cell) => (this.grid.distance(cell, this.player.position) < this.grid.distance(best, this.player.position) ? cell : best));
    this.withActor(null, { kind: 'rule', id: 'fall' }, () => this.emit({ type: 'board', zones, walls, holes, falling }));
  }

  private isPlayer(fighter: FighterState): boolean {
    return fighter.uid === this.player.uid;
  }

  private label(fighter: FighterState): string {
    return this.isPlayer(fighter) ? 'Player' : fighter.name;
  }

  /**
   * What playing a card (see `findInHand`) against `targetHex` (or the nearest valid enemy) would do.
   * The card is really played on a copy of the fight, so the numbers include every rule. Enemy armor
   * is not subtracted: the number is "gross damage". Out of range the card counts as if it reached.
   */
  previewCard(cardRef: string, targetHex?: HexPos): CardPreview | null {
    const card = this.findInHand(cardRef);
    if (!card) return null;
    const { min, max } = card.range ?? { min: 1, max: 1 };
    const living = this.enemies.filter((e) => e.hp > 0);
    const foe = (targetHex ? living.find((e) => sameHex(e.position, targetHex)) : undefined)
      ?? living.find((e) => {
        const dist = this.grid.distance(this.player.position, e.position);
        return dist >= min && dist <= max;
      })
      ?? this.defaultFoe;

    const trial = this.fork();
    const copy = trial.enemies.find((e) => e.uid === foe.uid);
    const hex = targetHex ?? (card.target === 'self' || aroundPlayer(card) ? undefined : foe.position);
    trial.withActor(trial.player, { kind: 'card', id: card.id }, () => trial.resolveCard(card, hex, copy));

    const out: CardPreview = { damage: 0, armor: 0, heal: 0, selfDamage: 0, fizzles: false, hits: [], push: null };
    const events = trial.takeEvents();
    for (const event of events) {
      if (event.type === 'fizzle') out.fizzles = true;
      const byCard = event.cause.kind === 'card';
      if (event.type === 'hit' && (byCard || event.cause.id === 'collision' || event.cause.kind === 'field' || event.cause.kind === 'module' || event.cause.kind === 'heap')) {
        if (event.target === this.player.uid) out.selfDamage += event.net;
        else {
          const known = out.hits.find((x) => x.uid === event.target);
          const hit = known ?? { uid: event.target, raw: 0, net: 0, kills: false };
          if (!known) out.hits.push(hit);
          hit.raw += event.raw;
          hit.net += event.net;
          hit.kills = event.hpAfter === 0;
        }
      }
      if (byCard && event.type === 'heal') out.heal += event.amount;
      if (byCard && event.type === 'armor' && event.target === this.player.uid) out.armor += event.delta;
    }
    out.damage = Math.max(0, ...out.hits.map((x) => x.raw));
    out.push = pushOf(events);
    return out;
  }

  /** What ending the turn right now would cost the player. The enemy phase really runs on a copy. */
  forecastTurn(): TurnForecast {
    const trial = this.fork();
    trial.endTurnInner();
    const hits = trial.takeEvents().filter((e) => e.type === 'hit' && e.target === this.player.uid);
    return {
      damage: hits.reduce((sum, e) => sum + (e.type === 'hit' ? e.net : 0), 0),
      blocked: hits.reduce((sum, e) => sum + (e.type === 'hit' ? e.blocked : 0), 0),
      lethal: trial.player.hp <= 0,
    };
  }

  /** Looks a card up by its `uid`, or by card id when any copy will do. */
  private findInHand(cardRef: string): DeckCard | null {
    return this.combat.hand.find((c) => c.uid === cardRef) ?? this.combat.hand.find((c) => c.id === cardRef) ?? null;
  }

  /** Selects a card; selecting the same card again clears the selection. */
  selectCard(cardRef: string): void {
    const uid = this.findInHand(cardRef)?.uid ?? null;
    this.combat.selectedUid = this.combat.selectedUid === uid ? null : uid;
  }

  addCardToDeck(card: CardDefinition): void {
    const copy = this.newCopy(card);
    this.run.deck.push(copy);
    this.combat.drawPile.push(copy);
    this.pushLog(`ACQUIRED :: ${card.name} installed into memory.`);
  }

  addRelic(relic: Relic): void {
    if (this.run.relics.some((r) => r.id === relic.id)) return;
    this.run.relics.push(relic);
    this.changeMaxHp(MAX_HP_RELICS[relic.id] ?? 0);
    if (relic.id === 'golden_image') {
      this.run.deck = this.run.deck.map((card) => (canUpgrade(card) ? { ...upgradeCard(card), uid: card.uid } : card));
    }
    if (relic.id === 'open_port') this.run.cycles += OPEN_PORT_CYCLES;
    this.pushLog(`RELIC EQUIPPED :: ${relic.name} — ${relic.description}`);
  }

  /** Raising the max HP heals by as much; lowering it only takes what no longer fits. */
  private changeMaxHp(amount: number): void {
    if (amount === 0) return;
    this.run.bonusMaxHp += amount;
    this.player.maxHp += amount;
    this.player.hp = Math.max(1, Math.min(this.player.maxHp, this.player.hp + Math.max(0, amount)));
    this.run.carryOverHp = this.player.hp;
  }

  /** Relics of these tiers that the player does not own yet and that would do something. */
  private relicPool(...tiers: RelicTier[]): Relic[] {
    const out = new Set(this.run.relics.flatMap((r) => [r.id, ...(SWITCHED_OFF[r.id] ?? [])]));
    return RELIC_LIBRARY.filter((r) => tiers.includes(r.tier) && !out.has(r.id));
  }

  /** Cycles a reroll of the current draft costs (rises with every reroll, resets with each new draft). */
  draftRerollCost(): number {
    return DRAFT_REROLL_BASE + DRAFT_REROLL_STEP * this.run.draftRerolls;
  }

  /** Pay for and draw a fresh set of draft items; null when the player cannot afford it. */
  rerollDraft(): DraftItem[] | null {
    const cost = this.draftRerollCost();
    if (this.run.cycles < cost) return null;
    this.run.cycles -= cost;
    this.run.draftRerolls += 1;
    this.pushLog(`REROLL :: -${cost} cycles.`);
    return this.rollDraftItems();
  }

  getDraftItems(): DraftItem[] {
    this.run.draftRerolls = 0;
    return this.rollDraftItems();
  }

  private rollDraftItems(): DraftItem[] {
    const deckCounts = this.run.deck.reduce<Record<string, number>>((acc, c) => {
      acc[c.id] = (acc[c.id] ?? 0) + 1;
      return acc;
    }, {});
    const encounter = (this.run.floorIndex + 1);
    const cardPool = this.obtainable().filter((c) => (deckCounts[c.id] ?? 0) < 2)
      .filter((c) => !c.exhaust || encounter >= DRAFT_EXHAUST_MIN_ENCOUNTER)
      .filter((c) => c.rarity !== 'rare' || encounter >= DRAFT_RARE_MIN_ENCOUNTER);
    // The first offer always comes from the module, the others from what everybody can use.
    const mine = cardPool.filter((c) => c.module);
    const others = mine.filter((c) => c.id !== this.run.lastOffer);
    const own = this.pickWeightedCards(others.length > 0 ? others : mine, 1);
    this.run.lastOffer = own[0]?.id ?? null;
    const shuffled = [...own, ...this.pickWeightedCards(cardPool.filter((c) => !c.module), 3 - own.length)];

    const { tier } = this.currentEnemyTemplate;
    const includeRelic = tier !== 'normal';
    const cardCount = includeRelic ? 2 : 3;
    const cards: DraftItem[] = shuffled.slice(0, cardCount).map((card) => ({ kind: 'card', card }));

    if (includeRelic) {
      // Elites guard one rare relic; bosses leave three of their own, and only one can be taken.
      const best = this.relicPool(tier === 'boss' ? 'boss' : 'rare');
      const relicPool = best.length > 0 ? best : this.relicPool('common', 'rare');
      if (relicPool.length > 0) {
        for (const relic of this.rng.shuffle([...relicPool]).slice(0, tier === 'boss' ? BOSS_RELICS : 1)) cards.push({ kind: 'relic', relic });
      } else {
        // All relics owned – add a third card instead
        if (shuffled[2]) cards.push({ kind: 'card', card: shuffled[2] });
      }
    }

    return cards;
  }

  /** Every card this run can come across: those for everybody and those of its module. */
  private obtainable(): CardDefinition[] {
    return CARD_LIBRARY.filter((c) => !c.module || c.module === this.run.moduleId);
  }

  /** What the services of a kind add up to; 0 if none runs. */
  private service(kind: ServiceKind): number {
    return this.combat.heap.reduce((sum, c) => sum + (c.service?.kind === kind ? c.service.value : 0), 0);
  }

  /** Runs the rule of a service, if there is one. */
  private serve(kind: ServiceKind, run: (value: number) => void): void {
    const value = this.service(kind);
    if (value > 0) this.withActor(this.player, { kind: 'heap', id: kind }, () => run(value));
  }

  private armBpfTrigger(): void {
    if (this.run.moduleId !== 'bpf') return;
    const value = this.rng.pick(VERIFIER_ROLLS);
    this.combat.pendingTriggers = [...this.combat.pendingTriggers.filter((t) => !t.roll), { kind: 'damageMultiplier', value, roll: true }];
    this.pushLog(`VERIFIER :: next damage card ×${value}.`);
  }

  /** Snapshot of the run for autosave. Only valid between combats (map, rest, shop, event screens). */
  serializeRun(): RunSave {
    return {
      v: 2,
      rules: RULES_VERSION,
      seed: this.run.seed,
      resumeCount: this.run.resumeCount,
      moduleId: this.run.moduleId,
      ascension: this.run.ascension,
      path: [...this.run.path],
      deck: this.run.deck.map((c) => c.id),
      relics: this.run.relics.map((r) => r.id),
      cycles: this.run.cycles,
      hp: this.player.hp,
      bonusMaxHp: this.run.bonusMaxHp,
      removalsThisRun: this.run.removalsThisRun,
      seenEvents: [...this.run.seenEvents],
      nullDerefArmed: this.run.nullDerefArmed,
      runStats: { ...this.run.stats },
      savedAt: Date.now(),
    };
  }

  /**
   * Restores a saved run in the "just cleared this floor" state, ready to show the route map.
   * Returns false (leaving the current state untouched) if the save is invalid.
   */
  restoreRun(raw: unknown): boolean {
    const save = parseRunSave(raw);
    const mod = save && MODULES.find((m) => m.id === save.moduleId);
    if (!save || !mod) return false;
    const plan = this.buildPlan(save.seed);
    // A way that the map of this seed does not have was never walked.
    if (!save.path.every((n, floor) => (floor === 0 ? n < plan[0].nodes.length : reachable(plan, floor - 1, save.path[floor - 1]).includes(n)))) return false;

    this.setSeed(save.seed);
    this.run.ascension = save.ascension;
    this.run.nextCardUid = 1;
    this.run.moduleId = mod.id;
    this.run.plan = plan;
    this.run.deck = save.deck.map((id) => this.newCopy(cardById(id)));
    this.run.relics = save.relics.flatMap((id) => RELIC_LIBRARY.find((r) => r.id === id) ?? []);
    this.run.path = [...save.path];
    this.run.floorIndex = save.path.length - 1;
    const node = plan[this.run.floorIndex].nodes[save.path[this.run.floorIndex]];
    this.run.currentNode = node.inside ?? node;
    this.run.cycles = save.cycles;
    this.run.bonusMaxHp = save.bonusMaxHp;
    this.run.removalsThisRun = save.removalsThisRun;
    this.run.seenEvents = [...save.seenEvents];
    this.run.nullDerefArmed = save.nullDerefArmed;
    this.run.stats = { ...save.runStats };
    this.run.shopStock = [];
    this.run.carryOverHp = Math.max(1, Math.min(save.hp, mod.hp + save.bonusMaxHp));

    // Rebuild the floor's combat, then mark it as already won so the snapshot is coherent.
    this.startCombatNode(this.run.currentNode, plan[this.run.floorIndex].act);
    for (const e of this.enemies) e.hp = 0;
    this.combat.victoryClaimed = true;
    this.run.resumeCount = save.resumeCount + 1;
    this.rng = new RNG(`${save.seed}:resume${this.run.resumeCount}`);
    this.metaRng = new RNG(`${save.seed}:meta:resume${this.run.resumeCount}`);
    return true;
  }

  /** Weighted sampling without replacement using the run RNG (rarity weights from DRAFT_RARITY_WEIGHT). */
  private pickWeightedCards(pool: CardDefinition[], count: number, rng: RNG = this.rng): CardDefinition[] {
    const remaining = [...pool];
    const result: CardDefinition[] = [];
    while (result.length < count && remaining.length > 0) {
      const weights = remaining.map((c) => DRAFT_RARITY_WEIGHT[c.rarity ?? 'common']);
      let roll = rng.float() * weights.reduce((a, b) => a + b, 0);
      let idx = 0;
      for (; idx < remaining.length - 1; idx += 1) {
        roll -= weights[idx];
        if (roll < 0) break;
      }
      result.push(remaining.splice(idx, 1)[0]);
    }
    return result;
  }

  /** Advance to the next encounter. Increments run counter and resets combat. */
  advanceEncounter(): void {
    const next = this.run.plan[this.run.floorIndex + 1];
    if (!next) {
      this.run.floorIndex += 1;
      return;
    }
    this.enterNode(Math.max(0, this.reachable().findIndex((i) => next.nodes[i].enemyId !== undefined)));
  }

  /** Numbers of the nodes on the next floor that a way leads to. */
  private reachable(): number[] {
    return reachable(this.run.plan, this.run.floorIndex, this.run.path[this.run.floorIndex] ?? 0);
  }

  /**
   * Goes to entry `index` of `nextChoices` and returns what is there; a signal turns out to be something else.
   * Combat nodes start a fight; others only advance the floor.
   */
  enterNode(index: number): MapNode | null {
    const nextFloor = this.run.floorIndex + 1;
    const floor = this.run.plan[nextFloor];
    const place = this.reachable()[index];
    const chosen = floor?.nodes[place];
    if (!floor || !chosen) return null;
    const node = chosen.inside ?? chosen;

    // HP persists between nodes unless an event/rest already set a carry-over value.
    if (this.run.carryOverHp === null) this.run.carryOverHp = this.player.hp;
    this.run.floorIndex = nextFloor;
    this.run.path = [...this.run.path, place];
    this.run.currentNode = node;
    this.run.shopStock = [];
    if (floor.actFloor === 0 && floor.act > 0) {
      this.healPlayer(Math.round(this.player.maxHp * ACT_TRANSITION_HEAL));
    }
    if (node.enemyId) this.startCombatNode(node, floor.act);
    return node;
  }

  private startCombatNode(node: MapNode, act: number): void {
    const members = membersOf(node.encounterId ?? node.enemyId);
    const template = templateOf(members[0].id);
    const actScale = ACT_SCALE[Math.min(act, ACT_SCALE.length - 1)];
    const tierScale = TIER_SCALE[template.tier];
    const asc = ascensionModifiers(this.run.ascension);
    this.combat.enemyHpMul = actScale.hp * tierScale.hp * asc.enemyHpMul * (template.tier === 'normal' ? 1 : asc.eliteHpMul);
    this.combat.enemyDmgMul = actScale.dmg * tierScale.dmg * asc.enemyDmgMul;
    this.combat.minionHpMul = actScale.hp * asc.enemyHpMul;
    this.combat.boardId = boardById(node.boardId).id;
    this.combat.members = members;
    this.reset();
  }

  private buildPlan(seed = this.run.seed): FloorPlan[] {
    return assignBoards(generateRunPlan(new RNG(`${seed}:plan`), ENCOUNTERS), new RNG(`${seed}:boards`));
  }

  /** Begin a fresh run structure (floor 0 fight) for the currently selected module. */
  private startRun(): void {
    this.run.plan = this.buildPlan();
    this.run.floorIndex = 0;
    this.run.path = [0];
    this.run.cycles = 0;
    this.run.lastOffer = null;
    this.run.seenEvents = [];
    this.run.removalsThisRun = 0;
    const mod = MODULES.find((m) => m.id === this.run.moduleId) ?? MODULES[0];
    this.run.bonusMaxHp = Math.round(mod.hp * ascensionModifiers(this.run.ascension).maxHpMul) - mod.hp;
    this.run.shopStock = [];
    this.run.nullDerefArmed = true;
    this.run.carryOverHp = null;
    const first = this.run.plan[0].nodes[0];
    this.run.currentNode = first;
    this.startCombatNode(first, 0);
  }

  // ── Rest, rewards and shop ─────────────────────────────────────────────────

  restHealAmount(): number {
    return Math.round(this.player.maxHp * REST_HEAL_FRACTION);
  }

  /** Awards cycles once per combat when the last enemy dies. */
  private claimVictory(): void {
    if (this.combat.victoryClaimed || this.player.hp <= 0 || !this.enemies.every((e) => e.hp <= 0)) return;
    this.combat.victoryClaimed = true;
    const base = cycleReward(this.currentEnemyTemplate.tier, this.metaRng, ascensionModifiers(this.run.ascension).cycleMul);
    const share = this.hasRelic('golden_image') ? 0 : (this.hasRelic('data_miner') ? 1.25 : 1) * (this.hasRelic('open_port') ? 2 : 1);
    const gain = Math.round(base * share);
    this.run.cycles += gain;
    this.pushLog(`REWARD :: +${gain} cycles (${this.run.cycles} total).`);
    const repairBase = this.hasRelic('root_shell') ? 0 : Math.round(this.player.maxHp * POST_COMBAT_REPAIR * ascensionModifiers(this.run.ascension).repairMul) + (this.hasRelic('heat_sink') ? 6 : 0);
    const repair = Math.min(this.player.maxHp - this.player.hp, repairBase);
    if (repair > 0) {
      this.withActor(null, { kind: 'rule', id: 'repair' }, () => this.heal(this.player, repair));
      this.pushLog(`REPAIR :: +${repair} HP restored by kernel housekeeping.`);
    }
  }

  /** Generates the stock for the current shop visit. */
  openShop(): ShopItem[] {
    if (this.run.shopStock.length > 0) return [...this.run.shopStock];
    const owned = this.run.deck.reduce<Record<string, number>>((acc, c) => {
      acc[c.id] = (acc[c.id] ?? 0) + 1;
      return acc;
    }, {});
    const pool = this.obtainable().filter((c) => !c.exhaust && (owned[c.id] ?? 0) < 2);
    const stock: ShopItem[] = this.pickWeightedCards(pool, 3, this.metaRng).map((card) => ({
      kind: 'card',
      card,
      price: SHOP_PRICE[card.rarity ?? 'common'],
    }));
    const relicPool = this.relicPool('common', 'rare');
    if (relicPool.length > 0) {
      const relic = this.metaRng.pick(relicPool);
      stock.push({ kind: 'relic', relic, price: SHOP_PRICE.relic[relic.tier === 'rare' ? 'rare' : 'common'] });
    }
    if (this.run.deck.length > MIN_DECK_SIZE) stock.push({ kind: 'remove', price: SHOP_PRICE.removeBase + SHOP_PRICE.removeStep * this.run.removalsThisRun });
    stock.push({ kind: 'heal', amount: SHOP_PRICE.healAmount, price: SHOP_PRICE.healPrice });
    this.run.shopStock = stock;
    return [...stock];
  }

  /** Buys stock item `index`. `cardId` is required for the card-removal service. */
  buyShopItem(index: number, cardId?: string): { ok: boolean; reason?: string } {
    const item = this.run.shopStock[index];
    if (!item) return { ok: false, reason: 'unknown item' };
    if (this.run.cycles < item.price) return { ok: false, reason: 'not enough cycles' };

    switch (item.kind) {
      case 'card':
        this.addCardToDeck(item.card);
        break;
      case 'relic':
        this.addRelic(item.relic);
        break;
      case 'remove': {
        const at = cardId ? this.run.deck.findIndex((c) => c.id === cardId) : -1;
        if (at === -1) return { ok: false, reason: 'pick a card from your deck' };
        if (this.run.deck.length <= MIN_DECK_SIZE) return { ok: false, reason: 'deck is at its minimum size' };
        this.run.deck.splice(at, 1);
        this.run.removalsThisRun += 1;
        this.pushLog(`SHOP :: ${cardId} permanently purged from the deck.`);
        break;
      }
      case 'heal':
        this.healPlayer(item.amount);
        break;
    }
    this.run.cycles -= item.price;
    this.run.shopStock.splice(index, 1);
    return { ok: true };
  }

  /** Card ids in the deck that can still be upgraded (unique, in deck order). */
  upgradeableCards(): CardDefinition[] {
    const seen = new Set<string>();
    return this.run.deck.filter((c) => canUpgrade(c) && !seen.has(c.id) && seen.add(c.id));
  }

  /** Replaces one copy of `cardId` in the deck with its upgraded version. */
  upgradeCardInDeck(cardId: string): CardDefinition | null {
    const at = this.run.deck.findIndex((c) => c.id === cardId);
    if (at === -1 || !canUpgrade(this.run.deck[at])) return null;
    const upgraded = upgradeCard(this.run.deck[at]);
    this.run.deck[at] = { ...upgraded, uid: this.run.deck[at].uid };
    this.pushLog(`UPGRADED :: ${upgraded.name} compiled with -O3.`);
    return upgraded;
  }

  /** The next event of this run. None comes twice before all others were seen. */
  drawEvent(): StoryEvent {
    const fresh = GAME_EVENTS.filter((e) => !this.run.seenEvents.includes(e.id));
    const pool = fresh.length > 0 ? fresh : GAME_EVENTS;
    const event = pool[this.rollInt(pool.length)];
    this.run.seenEvents = [...this.run.seenEvents, event.id];
    return event;
  }

  /** Cards of the deck (one per kind) that an event or a shop can work on. */
  cardsFor(pick: CardPick): CardDefinition[] {
    if (pick === 'upgradeCard') return this.upgradeableCards();
    if (pick === 'removeCard' && this.run.deck.length <= MIN_DECK_SIZE) return [];
    const seen = new Set<string>();
    return this.run.deck.filter((c) => (pick !== 'copyCard' || !c.exhaust) && !seen.has(c.id) && seen.add(c.id));
  }

  /** Whether a choice of an event can be taken right now. */
  canChoose(choice: EventChoice): boolean {
    const pick = cardPickOf(choice);
    const upgrades = choice.effects.filter((e) => e.type === 'upgradeRandomCard').length;
    return this.run.cycles >= (choice.requiresCycles ?? 0) && (!pick || this.cardsFor(pick).length > 0) && this.run.deck.filter(canUpgrade).length >= upgrades;
  }

  /**
   * Applies the effects of a chosen event option (rules live here, the UI only lists them) and
   * tells what came of it. `cardId`: the card the player picked for it.
   */
  applyEventEffects(effects: EventEffect[], cardId?: string): EventOutcome[] {
    return effects.flatMap((effect) => this.applyEventEffect(effect, cardId));
  }

  private applyEventEffect(effect: EventEffect, cardId?: string): EventOutcome[] {
    const hp = this.player.hp;
    switch (effect.type) {
      case 'heal':
        this.healPlayer(effect.value);
        return [{ kind: 'hp', value: this.player.hp - hp }];
      case 'damage':
        this.applyEventDamage(effect.value);
        return [{ kind: 'hp', value: this.player.hp - hp }];
      case 'chance': {
        const good = this.metaRng.int(1, 100) <= effect.percent;
        return [{ kind: 'luck', good }, ...this.applyEventEffects(good ? effect.good : effect.bad, cardId)];
      }
      case 'cycles':
        this.addCycles(effect.value);
        this.pushLog(`Event :: ${effect.value >= 0 ? '+' : ''}${effect.value} cycles.`);
        return [{ kind: 'cycles', value: effect.value }];
      case 'maxHp':
        this.changeMaxHp(effect.value);
        this.pushLog(`Event :: max HP ${effect.value >= 0 ? '+' : ''}${effect.value}.`);
        // New room is filled at once.
        return [{ kind: 'maxHp', value: effect.value }, ...(this.player.hp > hp ? [{ kind: 'hp', value: this.player.hp - hp } as const] : [])];
      case 'addCard': {
        const card = effect.rarity === 'exhaust' ? this.getRandomExhaustCard() : this.getRandomCardByRarity(effect.rarity);
        if (!card) return [];
        this.addCardToDeck(card);
        return [{ kind: 'card', card }];
      }
      case 'addRelic': {
        const relic = this.getRandomAvailableRelic();
        if (!relic) return this.applyEventEffect({ type: 'heal', value: 15 });
        this.addRelic(relic);
        return [{ kind: 'relic', relic }];
      }
      case 'removeCard': {
        const at = this.run.deck.findIndex((c) => c.id === cardId);
        if (at === -1 || this.run.deck.length <= MIN_DECK_SIZE) return [];
        const [card] = this.run.deck.splice(at, 1);
        this.pushLog(`Event :: ${card.name} purged from the deck.`);
        return [{ kind: 'removed', card }];
      }
      case 'copyCard': {
        const card = this.run.deck.find((c) => c.id === cardId);
        if (!card) return [];
        this.addCardToDeck(card);
        return [{ kind: 'card', card }];
      }
      case 'upgradeCard':
        return this.upgradeOutcome(cardId);
      case 'upgradeRandomCard': {
        const options = this.upgradeableCards();
        return options.length > 0 ? this.upgradeOutcome(this.metaRng.pick(options).id) : [];
      }
    }
  }

  private upgradeOutcome(cardId?: string): EventOutcome[] {
    const from = this.run.deck.find((c) => c.id === cardId);
    const to = from && this.upgradeCardInDeck(from.id);
    return from && to ? [{ kind: 'upgraded', from, to }] : [];
  }

  addCycles(amount: number): void {
    this.run.cycles = Math.max(0, this.run.cycles + amount);
  }

  /** Plays a card from the hand, given by `uid` (or by card id when any copy will do). */
  playCard(cardRef: string, targetHex?: HexPos): void {
    this.act(() => this.playCardInner(cardRef, targetHex));
  }

  private playCardInner(cardRef: string, targetHex?: HexPos): void {
    const card = this.findInHand(cardRef);
    if (!card || this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) return;

    const playability = this.evaluateCardPlayability(card);
    if (!playability.canPlay) {
      this.pushLog(`Rule fault :: ${card.name} cannot be played (${playability.reason?.code ?? 'unavailable'}).`);
      return;
    }

    const targetFault = this.validateTargetSelection(card, targetHex);
    if (targetFault) {
      this.pushLog(`Target fault :: ${card.name} ${targetFault}.`);
      return;
    }
    this.withActor(this.player, { kind: 'card', id: card.id }, () => this.resolveCard(card, targetHex));
  }

  /** `target` stands in for the enemy on `targetHex` (previews beyond the card's range). */
  private resolveCard(card: DeckCard, targetHex?: HexPos, target?: FighterState): void {
    // NULL PTR field: the first card played there each round does nothing and costs nothing.
    if (this.useField('0x00')) {
      this.emit({ type: 'card', uid: card.uid, cardId: card.id, to: 'discard' });
      this.combat.selectedUid = null;
      this.emit({ type: 'fizzle', uid: card.uid, cardId: card.id });
      this.pushLog(`NULL PTR fault :: ${card.name} dereferenced to void, CPU refunded.`);
      return;
    }

    // HIGH BIT field doubles cost/effects
    const highBit = this.isPlayerOnField('0x80');
    const cpuCost = this.costOf(card);
    const effectMul = highBit ? 2 : 1;
    if (highBit) this.pushLog(`HIGH BIT field :: ${card.name} costs ${cpuCost} CPU.`);

    // Branch predictor relic: first card each round costs 1 less
    if (this.combat.firstCardThisRound && this.hasRelic('branch_predictor')) {
      this.pushLog('BRANCH_PREDICTOR :: first card costs -1 CPU.');
    }
    this.combat.firstCardThisRound = false;

    // Consume pending damage-multiplier trigger (utility cards leave it armed)
    let damageTriggerMul = 1;
    const triggerIdx = dealsDamage(card) ? this.combat.pendingTriggers.findIndex((t) => t.kind === 'damageMultiplier') : -1;
    if (triggerIdx >= 0) {
      damageTriggerMul = this.combat.pendingTriggers[triggerIdx].value;
      this.combat.pendingTriggers.splice(triggerIdx, 1);
      this.pushLog(`Trigger consumed :: damage ×${damageTriggerMul}.`);
    }

    const totalDmgMul = effectMul * damageTriggerMul;
    // DEL field: permanently delete the played card, once per combat (exhausted cards are gone anyway, services are spared)
    const deleted = this.isPlayerOnField('0x7F') && this.combat.delFieldArmed && !card.exhaust && !card.service && this.run.deck.length > MIN_DECK_SIZE;


    // Exhaust: the copy leaves the run instead of going to the discard pile
    if (card.exhaust) this.run.deck = this.run.deck.filter((c) => c.uid !== card.uid);
    this.emit({ type: 'card', uid: card.uid, cardId: card.id, to: card.service ? 'heap' : card.exhaust || card.ephemeral || deleted ? 'gone' : 'discard' });
    if (this.combat.heap.length > HEAP_SLOTS) {
      const [oldest] = this.combat.heap;
      this.emit({ type: 'cards', uids: [oldest.uid], from: 'heap', to: 'discard' });
      this.pushLog(`HEAP FULL :: ${oldest.name} was freed.`);
    }
    this.changeCpu(this.player, -cpuCost);

    this.combat.selectedUid = null;
    this.run.stats.totalCardsPlayed += 1;
    this.combat.cardsPlayedThisTurn += 1;
    this.combat.playedUids = [...this.combat.playedUids, card.uid];
    this.pushLog(`PLAY ${card.name} :: ${card.ascii}`);

    // OVERFLOW field: +50% damage multiplier
    const overflowBoost = this.isPlayerOnField('0xFF') ? OVERFLOW_MUL : 1;
    const finalDmgMul = totalDmgMul * overflowBoost;
    const primaryTarget = target ?? this.resolvePrimaryTarget(card, targetHex);

    const aoeEnemies =
      card.target === 'aoe'
        ? this.enemies.filter((e) => e.hp > 0 && this.grid.distance(targetHex ?? this.player.position, e.position) <= blastRadius(card))
        : undefined;

    const parallel = this.run.moduleId === 'nvidia' && this.player.stackCount >= PARALLEL_STACK;
    for (const effect of card.effects) {
      this.resolveEffect(effect, { roll: damageTriggerMul, cardUid: card.uid, parallel, effectMul, totalDmgMul: finalDmgMul, targetHex, primaryTarget, aoeEnemies });
      if (this.enemies.every((e) => e.hp <= 0) || this.player.hp <= 0) break;
    }

    // Exhaust announcement (after effects so log order reads naturally)
    if (card.exhaust) {
      this.pushLog(`EXHAUSTED :: ${card.name} permanently purged from kernel memory.`);
    }

    if (deleted) {
      this.combat.delFieldArmed = false;
      this.run.deck = this.run.deck.filter((c) => c.uid !== card.uid);
      this.withActor(null, { kind: 'field', id: '0x7F' }, () => this.emit({ type: 'cards', uids: [card.uid], from: 'discard', to: 'gone' }));
      this.pushLog(`Field 0x7F DEL :: ${card.name} permanently erased.`);
    }
  }

  endTurn(): void {
    this.act(() => this.withActor(null, { kind: 'rule', id: 'turn' }, () => this.endTurnInner()));
  }

  private get outcome(): CombatSnapshot['combatOutcome'] {
    if (this.player.hp <= 0) return 'defeat';
    return this.enemies.every((e) => e.hp <= 0) ? 'victory' : 'ongoing';
  }

  /** Runs one player command and settles the fight if that decided it. */
  private act(command: () => void): void {
    const before = this.outcome;
    command();
    const { outcome } = this;
    if (before === 'ongoing' && outcome !== 'ongoing') {
      this.withActor(null, { kind: 'rule', id: 'end' }, () => this.emit({ type: 'end', outcome }));
    }
    this.claimVictory();
  }

  // ── Steps ──────────────────────────────────────────────────────────────────

  /** The first step each round is free. */
  stepCost(): number {
    return this.combat.steps >= (this.hasRelic('preempt_rt') ? 3 : 1) ? EXTRA_STEP_COST : 0;
  }

  /** Free neighbouring hexes, if the player may and can pay for a step. */
  stepTargets(): HexPos[] {
    if (this.outcome !== 'ongoing' || this.hasStatus(this.player, 'root') || this.player.cpu < this.stepCost()) return [];
    return this.grid.reachable(this.player.position, 1, this.livingEnemyHexes());
  }

  /** Moves the player one hex. Returns whether that was possible. */
  stepTo(hex: HexPos): boolean {
    if (!this.stepTargets().some((h) => sameHex(h, hex))) return false;
    this.act(() => this.withActor(this.player, { kind: 'rule', id: 'step' }, () => {
      this.changeCpu(this.player, -this.stepCost());
      this.combat.steps += 1;
      this.movePlayerTo([this.player.position, hex], 'step');
    }));
    return true;
  }

  // ── Module ability ─────────────────────────────────────────────────────────

  private get ability(): Ability {
    return ABILITIES[this.run.moduleId] ?? ABILITIES.netfilter;
  }

  abilityState(): AbilityState {
    const { ability } = this;
    const targets = this.abilityTargets();
    const reason = this.abilityFault(targets);
    return { ...ability, moduleId: this.run.moduleId, ready: reason === null, reason, targets: reason === null ? targets : [], value: this.abilityValue() };
  }

  private abilityValue(): number | null {
    switch (this.run.moduleId) {
      case 'netfilter': return this.combat.drops.length;
      case 'ext4': return Math.min(ROLLBACK_MAX, this.combat.lastPhaseLoss, this.player.maxHp - this.player.hp);
      case 'bpf': return this.combat.pendingTriggers.find((t) => t.roll)?.value ?? null;
      default: return null;
    }
  }

  private abilityFault(targets: HexPos[]): LockReason | null {
    const { ability } = this;
    if (this.outcome !== 'ongoing') return { code: 'over' };
    if (this.combat.abilityUses[ability.limit] > 0) return { code: ability.limit === 'round' ? 'usedRound' : 'usedFight' };
    if (this.player.cpu < ability.cost) return { code: 'cpu', need: ability.cost };
    if (ability.aim && targets.length === 0) return { code: 'noTarget' };
    if (this.run.moduleId === 'ext4' && this.abilityValue() === 0) return { code: 'nothingToRestore' };
    if (this.run.moduleId === 'bpf' && this.abilityValue() === null) return { code: 'rollSpent' };
    return null;
  }

  private abilityTargets(): HexPos[] {
    const { aim, range } = this.ability;
    const near = (hex: HexPos) => this.grid.distance(this.player.position, hex) <= range;
    if (aim === 'enemy') return this.livingEnemyHexes().filter(near);
    if (aim !== 'hex') return [];
    return this.freeForDrop().filter(near);
  }

  /** Plain hexes with nobody and no DROP rule on them. */
  private freeForDrop(): HexPos[] {
    const taken = [this.player.position, ...this.livingEnemyHexes(), ...this.combat.drops, ...this.combat.zones.map((z) => z.pos)];
    return this.grid.cells.filter((cell) => !taken.some((t) => sameHex(t, cell)));
  }

  private setDrop(hex: HexPos): void {
    this.emit({ type: 'drops', drops: [...this.combat.drops, { ...hex }].slice(-MAX_DROPS) });
  }

  /** Uses the ability of the module. Returns whether that was possible. */
  useAbility(hex?: HexPos): boolean {
    const { ability } = this;
    const targets = this.abilityTargets();
    if (this.abilityFault(targets) !== null || (ability.aim && !targets.some((t) => hex && sameHex(t, hex)))) return false;
    const { moduleId } = this.run;
    this.act(() => this.withActor(this.player, { kind: 'module', id: moduleId }, () => {
      this.combat.selectedUid = null;
      this.combat.abilityUses.round += 1;
      this.combat.abilityUses.fight += 1;
      this.emit({ type: 'ability', moduleId });
      this.changeCpu(this.player, -ability.cost);
      this.pushLog(`ABILITY :: ${ability.name}`);
      this.runAbility(moduleId, hex);
    }));
    return true;
  }

  private runAbility(moduleId: string, hex: HexPos | undefined): void {
    switch (moduleId) {
      case 'netfilter':
        if (hex) this.setDrop(hex);
        break;
      case 'ext4':
        this.restoreLoss(ROLLBACK_MAX);
        break;
      case 'nvidia':
        this.combat.costMode = 'half';
        break;
      case 'wireguard': {
        const enemy = this.enemies.find((e) => e.hp > 0 && hex && sameHex(e.position, hex));
        if (enemy) this.swapWith(enemy);
        break;
      }
      case 'bpf':
        this.armBpfTrigger();
        break;
    }
  }

  private swapWith(enemy: FighterState): void {
    const mine = { ...this.player.position };
    const theirs = { ...enemy.position };
    this.leaveOverflowIfMoved(enemy, () => this.moveFighter(enemy, 'pull', [theirs, mine]));
    this.leaveOverflowIfMoved(this.player, () => this.moveFighter(this.player, 'jump', [mine, theirs]));
    if (this.player.hp <= 0) return;
    this.serve('swapd', (value) => this.applyArmor(this.player, value));
    if (enemy.hp > 0) this.applyEnemyFieldEntryEffects(enemy, 'pull');
    this.applyPlayerFieldEntryEffects();
  }

  /** An enemy walked, jumped or was shoved along `path`: every DROP rule on it goes off once. */
  private triggerDrops(enemy: FighterState, path: HexPos[]): void {
    const hit = this.combat.drops.filter((drop) => path.slice(1).some((cell) => sameHex(cell, drop)));
    if (hit.length === 0) return;
    this.withActor(this.player, { kind: 'module', id: 'netfilter' }, () => {
      this.emit({ type: 'drops', drops: this.combat.drops.filter((drop) => !hit.includes(drop)) });
      for (const _ of hit) this.applyDamage(enemy, DROP_DAMAGE);
      this.pushLog(`DROP :: ${enemy.name} runs into a rule.`);
    });
  }

  /** Brings back HP lost in the last enemy phase; what came back once is no longer lost. */
  private restoreLoss(most: number): void {
    const before = this.player.hp;
    this.heal(this.player, Math.min(most, this.combat.lastPhaseLoss));
    this.combat.lastPhaseLoss -= this.player.hp - before;
  }

  /** What a card costs right now. */
  private costOf(card: CardDefinition): number {
    const { costMode, firstCardThisRound } = this.combat;
    // The first kworker pays for the 4th card of a round, the second one for the 5th.
    const workers = this.combat.heap.filter((c) => c.service?.kind === 'kworker').length;
    const nth = this.combat.cardsPlayedThisTurn + 1;
    if (nth >= KWORKER_CARD && nth < KWORKER_CARD + workers) return 0;
    let cost = card.cost;
    if (costMode === 'half') cost = Math.ceil(cost / 2);
    if (costMode === 'plusOne') cost += 1;
    if (this.isPlayerOnField('0x80') && card.effects.some((e) => DOUBLED_EFFECTS.has(e.type))) cost *= 2;
    return firstCardThisRound && this.hasRelic('branch_predictor') ? Math.max(0, cost - 1) : cost;
  }

  /** Damage of a card to its one target. */
  private strike(amount: number, { primaryTarget, parallel }: EffectContext): void {
    const target = primaryTarget ?? this.defaultFoe;
    this.applyDamage(target, amount);
    if (!parallel) return;
    for (const other of this.enemies) {
      if (other !== target && other.hp > 0) this.applyDamage(other, Math.round(amount * PARALLEL_SHARE));
    }
  }

  // ── Enemy phase ────────────────────────────────────────────────────────────

  private endTurnInner(): void {
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) return;
    this.leaveOverflow(this.player, 'still standing in it');
    if (this.player.hp <= 0) return;

    this.serve('cpuidle', (value) => { if (this.player.cpu > 0) this.applyArmor(this.player, value * this.player.cpu); });

    this.expireStatuses(this.player);
    this.pushLog(`ROUND ${this.combat.round} -> enemy phase`);

    // Enemy armor lasts through the player's turn and drops when the enemy acts again (or is halted).
    const hpBefore = this.player.hp;
    this.combat.owed = 0;
    this.emit({ type: 'enemyPhase' });
    for (const e of this.enemies.filter((en) => en.hp > 0)) {
      this.applyStartOfTurnStatuses(e);
    }
    if (this.enemies.every((e) => e.hp <= 0)) return;

    if (this.combat.enemySkipTurns > 0) {
      this.combat.enemySkipTurns = 0;
      this.combat.enemySkipCooldown = true;
      this.emit({ type: 'halted' });
      this.pushLog('All enemies halted :: skip this cycle.');
    } else {
      this.combat.enemySkipCooldown = false;
      this.runEnemyTurn();
    }
    // With the last enemy gone the fight is won, and nothing breaks away any more.
    if (this.outcome === 'ongoing') this.breakAway();
    if (this.player.hp <= 0) return;
    this.combat.lastPhaseLoss = Math.max(0, hpBefore - this.player.hp);

    for (const e of this.enemies) this.expireStatuses(e);

    if (this.enemies.some((e) => e.hp > 0)) {
      this.emit({ type: 'round', round: this.combat.round + 1, armorKept: this.run.moduleId === 'ext4' ? JOURNAL_ARMOR : 0 });
      this.announceFall();
      this.tickTimers();
      this.combat.abilityUses.round = 0;
      this.combat.costMode = this.combat.costMode === 'half' ? 'plusOne' : 'normal';
      this.run.stats.totalRoundsSurvived += 1;

      // netfilter passive: dropped packets damage every enemy at the start of each round
      if (this.run.moduleId === 'netfilter') {
        this.pushLog('netfilter.ko :: DROP_TABLE — dropped packets hit all enemies.');
        this.withActor(this.player, { kind: 'module', id: 'netfilter' }, () => {
          for (const e of this.enemies.filter((en) => en.hp > 0)) this.applyDamage(e, NETFILTER_DROP_DAMAGE);
        });
        if (this.enemies.every((e) => e.hp <= 0)) return;
      }

      this.serve('atd', (value) => {
        const away = (e: FighterState) => this.grid.distance(this.player.position, e.position);
        const [nearest] = this.enemies.filter((e) => e.hp > 0).sort((a, b) => away(a) - away(b));
        this.applyDamage(nearest, value);
      });
      if (this.enemies.every((e) => e.hp <= 0)) return;

      this.roundArmor();
      this.armBpfTrigger();

      this.combat.firstCardThisRound = true;
      this.combat.cardsPlayedThisTurn = 0;
      this.combat.playedUids = [];
      this.combat.steps = 0;
      this.combat.fieldsUsed = [];
      this.pushLog(`ROUND ${this.combat.round} :: CPU restored, armor purged.`);
      this.applyStartOfTurnStatuses(this.player);
      const toll = this.hasRelic('overcommit') ? Math.min(OVERCOMMIT_TOLL, this.player.hp - 1) : 0;
      if (toll > 0) {
        this.run.stats.totalDamageTaken += toll;
        this.withActor(null, { kind: 'relic', id: 'overcommit' }, () => this.emitHit(this.player, toll, 0, 0));
        this.runPlayerDamageGuards(this.player);
      }
      if (this.player.hp > 0) {
        this.planEnemies();
        const extraRelic = this.hasRelic('cache_line') ? 1 : 0;
        const extraNvidia = this.run.moduleId === 'nvidia' ? 1 : 0;
        const handSize = 5 + extraRelic + extraNvidia + this.relicDraw();
        this.drawCards(Math.max(0, handSize - this.combat.hand.length));
        this.payOwed();
      }
    }
  }

  /** What `oom_killer` earned while the player could do nothing with it comes on top of the new round. */
  private payOwed(): void {
    const { owed } = this.combat;
    this.combat.owed = null;
    if (!owed) return;
    this.withActor(this.player, { kind: 'heap', id: 'oom_killer' }, () => {
      this.emit({ type: 'cpu', target: this.player.uid, delta: owed, cpuAfter: this.player.cpu + owed });
      this.drawCards(owed);
    });
  }

  /** Starts the fight over with the current deck and relics. */
  reset(): void {
    const { members, boardId, enemyHpMul, minionHpMul, enemyDmgMul } = this.combat;
    this.combat = this.freshCombat({ members, boardId, enemyHpMul, minionHpMul, enemyDmgMul });
    this.openCombat();
  }

  private freshCombat(setup: CombatSetup): CombatState {
    const { zones, walls } = boardById(setup.boardId);
    const player = this.createPlayer();
    const enemies = setup.members.map((member, i) => createEnemy(`e${i + 1}`, member, i === 0 ? setup.enemyHpMul : setup.minionHpMul, i === 0 ? this.enemyStartOverride : undefined));
    placeOnFreeHexes(player, enemies, new HexGrid(2, walls));
    return {
      ...setup,
      player,
      enemies,
      zones,
      walls,
      holes: [],
      falling: null,
      round: 1,
      drawPile: [],
      discardPile: [],
      hand: [],
      heap: [],
      selectedUid: null,
      enemySkipTurns: 0,
      enemySkipCooldown: false,
      pendingTriggers: [],
      firstCardThisRound: true,
      cardsPlayedThisTurn: 0,
      steps: 0,
      fieldsUsed: [],
      plans: {},
      abilityUses: { round: 0, fight: 0 },
      drops: [],
      leaks: [],
      costMode: 'normal',
      lastPhaseLoss: 0,
      playedUids: [],
      owed: null,
      watchdogArmed: true,
      swapArmed: true,
      jitArmed: true,
      delFieldArmed: true,
      victoryClaimed: false,
      log: [],
    };
  }

  /** Shuffles, applies passives and relics, and draws the first hand. */
  private openCombat(): void {
    this.events = [];
    this.combat.drawPile = this.rng.shuffle(this.run.deck);

    // ext4 passive: start each combat with 4 armor
    if (this.run.moduleId === 'ext4') {
      this.withActor(null, { kind: 'module', id: 'ext4' }, () => this.setArmor(this.player, 4));
    }

    // bpf.o passive: every round rolls a damage multiplier
    this.armBpfTrigger();

    // FIREWALL relic: start each combat with 6 armor
    if (this.hasRelic('firewall')) {
      this.gainRelicArmor('firewall', 6);
    }
    this.roundArmor();
    if (this.hasRelic('open_port')) {
      this.withActor(null, { kind: 'relic', id: 'open_port' }, () => {
        for (const e of this.enemies) this.setArmor(e, e.armor + OPEN_PORT_ARMOR);
      });
    }
    // ROOT_KIT relic: enemies start vulnerable
    if (this.hasRelic('root_kit')) {
      this.withActor(null, { kind: 'relic', id: 'root_kit' }, () => {
        for (const e of this.enemies) this.applyStatus(e, 'vulnerable', 1, 2);
      });
    }

    // nvidia: draw 6 cards (one extra); HOT_SWAP adds two more
    const startHandSize = (this.run.moduleId === 'nvidia' ? 6 : 5) + (this.hasRelic('hot_swap') ? 2 : 0) + this.relicDraw();
    this.drawCards(startHandSize);
    this.ensurePlayableHand();
    this.planEnemies();
    this.pushLog('BOOT OK :: Combat initialized.');
    if (this.currentEnemyTemplate.intro) this.pushLog(this.currentEnemyTemplate.intro);
  }

  /** The first hand always offers something to do: if need be, its last card is swapped for one that works. */
  private ensurePlayableHand(): void {
    const { hand, drawPile } = this.combat;
    const plays = (card: CardDefinition) => this.evaluateCardPlayability(card).canPlay;
    if (hand.length === 0 || hand.some(plays)) return;
    const at = drawPile.findIndex(plays);
    if (at === -1) return;
    [hand[hand.length - 1], drawPile[at]] = [drawPile[at], hand[hand.length - 1]];
  }

  getSeed(): string {
    return this.run.seed;
  }

  /** Re-seeds all RNG streams. Call before `selectModule` to start a run from a chosen seed. */
  setSeed(seed: string): void {
    this.run.seed = seed;
    this.rng = new RNG(seed);
    this.metaRng = new RNG(`${seed}:meta`);
    this.run.resumeCount = 0;
  }

  /** Sets the difficulty for the next run (takes effect on `selectModule` / `fullReset`). */
  setAscension(level: number): void {
    this.run.ascension = clampAscension(level);
  }

  /** Select a kernel module and perform a full run reset with that module's deck/stats. */
  selectModule(id: string): void {
    const mod = MODULES.find((m) => m.id === id);
    if (!mod) return;
    this.run.moduleId = id;
    this.run.relics = [];
    this.run.stats = blankStats();
    this.dealStartingDeck();
    this.startRun();
    this.pushLog(`MODULE LOADED :: ${mod.name} — ${mod.passive}`);
  }

  private dealStartingDeck(): void {
    this.run.nextCardUid = 1;
    this.run.deck = startingDeckForModule(this.run.moduleId).map((c) => this.newCopy(c));
  }

  /** Full run reset (new game) keeping the current module. */
  fullReset(): void {
    this.run.relics = [];
    this.run.stats = blankStats();
    this.dealStartingDeck();
    this.startRun();
  }

  // ── Inter-combat event helpers ─────────────────────────────────────────────

  /** Heal the player between combats (carries over into next combat's starting HP). */
  healPlayer(amount: number): void {
    const modHp = this.player.maxHp;
    this.player.hp = Math.min(modHp, this.player.hp + amount);
    this.run.carryOverHp = this.player.hp;
    this.pushLog(`Event :: +${amount} HP recovered (${this.player.hp}/${modHp}).`);
  }

  /** Deal event damage between combats (carries over, never kills). */
  applyEventDamage(amount: number): void {
    this.player.hp = Math.max(1, this.player.hp - amount);
    this.run.carryOverHp = this.player.hp;
    this.run.stats.totalDamageTaken += amount;
    this.pushLog(`Event hazard :: −${amount} HP (now ${this.player.hp}).`);
  }

  /** Return a random card of the given rarity (non-exhaust) using the seeded RNG. */
  getRandomCardByRarity(rarity: string): CardDefinition | null {
    const pool = this.obtainable().filter((c) => c.rarity === rarity && !c.exhaust);
    if (pool.length === 0) return null;
    return this.rng.shuffle([...pool])[0] ?? null;
  }

  /** Return a random relic the player does not yet own. */
  getRandomAvailableRelic(): Relic | null {
    const pool = this.relicPool('common', 'rare');
    if (pool.length === 0) return null;
    return this.rng.shuffle([...pool])[0] ?? null;
  }

  /** Return a random exhaust card (once-per-run). */
  getRandomExhaustCard(): CardDefinition | null {
    const pool = CARD_LIBRARY.filter((c) => c.exhaust === true);
    if (pool.length === 0) return null;
    return this.rng.shuffle([...pool])[0] ?? null;
  }

  // ── Effect resolution ──────────────────────────────────────────────────────

  private resolveEffect(effect: CardEffect, context: EffectContext = {}): void {
    const mul = context.effectMul ?? 1;
    const dmgMul = context.totalDmgMul ?? 1;

    if (effect.condition && !this.evaluateCondition(effect.condition, context.primaryTarget ?? this.defaultFoe, context.roll)) {
      this.pushLog(`Condition [${effect.condition.kind}] :: not met, effect skipped.`);
      return;
    }

    switch (effect.type) {
      case 'damage': {
        let jitBonus = 0;
        if (this.combat.jitArmed && this.hasRelic('jit_compiler')) {
          this.combat.jitArmed = false;
          jitBonus = 4;
          this.pushLog('JIT_COMPILER :: hot path compiled — +4 damage.');
        }
        if (context.aoeEnemies) {
          for (const t of context.aoeEnemies) this.applyDamage(t, Math.round(effect.value * dmgMul) + jitBonus);
          if (context.aoeEnemies.length === 0) this.pushLog('AoE :: no targets in range.');
        } else {
          this.strike(Math.round(effect.value * dmgMul) + jitBonus, context);
        }
        break;
      }
      case 'heal': {
        const amount = Math.round(effect.value * mul);
        this.heal(this.player, amount);
        this.pushLog(`Patch applied :: +${amount} integrity.`);
        break;
      }
      case 'selfDamage': {
        const amount = effect.value;
        this.run.stats.totalDamageTaken += amount;
        this.emitHit(this.player, amount, 0, 0);
        this.pushLog(`Self-inflicted :: -${amount} HP (dangerous operation).`);
        this.runPlayerDamageGuards(this.player);
        if (this.player.hp === 0) this.playerDies();
        break;
      }
      case 'gainCpu':
        this.changeCpu(this.player, Math.round(effect.value * mul));
        this.pushLog(`CPU reclaimed :: +${Math.round(effect.value * mul)} cycles.`);
        break;
      case 'moveSelf':
        if (this.hasStatus(this.player, 'root')) {
          this.pushLog('Movement denied :: root lock blocks movement.');
          break;
        }
        if (context.targetHex) {
          this.movePlayerTo([this.player.position, context.targetHex], 'jump');
        } else {
          const path = [this.player.position];
          for (let i = 0; i < effect.value; i += 1) {
            path.push(this.grid.stepToward(path[path.length - 1], this.defaultFoe.position, this.livingEnemyHexes()));
          }
          this.movePlayerTo(path, 'jump');
        }
        break;
      case 'draw':
        this.logDraw(this.drawCards(effect.value));
        break;
      case 'armor':
        this.applyArmor(this.player, Math.round(effect.value * mul));
        break;
      case 'enemyCpuLoss': {
        const drain = Math.round(effect.value * mul);
        for (const tgt of context.aoeEnemies ?? [context.primaryTarget ?? this.defaultFoe]) {
          if (tgt.hp <= 0) continue;
          this.changeCpu(tgt, -drain);
          this.pushLog(`${tgt.name} throttled :: -${drain} CPU.`);
        }
        break;
      }
      case 'enemyArmorBreak': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        this.setArmor(tgt, Math.max(0, tgt.armor - effect.value));
        this.pushLog(`Armor stripped :: ${tgt.name} loses ${effect.value} armor.`);
        break;
      }
      case 'skipEnemyTurn':
        this.queueEnemySkip();
        break;
      case 'applyStatus':
        if (context.aoeEnemies && effect.target !== 'self') {
          for (const t of context.aoeEnemies) {
            this.applyStatus(t, effect.status ?? 'burn', Math.round(effect.value * mul), effect.duration ?? 1);
          }
        } else {
          const tgt = effect.target === 'self' ? this.player : (context.primaryTarget ?? this.defaultFoe);
          this.applyStatus(tgt, effect.status ?? 'burn', Math.round(effect.value * mul), effect.duration ?? 1);
        }
        break;
      case 'push': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        if (tgt.hp <= 0) break;
        const left = this.leaveOverflowIfMoved(tgt, () => this.pushEnemy(tgt, effect.value));
        if (!left) break;
        this.pushLog(`Push :: ${tgt.name} displaced to ${this.formatPos(tgt.position)}.`);
        this.applyEnemyFieldEntryEffects(tgt, 'push');
        break;
      }
      case 'pull': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        if (tgt.hp <= 0) break;
        const path = [tgt.position];
        for (let i = 0; i < effect.value; i += 1) {
          const from = path[path.length - 1];
          const next = this.grid.stepToward(from, this.player.position, this.occupiedHexes(tgt));
          if (sameHex(next, from)) break;
          path.push(next);
        }
        if (!this.leaveOverflowIfMoved(tgt, () => this.moveFighter(tgt, 'pull', path))) break;
        this.pushLog(`Pull :: ${tgt.name} reeled to ${this.formatPos(tgt.position)}.`);
        this.applyEnemyFieldEntryEffects(tgt, 'pull');
        break;
      }
      case 'cleanse': {
        const NEG: StatusKind[] = ['burn', 'shieldBreak', 'root', 'vulnerable'];
        const removed = this.player.statuses.filter((s) => NEG.includes(s.kind)).map((s) => s.kind);
        if (removed.length > 0) this.setStatuses(this.player, this.player.statuses.filter((s) => !NEG.includes(s.kind)), removed);
        this.pushLog(removed.length > 0
          ? `Cleanse :: removed ${removed.map(formatStatusLabel).join(', ')}.`
          : 'Cleanse :: no debuffs to remove.');
        break;
      }
      case 'regen':
        this.applyStatus(this.player, 'regen', Math.round(effect.value * mul), effect.duration ?? 3);
        break;
      case 'onNextPlayDamage':
        // Newest first: the card says "next damage card", older triggers wait behind it.
        this.combat.pendingTriggers.unshift({ kind: 'damageMultiplier', value: effect.value });
        this.pushLog(`Trigger armed :: next damage card deals ×${effect.value} damage.`);
        break;
      case 'writeField':
        if (context.targetHex && effect.field) {
          this.writeFields(effect.field, [context.targetHex]);
          this.pushLog(`Write :: ${effect.field} at ${this.formatPos(context.targetHex)}.`);
        }
        break;
      case 'nullAround':
        this.writeFields('0x00', this.grid.neighbors(this.player.position));
        this.pushLog('Write :: 0x00 to every hex around you.');
        break;
      case 'writeWall':
        if (context.targetHex) {
          const at = context.targetHex;
          this.changeBoard(this.combat.zones.filter((z) => !sameHex(z.pos, at)), [...this.combat.walls, { ...at }]);
          this.pushLog(`Protect :: ${this.formatPos(at)} is closed.`);
        }
        break;
      case 'freeCell':
        if (context.targetHex) {
          const at = context.targetHex;
          this.changeBoard(this.combat.zones.filter((z) => !sameHex(z.pos, at)), this.combat.walls.filter((w) => !sameHex(w, at)));
          this.pushLog(`Free :: ${this.formatPos(at)} is a plain hex again.`);
        }
        break;
      case 'stackPush': {
        const pushAmount = this.hasRelic('stack_frame') ? effect.value * 2 : effect.value;
        this.setStack(this.player.stackCount + pushAmount);
        this.pushLog(`Stack loaded :: ${this.player.stackCount} entr${this.player.stackCount === 1 ? 'y' : 'ies'} on stack.`);
        if (this.player.stackCount > MAX_STACK) {
          this.applyDamage(this.player, STACK_OVERFLOW_DAMAGE);
          for (const enemy of this.enemies) {
            if (enemy.hp > 0 && this.grid.distance(enemy.position, this.player.position) === 1) this.applyDamage(enemy, STACK_OVERFLOW_DAMAGE);
          }
          this.setStack(0);
          this.pushLog(`STACK OVERFLOW :: −${STACK_OVERFLOW_DAMAGE} HP for you and everyone next to you, stack flushed.`);
        }
        break;
      }
      case 'stackPop': {
        const avail = this.player.stackCount;
        if (avail > 0) {
          const popped = Math.min(avail, effect.value);
          this.setStack(avail - popped);
          const burst = Math.round(popped * 4 * dmgMul);
          this.strike(burst, context);
          this.pushLog(`Stack pop :: ${popped} entries freed → ${burst} burst damage.`);
        } else {
          this.pushLog('Stack empty :: POP yields nothing.');
        }
        break;
      }
      case 'damagePerStack': {
        const entries = Math.max(1, this.player.stackCount);
        const total = Math.round(entries * effect.value * dmgMul);
        if (context.aoeEnemies) for (const t of context.aoeEnemies) this.applyDamage(t, total);
        else this.strike(total, context);
        const spent = Math.min(this.player.stackCount, effect.spends ?? 0);
        if (spent > 0) this.setStack(this.player.stackCount - spent);
        this.pushLog(`LOOP :: ${entries} iter${entries === 1 ? '' : 's'} → ${total} damage (${spent > 0 ? `${spent} entry used` : 'stack intact'}).`);
        break;
      }
      case 'setDrop':
        if (context.targetHex) this.setDrop(context.targetHex);
        break;
      case 'armorPerDrop':
        if (this.combat.drops.length > 0) this.applyArmor(this.player, Math.round(effect.value * this.combat.drops.length * mul));
        break;
      case 'fireDrops': {
        const { drops } = this.combat;
        this.emit({ type: 'drops', drops: [] });
        for (const drop of drops) {
          for (const e of this.enemies) if (e.hp > 0 && this.grid.distance(drop, e.position) <= 1) this.applyDamage(e, Math.round(effect.value * dmgMul));
        }
        this.pushLog(`FLUSH :: ${drops.length} rule${drops.length === 1 ? '' : 's'} went off.`);
        break;
      }
      case 'damagePerArmor':
        this.strike(Math.round(this.player.armor * effect.value * dmgMul), context);
        break;
      case 'armorDouble':
        if (this.player.armor > 0) this.applyArmor(this.player, Math.min(effect.value, this.player.armor) * mul);
        break;
      case 'healLoss':
        this.restoreLoss(effect.value * mul);
        break;
      case 'armorPerStack':
        if (this.player.stackCount > 0) this.applyArmor(this.player, Math.round(this.player.stackCount * effect.value * mul));
        break;
      case 'swap':
        if (context.primaryTarget && context.primaryTarget.hp > 0) this.swapWith(context.primaryTarget);
        break;
      case 'burnNow': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        const burn = this.statusValue(tgt, 'burn');
        if (burn > 0) this.applyDamage(tgt, Math.round(burn * effect.value * dmgMul));
        break;
      }
      case 'reroll':
        this.armBpfTrigger();
        break;
      case 'armorByRoll': {
        const roll = this.combat.pendingTriggers.find((x) => x.roll)?.value ?? 1;
        this.applyArmor(this.player, Math.round(effect.value * roll * mul));
        break;
      }
      case 'recall': {
        const last = this.combat.discardPile.filter((c) => c.uid !== context.cardUid).at(-1);
        if (!last || this.combat.hand.length >= HAND_LIMIT) break;
        this.emit({ type: 'cards', uids: [last.uid], from: 'discard', to: 'hand' });
        this.pushLog(`Recall :: ${last.name} is back in your hand.`);
        break;
      }
      default:
        throw new Error(`Unsupported effect: ${(effect as CardEffect).type}`);
    }
  }

  // ── Enemy AI ───────────────────────────────────────────────────────────────

  /** All enemies act, then all of them move. What they do next is decided at the start of the round. */
  private runEnemyTurn(): void {
    // Copies made on the way wait for their first round.
    const acting = [...this.enemies];
    const each = (run: (enemy: FighterState) => void) => {
      for (const enemy of acting) {
        if (enemy.hp <= 0 || this.player.hp <= 0) continue;
        this.withActor(enemy, { kind: 'enemy', id: enemy.id }, () => run(enemy));
      }
    };
    each((enemy) => this.executePlan(enemy));
    each((enemy) => {
      this.changeCpu(enemy, enemy.cpuMax);
      this.moveEnemy(enemy);
    });
  }

  /** Whom a guard stays with: the first living enemy that is no guard itself. */
  private wardOf(enemy: FighterState): FighterState | null {
    if (roleOf(enemy) !== 'guard') return null;
    return this.enemies.find((e) => e.hp > 0 && roleOf(e) !== 'guard') ?? null;
  }

  /** Walks towards the player (a guard: towards its ward) until the enemy stands at its favourite distance. */
  private moveEnemy(enemy: FighterState): void {
    const goal = (this.wardOf(enemy) ?? this.player).position;
    const wanted = templateOf(enemy.id).range ?? 1;
    const far = this.grid.distance(enemy.position, goal) > wanted;
    const moved = far && !this.hasStatus(enemy, 'root')
      && this.leaveOverflowIfMoved(enemy, () => this.stepFighter(enemy, 'step', goal, true));
    if (moved) this.applyEnemyFieldEntryEffects(enemy, 'step');
    else this.leaveOverflow(enemy, 'still standing in it');
  }

  private planEnemies(): void {
    let room = MAX_FORKS - this.livingForks();
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      const pressure = Math.max(0, this.combat.round - CALM_ROUNDS);
      const plan = planAction({
        grid: this.grid,
        enemy,
        player: this.player,
        round: this.combat.round,
        phaseTwo: this.isPhaseTwo(enemy),
        ward: this.wardOf(enemy)?.position ?? null,
        forkRoom: room > 0,
        damage: (base, hits, locked) => Math.max(1, Math.round(base * ENEMY_DAMAGE_BASE * this.combat.enemyDmgMul * enemy.power * (locked ? LOCKED_DAMAGE : 1)))
          + Math.round(pressure / hits),
      });
      if (plan.steps.some((step) => step.type === 'fork')) room -= 1;
      this.withActor(enemy, { kind: 'enemy', id: enemy.id }, () => this.emit({ type: 'plan', target: enemy.uid, plan }));
    }
  }

  private isPhaseTwo(enemy: FighterState): boolean {
    return enemy.hp <= enemy.maxHp * 0.5;
  }

  private livingForks(): number {
    return this.enemies.filter((e) => e.hp > 0 && roleOf(e) === 'fork').length;
  }

  /** Counts down copies and returns from the dead. The fight must still be on. */
  private tickTimers(): void {
    for (const enemy of [...this.enemies]) {
      if (enemy.timer === null || (enemy.hp > 0) !== (roleOf(enemy) === 'fork')) continue;
      this.withActor(enemy, { kind: 'enemy', id: enemy.id }, () => {
        const rounds = Math.max(0, (enemy.timer ?? 0) - 1);
        this.emit({ type: 'timer', target: enemy.uid, rounds });
        if (enemy.hp <= 0 && rounds === 0) this.revive(enemy);
      });
    }
    // In phase two systemd restarts its units, one at a time.
    const units = this.enemies.filter((e) => e.hp <= 0 && roleOf(e) === 'service');
    if (units.length === 0 || units.some((e) => e.timer !== null)) return;
    if (this.enemies.some((e) => e.hp > 0 && e.phaseTwo && e.id === 'systemd')) this.emit({ type: 'timer', target: units[0].uid, rounds: RESTART_ROUNDS });
  }

  /** The free hex next to `from`, the lower one of two that are equally close. */
  private freeHexNear(from: HexPos): HexPos | null {
    const taken = [this.player.position, ...this.livingEnemyHexes()];
    const free = this.grid.cells.filter((cell) => !taken.some((t) => sameHex(t, cell)));
    return free.reduce<HexPos | null>((best, cell) => (best && this.grid.distance(best, from) <= this.grid.distance(cell, from) ? best : cell), null);
  }

  private revive(enemy: FighterState): void {
    const position = this.freeHexNear(enemy.position);
    if (!position) return;
    const hp = roleOf(enemy) === 'service' ? enemy.maxHp : Math.max(1, Math.round(enemy.maxHp * REVIVE_HP));
    this.emit({ type: 'spawn', target: enemy.uid, how: 'revive', fighter: { ...cloneFighter(enemy), hp, phaseTwo: hp <= enemy.maxHp * 0.5, position, armor: 0, cpu: enemy.cpuMax, statuses: [], timer: null, extra: true } });
    this.pushLog(`REAPED? :: ${enemy.name} stands up again with ${hp} HP.`);
  }

  /** Copies an enemy with the HP it has left. */
  private forkEnemy(enemy: FighterState): void {
    const position = this.livingForks() < MAX_FORKS ? this.freeHexNear(enemy.position) : null;
    this.emit({ type: 'timer', target: enemy.uid, rounds: FORK_ROUNDS });
    if (!position) return;
    const uid = `e${this.enemies.length + 1}`;
    this.emit({ type: 'spawn', target: uid, how: 'fork', fighter: { ...cloneFighter(enemy), uid, position, armor: 0, cpu: enemy.cpuMax, statuses: [], timer: FORK_ROUNDS, extra: true } });
    this.pushLog(`FORK :: ${enemy.name} copied itself.`);
  }

  private checkPhase2Transition(enemy: FighterState, template: EnemyTemplate): void {
    if (this.isPhaseTwo(enemy) && !enemy.phaseTwo) {
      this.emit({ type: 'phase', target: enemy.uid });
      if (template.phase2Intro) this.pushLog(template.phase2Intro);
    }
  }

  /** The announced action with the numbers that count right now. */
  private planFor(enemy: FighterState): EnemyPlan {
    const plan = this.combat.plans[enemy.uid] ?? haltedPlan(this.isPhaseTwo(enemy));
    return settlePlan(plan, enemy, this.player, this.getFieldAddress(enemy.position) === '0xFF' ? OVERFLOW_MUL : 1);
  }

  /** Where the enemy jumps before a chasing attack; null if it need not or cannot. */
  private lungeStep(enemy: FighterState, range: number): HexPos | null {
    if (this.grid.distance(enemy.position, this.player.position) <= range || this.hasStatus(enemy, 'root')) return null;
    return this.grid.closerStep(enemy.position, this.player.position, this.occupiedHexes(enemy));
  }

  /** Would this action of an enemy on `from` hit the player? A chasing one has jumped already. */
  private hitsFrom(from: HexPos, { aim }: EnemyPlan): boolean {
    if (!aim) return false;
    if (aim.mode === 'locked') return aim.cells.some((cell) => sameHex(cell, this.player.position));
    return this.grid.distance(from, this.player.position) <= aim.range;
  }

  /** The enemy phase really runs on a copy, so one enemy blocking or weakening for another is included. */
  private enemyIntents(): EnemyIntent[] {
    const halted = this.combat.enemySkipTurns > 0;
    const trial = this.fork();
    if (this.outcome === 'ongoing') trial.endTurnInner();
    const events = trial.takeEvents();
    return this.enemies.filter((e) => e.hp > 0).map((enemy) => {
      const plan = halted ? haltedPlan(this.isPhaseTwo(enemy)) : this.planFor(enemy);
      const attack = plan.steps.find((s) => s.type === 'attack');
      const hits = events.flatMap((e) => (e.type === 'hit' && e.target === this.player.uid && e.actor === enemy.uid && e.cause.kind === 'enemy' ? [e] : []));
      const turn = events.findIndex((e) => e.type === 'action' && e.target === enemy.uid);
      const acts = turn !== -1;
      // What the enemies before this one do to the player counts for its marks as well.
      const added = events.slice(0, Math.max(0, turn)).flatMap((e) => (e.type === 'status' && e.target === this.player.uid ? [{ kind: e.status, value: e.value, duration: e.duration }] : []));
      return {
        ...plan,
        uid: enemy.uid,
        text: planText(plan),
        lands: acts && plan.aim !== null && plan.steps.some(isHostile) && !events.some((e) => e.type === 'miss' && e.target === enemy.uid),
        total: hits.reduce((sum, hit) => sum + hit.raw, 0),
        net: hits.reduce((sum, hit) => sum + hit.net, 0),
        damageAt: attack?.type === 'attack' && plan.aim?.mode === 'locked' ? plan.aim.cells.map((cell) => attack.hits * this.damageOn(cell, attack.damage, added)) : [],
      };
    });
  }

  private executePlan(enemy: FighterState): void {
    const plan = this.planFor(enemy);
    this.emit({ type: 'action', target: enemy.uid, label: plan.label, kind: plan.kind, aimed: plan.aim !== null, advances: plan.advancesPattern });
    this.pushLog(`${enemy.name} ${planText(plan)}.`);
    this.changeCpu(enemy, -plan.cpu);

    const { aim } = plan;
    if (aim?.mode === 'chase') {
      const hex = this.lungeStep(enemy, aim.range);
      if (hex && this.leaveOverflowIfMoved(enemy, () => this.moveFighter(enemy, 'lunge', [enemy.position, hex]))) {
        this.applyEnemyFieldEntryEffects(enemy, 'lunge');
      }
      if (enemy.hp <= 0) return;
    }
    const lands = this.hitsFrom(enemy.position, plan);
    if (aim && !lands) {
      this.emit({ type: 'miss', target: enemy.uid });
      this.pushLog(`MISS :: ${enemy.name} hits nothing but air.`);
    }

    for (const step of plan.steps) {
      if (isHostile(step) && step.type !== 'attack' && !lands) continue;
      switch (step.type) {
        case 'attack': this.enemyAttack(enemy, step, aim, lands); break;
        case 'status': this.applyStatus(this.player, step.status, step.value, step.duration); break;
        case 'armor': this.applyArmor(enemy, step.amount); break;
        case 'heal': this.heal(enemy, step.amount); break;
        case 'sweep': this.setStack(0); break;
        case 'wipe': {
          const cells = aim?.mode === 'locked' ? aim.cells : [];
          const kept = this.combat.zones.filter((z) => !cells.some((cell) => sameHex(cell, z.pos)));
          if (kept.length < this.combat.zones.length) this.changeBoard(kept);
          break;
        }
        case 'discard': this.discardRandomCard(); break;
        case 'fork': this.forkEnemy(enemy); break;
        case 'advance':
          if (this.leaveOverflowIfMoved(enemy, () => this.stepFighter(enemy, 'step', (this.wardOf(enemy) ?? this.player).position, true))) {
            this.applyEnemyFieldEntryEffects(enemy, 'step');
          }
          break;
      }
    }
  }

  /** Marked hexes hit everyone on them, other enemies included. */
  private enemyAttack(enemy: FighterState, step: { damage: number; hits: number }, aim: Aim | null, lands: boolean): void {
    const others = aim?.mode === 'locked'
      ? this.enemies.filter((e) => e !== enemy && e.hp > 0 && aim.cells.some((cell) => sameHex(cell, e.position)))
      : [];
    for (let i = 0; i < step.hits; i += 1) {
      if (lands && this.player.hp > 0) this.applyDamage(this.player, step.damage, i);
      for (const other of others) this.applyDamage(other, step.damage, i);
    }
  }

  private discardRandomCard(): void {
    const { hand } = this.combat;
    if (hand.length === 0) return;
    const card = hand[Math.floor(this.rng.float() * hand.length)];
    this.emit({ type: 'cards', uids: [card.uid], from: 'hand', to: 'discard' });
    this.pushLog(`DISCARD :: ${card.name} thrown out of your hand!`);
  }

  // ── Draw / Damage helpers ──────────────────────────────────────────────────

  private logDraw(drawn: number): void {
    const full = this.combat.hand.length >= HAND_LIMIT ? ` Hand full (${HAND_LIMIT}).` : '';
    this.pushLog(`Stack warmed :: drew ${drawn} card${drawn === 1 ? '' : 's'}.${full}`);
  }

  /** Returns how many cards really came. */
  private drawCards(count: number): number {
    const wanted = Math.min(count, HAND_LIMIT - this.combat.hand.length);
    let missing = wanted;
    while (missing > 0) {
      if (this.combat.drawPile.length === 0) {
        const rested = this.combat.discardPile.filter((c) => !this.combat.playedUids.includes(c.uid));
        if (rested.length === 0) break;
        this.emit({ type: 'shuffle', order: this.rng.shuffle(rested).map((c) => c.uid) });
      }
      const uids = this.combat.drawPile.slice(0, missing).map((c) => c.uid);
      this.emit({ type: 'cards', uids, from: 'draw', to: 'hand' });
      missing -= uids.length;
    }
    return wanted - missing;
  }

  private emitHit(target: FighterState, raw: number, blocked: number, hitIndex: number): number {
    const net = raw - blocked;
    this.emit({
      type: 'hit',
      target: target.uid,
      at: { ...target.position },
      raw,
      blocked,
      net,
      hitIndex,
      hpAfter: Math.max(0, target.hp - net),
      armorAfter: target.armor - blocked,
    });
    return net;
  }

  private playerDies(): void {
    this.emit({ type: 'death', target: this.player.uid, at: { ...this.player.position } });
    this.pushLog('KERNEL PANIC :: Segment_0x00 terminated.');
  }

  /**
   * A hit on the player during the enemy phase, if they stood on `cell`. Statuses that end before that
   * do not count, those `added` on the way replace the old ones.
   */
  private damageOn(cell: HexPos, amount: number, added: readonly StatusInstance[] = []): number {
    const statuses = new Map([...this.player.statuses.filter((s) => s.duration > 1), ...added].map((s) => [s.kind, s]));
    return this.modifiedDamage({ ...this.player, position: cell, statuses: [...statuses.values()] }, amount);
  }

  /** Damage after everything on the target's side except armor: vulnerable, OVERFLOW field, relic. */
  private modifiedDamage(target: FighterState, base: number): number {
    const amount = base + this.taint(target, base);
    const vulnerable = Math.ceil(amount * 0.5 * this.statusValue(target, 'vulnerable'));
    const overflow = this.getFieldAddress(target.position) === '0xFF' && this.origin.cause.kind !== 'field' ? Math.ceil(amount * (OVERFLOW_MUL - 1)) : 0;
    const mask = this.isPlayer(target) && this.hasRelic('interrupt_mask') ? 2 : 0;
    const full = Math.max(0, amount + vulnerable + overflow - mask);
    return this.origin.cause.kind === 'status' ? full : Math.ceil(full * this.shareOf(target));
  }

  /** TAINTED_KERNEL: cards hit harder, and so does everything that hits the player. Burn is not a hit. */
  private taint(target: FighterState, amount: number): number {
    const { kind } = this.origin.cause;
    if (amount <= 0 || kind === 'status' || !this.hasRelic('tainted_kernel')) return 0;
    return this.isPlayer(target) ? 1 : kind === 'card' ? 2 : 0;
  }

  /** What others leave of a blow: a guard next to the target, and the units of systemd. Guards do not protect each other. */
  private shareOf(target: FighterState): number {
    if (this.isPlayer(target)) return 1;
    const helpers = this.enemies.filter((e) => e.hp > 0 && e !== target);
    const guarded = roleOf(target) !== 'guard' && helpers.some((e) => roleOf(e) === 'guard' && this.grid.distance(e.position, target.position) === 1);
    const units = target.id === 'systemd' ? helpers.filter((e) => roleOf(e) === 'service').length : 0;
    return (guarded ? GUARD_SHARE : 1) * (1 - units * SERVICE_SHARE);
  }

  private applyDamage(target: FighterState, amount: number, hitIndex = 0): void {
    if (target.hp <= 0) return;
    const onPlayer = this.isPlayer(target);
    const modifiedAmount = this.modifiedDamage(target, amount);

    const absorbed = Math.min(target.armor, modifiedAmount);
    const net = this.emitHit(target, modifiedAmount, absorbed, hitIndex);

    if (onPlayer) {
      this.run.stats.totalDamageTaken += net;
      this.runPlayerDamageGuards(target);
    } else if (this.origin.cause.kind !== 'enemy') { // enemies that hit each other are not the player's doing
      if (net > this.run.stats.highestSingleHit) this.run.stats.highestSingleHit = net;
      this.run.stats.totalDamageDealt += net;
    }

    this.pushLog(`${this.label(target)} takes ${net} (${absorbed} blocked).`);

    if (target.hp === 0) {
      if (onPlayer) {
        this.playerDies();
      } else {
        this.emit({ type: 'death', target: target.uid, at: { ...target.position } });
        this.pushLog(`PROCESS KILLED :: ${target.name} removed.`);
        // Nobody is left to restart its units.
        if (target.id === 'systemd') for (const e of this.enemies.filter((u) => u.timer !== null)) this.emit({ type: 'timer', target: e.uid, rounds: null });
        if (roleOf(target) === 'revive') this.emit({ type: 'timer', target: target.uid, rounds: REVIVE_ROUNDS });
        if (roleOf(target) === 'fork') this.emit({ type: 'timer', target: target.uid, rounds: null });
        if (!target.extra) {
          this.run.stats.enemiesDefeated += 1;
          if (this.hasRelic('core_dump')) {
            this.run.cycles += 4;
            this.pushLog('CORE_DUMP :: +4 cycles salvaged.');
          }
        }
        if (this.outcome === 'ongoing') this.serve('oom_killer', (value) => {
          if (this.combat.owed !== null) { this.combat.owed += value; return; }
          this.changeCpu(this.player, value);
          this.drawCards(value);
        });
      }
    } else if (!onPlayer) {
      this.checkPhase2Transition(target, templateOf(target.id));
    }
  }

  /** Relic hooks that fire whenever the player's HP drops (enemy hits and self damage alike). */
  private runPlayerDamageGuards(target: FighterState): void {
    // NULL_DEREFERENCE relic: survive first lethal hit with 1 HP
    if (this.run.nullDerefArmed && this.hasRelic('null_dereference') && target.hp === 0) {
      this.run.nullDerefArmed = false;
      this.withActor(null, { kind: 'relic', id: 'null_dereference' }, () => this.heal(target, 1));
      this.pushLog('NULL_DEREFERENCE :: segfault intercepted — segment lives at 0x01!');
    }
    // SWAP_PARTITION relic
    if (this.combat.swapArmed && this.hasRelic('swap_partition') && target.hp > 0 && target.hp < target.maxHp * 0.3) {
      this.combat.swapArmed = false;
      this.withActor(null, { kind: 'relic', id: 'swap_partition' }, () => this.heal(target, 15));
      this.pushLog('SWAP_PARTITION :: pages restored — +15 HP!');
    }
    // WATCHDOG_TIMER relic
    if (this.combat.watchdogArmed && this.hasRelic('watchdog_timer') && target.hp < 25 && target.hp > 0) {
      this.combat.watchdogArmed = false;
      this.gainRelicArmor('watchdog_timer', 8);
      this.pushLog('WATCHDOG_TIMER :: hardware interrupt — auto-gained 8 armor!');
    }
  }

  private applyArmor(target: FighterState, amount: number): void {
    if (this.hasStatus(target, 'shieldBreak')) {
      this.emit({ type: 'armorDenied', target: target.uid, amount });
      this.pushLog(`${this.label(target)} armor denied :: shield break active.`);
      return;
    }
    this.setArmor(target, target.armor + amount);
    this.pushLog(`${this.label(target)} hardens :: +${amount} armor.`);
  }

  /** Skips the next enemy phase. Capped at one pending skip, and the turn after a skip is immune. */
  private queueEnemySkip(): void {
    if (this.combat.enemySkipTurns > 0) {
      this.pushLog('Interrupt redundant :: enemy turn already queued to skip.');
    } else if (this.combat.enemySkipCooldown) {
      this.pushLog('Interrupt resisted :: enemies just recovered from a halt.');
    } else {
      this.combat.enemySkipTurns = 1;
      this.pushLog('Interrupt registered :: enemy turn queued to skip.');
    }
  }

  private applyStatus(target: FighterState, kind: StatusKind, value: number, duration: number): void {
    if (target.hp <= 0) return;
    const current = target.statuses.find((s) => s.kind === kind);
    const cap = kind === 'vulnerable' ? MAX_VULNERABLE_STACKS : Infinity;
    const total = Math.min(cap, (current?.value ?? 0) + value);
    this.emit({
      type: 'status',
      target: target.uid,
      status: kind,
      value: total,
      duration: kind === 'burn' ? burnTicks(total) : Math.max(current?.duration ?? 0, duration),
    });
    if (kind === 'shieldBreak') this.setArmor(target, 0);
    if (!this.isPlayer(target) && this.run.moduleId === 'wireguard') {
      this.withActor(null, { kind: 'module', id: 'wireguard' }, () => this.setArmor(this.player, this.player.armor + 1));
    }
    if (!this.isPlayer(target) && this.origin.cause.kind === 'card') this.serve('inotify', (n) => this.applyDamage(target, n));
    this.pushLog(`${this.label(target)} :: ${kind === 'burn' ? `burn ×${value}` : formatStatus(kind, value, duration)}.`);
  }

  private setStatuses(target: FighterState, statuses: StatusInstance[], removed: StatusKind[]): void {
    this.emit({ type: 'statuses', target: target.uid, statuses, removed });
  }

  private applyStartOfTurnStatuses(target: FighterState): void {
    const burn = this.statusValue(target, 'burn');
    if (burn > 0) {
      const tick = burn + (!this.isPlayer(target) && this.hasRelic('fuzzer') ? 2 : 0);
      const rest = cooledBurn(burn);
      this.withActor(null, { kind: 'status', id: 'burn' }, () => {
        this.applyDamage(target, tick);
        if (target.hp <= 0) return;
        this.setStatuses(target, target.statuses.flatMap((s) => {
          if (s.kind !== 'burn') return [s];
          return rest > 0 ? [{ ...s, value: rest, duration: burnTicks(rest) }] : [];
        }), rest > 0 ? [] : ['burn']);
      });
      this.pushLog(`${this.label(target)} burn tick :: ${tick}.`);
    }
    const regen = target.statuses.find((s) => s.kind === 'regen');
    if (regen && target.hp > 0) {
      this.withActor(null, { kind: 'status', id: 'regen' }, () => {
        this.heal(target, regen.value);
        this.pushLog(`${this.label(target)} regen tick :: +${regen.value} HP.`);
        // Regen counts down with its own tick, so "3 turns" really heals three times.
        const over = regen.duration <= 1;
        const rest = target.statuses.flatMap((s) => {
          if (s.kind !== 'regen') return [s];
          return over ? [] : [{ ...s, duration: s.duration - 1 }];
        });
        this.setStatuses(target, rest, over ? ['regen'] : []);
      });
    }
  }

  /** Counts down what lasts a number of turns. Burn and regen run down with their own ticks. */
  private expireStatuses(target: FighterState): void {
    const ownTick = (s: StatusInstance) => s.kind === 'regen' || s.kind === 'burn';
    if (target.statuses.every(ownTick)) return;
    const counted = target.statuses.map((s) => (ownTick(s) ? s : { ...s, duration: s.duration - 1 }));
    const expired = counted.filter((s) => s.duration <= 0).map((s) => s.kind);
    this.setStatuses(target, counted.filter((s) => s.duration > 0), expired);
    if (expired.length > 0) this.pushLog(`${this.label(target)} status clear :: ${expired.map(formatStatusLabel).join(', ')}.`);
  }

  // ── Field effects ──────────────────────────────────────────────────────────

  private getFieldAddress(pos: HexPos): FieldAddress | null {
    return this.combat.zones.find((zone) => sameHex(zone.pos, pos))?.address ?? null;
  }

  private isPlayerOnField(address: FieldAddress): boolean {
    return this.getFieldAddress(this.player.position) === address;
  }

  /** Announces the special hex under `fighter` and lets it act. */
  private triggerField(fighter: FighterState, run: (address: FieldAddress) => void): void {
    const address = this.getFieldAddress(fighter.position);
    if (!address) return;
    this.withActor(null, { kind: 'field', id: address }, () => {
      this.emit({ type: 'field', target: fighter.uid, address });
      run(address);
    });
  }

  /** Is the player on `address`, and is this the first time it acts this round? Marks it as used. */
  private useField(address: FieldAddress): boolean {
    if (!this.isPlayerOnField(address) || this.combat.fieldsUsed.includes(address)) return false;
    this.combat.fieldsUsed.push(address);
    return true;
  }

  /** 0xFF hurts whoever leaves it or ends the turn there (the player at most once per round). */
  private leaveOverflow(fighter: FighterState, how: string): void {
    if (fighter.hp <= 0 || this.getFieldAddress(fighter.position) !== '0xFF') return;
    if (this.isPlayer(fighter) && !this.useField('0xFF')) return;
    this.withActor(null, { kind: 'field', id: '0xFF' }, () => {
      this.applyDamage(fighter, OVERFLOW_DAMAGE);
      this.pushLog(`Field 0xFF OVERFLOW :: ${OVERFLOW_DAMAGE} damage to ${this.label(fighter)}, ${how}.`);
    });
  }

  /** Runs a move; if it leaves 0xFF, that hurts. Returns whether the fighter moved and still lives. */
  private leaveOverflowIfMoved(fighter: FighterState, move: () => boolean): boolean {
    const overflow = this.getFieldAddress(fighter.position) === '0xFF' && (!this.isPlayer(fighter) || !this.combat.fieldsUsed.includes('0xFF'));
    if (!move()) return false;
    if (overflow && fighter.hp > 0) {
      if (this.isPlayer(fighter)) this.combat.fieldsUsed.push('0xFF');
      this.withActor(null, { kind: 'field', id: '0xFF' }, () => {
        this.applyDamage(fighter, OVERFLOW_DAMAGE);
        this.pushLog(`Field 0xFF OVERFLOW :: ${OVERFLOW_DAMAGE} damage to ${this.label(fighter)} on the way out.`);
      });
    }
    return fighter.hp > 0;
  }

  private applyPlayerFieldEntryEffects(): void {
    const here = this.getFieldAddress(this.player.position);
    if (here && this.combat.fieldsUsed.includes(here)) return;
    this.triggerField(this.player, (address) => {
      if (address === '0x0D') {
        this.combat.fieldsUsed.push(address);
        this.heal(this.player, 2);
        this.pushLog('Field 0x0D CR :: +2 HP on entry.');
        for (const e of this.enemies.filter((en) => en.hp > 0)) {
          this.leaveOverflowIfMoved(e, () => this.pushEnemy(e, 1));
          this.pushLog(`Field 0x0D CR :: ${e.name} pushed to ${this.formatPos(e.position)}.`);
        }
      }
      if (address === '0x0A') {
        this.combat.fieldsUsed.push(address);
        if (!this.hasStatus(this.player, 'root') && this.stepFighter(this.player, 'step', this.defaultFoe.position)) {
          this.pushLog(`Field 0x0A LF :: advanced to ${this.formatPos(this.player.position)}.`);
        }
        this.changeCpu(this.player, 1);
        this.pushLog('Field 0x0A LF :: +1 CPU on entry.');
      }
    });
  }

  /** `how` tells a walking enemy from one that a card moved: only a pushed one bounces off 0x0D. */
  private applyEnemyFieldEntryEffects(enemy: FighterState, how: MoveKind): void {
    this.triggerField(enemy, (address) => {
      switch (address) {
        case '0xFF':
          this.pushLog(`Field 0xFF OVERFLOW :: ${enemy.name} deals and takes 50% more damage here.`);
          break;
        case '0x0D':
          if (how === 'push' && !this.hasStatus(enemy, 'root')) {
            this.pushEnemy(enemy, 1);
            this.pushLog(`Field 0x0D CR :: ${enemy.name} bounced to ${this.formatPos(enemy.position)}.`);
          }
          break;
        case '0x0A':
          if (!this.hasStatus(enemy, 'root') && this.stepFighter(enemy, 'pull', this.player.position)) {
            this.pushLog(`Field 0x0A LF :: ${enemy.name} dragged to ${this.formatPos(enemy.position)}.`);
          }
          break;
        case '0x80':
          this.changeCpu(enemy, -2);
          this.pushLog(`Field 0x80 HIGH BIT :: ${enemy.name} CPU drained by 2.`);
          break;
        case '0x7F':
          if (enemy.armor > 0) {
            this.pushLog(`Field 0x7F DEL :: ${enemy.name} armor erased (${enemy.armor} → 0).`);
            this.setArmor(enemy, 0);
          }
          break;
        case '0x00':
          if (how === 'push' || how === 'pull') {
            this.changeCpu(enemy, -enemy.cpu);
            this.pushLog(`Field 0x00 NULL PTR :: ${enemy.name} loses all CPU.`);
          }
          break;
      }
    });
  }

  // ── Targeting helpers ──────────────────────────────────────────────────────

  /** The current fight without the cost of a full snapshot (bots). Do not change it. */
  peek(): Pick<CombatState, 'player' | 'enemies' | 'hand' | 'round'> & { outcome: CombatSnapshot['combatOutcome'] } {
    const { player, enemies, hand, round } = this.combat;
    return { player, enemies, hand, round, outcome: this.outcome };
  }

  canPlay(card: CardDefinition): boolean {
    return this.evaluateCardPlayability(card).canPlay;
  }

  /** Hexes a card can be aimed at right now. */
  targetsOf(card: CardDefinition): HexPos[] {
    return this.getValidTargets(card);
  }

  needsTarget(card: CardDefinition): boolean {
    return this.cardNeedsBoardTarget(card);
  }

  private getValidTargets(card: CardDefinition): HexPos[] {
    if (card.target === 'enemy') {
      const range = card.range ?? { min: 1, max: 1 };
      return this.enemies
        .filter((e) => e.hp > 0)
        .filter((e) => {
          const dist = this.grid.distance(this.player.position, e.position);
          return dist >= range.min && dist <= range.max;
        })
        .map((e) => ({ ...e.position }));
    }
    if (card.target === 'self') {
      const moveEffect = card.effects.find((e) => e.type === 'moveSelf');
      if (moveEffect && !this.hasStatus(this.player, 'root')) {
        return this.grid.reachable(this.player.position, moveEffect.value, this.livingEnemyHexes());
      }
    }
    if (card.target === 'aoe' || card.target === 'hex') {
      const range = card.range ?? { min: 0, max: 2 };
      const cells = card.target === 'aoe' ? this.grid.cells : this.changeableHexes(card);
      return cells.filter((cell) => {
        const dist = this.grid.distance(this.player.position, cell);
        return dist >= range.min && dist <= range.max;
      });
    }
    return [];
  }

  /** Hexes whose content a `hex` card can change. */
  private changeableHexes(card: CardDefinition): readonly HexPos[] {
    const { zones, walls, drops, falling } = this.combat;
    if (card.effects.some((e) => e.type === 'freeCell')) return [...zones.map((z) => z.pos), ...walls.filter((w) => !this.combat.holes.some((hole) => sameHex(hole, w)))];
    if (card.effects.some((e) => e.type === 'setDrop')) return this.freeForDrop();
    if (!card.effects.some((e) => e.type === 'writeWall')) return this.grid.cells;
    // A wall needs a free hex and must not cut the board in two, not even once the announced hex is gone.
    const taken = [this.player.position, ...this.livingEnemyHexes(), ...drops, ...(falling ? [falling] : [])];
    const gone = falling ? [...walls, falling] : walls;
    return this.grid.cells.filter((cell) => !taken.some((t) => sameHex(t, cell)) && new HexGrid(2, [...gone, cell]).connected);
  }

  private validateTargetSelection(card: CardDefinition, targetHex?: HexPos): string | null {
    if (!this.cardNeedsBoardTarget(card)) return null;
    if (!targetHex) return 'needs a board target';
    const validTargets = this.getValidTargets(card);
    if (!validTargets.some((h) => sameHex(h, targetHex))) return 'cannot target that hex';
    if (card.target === 'enemy' && !this.enemies.some((e) => e.hp > 0 && sameHex(targetHex, e.position))) {
      return 'needs a target entity on that hex';
    }
    return null;
  }

  private cardNeedsBoardTarget(card: CardDefinition): boolean {
    return card.target === 'enemy' || (card.target === 'aoe' && !aroundPlayer(card)) || card.target === 'hex' || card.effects.some((e) => e.type === 'moveSelf');
  }

  /** Hexes blocked for `mover` (player always, plus every other living enemy). */
  private occupiedHexes(mover: FighterState): HexPos[] {
    return [this.player.position, ...this.enemies.filter((e) => e !== mover && e.hp > 0).map((e) => e.position)];
  }

  private livingEnemyHexes(): HexPos[] {
    return this.enemies.filter((e) => e.hp > 0).map((e) => ({ ...e.position }));
  }

  /** Seeded integer in [0, maxExclusive) for UI-side random choices (events). */
  rollInt(maxExclusive: number): number {
    return this.rng.int(0, Math.max(0, maxExclusive - 1));
  }

  /** Enemy hit by effects without a chosen target: the first one still alive. */
  private get defaultFoe(): FighterState {
    return this.enemies.find((e) => e.hp > 0) ?? this.enemy;
  }

  private resolvePrimaryTarget(card: CardDefinition, targetHex?: HexPos): FighterState | undefined {
    if (card.target === 'enemy' && targetHex) {
      return this.enemies.find((e) => e.hp > 0 && sameHex(targetHex, e.position));
    }
    return undefined;
  }

  private movePlayerTo(path: HexPos[], how: MoveKind): void {
    if (!this.leaveOverflowIfMoved(this.player, () => this.moveFighter(this.player, how, path))) return;
    this.pushLog(`${how === 'step' ? 'Step' : 'Jump complete'} :: moved to ${this.formatPos(this.player.position)}.`);
    this.serve('swapd', (value) => this.applyArmor(this.player, value));
    this.applyPlayerFieldEntryEffects();
  }

  // ── Card playability ───────────────────────────────────────────────────────

  private evaluateCardPlayability(card: CardDefinition): CardPlayability {
    const cost = this.costOf(card);
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) {
      return { canPlay: false, reason: { code: 'over' }, cost };
    }

    if (cost > this.player.cpu) {
      return { canPlay: false, reason: { code: this.isPlayerOnField('0x80') ? 'cpuDoubled' : 'cpu', need: cost }, cost };
    }
    if (card.effects.some((e) => e.type === 'moveSelf' || e.type === 'swap') && this.hasStatus(this.player, 'root')) {
      return { canPlay: false, reason: { code: 'rooted' }, cost };
    }
    if (card.target === 'enemy') {
      const range = card.range ?? { min: 1, max: 1 };
      const anyInRange = this.enemies.some((e) => {
        if (e.hp <= 0) return false;
        const dist = this.grid.distance(this.player.position, e.position);
        return dist >= range.min && dist <= range.max;
      });
      if (!anyInRange) return { canPlay: false, reason: { code: 'range', min: range.min, max: range.max }, cost };
    }
    if (card.target === 'hex' && this.getValidTargets(card).length === 0) return { canPlay: false, reason: { code: 'noHex' }, cost };
    return { canPlay: true, reason: null, cost };
  }

  // ── Conditions ─────────────────────────────────────────────────────────────

  private evaluateCondition(cond: CardCondition, foe: FighterState, roll = 1): boolean {
    switch (cond.kind) {
      case 'enemyCpuZero':           return foe.cpu === 0;
      case 'enemyCpuAboveZero':      return foe.cpu > 0;
      case 'playerHpLessThanEnemy':  return this.player.hp < foe.hp;
      case 'playerHpMoreThanEnemy':  return this.player.hp > foe.hp;
      case 'playerHpBelow':          return this.player.hp < (cond.value ?? 10);
      case 'stackAtLeast':           return this.player.stackCount >= (cond.value ?? 4);
      case 'enemyHasStatus':         return foe.statuses.length > 0;
      case 'armorAtLeast':           return this.player.armor >= (cond.value ?? 1);
      case 'rollAtLeast':            return roll >= (cond.value ?? 1);
      default:                       return false;
    }
  }

  // ── Intent computation ─────────────────────────────────────────────────────

  private createPlayer(): FighterState {
    const mod = MODULES.find((m) => m.id === this.run.moduleId) ?? MODULES[0];
    const cpuBonus = (this.hasRelic('overclock_chip') ? 2 : 0) + (this.hasRelic('memory_leak') ? 1 : 0) + (this.hasRelic('root_shell') ? 2 : 0);
    const modHp = mod.hp + this.run.bonusMaxHp;
    const hp = this.run.carryOverHp !== null ? Math.min(this.run.carryOverHp, modHp) : modHp;
    this.run.carryOverHp = null;
    const cpu = mod.cpu + cpuBonus;
    return {
      uid: 'p',
      id: BASE_PLAYER.id,
      name: BASE_PLAYER.name,
      archetype: mod.archetype,
      hp,
      maxHp: modHp,
      armor: 0,
      // HUGE_PAGES takes a while to set up: the first round has less.
      cpu: cpu - (this.hasRelic('huge_pages') ? 1 : 0),
      cpuMax: cpu,
      position: { ...this.playerStart },
      statuses: [],
      stackCount: 0,
      power: 1,
      patternStep: 0,
      timer: null,
    };
  }

  // ── Relic helpers ──────────────────────────────────────────────────────────

  private hasRelic(id: RelicId): boolean {
    return this.run.relics.some((r) => r.id === id);
  }

  /** What the relics of the bosses change about the cards drawn each round. */
  private relicDraw(): number {
    return (this.hasRelic('overcommit') ? 2 : 0) - (this.hasRelic('preempt_rt') ? 1 : 0);
  }

  /** Armor that relics give at the start of every round, the first one included. */
  private roundArmor(): void {
    if (this.hasRelic('kernel_patch')) this.gainRelicArmor('kernel_patch', KERNEL_PATCH_ARMOR);
    if (this.hasRelic('bare_metal')) this.gainRelicArmor('bare_metal', BARE_METAL_ARMOR);
  }

  private gainRelicArmor(id: RelicId, amount: number): void {
    this.withActor(null, { kind: 'relic', id }, () => this.setArmor(this.player, this.player.armor + amount));
  }

  // ── Status helpers ─────────────────────────────────────────────────────────

  private hasStatus(target: FighterState, kind: StatusKind): boolean {
    return this.statusValue(target, kind) > 0;
  }

  private statusValue(target: FighterState, kind: StatusKind): number {
    return target.statuses.find((s) => s.kind === kind)?.value ?? 0;
  }

  // ── Utility ────────────────────────────────────────────────────────────────

  private pushLog(entry: string): void {
    this.combat.log.unshift(entry);
    if (this.combat.log.length > 14) this.combat.log.pop();
  }

  private formatPos(pos: HexPos): string {
    return `${pos.q},${pos.r}`;
  }
}

/** What playing a card would do right now (before enemy armor), for the card face preview. */
export interface CardPreview {
  damage: number;
  armor: number;
  heal: number;
  selfDamage: number;
  /** The card does nothing (field 0x00). */
  fizzles: boolean;
  /** Every enemy the card hits, collisions included. `net` is after armor. */
  hits: Array<{ uid: string; raw: number; net: number; kills: boolean }>;
  /** Where the first pushed enemy ends up. */
  push: { path: HexPos[]; blocked: boolean } | null;
}

/** The way of the first enemy that was shoved, and whether something stopped it. */
function pushOf(events: readonly GameEvent[]): CardPreview['push'] {
  const move = events.find((e) => e.type === 'move' && e.how === 'push');
  const crash = events.find((e) => e.type === 'hit' && e.cause.id === 'collision');
  const blocked = crash?.type === 'hit' && (!move || (move.type === 'move' && move.target === crash.target));
  if (move?.type === 'move') return { path: move.path, blocked };
  return crash?.type === 'hit' ? { path: [crash.at], blocked } : null;
}

/** What ending the turn right now would do to the player. */
export interface TurnForecast {
  /** HP lost, after armor. */
  damage: number;
  blocked: number;
  lethal: boolean;
}

/** Radius around the chosen hex that an area card hits. */
export function blastRadius(card: CardDefinition): number {
  return card.radius ?? card.range?.max ?? 2;
}

/** The registered main enemy, or the first one for unknown ids. */
function membersOf(id?: string): readonly Member[] {
  return findEncounter(id)?.members ?? [{ id: ENEMIES.find((e) => e.id === id)?.id ?? ENEMIES[0].id }, { id: MINIONS[0].id }];
}

const roleOf = (fighter: FighterState): EnemyRole | undefined => templateOf(fighter.id).role;

/** Whoever would start in a wall or on somebody else starts on the nearest free hex instead. */
function placeOnFreeHexes(player: FighterState, enemies: FighterState[], grid: HexGrid): void {
  const taken: HexPos[] = [];
  for (const fighter of [player, ...enemies]) {
    const at = fighter.position;
    const free = grid.cells.filter((cell) => !taken.some((t) => sameHex(t, cell)));
    fighter.position = { ...free.reduce((best, cell) => (grid.distance(cell, at) < grid.distance(best, at) ? cell : best)) };
    taken.push(fighter.position);
  }
}

function createEnemy(uid: string, member: Member, hpMul: number, start?: HexPos): FighterState {
  const template = templateOf(member.id);
  const hp = Math.round(template.hp * hpMul * (member.hp ?? 1));
  const position = start ?? (member.at ? { q: member.at[0], r: member.at[1] } : template.position);
  return {
    uid,
    id: template.id,
    name: template.name,
    archetype: template.archetype,
    hp,
    maxHp: hp,
    armor: 0,
    cpu: template.cpu,
    cpuMax: template.cpu,
    position: { ...position },
    statuses: [],
    stackCount: 0,
    power: member.dmg ?? 1,
    patternStep: 0,
    timer: template.role === 'fork' ? FORK_ROUNDS - 1 : null,
  };
}

function clampAscension(level: number): number {
  return Math.max(0, Math.min(MAX_ASCENSION, Math.floor(level)));
}

/** True for cards that use the damage multipliers. */
const DAMAGE_EFFECTS: ReadonlySet<CardEffectType> = new Set<CardEffectType>(['damage', 'stackPop', 'damagePerStack', 'damagePerArmor', 'fireDrops', 'burnNow']);

function dealsDamage(card: CardDefinition): boolean {
  return card.effects.some((e) => DAMAGE_EFFECTS.has(e.type));
}

function formatStatus(kind: StatusKind, value: number, duration: number): string {
  return `${formatStatusLabel(kind)} ×${value} for ${duration} turn${duration === 1 ? '' : 's'}`;
}

function formatStatusLabel(kind: StatusKind): string {
  const labels: Record<StatusKind, string> = { burn: 'burn', shieldBreak: 'shield break', root: 'root', vulnerable: 'vulnerable', regen: 'regen' };
  return labels[kind] ?? kind;
}

export { formatStatusLabel };
