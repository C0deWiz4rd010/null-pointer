import { RNG } from '../../core/RNG';
import { HexGrid, sameHex, type HexPos } from '../grid/HexGrid';
import { CARD_LIBRARY, startingDeck, startingDeckForModule } from '../cards/CardLibrary';
import type { CardDefinition, CardEffect, FieldAddress, StatusInstance, StatusKind } from '../cards/types';
import type { CardCondition } from '../cards/types';
import { canUpgrade, upgradeCard, UPGRADE_SUFFIX } from '../cards/upgrades';
import type { EventEffect } from '../data/events';
import { classifyIntent, type IntentKind } from './intents';
import { MINIONS, PATTERN_ENEMIES, findMinion, type EnemyAction, type EnemyTemplate, type EnemyTier } from './enemies';
import {
  ACT_SCALE,
  MAX_ASCENSION,
  TIER_SCALE,
  ascensionModifiers,
  cycleReward,
  generateRunPlan,
  type FloorPlan,
  type MapNode,
  type NodeType,
} from '../run/RunPlan';

// ── Module Definitions ────────────────────────────────────────────────────────

export interface ModuleDefinition {
  id: string;
  name: string;
  archetype: string;
  emoji: string;
  flavor: string;
  passive: string;
  hp: number;
  cpu: number;
  complexity: string;
  /** Bug Bounty price to unlock; undefined means available from the start. */
  unlockCost?: number;
}

export const MODULES: ModuleDefinition[] = [
  {
    id: 'netfilter',
    name: 'netfilter.ko',
    archetype: 'packet filter daemon',
    emoji: '🔥',
    flavor: '"DROP everything. ACCEPT nothing."',
    passive: 'All enemies take 6 damage at the start of each round.',
    hp: 90,
    cpu: 8,
    complexity: '★★☆☆☆',
  },
  {
    id: 'ext4',
    name: 'ext4.ko',
    archetype: 'journaling filesystem',
    emoji: '💾',
    flavor: '"Your data is safe. Probably."',
    passive: 'Start each combat with 4 armor.',
    hp: 120,
    cpu: 8,
    complexity: '★★★☆☆',
  },
  {
    id: 'nvidia',
    name: 'nvidia.ko',
    archetype: 'GPU compute daemon',
    emoji: '🎮',
    flavor: '"One core is never enough."',
    passive: 'Draw 1 extra card per round (hand size: 6).',
    hp: 70,
    cpu: 9,
    complexity: '★★★★☆',
  },
  {
    id: 'wireguard',
    name: 'wireguard.ko',
    archetype: 'encrypted tunnel',
    emoji: '🔐',
    flavor: '"Every packet is a handshake."',
    passive: 'Gain 1 armor each time you apply a status effect to an enemy.',
    hp: 85,
    cpu: 8,
    complexity: '★★★☆☆',
    unlockCost: 60,
  },
  {
    id: 'bpf',
    name: 'bpf.o',
    archetype: 'verifier-bypassing probe',
    emoji: '🧬',
    flavor: '"It passed the verifier. Mostly."',
    passive: 'The first damage card each round deals ×1.5 damage.',
    hp: 90,
    cpu: 10,
    complexity: '★★★★★',
    unlockCost: 100,
  },
];

// ── Relics ───────────────────────────────────────────────────────────────────

export type RelicId =
  | 'overclock_chip'
  | 'firewall'
  | 'cache_line'
  | 'watchdog_timer'
  | 'stack_frame'
  | 'interrupt_mask'
  | 'memory_leak'
  | 'branch_predictor'
  | 'null_dereference'
  | 'heat_sink'
  | 'data_miner'
  | 'redundant_array'
  | 'hot_swap'
  | 'jit_compiler'
  | 'core_dump'
  | 'swap_partition'
  | 'kernel_patch'
  | 'root_kit'
  | 'fuzzer';

export interface Relic {
  id: RelicId;
  name: string;
  ascii: string;
  description: string;
}

export const RELIC_LIBRARY: Relic[] = [
  {
    id: 'overclock_chip',
    name: 'OVERCLOCK_CHIP',
    ascii: 'CPU_MAX += 2',
    description: '+2 max CPU every combat.',
  },
  {
    id: 'firewall',
    name: 'FIREWALL',
    ascii: 'IPTABLES -A',
    description: 'Start each combat with 6 armor.',
  },
  {
    id: 'cache_line',
    name: 'CACHE_LINE',
    ascii: 'L1_PREFETCH',
    description: 'Draw 1 extra card at the start of each round.',
  },
  {
    id: 'watchdog_timer',
    name: 'WATCHDOG_TIMER',
    ascii: 'WDT_RESET',
    description: 'When HP drops below 25, auto-gain 8 armor (once per combat).',
  },
  {
    id: 'stack_frame',
    name: 'STACK_FRAME',
    ascii: 'PUSH×2',
    description: 'PUSH loads 2 stack entries instead of 1.',
  },
  {
    id: 'interrupt_mask',
    name: 'INTERRUPT_MASK',
    ascii: 'IRQ_MASK',
    description: 'Reduce all damage taken by 2.',
  },
  {
    id: 'memory_leak',
    name: 'MEMORY_LEAK',
    ascii: 'UNCLAIMED_HEAP',
    description: 'Gain 1 extra CPU at the start of each round.',
  },
  {
    id: 'branch_predictor',
    name: 'BRANCH_PREDICTOR',
    ascii: 'SPECULATIVE_EX',
    description: 'The first card played each round costs 1 less CPU.',
  },
  {
    id: 'null_dereference',
    name: 'NULL_DEREFERENCE',
    ascii: '*(0x00) → 1HP',
    description: 'Once per run: survive a lethal hit with exactly 1 HP.',
  },
  {
    id: 'heat_sink',
    name: 'HEAT_SINK',
    ascii: 'THERMAL_PAD',
    description: 'After each combat, repair 6 extra HP.',
  },
  {
    id: 'data_miner',
    name: 'DATA_MINER',
    ascii: 'HASH_RATE ×1.25',
    description: 'Gain 25% more cycles from combat rewards.',
  },
  {
    id: 'redundant_array',
    name: 'REDUNDANT_ARRAY',
    ascii: 'RAID_1',
    description: '+12 max HP for the rest of the run.',
  },
  {
    id: 'hot_swap',
    name: 'HOT_SWAP',
    ascii: 'PCIe_HOTPLUG',
    description: 'Draw 2 extra cards at the start of each combat.',
  },
  {
    id: 'jit_compiler',
    name: 'JIT_COMPILER',
    ascii: 'TRACE_COMPILE',
    description: 'Your first damage effect each combat deals +4 damage.',
  },
  {
    id: 'core_dump',
    name: 'CORE_DUMP',
    ascii: 'SALVAGE_PAGES',
    description: 'Gain 4 cycles for every enemy you defeat.',
  },
  {
    id: 'swap_partition',
    name: 'SWAP_PARTITION',
    ascii: 'PAGE_OUT',
    description: 'Once per combat, when HP falls below 30%, restore 15 HP.',
  },
  {
    id: 'kernel_patch',
    name: 'KERNEL_PATCH',
    ascii: 'LIVEPATCH',
    description: 'Gain 2 armor at the start of every round.',
  },
  {
    id: 'root_kit',
    name: 'ROOT_KIT',
    ascii: 'HOOK_SYSCALL',
    description: 'Enemies start each combat vulnerable for 2 rounds.',
  },
  {
    id: 'fuzzer',
    name: 'FUZZER',
    ascii: 'AFL++ --crash',
    description: 'Burn ticks on enemies deal +2 damage.',
  },
];

// ── Run Stats ────────────────────────────────────────────────────────────────

export interface RunStats {
  totalDamageDealt: number;
  totalDamageTaken: number;
  totalCardsPlayed: number;
  totalRoundsSurvived: number;
  enemiesDefeated: number;
  highestSingleHit: number;
}

// ── Damage Events (for floating numbers in renderer) ─────────────────────────

export interface DamageEvent {
  pos: HexPos;
  amount: number;
  kind: 'hit' | 'heal' | 'self';
}

// ── Field Cells ───────────────────────────────────────────────────────────────

export interface FieldCellDef {
  address: FieldAddress;
  pos: HexPos;
  description: string;
}

export const FIELD_CELLS: FieldCellDef[] = [
  { address: '0x0D', pos: { q: -1, r: 0 }, description: 'CR :: on entry push enemy 1 hex, restore 2 HP' },
  { address: '0x0A', pos: { q: 1, r: 0 }, description: 'LF :: on entry advance 1 extra step, gain 1 CPU' },
  { address: '0x80', pos: { q: 0, r: -1 }, description: 'HIGH BIT :: while occupied costs×2 and effects×2' },
  { address: '0x00', pos: { q: 0, r: 0 }, description: 'NULL PTR :: 25% chance cards fail silently' },
  { address: '0xFF', pos: { q: 1, r: -1 }, description: 'OVERFLOW :: +50% damage dealt, lose 10 HP/turn' },
  { address: '0x7F', pos: { q: -1, r: 1 }, description: 'DEL :: first card played here each combat is permanently deleted' },
];

// ── Fighter State ─────────────────────────────────────────────────────────────

export interface FighterState {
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

export interface CardPlayability {
  canPlay: boolean;
  reason: string | null;
}

// ── Draft Items ────────────────────────────────────────────────────────────────

export type DraftItem =
  | { kind: 'card'; card: CardDefinition }
  | { kind: 'relic'; relic: Relic };

// ── Combat Snapshot ───────────────────────────────────────────────────────────

export interface CombatSnapshot {
  round: number;
  player: FighterState;
  enemy: FighterState;
  enemies: FighterState[];
  hand: CardDefinition[];
  drawPileCount: number;
  discardPileCount: number;
  deckSize: number;
  log: string[];
  selectedCardId: string | null;
  enemyIntent: string;
  enemyIntents: string[];
  /** Category of each entry in `enemyIntents` (same order), for board telegraphs. */
  enemyIntentKinds: IntentKind[];
  grid: HexGrid;
  canEndTurn: boolean;
  playability: Record<string, CardPlayability>;
  validTargetHexes: HexPos[];
  fieldCells: FieldCellDef[];
  playerFieldAddress: FieldAddress | null;
  enemyFieldAddress: FieldAddress | null;
  combatOutcome: 'ongoing' | 'victory' | 'defeat';
  playerStackCount: number;
  relics: Relic[];
  encounterNumber: number;
  maxEncounters: number;
  runStats: RunStats;
  deckContents: CardDefinition[];
  enemyIntroText: string;
  cardsPlayedThisTurn: number;
  selectedModuleId: string;
  cycles: number;
  act: number;
  nodeType: NodeType;
  enemyTier: EnemyTier;
  nextChoices: MapNode[];
  shopStock: ShopItem[];
  ascension: number;
}

// ── Internal interfaces ────────────────────────────────────────────────────────

interface EffectContext {
  effectMul?: number;
  totalDmgMul?: number;
  targetHex?: HexPos;
  primaryTarget?: FighterState;
  aoeEnemies?: FighterState[];
}


interface CombatSystemOptions {
  ascension?: number;
  deck?: CardDefinition[];
  encounterId?: string;
  seed?: string;
  playerStart?: HexPos;
  enemyStart?: HexPos;
}

// ── Enemy Templates ───────────────────────────────────────────────────────────

const LEGACY_ENEMIES: EnemyTemplate[] = [
  {
    id: 'cron-d',
    name: 'cron.d',
    archetype: 'scheduler daemon',
    hp: 80,
    cpu: 6,
    position: { q: 0, r: -2 },
    behavior: 'scheduler',
    tier: 'normal',
    intro: 'cron.d detected :: schedules pain on a fixed interval.',
    phase2Intro: 'PHASE 2 :: cron.d accelerates — interval reduced to 3 rounds!',
  },
  {
    id: 'heap-warden',
    name: 'heap.warden',
    archetype: 'memory sentinel',
    hp: 78,
    cpu: 7,
    position: { q: 1, r: -2 },
    behavior: 'sentinel',
    tier: 'normal',
    intro: 'heap.warden engaged :: quarantines unstable pointers.',
    phase2Intro: 'PHASE 2 :: heap.warden hardens — fortress mode active!',
  },
  {
    id: 'gc-daemon',
    name: 'gc.daemon',
    archetype: 'garbage collector',
    hp: 100,
    cpu: 8,
    position: { q: 0, r: -2 },
    behavior: 'collector',
    tier: 'boss',
    act: 2,
    intro: 'gc.daemon online :: sweeping all allocated stack memory.',
    phase2Intro: 'PHASE 2 :: gc.daemon frenzied — corrupting your hand!',
  },
  {
    id: 'kernel-panic',
    name: 'kernel.panic',
    archetype: 'system fault daemon',
    hp: 120,
    cpu: 9,
    position: { q: 1, r: -2 },
    behavior: 'panicker',
    tier: 'boss',
    act: 2,
    intro: 'kernel.panic triggered :: BSOD sequence initiated. FINAL BOSS.',
    phase2Intro: 'PHASE 2 :: kernel.panic BERSERK — damage escalation doubled!',
  },
];

const ENEMIES: EnemyTemplate[] = [...LEGACY_ENEMIES, ...PATTERN_ENEMIES];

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

const NETFILTER_DROP_DAMAGE = 6;
const MAX_VULNERABLE_STACKS = 2;
const DRAFT_RARITY_WEIGHT: Record<'common' | 'uncommon' | 'rare', number> = { common: 60, uncommon: 30, rare: 10 };
const DRAFT_RARE_MIN_ENCOUNTER = 2;
const DRAFT_EXHAUST_MIN_ENCOUNTER = 3;
const DRAFT_REROLL_BASE = 25;
const DRAFT_REROLL_STEP = 15;
/** CPU a boss must spend for its signature attack; drained bosses fall back to a weaker action. */
const COLLECTOR_SWEEP_CPU = 5;
const PANICKER_ATTACK_CPU = 6;
const DEFAULT_SEED = 'NULL_POINTER_VERTICAL_SLICE';
/** Global enemy damage tuning (all enemies, before act/tier scaling). */
const ENEMY_DAMAGE_BASE = 0.7;
const POST_COMBAT_REPAIR = 0.1;
const MIN_DECK_SIZE = 6;
const KERNEL_PATCH_ARMOR = 2;
const ACT_TRANSITION_HEAL = 0.3;
const REST_HEAL_FRACTION = 0.3;
const SHOP_PRICE = { common: 35, uncommon: 60, rare: 100, relic: 140, removeBase: 50, removeStep: 25, healAmount: 25, healPrice: 30 };

export type ShopItem =
  | { kind: 'card'; card: CardDefinition; price: number }
  | { kind: 'relic'; relic: Relic; price: number }
  | { kind: 'remove'; price: number }
  | { kind: 'heal'; amount: number; price: number };

// ── Combat System ─────────────────────────────────────────────────────────────

export class CombatSystem {
  private rng: RNG;

  readonly grid = new HexGrid(2);

  private baseDeck: CardDefinition[];

  private readonly playerStart: HexPos;

  private readonly enemyStartOverride?: HexPos;

  private enemyIndex = 0;
  private currentMinion: EnemyTemplate = MINIONS[0];

  // Run structure
  private seed: string;
  private metaRng: RNG;
  /** Increments on every save/restore so a resumed run draws a fresh, deterministic RNG stream. */
  private resumeCount = 0;
  private plan: FloorPlan[] = [];
  private floorIndex = 0;
  private currentNode: MapNode = { type: 'fight' };
  private cycles = 0;
  private draftRerolls = 0;
  private removalsThisRun = 0;
  private bonusMaxHp = 0;
  private ascension = 0;
  private shopStock: ShopItem[] = [];
  private victoryClaimed = false;
  private enemyHpMul = 1;
  private minionHpMul = 1;
  private enemyDmgMul = 1;
  private patternStep = 0;

  // Run-level state — must be declared before player so hasRelic() works during field init
  private relics: Relic[] = [];

  private player: FighterState = this.createPlayer();

  private enemies: FighterState[] = [];

  private get enemy(): FighterState { return this.enemies[0]; }

  private round = 1;

  private drawPile: CardDefinition[] = [];

  private discardPile: CardDefinition[] = [];

  private hand: CardDefinition[] = [];

  private selectedCardId: string | null = null;

  private enemySkipTurns = 0;
  /** True right after a skipped enemy turn: the next skip attempt fizzles (no permanent lock-out). */
  private enemySkipCooldown = false;

  private pendingTriggers: Array<{ kind: 'damageMultiplier'; value: number }> = [];

  private readonly log: string[] = [];

  private get runEncounterNumber(): number { return this.floorIndex + 1; }

  private runStats: RunStats = this.createBlankStats();

  // Module selection (persists across encounters, reset on fullReset)
  private selectedModuleId = 'netfilter';

  // Per-combat state
  private phase2Triggered = new Set<string>();

  private watchdogArmed = true;

  private swapArmed = true;

  private jitArmed = true;

  /** 0x7F deletes at most one card per combat. */
  private delFieldArmed = true;

  private firstCardThisRound = true;

  private cardsPlayedThisTurn = 0;

  // Per-run state
  private nullDerefArmed = true;

  /** HP to carry into the next combat (set by inter-combat events / rest nodes). */
  private carryOverHp: number | null = null;

  // Damage events for floating numbers
  private pendingDamageEvents: DamageEvent[] = [];

  constructor(options: CombatSystemOptions = {}) {
    this.seed = options.seed ?? DEFAULT_SEED;
    this.ascension = Math.max(0, Math.min(MAX_ASCENSION, options.ascension ?? 0));
    this.rng = new RNG(this.seed);
    this.metaRng = new RNG(`${this.seed}:meta`);
    this.plan = this.buildPlan();
    this.baseDeck = options.deck ?? startingDeck();
    this.playerStart = options.playerStart ?? { q: 0, r: 2 };
    this.enemyStartOverride = options.enemyStart;
    this.enemyIndex = this.findEnemyIndex(options.encounterId);
    this.reset(this.currentEnemyTemplate.id);
  }

  get currentEnemyTemplate(): EnemyTemplate {
    return ENEMIES[this.enemyIndex];
  }

  snapshot(): CombatSnapshot {
    const selectedCard = this.selectedCardId
      ? this.hand.find((c) => c.id === this.selectedCardId) ?? null
      : null;

    const intents = this.computeEnemyIntents();
    const combatOver = this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0);

    return {
      round: this.round,
      player: this.cloneFighter(this.player),
      enemy: this.cloneFighter(this.enemy),
      enemies: this.enemies.map((e) => this.cloneFighter(e)),
      hand: [...this.hand],
      drawPileCount: this.drawPile.length,
      discardPileCount: this.discardPile.length,
      deckSize: this.baseDeck.length,
      log: [...this.log],
      selectedCardId: this.selectedCardId,
      enemyIntent: intents[0] ?? 'IDLE',
      enemyIntents: intents,
      enemyIntentKinds: intents.map(classifyIntent),
      grid: this.grid,
      canEndTurn: !combatOver,
      playability: Object.fromEntries(this.hand.map((card) => [card.id, this.evaluateCardPlayability(card)])),
      validTargetHexes: selectedCard ? this.getValidTargets(selectedCard) : [],
      fieldCells: FIELD_CELLS,
      playerFieldAddress: this.getFieldAddress(this.player.position),
      enemyFieldAddress: this.getFieldAddress(this.enemy.position),
      combatOutcome: this.player.hp <= 0 ? 'defeat' : this.enemies.every((e) => e.hp <= 0) ? 'victory' : 'ongoing',
      playerStackCount: this.player.stackCount,
      relics: [...this.relics],
      encounterNumber: this.runEncounterNumber,
      maxEncounters: this.plan.length,
      runStats: { ...this.runStats },
      deckContents: [...this.baseDeck],
      enemyIntroText: this.currentEnemyTemplate.intro,
      cardsPlayedThisTurn: this.cardsPlayedThisTurn,
      selectedModuleId: this.selectedModuleId,
      cycles: this.cycles,
      act: this.plan[Math.min(this.floorIndex, this.plan.length - 1)]?.act ?? 0,
      nodeType: this.currentNode.type,
      enemyTier: this.currentEnemyTemplate.tier,
      nextChoices: [...(this.plan[this.floorIndex + 1]?.nodes ?? [])],
      shopStock: [...this.shopStock],
      ascension: this.ascension,
    };
  }

  /** Drain and return all pending damage/heal events since the last call. */
  takeDamageEvents(): DamageEvent[] {
    const events = [...this.pendingDamageEvents];
    this.pendingDamageEvents = [];
    return events;
  }

  /**
   * Estimated outcome of playing `cardId` against `targetHex` (or the nearest valid enemy):
   * includes field multipliers, pending triggers, conditions and the target's Vulnerable.
   * Enemy armor is not subtracted, so the number is "gross damage".
   */
  previewCard(cardId: string, targetHex?: HexPos): CardPreview | null {
    const card = this.hand.find((c) => c.id === cardId);
    if (!card) return null;

    const effectMul = this.isPlayerOnField('0x80') ? 2 : 1;
    const trigger = this.pendingTriggers.find((tr) => tr.kind === 'damageMultiplier')?.value ?? 1;
    const dmgMul = effectMul * trigger * (this.isPlayerOnField('0xFF') ? 1.5 : 1);

    const living = this.enemies.filter((e) => e.hp > 0);
    const foe = (targetHex ? living.find((e) => sameHex(e.position, targetHex)) : undefined)
      ?? living.find((e) => {
        const range = card.range ?? { min: 1, max: 1 };
        const dist = this.grid.distance(this.player.position, e.position);
        return dist >= range.min && dist <= range.max;
      })
      ?? this.enemy;

    const vulnerable = this.statusValue(foe, 'vulnerable');
    const withVulnerable = (raw: number) => raw + (vulnerable > 0 ? Math.ceil(raw * 0.5 * vulnerable) : 0);
    let jit = this.jitArmed && this.hasRelic('jit_compiler') ? 4 : 0;

    const out: CardPreview = { damage: 0, armor: 0, heal: 0, selfDamage: 0 };
    for (const effect of card.effects) {
      if (effect.condition && !this.evaluateCondition(effect.condition, foe)) continue;
      switch (effect.type) {
        case 'damage':
          out.damage += withVulnerable(Math.round(effect.value * dmgMul) + jit);
          jit = 0;
          break;
        case 'stackPop':
          out.damage += withVulnerable(Math.round(Math.min(this.player.stackCount, effect.value) * 4 * dmgMul));
          break;
        case 'damagePerStack':
          out.damage += withVulnerable(Math.round(Math.max(1, this.player.stackCount) * effect.value * dmgMul));
          break;
        case 'armor': out.armor += Math.round(effect.value * effectMul); break;
        case 'heal': out.heal += Math.round(effect.value * effectMul); break;
        case 'selfDamage': out.selfDamage += effect.value; break;
        default: break;
      }
    }
    return out;
  }

  selectCard(cardId: string): void {
    this.selectedCardId = this.selectedCardId === cardId ? null : cardId;
  }

  addCardToDeck(card: CardDefinition): void {
    this.baseDeck = [...this.baseDeck, card];
    this.drawPile.push(card);
    this.pushLog(`ACQUIRED :: ${card.name} installed into memory.`);
  }

  addRelic(relic: Relic): void {
    if (this.relics.some((r) => r.id === relic.id)) return;
    this.relics.push(relic);
    if (relic.id === 'redundant_array') {
      this.bonusMaxHp += 12;
      this.player.maxHp += 12;
      this.player.hp += 12;
      this.carryOverHp = this.player.hp;
    }
    this.pushLog(`RELIC EQUIPPED :: ${relic.name} — ${relic.description}`);
  }

  /** Returns draft items for the post-encounter reward screen.
   *  Encounter 2 includes one relic option alongside cards. */
  /** Cycles a reroll of the current draft costs (rises with every reroll, resets with each new draft). */
  draftRerollCost(): number {
    return DRAFT_REROLL_BASE + DRAFT_REROLL_STEP * this.draftRerolls;
  }

  /** Pay for and draw a fresh set of draft items; null when the player cannot afford it. */
  rerollDraft(): DraftItem[] | null {
    const cost = this.draftRerollCost();
    if (this.cycles < cost) return null;
    this.cycles -= cost;
    this.draftRerolls += 1;
    this.pushLog(`REROLL :: -${cost} cycles.`);
    return this.rollDraftItems();
  }

  getDraftItems(): DraftItem[] {
    this.draftRerolls = 0;
    return this.rollDraftItems();
  }

  private rollDraftItems(): DraftItem[] {
    const deckCounts = this.baseDeck.reduce<Record<string, number>>((acc, c) => {
      acc[c.id] = (acc[c.id] ?? 0) + 1;
      return acc;
    }, {});
    const encounter = this.runEncounterNumber;
    const cardPool = CARD_LIBRARY.filter((c) => (deckCounts[c.id] ?? 0) < 2)
      .filter((c) => !c.exhaust || encounter >= DRAFT_EXHAUST_MIN_ENCOUNTER)
      .filter((c) => c.rarity !== 'rare' || encounter >= DRAFT_RARE_MIN_ENCOUNTER);
    const shuffled = this.pickWeightedCards(cardPool, 3);

    const includeRelic = this.currentEnemyTemplate.tier !== 'normal';
    const cardCount = includeRelic ? 2 : 3;
    const cards: DraftItem[] = shuffled.slice(0, cardCount).map((card) => ({ kind: 'card', card }));

    if (includeRelic) {
      const ownedIds = new Set(this.relics.map((r) => r.id));
      const relicPool = RELIC_LIBRARY.filter((r) => !ownedIds.has(r.id));
      if (relicPool.length > 0) {
        const relic = this.rng.shuffle([...relicPool])[0];
        cards.push({ kind: 'relic', relic });
      } else {
        // All relics owned – add a third card instead
        if (shuffled[2]) cards.push({ kind: 'card', card: shuffled[2] });
      }
    }

    return cards;
  }

  private armBpfTrigger(): void {
    if (this.selectedModuleId !== 'bpf') return;
    if (this.pendingTriggers.some((t) => t.kind === 'damageMultiplier')) return;
    this.pendingTriggers.push({ kind: 'damageMultiplier', value: 1.5 });
  }

  /** Snapshot of the run for autosave. Only valid between combats (map, rest, shop, event screens). */
  serializeRun(): RunSave {
    return {
      v: 1,
      seed: this.seed,
      resumeCount: this.resumeCount,
      moduleId: this.selectedModuleId,
      ascension: this.ascension,
      floorIndex: this.floorIndex,
      currentNode: { ...this.currentNode },
      deck: this.baseDeck.map((c) => c.id),
      relics: this.relics.map((r) => r.id),
      cycles: this.cycles,
      hp: this.player.hp,
      bonusMaxHp: this.bonusMaxHp,
      removalsThisRun: this.removalsThisRun,
      nullDerefArmed: this.nullDerefArmed,
      runStats: { ...this.runStats },
      savedAt: Date.now(),
    };
  }

  /**
   * Restores a saved run in the "just cleared this floor" state, ready to show the route map.
   * Returns false (leaving the current state untouched) if the save is invalid.
   */
  restoreRun(save: RunSave): boolean {
    if (save.v !== 1) return false;
    const mod = MODULES.find((m) => m.id === save.moduleId);
    if (!mod) return false;
    let deck: CardDefinition[];
    try {
      deck = save.deck.map((id) => cardById(id));
    } catch {
      return false;
    }
    if (deck.length === 0) return false;
    const relics: Relic[] = [];
    for (const id of save.relics) {
      const relic = RELIC_LIBRARY.find((r) => r.id === id);
      if (!relic) return false;
      relics.push(relic);
    }

    const previousSeed = this.seed;
    this.setSeed(save.seed);
    const plan = this.buildPlan();
    if (!Number.isInteger(save.floorIndex) || save.floorIndex < 0 || save.floorIndex >= plan.length) {
      this.setSeed(previousSeed);
      return false;
    }

    this.ascension = Math.max(0, Math.min(MAX_ASCENSION, Math.floor(save.ascension)));
    this.selectedModuleId = mod.id;
    this.plan = plan;
    this.baseDeck = deck;
    this.relics = relics;
    this.floorIndex = save.floorIndex;
    this.currentNode = save.currentNode;
    this.cycles = Math.max(0, save.cycles);
    this.bonusMaxHp = save.bonusMaxHp;
    this.removalsThisRun = save.removalsThisRun;
    this.nullDerefArmed = save.nullDerefArmed;
    this.runStats = { ...save.runStats };
    this.shopStock = [];
    this.carryOverHp = Math.max(1, Math.min(save.hp, mod.hp + save.bonusMaxHp));

    // Rebuild the floor's combat, then mark it as already won so the snapshot is coherent.
    const act = plan[save.floorIndex].act;
    this.startCombatNode({ type: 'fight', enemyId: save.currentNode.enemyId ?? ENEMIES[0].id, minionId: save.currentNode.minionId }, act);
    for (const e of this.enemies) e.hp = 0;
    this.victoryClaimed = true;
    this.resumeCount = save.resumeCount + 1;
    this.rng = new RNG(`${save.seed}:resume${this.resumeCount}`);
    this.metaRng = new RNG(`${save.seed}:meta:resume${this.resumeCount}`);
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
    const next = this.plan[this.floorIndex + 1];
    if (!next) {
      this.floorIndex += 1;
      return;
    }
    const idx = next.nodes.findIndex((n) => n.enemyId !== undefined);
    this.enterNode(idx >= 0 ? idx : 0);
  }

  /** Enter option `index` of the next floor. Combat nodes start a fight; others only advance the floor. */
  enterNode(index: number): MapNode | null {
    const nextFloor = this.floorIndex + 1;
    const floor = this.plan[nextFloor];
    const node = floor?.nodes[index];
    if (!floor || !node) return null;

    // HP persists between nodes unless an event/rest already set a carry-over value.
    if (this.carryOverHp === null) this.carryOverHp = this.player.hp;
    this.floorIndex = nextFloor;
    this.currentNode = node;
    this.shopStock = [];
    if (floor.actFloor === 0 && floor.act > 0) {
      this.healPlayer(Math.round(this.player.maxHp * ACT_TRANSITION_HEAL));
    }
    if (node.enemyId) this.startCombatNode(node, floor.act);
    return node;
  }

  private startCombatNode(node: MapNode, act: number): void {
    const template = ENEMIES.find((e) => e.id === node.enemyId) ?? ENEMIES[0];
    const actScale = ACT_SCALE[Math.min(act, ACT_SCALE.length - 1)];
    const tierScale = TIER_SCALE[template.tier];
    const asc = ascensionModifiers(this.ascension);
    this.enemyHpMul = actScale.hp * tierScale.hp * asc.enemyHpMul * (template.tier === 'normal' ? 1 : asc.eliteHpMul);
    this.enemyDmgMul = actScale.dmg * tierScale.dmg * asc.enemyDmgMul;
    this.minionHpMul = actScale.hp * asc.enemyHpMul;
    this.currentMinion = findMinion(node.minionId);
    this.reset(template.id);
  }

  private buildPlan(): FloorPlan[] {
    return generateRunPlan(
      new RNG(`${this.seed}:plan`),
      ENEMIES.filter((e) => e.behavior !== 'minion').map((e) => ({ id: e.id, tier: e.tier })),
    );
  }

  /** Begin a fresh run structure (floor 0 fight) for the currently selected module. */
  private startRun(): void {
    this.plan = this.buildPlan();
    this.floorIndex = 0;
    this.cycles = 0;
    this.removalsThisRun = 0;
    const mod = MODULES.find((m) => m.id === this.selectedModuleId) ?? MODULES[0];
    this.bonusMaxHp = Math.round(mod.hp * ascensionModifiers(this.ascension).maxHpMul) - mod.hp;
    this.shopStock = [];
    this.nullDerefArmed = true;
    this.carryOverHp = null;
    this.enemyIndex = 0;
    const first = this.plan[0].nodes[0];
    this.currentNode = first;
    this.startCombatNode(first, 0);
  }

  // ── Rest, rewards and shop ─────────────────────────────────────────────────

  restHealAmount(): number {
    return Math.round(this.player.maxHp * REST_HEAL_FRACTION);
  }

  /** Awards cycles once per combat when the last enemy dies. */
  private claimVictory(): void {
    if (this.victoryClaimed || this.player.hp <= 0 || !this.enemies.every((e) => e.hp <= 0)) return;
    this.victoryClaimed = true;
    const base = cycleReward(this.currentEnemyTemplate.tier, this.metaRng, ascensionModifiers(this.ascension).cycleMul);
    const gain = this.hasRelic('data_miner') ? Math.round(base * 1.25) : base;
    this.cycles += gain;
    this.pushLog(`REWARD :: +${gain} cycles (${this.cycles} total).`);
    const repairBase = Math.round(this.player.maxHp * POST_COMBAT_REPAIR * ascensionModifiers(this.ascension).repairMul) + (this.hasRelic('heat_sink') ? 6 : 0);
    const repair = Math.min(this.player.maxHp - this.player.hp, repairBase);
    if (repair > 0) {
      this.player.hp += repair;
      this.pushLog(`REPAIR :: +${repair} HP restored by kernel housekeeping.`);
    }
  }

  /** Generates the stock for the current shop visit. */
  openShop(): ShopItem[] {
    if (this.shopStock.length > 0) return [...this.shopStock];
    const owned = this.baseDeck.reduce<Record<string, number>>((acc, c) => {
      acc[c.id] = (acc[c.id] ?? 0) + 1;
      return acc;
    }, {});
    const pool = CARD_LIBRARY.filter((c) => !c.exhaust && (owned[c.id] ?? 0) < 2);
    const stock: ShopItem[] = this.pickWeightedCards(pool, 3, this.metaRng).map((card) => ({
      kind: 'card',
      card,
      price: SHOP_PRICE[card.rarity ?? 'common'],
    }));
    const ownedRelics = new Set(this.relics.map((r) => r.id));
    const relicPool = RELIC_LIBRARY.filter((r) => !ownedRelics.has(r.id));
    if (relicPool.length > 0) {
      stock.push({ kind: 'relic', relic: this.metaRng.pick(relicPool), price: SHOP_PRICE.relic });
    }
    if (this.baseDeck.length > MIN_DECK_SIZE) stock.push({ kind: 'remove', price: SHOP_PRICE.removeBase + SHOP_PRICE.removeStep * this.removalsThisRun });
    stock.push({ kind: 'heal', amount: SHOP_PRICE.healAmount, price: SHOP_PRICE.healPrice });
    this.shopStock = stock;
    return [...stock];
  }

  /** Buys stock item `index`. `cardId` is required for the card-removal service. */
  buyShopItem(index: number, cardId?: string): { ok: boolean; reason?: string } {
    const item = this.shopStock[index];
    if (!item) return { ok: false, reason: 'unknown item' };
    if (this.cycles < item.price) return { ok: false, reason: 'not enough cycles' };

    switch (item.kind) {
      case 'card':
        this.addCardToDeck(item.card);
        break;
      case 'relic':
        this.addRelic(item.relic);
        break;
      case 'remove': {
        const at = cardId ? this.baseDeck.findIndex((c) => c.id === cardId) : -1;
        if (at === -1) return { ok: false, reason: 'pick a card from your deck' };
        if (this.baseDeck.length <= MIN_DECK_SIZE) return { ok: false, reason: 'deck is at its minimum size' };
        this.baseDeck.splice(at, 1);
        this.removalsThisRun += 1;
        this.pushLog(`SHOP :: ${cardId} permanently purged from the deck.`);
        break;
      }
      case 'heal':
        this.healPlayer(item.amount);
        break;
    }
    this.cycles -= item.price;
    this.shopStock.splice(index, 1);
    return { ok: true };
  }

  /** Card ids in the deck that can still be upgraded (unique, in deck order). */
  upgradeableCards(): CardDefinition[] {
    const seen = new Set<string>();
    return this.baseDeck.filter((c) => canUpgrade(c) && !seen.has(c.id) && seen.add(c.id));
  }

  /** Replaces one copy of `cardId` in the deck with its upgraded version. */
  upgradeCardInDeck(cardId: string): CardDefinition | null {
    const at = this.baseDeck.findIndex((c) => c.id === cardId);
    if (at === -1 || !canUpgrade(this.baseDeck[at])) return null;
    const upgraded = upgradeCard(this.baseDeck[at]);
    this.baseDeck[at] = upgraded;
    this.pushLog(`UPGRADED :: ${upgraded.name} compiled with -O3.`);
    return upgraded;
  }

  /** Applies the effects of a chosen event option (rules live here, the UI only lists them). */
  applyEventEffects(effects: EventEffect[]): void {
    for (const effect of effects) this.applyEventEffect(effect);
  }

  private applyEventEffect(effect: EventEffect): void {
    switch (effect.type) {
      case 'heal':
        this.healPlayer(effect.value);
        break;
      case 'damage':
        this.applyEventDamage(effect.value);
        break;
      case 'cycles':
        this.addCycles(effect.value);
        this.pushLog(`Event :: ${effect.value >= 0 ? '+' : ''}${effect.value} cycles.`);
        break;
      case 'maxHp':
        this.bonusMaxHp += effect.value;
        this.player.maxHp += effect.value;
        this.player.hp += effect.value;
        this.carryOverHp = this.player.hp;
        this.pushLog(`Event :: max HP +${effect.value}.`);
        break;
      case 'addCard': {
        const card = effect.rarity === 'exhaust' ? this.getRandomExhaustCard() : this.getRandomCardByRarity(effect.rarity);
        if (card) this.addCardToDeck(card);
        break;
      }
      case 'addRelic': {
        const relic = this.getRandomAvailableRelic();
        if (relic) this.addRelic(relic);
        else this.healPlayer(15);
        break;
      }
      case 'removeRandomCard': {
        if (this.baseDeck.length <= MIN_DECK_SIZE) break;
        const at = this.metaRng.int(0, this.baseDeck.length - 1);
        const [removed] = this.baseDeck.splice(at, 1);
        this.pushLog(`Event :: ${removed.name} purged from the deck.`);
        break;
      }
      case 'upgradeRandomCard': {
        const options = this.upgradeableCards();
        if (options.length > 0) this.upgradeCardInDeck(this.metaRng.pick(options).id);
        break;
      }
    }
  }

  addCycles(amount: number): void {
    this.cycles = Math.max(0, this.cycles + amount);
  }

  playCard(cardId: string, targetHex?: HexPos): void {
    this.playCardInner(cardId, targetHex);
    this.claimVictory();
  }

  private playCardInner(cardId: string, targetHex?: HexPos): void {
    const handIndex = this.hand.findIndex((card) => card.id === cardId);
    if (handIndex === -1 || this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) return;

    const card = this.hand[handIndex];
    const playability = this.evaluateCardPlayability(card);
    if (!playability.canPlay) {
      this.pushLog(`Rule fault :: ${card.name} ${playability.reason?.toLowerCase() ?? 'unavailable'}.`);
      return;
    }

    const targetFault = this.validateTargetSelection(card, targetHex);
    if (targetFault) {
      this.pushLog(`Target fault :: ${card.name} ${targetFault}.`);
      return;
    }

    // HIGH BIT field doubles cost/effects
    const highBit = this.isPlayerOnField('0x80');
    let cpuCost = highBit ? card.cost * 2 : card.cost;
    const effectMul = highBit ? 2 : 1;
    if (highBit) this.pushLog(`HIGH BIT field :: costs doubled to ${cpuCost} CPU.`);

    // Branch predictor relic: first card each round costs 1 less
    if (this.firstCardThisRound && this.hasRelic('branch_predictor')) {
      cpuCost = Math.max(0, cpuCost - 1);
      this.pushLog('BRANCH_PREDICTOR :: first card costs -1 CPU.');
    }
    this.firstCardThisRound = false;

    // Consume pending damage-multiplier trigger (utility cards leave it armed)
    let damageTriggerMul = 1;
    const triggerIdx = dealsDamage(card) ? this.pendingTriggers.findIndex((t) => t.kind === 'damageMultiplier') : -1;
    if (triggerIdx >= 0) {
      damageTriggerMul = this.pendingTriggers[triggerIdx].value;
      this.pendingTriggers.splice(triggerIdx, 1);
      this.pushLog(`Trigger consumed :: damage ×${damageTriggerMul}.`);
    }

    const totalDmgMul = effectMul * damageTriggerMul;
    const playedOnDel = this.isPlayerOnField('0x7F');

    this.player.cpu -= cpuCost;
    this.hand.splice(handIndex, 1);

    // Exhaust: remove from baseDeck instead of discarding
    if (card.exhaust) {
      const idx = this.baseDeck.findIndex((c) => c.id === card.id);
      if (idx !== -1) this.baseDeck.splice(idx, 1);
    } else {
      this.discardPile.push(card);
    }

    this.selectedCardId = null;
    this.runStats.totalCardsPlayed += 1;
    this.cardsPlayedThisTurn += 1;
    this.pushLog(`PLAY ${card.name} :: ${card.ascii}`);

    // NULL PTR field: 25% card fail chance
    if (this.isPlayerOnField('0x00') && this.rng.float() < 0.25) {
      this.pushLog(`NULL PTR fault :: ${card.name} dereferenced to void.`);
      return;
    }

    // OVERFLOW field: +50% damage multiplier
    const overflowBoost = this.isPlayerOnField('0xFF') ? 1.5 : 1;
    const finalDmgMul = totalDmgMul * overflowBoost;
    const primaryTarget = this.resolvePrimaryTarget(card, targetHex);

    const aoeEnemies =
      card.target === 'aoe'
        ? this.enemies.filter((e) => e.hp > 0).filter((e) => {
            const range = card.range ?? { min: 0, max: 2 };
            const anchor = targetHex ?? this.player.position;
            return this.grid.distance(anchor, e.position) >= range.min
              && this.grid.distance(anchor, e.position) <= range.max;
          })
        : undefined;

    for (const effect of card.effects) {
      this.resolveEffect(effect, { effectMul, totalDmgMul: finalDmgMul, targetHex, primaryTarget, aoeEnemies });
      if (this.enemies.every((e) => e.hp <= 0) || this.player.hp <= 0) break;
    }

    // Exhaust announcement (after effects so log order reads naturally)
    if (card.exhaust) {
      this.pushLog(`EXHAUSTED :: ${card.name} permanently purged from kernel memory.`);
    }

    // DEL field: permanently delete the played card, once per combat (skip if already exhausted)
    if (playedOnDel && this.delFieldArmed && !card.exhaust && this.baseDeck.length > MIN_DECK_SIZE) {
      this.delFieldArmed = false;
      this.baseDeck.splice(this.baseDeck.findIndex((c) => c.id === card.id), 1);
      const inDiscard = this.discardPile.lastIndexOf(card);
      if (inDiscard !== -1) this.discardPile.splice(inDiscard, 1);
      this.pushLog(`Field 0x7F DEL :: ${card.name} permanently erased.`);
    }
  }

  endTurn(): void {
    this.endTurnInner();
    this.claimVictory();
  }

  private endTurnInner(): void {
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) return;

    this.expireStatuses(this.player, 'player');
    this.pushLog(`ROUND ${this.round} -> enemy phase`);

    // Enemy armor lasts through the player's turn and drops when the enemy acts again (or is halted).
    for (const e of this.enemies.filter((en) => en.hp > 0)) {
      e.armor = 0;
      this.applyStartOfTurnStatuses(e, 'enemy');
    }
    if (this.enemies.every((e) => e.hp <= 0)) return;

    if (this.enemySkipTurns > 0) {
      this.enemySkipTurns = 0;
      this.enemySkipCooldown = true;
      this.pushLog('All enemies halted :: skip this cycle.');
    } else {
      this.enemySkipCooldown = false;
      this.runEnemyTurn();
    }

    for (const e of this.enemies) this.expireStatuses(e, 'enemy');

    if (this.enemies.some((e) => e.hp > 0)) {
      this.round += 1;
      this.runStats.totalRoundsSurvived += 1;
      this.player.armor = 0;
      this.player.cpu = this.player.cpuMax;
      for (const e of this.enemies) e.cpu = e.cpuMax;

      // netfilter passive: dropped packets damage every enemy at the start of each round
      if (this.selectedModuleId === 'netfilter') {
        this.pushLog('netfilter.ko :: DROP_TABLE — dropped packets hit all enemies.');
        for (const e of this.enemies.filter((en) => en.hp > 0)) {
          this.applyDamage(e, NETFILTER_DROP_DAMAGE, 'enemy');
        }
        if (this.enemies.every((e) => e.hp <= 0)) return;
      }

      if (this.hasRelic('kernel_patch')) this.player.armor += KERNEL_PATCH_ARMOR;
      this.armBpfTrigger();

      this.firstCardThisRound = true;
      this.cardsPlayedThisTurn = 0;
      this.pushLog(`ROUND ${this.round} :: CPU restored, armor purged.`);
      this.applyStartOfTurnStatuses(this.player, 'player');
      if (this.player.hp > 0) {
        this.applyFieldEffectsForPlayer();
        const extraRelic = this.hasRelic('cache_line') ? 1 : 0;
        const extraNvidia = this.selectedModuleId === 'nvidia' ? 1 : 0;
        const handSize = 5 + extraRelic + extraNvidia;
        this.drawCards(Math.max(0, handSize - this.hand.length));
      }
    }
  }

  reset(encounterId = this.currentEnemyTemplate.id): void {
    this.enemyIndex = this.findEnemyIndex(encounterId);
    this.player = this.createPlayer();
    this.enemies = [
      this.createEnemy(this.currentEnemyTemplate),
      this.createEnemyFixed(this.currentMinion),
    ];
    this.round = 1;
    this.drawPile = this.rng.shuffle([...this.baseDeck]);
    this.discardPile = [];
    this.hand = [];
    this.selectedCardId = null;
    this.enemySkipTurns = 0;
    this.enemySkipCooldown = false;
    this.patternStep = 0;
    this.victoryClaimed = false;
    this.pendingTriggers = [];
    this.phase2Triggered.clear();
    this.watchdogArmed = true;
    this.swapArmed = true;
    this.jitArmed = true;
    this.delFieldArmed = true;
    this.firstCardThisRound = true;
    this.log.length = 0;
    this.pendingDamageEvents = [];
    this.cardsPlayedThisTurn = 0;

    // ext4 passive: start each combat with 4 armor
    if (this.selectedModuleId === 'ext4') {
      this.player.armor = 4;
    }

    // bpf.o passive: the first card each round hits harder
    this.armBpfTrigger();

    // FIREWALL relic: start each combat with 6 armor
    if (this.hasRelic('firewall')) {
      this.player.armor += 6;
    }
    // KERNEL_PATCH relic: armor also applies in round one
    if (this.hasRelic('kernel_patch')) {
      this.player.armor += KERNEL_PATCH_ARMOR;
    }
    // ROOT_KIT relic: enemies start vulnerable
    if (this.hasRelic('root_kit')) {
      for (const e of this.enemies) this.applyStatus(e, 'vulnerable', 1, 2, 'enemy');
    }

    // nvidia: draw 6 cards (one extra); HOT_SWAP adds two more
    const startHandSize = (this.selectedModuleId === 'nvidia' ? 6 : 5) + (this.hasRelic('hot_swap') ? 2 : 0);
    this.drawCards(startHandSize);
    this.pushLog('BOOT OK :: Combat initialized.');
    this.pushLog(this.currentEnemyTemplate.intro);
  }

  getSeed(): string {
    return this.seed;
  }

  /** Re-seeds all RNG streams. Call before `selectModule` to start a run from a chosen seed. */
  setSeed(seed: string): void {
    this.seed = seed;
    this.rng = new RNG(seed);
    this.metaRng = new RNG(`${seed}:meta`);
    this.resumeCount = 0;
  }

  /** Sets the difficulty for the next run (takes effect on `selectModule` / `fullReset`). */
  setAscension(level: number): void {
    this.ascension = Math.max(0, Math.min(MAX_ASCENSION, Math.floor(level)));
  }

  /** Select a kernel module and perform a full run reset with that module's deck/stats. */
  selectModule(id: string): void {
    const mod = MODULES.find((m) => m.id === id);
    if (!mod) return;
    this.selectedModuleId = id;
    this.relics = [];
    this.runStats = this.createBlankStats();
    this.baseDeck = startingDeckForModule(id);
    this.startRun();
    this.pushLog(`MODULE LOADED :: ${mod.name} — ${mod.passive}`);
  }

  /** Full run reset (new game) keeping the current module. */
  fullReset(): void {
    this.relics = [];
    this.runStats = this.createBlankStats();
    this.baseDeck = startingDeckForModule(this.selectedModuleId);
    this.startRun();
  }

  // ── Inter-combat event helpers ─────────────────────────────────────────────

  /** Heal the player between combats (carries over into next combat's starting HP). */
  healPlayer(amount: number): void {
    const modHp = this.player.maxHp;
    this.player.hp = Math.min(modHp, this.player.hp + amount);
    this.carryOverHp = this.player.hp;
    this.pushLog(`Event :: +${amount} HP recovered (${this.player.hp}/${modHp}).`);
  }

  /** Deal event damage between combats (carries over, never kills). */
  applyEventDamage(amount: number): void {
    this.player.hp = Math.max(1, this.player.hp - amount);
    this.carryOverHp = this.player.hp;
    this.runStats.totalDamageTaken += amount;
    this.pushLog(`Event hazard :: −${amount} HP (now ${this.player.hp}).`);
  }

  /** Return a random card of the given rarity (non-exhaust) using the seeded RNG. */
  getRandomCardByRarity(rarity: string): CardDefinition | null {
    const pool = CARD_LIBRARY.filter((c) => c.rarity === rarity && !c.exhaust);
    if (pool.length === 0) return null;
    return this.rng.shuffle([...pool])[0] ?? null;
  }

  /** Return a random relic the player does not yet own. */
  getRandomAvailableRelic(): Relic | null {
    const owned = new Set(this.relics.map((r) => r.id));
    const pool = RELIC_LIBRARY.filter((r) => !owned.has(r.id));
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

    if (effect.condition && !this.evaluateCondition(effect.condition, context.primaryTarget ?? this.defaultFoe)) {
      this.pushLog(`Condition [${effect.condition.kind}] :: not met, effect skipped.`);
      return;
    }

    switch (effect.type) {
      case 'damage': {
        let jitBonus = 0;
        if (this.jitArmed && this.hasRelic('jit_compiler')) {
          this.jitArmed = false;
          jitBonus = 4;
          this.pushLog('JIT_COMPILER :: hot path compiled — +4 damage.');
        }
        if (context.aoeEnemies) {
          for (const t of context.aoeEnemies) this.applyDamage(t, Math.round(effect.value * dmgMul) + jitBonus, 'enemy');
          if (context.aoeEnemies.length === 0) this.pushLog('AoE :: no targets in range.');
        } else {
          this.applyDamage(context.primaryTarget ?? this.defaultFoe, Math.round(effect.value * dmgMul) + jitBonus, 'enemy');
        }
        break;
      }
      case 'heal': {
        const amount = Math.round(effect.value * mul);
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
        this.pendingDamageEvents.push({ pos: { ...this.player.position }, amount, kind: 'heal' });
        this.pushLog(`Patch applied :: +${amount} integrity.`);
        break;
      }
      case 'selfDamage': {
        const amount = effect.value;
        this.player.hp = Math.max(0, this.player.hp - amount);
        this.runStats.totalDamageTaken += amount;
        this.pendingDamageEvents.push({ pos: { ...this.player.position }, amount, kind: 'self' });
        this.pushLog(`Self-inflicted :: -${amount} HP (dangerous operation).`);
        this.runPlayerDamageGuards(this.player);
        if (this.player.hp === 0) this.pushLog('KERNEL PANIC :: Segment_0x00 terminated.');
        break;
      }
      case 'gainCpu':
        this.player.cpu = Math.min(this.player.cpuMax, this.player.cpu + Math.round(effect.value * mul));
        this.pushLog(`CPU reclaimed :: +${Math.round(effect.value * mul)} cycles.`);
        break;
      case 'moveSelf':
        if (this.hasStatus(this.player, 'root')) {
          this.pushLog('Movement denied :: root lock blocks movement.');
          break;
        }
        if (context.targetHex) {
          this.movePlayerTo(context.targetHex, 'Jump complete');
        } else {
          let dest = { ...this.player.position };
          for (let i = 0; i < effect.value; i += 1) {
            dest = this.grid.stepToward(dest, this.defaultFoe.position, this.livingEnemyHexes());
          }
          this.movePlayerTo(dest, 'Jump complete');
        }
        break;
      case 'draw':
        this.drawCards(effect.value);
        this.pushLog(`Stack warmed :: drew ${effect.value} card${effect.value === 1 ? '' : 's'}.`);
        break;
      case 'armor':
        this.applyArmor(this.player, Math.round(effect.value * mul), 'player');
        break;
      case 'enemyCpuLoss': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        const drain = Math.round(effect.value * mul);
        tgt.cpu = Math.max(0, tgt.cpu - drain);
        this.pushLog(`${tgt.name} throttled :: -${drain} CPU.`);
        break;
      }
      case 'enemyArmorBreak': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        tgt.armor = Math.max(0, tgt.armor - effect.value);
        this.pushLog(`Armor stripped :: ${tgt.name} loses ${effect.value} armor.`);
        break;
      }
      case 'skipEnemyTurn':
        this.queueEnemySkip();
        break;
      case 'applyStatus':
        if (context.aoeEnemies && effect.target !== 'self') {
          for (const t of context.aoeEnemies) {
            this.applyStatus(t, effect.status ?? 'burn', Math.round(effect.value * mul), effect.duration ?? 1, 'enemy');
          }
        } else {
          const tgt = effect.target === 'self' ? this.player : (context.primaryTarget ?? this.defaultFoe);
          const owner = effect.target === 'self' ? 'player' : 'enemy';
          this.applyStatus(tgt, effect.status ?? 'burn', Math.round(effect.value * mul), effect.duration ?? 1, owner);
        }
        break;
      case 'push': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        if (tgt.hp <= 0) break;
        const pushed = this.grid.pushFrom(this.player.position, tgt.position, effect.value, this.occupiedHexes(tgt));
        tgt.position = pushed;
        this.pushLog(`Push :: ${tgt.name} displaced to ${this.formatPos(tgt.position)}.`);
        this.applyEnemyFieldEntryEffects(tgt, 'push');
        break;
      }
      case 'pull': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        if (tgt.hp <= 0) break;
        let pullPos = { ...tgt.position };
        for (let i = 0; i < effect.value; i += 1) {
          const next = this.grid.stepToward(pullPos, this.player.position, this.occupiedHexes(tgt));
          if (sameHex(next, pullPos)) break;
          pullPos = next;
        }
        tgt.position = pullPos;
        this.pushLog(`Pull :: ${tgt.name} reeled to ${this.formatPos(tgt.position)}.`);
        this.applyEnemyFieldEntryEffects(tgt, 'pull');
        break;
      }
      case 'cleanse': {
        const NEG: StatusKind[] = ['burn', 'shieldBreak', 'root', 'vulnerable'];
        const removed = this.player.statuses.filter((s) => NEG.includes(s.kind)).map((s) => s.kind);
        this.player.statuses = this.player.statuses.filter((s) => !NEG.includes(s.kind));
        this.pushLog(removed.length > 0
          ? `Cleanse :: removed ${removed.map(formatStatusLabel).join(', ')}.`
          : 'Cleanse :: no debuffs to remove.');
        break;
      }
      case 'regen':
        this.applyStatus(this.player, 'regen', Math.round(effect.value * mul), effect.duration ?? 3, 'player');
        break;
      case 'onNextPlayDamage':
        this.pendingTriggers.push({ kind: 'damageMultiplier', value: effect.value });
        this.pushLog(`Trigger armed :: next damage card deals ×${effect.value} damage.`);
        break;
      case 'stackPush': {
        const pushAmount = this.hasRelic('stack_frame') ? effect.value * 2 : effect.value;
        this.player.stackCount += pushAmount;
        this.pushLog(`Stack loaded :: ${this.player.stackCount} entr${this.player.stackCount === 1 ? 'y' : 'ies'} on stack.`);
        if (this.player.stackCount > 8) {
          this.applyDamage(this.player, 20, 'player');
          this.player.stackCount = 0;
          this.pushLog('STACK OVERFLOW :: −20 HP, stack flushed.');
        }
        break;
      }
      case 'stackPop': {
        const avail = this.player.stackCount;
        if (avail > 0) {
          const popped = Math.min(avail, effect.value);
          this.player.stackCount -= popped;
          const burst = Math.round(popped * 4 * dmgMul);
          this.applyDamage(context.primaryTarget ?? this.defaultFoe, burst, 'enemy');
          this.pushLog(`Stack pop :: ${popped} entries freed → ${burst} burst damage.`);
        } else {
          this.pushLog('Stack empty :: POP yields nothing.');
        }
        break;
      }
      case 'damagePerStack': {
        const entries = Math.max(1, this.player.stackCount);
        const total = Math.round(entries * effect.value * dmgMul);
        this.applyDamage(context.primaryTarget ?? this.defaultFoe, total, 'enemy');
        this.pushLog(`LOOP :: ${entries} iter${entries === 1 ? '' : 's'} → ${total} damage (stack intact).`);
        break;
      }
      default:
        throw new Error(`Unsupported effect: ${(effect as CardEffect).type}`);
    }
  }

  // ── Enemy AI ───────────────────────────────────────────────────────────────

  private runEnemyTurn(): void {
    if (this.enemy.hp > 0) {
      switch (this.currentEnemyTemplate.behavior) {
        case 'scheduler': this.runSchedulerTurn(); break;
        case 'sentinel':  this.runSentinelTurn();  break;
        case 'collector': this.runCollectorTurn(); break;
        case 'pattern':   this.runPatternTurn();   break;
        default:          this.runPanickerTurn();  break;
      }
    }
    for (const minion of this.enemies.slice(1).filter((e) => e.hp > 0)) {
      this.runMinionTurn(minion);
    }
  }

  private isPhaseTwo(enemy: FighterState): boolean {
    return enemy.hp <= enemy.maxHp * 0.5;
  }

  /** Phase the enemy will be in when it acts: burn ticks first, and its armor is gone by then. */
  private willBePhaseTwo(enemy: FighterState): boolean {
    const burn = this.statusValue(enemy, 'burn');
    if (burn <= 0) return this.isPhaseTwo(enemy);
    const tick = burn + (this.hasRelic('fuzzer') ? 2 : 0);
    const vulnerable = this.statusValue(enemy, 'vulnerable');
    return enemy.hp - tick - Math.ceil(tick * 0.5 * vulnerable) <= enemy.maxHp * 0.5;
  }

  private templateFor(enemy: FighterState): EnemyTemplate {
    return enemy === this.enemies[0] ? this.currentEnemyTemplate : this.currentMinion;
  }

  private checkPhase2Transition(enemy: FighterState, template: EnemyTemplate): void {
    if (this.isPhaseTwo(enemy) && !this.phase2Triggered.has(enemy.id)) {
      this.phase2Triggered.add(enemy.id);
      this.pushLog(template.phase2Intro);
      enemy.phaseTwo = true;
    }
  }

  private runMinionTurn(minion: FighterState): void {
    const distance = this.grid.distance(minion.position, this.player.position);
    const p2 = this.isPhaseTwo(minion);

    if (distance > 1) {
      if (this.hasStatus(minion, 'root')) {
        this.pushLog(`${minion.name} is rooted :: advance blocked.`);
        return;
      }
      minion.position = this.grid.stepToward(minion.position, this.player.position, this.occupiedHexes(minion));
      this.applyEnemyFieldEntryEffects(minion, 'step');
      this.pushLog(`${minion.name} spreads :: advancing to ${this.formatPos(minion.position)}.`);
      return;
    }
    const spec = this.currentMinion.minion ?? MINIONS[0].minion!;
    const dmg = this.dm(p2 ? spec.dmgP2 : spec.dmg);
    if (minion.cpu >= spec.cpu) {
      minion.cpu -= spec.cpu;
      this.applyDamage(this.player, dmg, 'player');
      if (spec.status) this.applyStatus(this.player, spec.status.kind, spec.status.value, spec.status.duration, 'player');
      this.pushLog(`${minion.name} ${spec.verb}s :: ${dmg} damage.`);
      return;
    }
    this.pushLog(`${minion.name} stalls :: insufficient CPU.`);
  }

  /** Scales raw enemy damage by the global tuning factor and act/tier multipliers. */
  private dm(base: number): number {
    return Math.max(1, Math.round(base * ENEMY_DAMAGE_BASE * this.enemyDmgMul));
  }

  // ── Pattern enemies ────────────────────────────────────────────────────────

  private currentPatternAction(p2 = this.isPhaseTwo(this.enemy)): EnemyAction | null {
    const template = this.currentEnemyTemplate;
    const actions = p2 && template.pattern2 ? template.pattern2 : template.pattern ?? [];
    return actions.length > 0 ? actions[this.patternStep % actions.length] : null;
  }

  private actionOutOfRange(action: EnemyAction): boolean {
    if (action.kind !== 'attack' && action.kind !== 'status') return false;
    const reach = action.range ?? this.currentEnemyTemplate.range ?? 1;
    return this.grid.distance(this.enemy.position, this.player.position) > reach;
  }

  private actionStarved(action: EnemyAction): boolean {
    return action.cpu !== undefined && this.enemy.cpu < action.cpu;
  }

  private actionHitDamage(action: EnemyAction, starved: boolean): number {
    let dmg = this.dm(action.dmg ?? 0);
    if (action.executeBelow !== undefined && this.player.hp < this.player.maxHp * action.executeBelow) dmg *= 2;
    return starved ? Math.ceil(dmg / 2) : dmg;
  }

  private runPatternTurn(): void {
    const template = this.currentEnemyTemplate;
    this.checkPhase2Transition(this.enemy, template);
    const action = this.currentPatternAction();
    if (!action) return;

    if (this.actionOutOfRange(action)) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`${template.name} advances :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }

    this.patternStep += 1;
    const starved = this.actionStarved(action);
    if (action.cpu !== undefined && !starved) this.enemy.cpu -= action.cpu;
    const tag = starved ? ' [STARVED]' : '';

    switch (action.kind) {
      case 'armor':
        this.applyArmor(this.enemy, action.armor ?? 0, 'enemy');
        this.pushLog(`${template.name} ${action.label} :: +${action.armor ?? 0} armor.`);
        break;
      case 'heal': {
        const amount = Math.min(action.heal ?? 0, this.enemy.maxHp - this.enemy.hp);
        this.enemy.hp += amount;
        if (amount > 0) this.pendingDamageEvents.push({ pos: { ...this.enemy.position }, amount, kind: 'heal' });
        this.pushLog(`${template.name} ${action.label} :: restores ${amount} HP.`);
        break;
      }
      case 'attack': {
        const hits = action.hits ?? 1;
        const perHit = this.actionHitDamage(action, starved);
        for (let i = 0; i < hits && this.player.hp > 0; i += 1) this.applyDamage(this.player, perHit, 'player');
        if (action.status && !starved) this.applyStatus(this.player, action.status.kind, action.status.value, action.status.duration, 'player');
        this.pushLog(`${template.name} ${action.label} :: ${hits > 1 ? `${hits}x ` : ''}${perHit} damage${tag}.`);
        break;
      }
      case 'status':
        if (action.status && !starved) this.applyStatus(this.player, action.status.kind, action.status.value, action.status.duration, 'player');
        this.pushLog(`${template.name} ${action.label} :: ${starved ? 'fizzles (drained)' : 'applied'}${tag}.`);
        break;
    }
  }

  private computePatternIntent(): string {
    const p2 = this.willBePhaseTwo(this.enemy);
    const action = this.currentPatternAction(p2);
    if (!action) return 'IDLE';
    const p2tag = p2 ? ' [PHASE 2]' : '';
    if (this.actionOutOfRange(action)) return this.walkIntent(p2);
    const starved = this.actionStarved(action);
    const tag = `${starved ? ' [STARVED]' : ''}${p2tag}`;
    const statusText = action.status && !starved ? ` + ${action.status.kind} ${action.status.value}` : '';
    switch (action.kind) {
      case 'armor': return `${action.label} :: gain ${action.armor ?? 0} armor${tag}`;
      case 'heal':  return `${action.label} :: restore ${action.heal ?? 0} HP${tag}`;
      case 'status': return `${action.label} :: ${action.status?.kind ?? 'curse'} ${action.status?.value ?? 0}${starved ? ' (drained)' : ''}${p2tag}`;
      default: {
        const hits = action.hits ?? 1;
        const perHit = this.actionHitDamage(action, starved);
        return `${action.label} :: ${hits > 1 ? `${hits}x` : ''}${perHit} damage${statusText}${tag}`;
      }
    }
  }

  private runSchedulerTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    const interval = p2 ? 3 : 5;
    const scheduledDmg = this.dm(p2 ? 14 : 9);
    const meleeDmg = this.dm(p2 ? 9 : 6);

    if (this.round % interval === 0 && this.enemy.cpu >= 3) {
      this.enemy.cpu -= 3;
      this.applyDamage(this.player, scheduledDmg, 'player');
      this.pushLog(`cron tick :: scheduled task fires for ${scheduledDmg} damage.`);
      if (p2) this.applyArmor(this.enemy, 1, 'enemy');
      return;
    }
    if (distance > 1) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`cron.d repositions :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    if (this.enemy.cpu >= 2) {
      this.enemy.cpu -= 2;
      this.applyDamage(this.player, meleeDmg, 'player');
      this.pushLog(`cron.d executes :: ${meleeDmg} melee damage.`);
      return;
    }
    this.applyArmor(this.enemy, p2 ? 3 : 2, 'enemy');
  }

  private runSentinelTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    if (!this.hasStatus(this.player, 'vulnerable') && distance <= 3 && this.enemy.cpu >= 2) {
      this.enemy.cpu -= 2;
      this.applyStatus(this.player, 'vulnerable', 1, 2, 'player');
      this.pushLog('heap.warden scans :: player marked vulnerable.');
      return;
    }
    if (distance <= 2 && this.enemy.cpu >= 3) {
      this.enemy.cpu -= 3;
      const meleeDmg = this.dm(p2 ? 7 : 4);
      this.applyDamage(this.player, meleeDmg, 'player');
      this.applyStatus(this.player, 'root', 1, 1, 'player');
      if (p2) this.applyStatus(this.player, 'shieldBreak', 1, 2, 'player');
      this.pushLog(`heap.warden quarantines :: ${meleeDmg} dmg + root${p2 ? ' + shieldBreak' : ''}.`);
      return;
    }
    if (distance > 2) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`heap.warden advances :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    this.applyArmor(this.enemy, p2 ? 5 : 3, 'enemy');
    this.pushLog(`heap.warden hardens :: +${p2 ? 5 : 3} armor.`);
  }

  private runCollectorTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    if (this.player.stackCount > 0 && distance <= 2 && this.enemy.cpu >= COLLECTOR_SWEEP_CPU) {
      this.enemy.cpu -= COLLECTOR_SWEEP_CPU;
      const swept = this.player.stackCount;
      const dmg = this.dm(5 + swept);
      this.player.stackCount = 0;
      this.applyDamage(this.player, dmg, 'player');
      if (p2 && this.hand.length > 0) {
        const idx = Math.floor(this.rng.float() * this.hand.length);
        const discarded = this.hand.splice(idx, 1)[0];
        this.discardPile.push(discarded);
        this.pushLog(`gc.daemon frenzied :: discards ${discarded.name} from your hand!`);
      }
      this.pushLog(`gc.daemon sweeps :: ${swept} stack entries + ${dmg} damage.`);
      return;
    }
    if (distance > 2) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`gc.daemon scans :: advancing ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    const burnVal = p2 ? 3 : 2;
    this.applyStatus(this.player, 'burn', burnVal, 2, 'player');
    this.pushLog(`gc.daemon corrupts :: burn ${burnVal} applied.`);
  }

  private runPanickerTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    if (distance > 1) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`kernel.panic cascades :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    const starved = this.enemy.cpu < PANICKER_ATTACK_CPU;
    const dmg = this.panickerDamage(p2, starved);
    if (!starved) this.enemy.cpu -= PANICKER_ATTACK_CPU;
    this.applyDamage(this.player, dmg, 'player');
    if (p2 && !starved) this.applyStatus(this.player, 'burn', 2, 2, 'player');
    this.pushLog(`kernel.panic executes :: ${dmg} damage (round ${this.round}${p2 ? ', BERSERK' : ''}${starved ? ', STARVED' : ''}).`);
  }

  // ── Draw / Damage helpers ──────────────────────────────────────────────────

  private drawCards(count: number): void {
    for (let i = 0; i < count; i += 1) {
      if (this.drawPile.length === 0) {
        if (this.discardPile.length === 0) return;
        this.drawPile = this.rng.shuffle(this.discardPile);
        this.discardPile = [];
      }
      const next = this.drawPile.shift();
      if (!next) return;
      this.hand.push(next);
    }
  }

  private applyDamage(target: FighterState, amount: number, kind: 'player' | 'enemy'): void {
    if (target.hp <= 0) return;
    let modifiedAmount = amount;

    // Vulnerable multiplier
    const vuln = this.statusValue(target, 'vulnerable');
    if (vuln > 0) modifiedAmount += Math.ceil(amount * 0.5 * vuln);

    // INTERRUPT_MASK relic: reduce player damage by 2
    if (kind === 'player' && this.hasRelic('interrupt_mask')) {
      modifiedAmount = Math.max(0, modifiedAmount - 2);
    }

    const absorbed = Math.min(target.armor, modifiedAmount);
    target.armor -= absorbed;
    const net = Math.max(0, modifiedAmount - absorbed);
    target.hp = Math.max(0, target.hp - net);

    if (net > 0) {
      this.pendingDamageEvents.push({ pos: { ...target.position }, amount: net, kind: 'hit' });
    }

    if (kind === 'player') {
      this.runStats.totalDamageTaken += net;
      this.runPlayerDamageGuards(target);
    } else {
      if (net > this.runStats.highestSingleHit) this.runStats.highestSingleHit = net;
      this.runStats.totalDamageDealt += net;
    }

    const tag = kind === 'player' ? 'Player' : target.name;
    this.pushLog(`${tag} takes ${net} (${absorbed} blocked).`);

    if (target.hp === 0) {
      if (kind === 'player') {
        this.pushLog('KERNEL PANIC :: Segment_0x00 terminated.');
      } else {
        this.pushLog(`PROCESS KILLED :: ${target.name} removed.`);
        this.runStats.enemiesDefeated += 1;
        if (this.hasRelic('core_dump')) {
          this.cycles += 4;
          this.pushLog('CORE_DUMP :: +4 cycles salvaged.');
        }
      }
    } else if (kind === 'enemy') {
      this.checkPhase2Transition(target, this.templateFor(target));
    }
  }

  /** Relic hooks that fire whenever the player's HP drops (enemy hits and self damage alike). */
  private runPlayerDamageGuards(target: FighterState): void {
    // NULL_DEREFERENCE relic: survive first lethal hit with 1 HP
    if (this.nullDerefArmed && this.hasRelic('null_dereference') && target.hp === 0) {
      this.nullDerefArmed = false;
      target.hp = 1;
      this.pushLog('NULL_DEREFERENCE :: segfault intercepted — segment lives at 0x01!');
    }
    // SWAP_PARTITION relic
    if (this.swapArmed && this.hasRelic('swap_partition') && target.hp > 0 && target.hp < target.maxHp * 0.3) {
      this.swapArmed = false;
      target.hp = Math.min(target.maxHp, target.hp + 15);
      this.pushLog('SWAP_PARTITION :: pages restored — +15 HP!');
    }
    // WATCHDOG_TIMER relic
    if (this.watchdogArmed && this.hasRelic('watchdog_timer') && target.hp < 25 && target.hp > 0) {
      this.watchdogArmed = false;
      target.armor += 8;
      this.pushLog('WATCHDOG_TIMER :: hardware interrupt — auto-gained 8 armor!');
    }
  }

  private applyArmor(target: FighterState, amount: number, kind: 'player' | 'enemy'): void {
    if (this.hasStatus(target, 'shieldBreak')) {
      this.pushLog(`${kind === 'player' ? 'Player' : target.name} armor denied :: shield break active.`);
      return;
    }
    target.armor += amount;
    this.pushLog(`${kind === 'player' ? 'Player' : target.name} hardens :: +${amount} armor.`);
  }

  /** Skips the next enemy phase. Capped at one pending skip, and the turn after a skip is immune. */
  private queueEnemySkip(): void {
    if (this.enemySkipTurns > 0) {
      this.pushLog('Interrupt redundant :: enemy turn already queued to skip.');
    } else if (this.enemySkipCooldown) {
      this.pushLog('Interrupt resisted :: enemies just recovered from a halt.');
    } else {
      this.enemySkipTurns = 1;
      this.pushLog('Interrupt registered :: enemy turn queued to skip.');
    }
  }

  private applyStatus(target: FighterState, kind: StatusKind, value: number, duration: number, owner: 'player' | 'enemy'): void {
    if (target.hp <= 0) return;
    const current = target.statuses.find((s) => s.kind === kind);
    const cap = kind === 'vulnerable' ? MAX_VULNERABLE_STACKS : Infinity;
    if (current) {
      current.value = Math.min(cap, current.value + value);
      current.duration = Math.max(current.duration, duration);
    } else {
      target.statuses.push({ kind, value: Math.min(cap, value), duration });
    }
    if (kind === 'shieldBreak') target.armor = 0;
    if (owner === 'enemy' && this.selectedModuleId === 'wireguard') this.player.armor += 1;
    const label = owner === 'player' ? 'Player' : target.name;
    this.pushLog(`${label} :: ${formatStatus(kind, value, duration)}.`);
  }

  private applyStartOfTurnStatuses(target: FighterState, owner: 'player' | 'enemy'): void {
    const burn = target.statuses.find((s) => s.kind === 'burn');
    if (burn && burn.duration > 0 && burn.value > 0) {
      const tick = burn.value + (owner === 'enemy' && this.hasRelic('fuzzer') ? 2 : 0);
      this.applyDamage(target, tick, owner);
      this.pushLog(`${owner === 'player' ? 'Player' : target.name} burn tick :: ${tick}.`);
    }
    const regen = target.statuses.find((s) => s.kind === 'regen');
    if (regen && regen.duration > 0 && regen.value > 0 && target.hp > 0) {
      target.hp = Math.min(target.maxHp, target.hp + regen.value);
      this.pushLog(`${owner === 'player' ? 'Player' : target.name} regen tick :: +${regen.value} HP.`);
      // Regen counts down with its own tick, so "3 turns" really heals three times.
      regen.duration -= 1;
      if (regen.duration <= 0) target.statuses = target.statuses.filter((s) => s !== regen);
    }
  }

  private expireStatuses(target: FighterState, owner: 'player' | 'enemy'): void {
    const expired: StatusKind[] = [];
    target.statuses = target.statuses
      .map((s) => (s.kind === 'regen' ? s : { ...s, duration: s.duration - 1 }))
      .filter((s) => {
        if (s.duration <= 0) { expired.push(s.kind); return false; }
        return true;
      });
    if (expired.length > 0) {
      const label = owner === 'player' ? 'Player' : target.name;
      this.pushLog(`${label} status clear :: ${expired.map(formatStatusLabel).join(', ')}.`);
    }
  }

  // ── Field effects ──────────────────────────────────────────────────────────

  private getFieldAddress(pos: HexPos): FieldAddress | null {
    return FIELD_CELLS.find((fc) => sameHex(fc.pos, pos))?.address ?? null;
  }

  private isPlayerOnField(address: FieldAddress): boolean {
    return this.getFieldAddress(this.player.position) === address;
  }

  private applyFieldEffectsForPlayer(): void {
    const addr = this.getFieldAddress(this.player.position);
    if (addr === '0xFF') {
      this.applyDamage(this.player, 10, 'player');
      this.pushLog('Field 0xFF OVERFLOW :: -10 HP burn per turn.');
    }
    if (addr === '0x00') {
      this.pushLog('Field 0x00 NULL :: null pointer zone — 25% card fail this turn.');
    }
  }

  private applyPlayerFieldEntryEffects(): void {
    const addr = this.getFieldAddress(this.player.position);
    if (addr === '0x0D') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
      this.pendingDamageEvents.push({ pos: { ...this.player.position }, amount: 2, kind: 'heal' });
      this.pushLog('Field 0x0D CR :: +2 HP on entry.');
      for (const e of this.enemies.filter((en) => en.hp > 0)) {
        const pushed = this.grid.pushFrom(this.player.position, e.position, 1, this.occupiedHexes(e));
        e.position = pushed;
        this.pushLog(`Field 0x0D CR :: ${e.name} pushed to ${this.formatPos(e.position)}.`);
      }
    }
    if (addr === '0x0A') {
      if (!this.hasStatus(this.player, 'root')) {
        const advanced = this.grid.stepToward(this.player.position, this.defaultFoe.position, this.livingEnemyHexes());
        if (!sameHex(advanced, this.player.position)) {
          this.player.position = advanced;
          this.pushLog(`Field 0x0A LF :: advanced to ${this.formatPos(this.player.position)}.`);
        }
      }
      this.player.cpu = Math.min(this.player.cpuMax, this.player.cpu + 1);
      this.pushLog('Field 0x0A LF :: +1 CPU on entry.');
    }
  }

  /** `cause` tells a walking enemy from one that a card moved: only the latter bounces off 0x0D. */
  private applyEnemyFieldEntryEffects(enemy: FighterState, cause: 'step' | 'push' | 'pull'): void {
    const addr = this.getFieldAddress(enemy.position);
    if (!addr) return;
    switch (addr) {
      case '0xFF':
        this.applyDamage(enemy, 8, 'enemy');
        this.pushLog(`Field 0xFF OVERFLOW :: ${enemy.name} overflows — 8 damage.`);
        break;
      case '0x0D':
        if (cause === 'push' && !this.hasStatus(enemy, 'root')) {
          const bounced = this.grid.pushFrom(this.player.position, enemy.position, 1, this.occupiedHexes(enemy));
          enemy.position = bounced;
          this.pushLog(`Field 0x0D CR :: ${enemy.name} bounced to ${this.formatPos(enemy.position)}.`);
        }
        break;
      case '0x0A':
        if (!this.hasStatus(enemy, 'root')) {
          const pulled = this.grid.stepToward(enemy.position, this.player.position, this.occupiedHexes(enemy));
          if (!sameHex(pulled, enemy.position)) {
            enemy.position = pulled;
            this.pushLog(`Field 0x0A LF :: ${enemy.name} dragged to ${this.formatPos(enemy.position)}.`);
          }
        }
        break;
      case '0x80':
        enemy.cpu = Math.max(0, enemy.cpu - 2);
        this.pushLog(`Field 0x80 HIGH BIT :: ${enemy.name} CPU drained by 2.`);
        break;
      case '0x7F':
        if (enemy.armor > 0) {
          this.pushLog(`Field 0x7F DEL :: ${enemy.name} armor erased (${enemy.armor} → 0).`);
          enemy.armor = 0;
        }
        break;
      case '0x00':
        if (this.rng.float() < 0.25) {
          this.pushLog(`Field 0x00 NULL PTR :: ${enemy.name} dereferenced.`);
          this.queueEnemySkip();
        }
        break;
    }
  }

  // ── Targeting helpers ──────────────────────────────────────────────────────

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
    if (card.target === 'aoe') {
      const range = card.range ?? { min: 0, max: 2 };
      return this.grid.cells.filter((cell) => {
        const dist = this.grid.distance(this.player.position, cell);
        return dist >= range.min && dist <= range.max;
      });
    }
    return [];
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
    return card.target === 'enemy' || card.target === 'aoe' || card.effects.some((e) => e.type === 'moveSelf');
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

  private movePlayerTo(destination: HexPos, logPrefix: string): void {
    this.player.position = { ...destination };
    this.pushLog(`${logPrefix} :: moved to ${this.formatPos(this.player.position)}.`);
    this.applyPlayerFieldEntryEffects();
  }

  // ── Card playability ───────────────────────────────────────────────────────

  private evaluateCardPlayability(card: CardDefinition): CardPlayability {
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) {
      return { canPlay: false, reason: 'combat is over' };
    }

    const isHighBit = this.isPlayerOnField('0x80');
    let actualCost = isHighBit ? card.cost * 2 : card.cost;
    if (this.firstCardThisRound && this.hasRelic('branch_predictor')) actualCost = Math.max(0, actualCost - 1);

    if (actualCost > this.player.cpu) {
      return {
        canPlay: false,
        reason: isHighBit
          ? `needs ${actualCost} CPU (HIGH BIT doubles cost)`
          : `needs ${card.cost} CPU`,
      };
    }
    if (card.effects.some((e) => e.type === 'moveSelf') && this.hasStatus(this.player, 'root')) {
      return { canPlay: false, reason: 'is blocked by root' };
    }
    if (card.target === 'enemy') {
      const range = card.range ?? { min: 1, max: 1 };
      const anyInRange = this.enemies.some((e) => {
        if (e.hp <= 0) return false;
        const dist = this.grid.distance(this.player.position, e.position);
        return dist >= range.min && dist <= range.max;
      });
      if (!anyInRange) return { canPlay: false, reason: `out of range (${range.min}-${range.max})` };
    }
    return { canPlay: true, reason: null };
  }

  // ── Conditions ─────────────────────────────────────────────────────────────

  private evaluateCondition(cond: CardCondition, foe: FighterState): boolean {
    switch (cond.kind) {
      case 'enemyCpuZero':           return foe.cpu === 0;
      case 'enemyCpuAboveZero':      return foe.cpu > 0;
      case 'playerHpLessThanEnemy':  return this.player.hp < foe.hp;
      case 'playerHpMoreThanEnemy':  return this.player.hp > foe.hp;
      case 'playerHpBelow':          return this.player.hp < (cond.value ?? 10);
      case 'stackAtLeast':           return this.player.stackCount >= (cond.value ?? 4);
      case 'enemyHasStatus':         return foe.statuses.length > 0;
      default:                       return false;
    }
  }

  // ── Intent computation ─────────────────────────────────────────────────────

  private computeEnemyIntent(): string {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.willBePhaseTwo(this.enemy);
    const p2tag = p2 ? ' [PHASE 2]' : '';

    if (this.enemySkipTurns > 0) return 'INTERRUPTED :: skip next turn';

    switch (this.currentEnemyTemplate.behavior) {
      case 'collector': return this.computeCollectorIntent(p2);
      case 'panicker':  return this.computePanickerIntent(p2);
      case 'pattern':   return this.computePatternIntent();
      case 'scheduler': {
        const interval = p2 ? 3 : 5;
        const dmg = this.dm(p2 ? 14 : 9);
        if (this.round % interval === 0 && this.enemy.cpu >= 3) return `SCHEDULED_TASK :: ${dmg} damage${p2tag}`;
        if (distance > 1) return this.walkIntent(p2);
        if (this.enemy.cpu >= 2) return `HOURLY :: ${this.dm(p2 ? 9 : 6)} damage${p2tag}`;
        return `BUFFER :: gain ${p2 ? 3 : 2} armor`;
      }
      case 'sentinel': {
        // The player's debuffs lose one turn before the enemy acts, so a last-turn mark is gone by then.
        const marked = this.player.statuses.some((s) => s.kind === 'vulnerable' && s.duration > 1);
        if (!marked && distance <= 3 && this.enemy.cpu >= 2) return `SCAN :: apply vulnerable${p2tag}`;
        if (distance <= 2 && this.enemy.cpu >= 3) return `QUARANTINE :: ${this.dm(p2 ? 7 : 4)} dmg + root${p2 ? ' + shieldBreak' : ''}`;
        if (distance > 2) return this.walkIntent(p2);
        return `BARRIER :: gain ${p2 ? 5 : 3} armor`;
      }
      default: return 'IDLE';
    }
  }

  private walkIntent(p2: boolean): string {
    return this.hasStatus(this.enemy, 'root') ? 'ROOTED :: advance denied' : `ADVANCE :: close distance${p2 ? ' [PHASE 2]' : ''}`;
  }

  private computeCollectorIntent(p2: boolean): string {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    if (this.player.stackCount > 0 && distance <= 2 && this.enemy.cpu >= COLLECTOR_SWEEP_CPU) return `GC_SWEEP :: ${this.dm(5 + this.player.stackCount)} dmg + clear stack${p2 ? ' + discard' : ''}`;
    if (distance > 2) return this.walkIntent(p2);
    return `CORRUPT :: burn ${p2 ? 3 : 2}`;
  }

  private panickerDamage(p2: boolean, starved: boolean): number {
    const full = this.dm(Math.min(this.round * (p2 ? 3 : 2), p2 ? 30 : 20));
    return starved ? Math.ceil(full / 2) : full;
  }

  private computePanickerIntent(p2: boolean): string {
    if (this.grid.distance(this.enemy.position, this.player.position) > 1) return this.walkIntent(p2);
    const starved = this.enemy.cpu < PANICKER_ATTACK_CPU;
    const dmg = this.panickerDamage(p2, starved);
    return `ESCALATE :: ${dmg} damage${p2 && !starved ? ' + burn 2 [BERSERK]' : ''}${starved ? ' [STARVED]' : ''}`;
  }

  private computeEnemyIntents(): string[] {
    const intents: string[] = [];
    if (this.enemy.hp > 0) intents.push(this.computeEnemyIntent());
    for (const minion of this.enemies.slice(1).filter((e) => e.hp > 0)) {
      const dist = this.grid.distance(minion.position, this.player.position);
      const p2 = this.willBePhaseTwo(minion);
      if (this.enemySkipTurns > 0) intents.push('HALTED :: skip cycle');
      else if (dist > 1 && this.hasStatus(minion, 'root')) intents.push('ROOTED :: advance denied');
      else if (dist > 1) intents.push('SPREAD :: closing distance');
      else if (minion.cpu >= (this.currentMinion.minion?.cpu ?? 2)) {
        const spec = this.currentMinion.minion ?? MINIONS[0].minion!;
        intents.push(`${spec.verb.toUpperCase()} :: ${this.dm(p2 ? spec.dmgP2 : spec.dmg)} damage${spec.status ? ` + ${spec.status.kind} ${spec.status.value}` : ''}`);
      }
      else intents.push('STALL :: insufficient CPU');
    }
    return intents;
  }

  // ── Movement ───────────────────────────────────────────────────────────────

  private tryMoveTowardPlayer(): boolean {
    if (this.hasStatus(this.enemy, 'root')) {
      this.pushLog(`${this.enemy.name} is rooted :: reposition blocked.`);
      return false;
    }
    const otherBlockers = this.enemies.slice(1).filter((e) => e.hp > 0).map((e) => e.position);
    this.enemy.position = this.grid.stepToward(this.enemy.position, this.player.position, [this.player.position, ...otherBlockers]);
    this.applyEnemyFieldEntryEffects(this.enemy, 'step');
    return true;
  }

  // ── Creation helpers ───────────────────────────────────────────────────────

  private createPlayer(): FighterState {
    const mod = MODULES.find((m) => m.id === this.selectedModuleId) ?? MODULES[0];
    const cpuBonus = (this.hasRelic('overclock_chip') ? 2 : 0) + (this.hasRelic('memory_leak') ? 1 : 0);
    const modHp = mod.hp + this.bonusMaxHp;
    const hp = this.carryOverHp !== null ? Math.min(this.carryOverHp, modHp) : modHp;
    this.carryOverHp = null;
    const cpu = mod.cpu + cpuBonus;
    return {
      id: BASE_PLAYER.id,
      name: BASE_PLAYER.name,
      archetype: mod.archetype,
      hp,
      maxHp: modHp,
      armor: 0,
      cpu,
      cpuMax: cpu,
      position: { ...this.playerStart },
      statuses: [],
      stackCount: 0,
    };
  }

  private createEnemy(template: EnemyTemplate): FighterState {
    return {
      id: template.id,
      name: template.name,
      archetype: template.archetype,
      hp: Math.round(template.hp * this.enemyHpMul),
      maxHp: Math.round(template.hp * this.enemyHpMul),
      armor: 0,
      cpu: template.cpu,
      cpuMax: template.cpu,
      position: { ...(this.enemyStartOverride ?? template.position) },
      statuses: [],
      stackCount: 0,
    };
  }

  private createEnemyFixed(template: EnemyTemplate): FighterState {
    return {
      id: template.id,
      name: template.name,
      archetype: template.archetype,
      hp: Math.round(template.hp * this.minionHpMul),
      maxHp: Math.round(template.hp * this.minionHpMul),
      armor: 0,
      cpu: template.cpu,
      cpuMax: template.cpu,
      position: { ...template.position },
      statuses: [],
      stackCount: 0,
    };
  }

  private cloneFighter(fighter: FighterState): FighterState {
    return {
      ...fighter,
      position: { ...fighter.position },
      statuses: fighter.statuses.map((s) => ({ ...s })),
    };
  }

  private createBlankStats(): RunStats {
    return { totalDamageDealt: 0, totalDamageTaken: 0, totalCardsPlayed: 0, totalRoundsSurvived: 0, enemiesDefeated: 0, highestSingleHit: 0 };
  }

  // ── Relic helpers ──────────────────────────────────────────────────────────

  private hasRelic(id: RelicId): boolean {
    return this.relics.some((r) => r.id === id);
  }

  // ── Status helpers ─────────────────────────────────────────────────────────

  private hasStatus(target: FighterState, kind: StatusKind): boolean {
    return this.statusValue(target, kind) > 0;
  }

  private statusValue(target: FighterState, kind: StatusKind): number {
    return target.statuses.find((s) => s.kind === kind)?.value ?? 0;
  }

  // ── Utility ────────────────────────────────────────────────────────────────

  private findEnemyIndex(encounterId?: string): number {
    if (!encounterId) return this.enemyIndex;
    const idx = ENEMIES.findIndex((e) => e.id === encounterId);
    return idx === -1 ? 0 : idx;
  }

  private pushLog(entry: string): void {
    this.log.unshift(entry);
    if (this.log.length > 14) this.log.pop();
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
}

// ── Run save format ───────────────────────────────────────────────────────────

export interface RunSave {
  v: 1;
  seed: string;
  resumeCount: number;
  moduleId: string;
  ascension: number;
  floorIndex: number;
  currentNode: MapNode;
  deck: string[];
  relics: string[];
  cycles: number;
  hp: number;
  bonusMaxHp: number;
  removalsThisRun: number;
  nullDerefArmed: boolean;
  runStats: RunStats;
  savedAt: number;
}

// ── Exported helpers ──────────────────────────────────────────────────────────

export interface EnemyInfo {
  id: string;
  name: string;
  archetype: string;
  tier: EnemyTier;
}

/** Display info for a registered enemy id (used by the map screen). */
export function getEnemyInfo(id: string): EnemyInfo {
  const e = ENEMIES.find((en) => en.id === id);
  return { id, name: e?.name ?? id, archetype: e?.archetype ?? 'unknown process', tier: e?.tier ?? 'normal' };
}

/** True for cards that use the damage multipliers. */
function dealsDamage(card: CardDefinition): boolean {
  return card.effects.some((e) => e.type === 'damage' || e.type === 'stackPop' || e.type === 'damagePerStack');
}

function formatStatus(kind: StatusKind, value: number, duration: number): string {
  return `${formatStatusLabel(kind)} ×${value} for ${duration} turn${duration === 1 ? '' : 's'}`;
}

function formatStatusLabel(kind: StatusKind): string {
  const labels: Record<StatusKind, string> = { burn: 'burn', shieldBreak: 'shield break', root: 'root', vulnerable: 'vulnerable', regen: 'regen' };
  return labels[kind] ?? kind;
}

export { formatStatusLabel };

export function cardById(cardId: string): CardDefinition {
  if (cardId.endsWith(UPGRADE_SUFFIX)) return upgradeCard(cardById(cardId.slice(0, -UPGRADE_SUFFIX.length)));
  const card = CARD_LIBRARY.find((c) => c.id === cardId);
  if (!card) throw new Error(`Unknown card: ${cardId}`);
  return card;
}
