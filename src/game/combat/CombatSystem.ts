import { RNG } from '../../core/RNG';
import { HexGrid, sameHex, type HexPos } from '../grid/HexGrid';
import { CARD_LIBRARY, startingDeck, startingDeckForModule } from '../cards/CardLibrary';
import { cardById } from '../cards/cardById';
import type { CardCondition, CardDefinition, CardEffect, FieldAddress, StatusInstance, StatusKind } from '../cards/types';
import { canUpgrade, upgradeCard } from '../cards/upgrades';
import type { EventEffect } from '../data/events';
import { RELIC_LIBRARY, type Relic, type RelicId } from '../data/relics';
import { applyEvent, type Cause, type EventBody, type GameEvent, type MoveKind } from './events';
import { classifyIntent, type IntentKind } from './intents';
import { ENEMIES, MINIONS, findMinion, type EnemyAction, type EnemyTemplate, type EnemyTier } from './enemies';
import {
  FIELD_CELLS,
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
} from './state';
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
import { MODULES } from '../run/modules';
import { parseRunSave, type RunSave } from '../run/runSave';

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
  hand: DeckCard[];
  drawPileCount: number;
  discardPileCount: number;
  deckSize: number;
  log: string[];
  /** `uid` of the selected card in `hand`. */
  selectedUid: string | null;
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
  deckContents: DeckCard[];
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


type CombatSetup = Pick<CombatState, 'enemyId' | 'minionId' | 'enemyHpMul' | 'minionHpMul' | 'enemyDmgMul'>;

interface CombatSystemOptions {
  /** Continue from a captured state; the options that set up a run are then ignored. */
  state?: EngineState;
  ascension?: number;
  deck?: CardDefinition[];
  encounterId?: string;
  seed?: string;
  playerStart?: HexPos;
  enemyStart?: HexPos;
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


// ── Combat System ─────────────────────────────────────────────────────────────

export class CombatSystem {
  readonly grid = new HexGrid(2);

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
      currentNode: { type: 'fight' },
      cycles: 0,
      draftRerolls: 0,
      removalsThisRun: 0,
      bonusMaxHp: 0,
      carryOverHp: null,
      shopStock: [],
      relics: [],
      deck: [],
      nextCardUid: 1,
      nullDerefArmed: true,
      stats: blankStats(),
    };
    this.run.plan = this.buildPlan();
    this.run.deck = (options.deck ?? startingDeck()).map((c) => this.newCopy(c));
    this.combat = this.freshCombat({
      enemyId: mainEnemy(options.encounterId).id,
      minionId: MINIONS[0].id,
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
    return mainEnemy(this.combat.enemyId);
  }

  private get currentMinion(): EnemyTemplate {
    return findMinion(this.combat.minionId);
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

    const intents = this.computeEnemyIntents();

    return {
      round: this.combat.round,
      player: cloneFighter(this.player),
      enemy: cloneFighter(this.enemy),
      enemies: this.enemies.map((e) => cloneFighter(e)),
      hand: [...this.combat.hand],
      drawPileCount: this.combat.drawPile.length,
      discardPileCount: this.combat.discardPile.length,
      deckSize: this.run.deck.length,
      log: [...this.combat.log],
      selectedUid: selectedCard?.uid ?? null,
      enemyIntent: intents[0] ?? 'IDLE',
      enemyIntents: intents,
      enemyIntentKinds: intents.map(classifyIntent),
      grid: this.grid,
      canEndTurn: this.outcome === 'ongoing',
      playability: Object.fromEntries(this.combat.hand.map((card) => [card.id, this.evaluateCardPlayability(card)])),
      validTargetHexes: selectedCard ? this.getValidTargets(selectedCard) : [],
      fieldCells: FIELD_CELLS,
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
      nextChoices: [...(this.run.plan[this.run.floorIndex + 1]?.nodes ?? [])],
      shopStock: [...this.run.shopStock],
      ascension: this.run.ascension,
    };
  }

  // ── Events ─────────────────────────────────────────────────────────────────

  /** Everything that happened in this fight since the last call. */
  takeEvents(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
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
    return true;
  }

  private stepFighter(target: FighterState, how: MoveKind, to: HexPos, blocked: HexPos[]): boolean {
    const next = this.grid.stepToward(target.position, to, blocked);
    return !sameHex(next, target.position) && this.moveFighter(target, how, [target.position, next]);
  }

  private pushEnemy(enemy: FighterState, steps: number): boolean {
    return this.moveFighter(enemy, 'push', this.grid.pushPath(this.player.position, enemy.position, steps, this.occupiedHexes(enemy)));
  }

  private isPlayer(fighter: FighterState): boolean {
    return fighter.uid === this.player.uid;
  }

  private label(fighter: FighterState): string {
    return this.isPlayer(fighter) ? 'Player' : fighter.name;
  }

  /**
   * Estimated outcome of playing a card (see `findInHand`) against `targetHex` (or the nearest valid enemy):
   * includes field multipliers, pending triggers, conditions and the target's Vulnerable.
   * Enemy armor is not subtracted, so the number is "gross damage".
   */
  previewCard(cardRef: string, targetHex?: HexPos): CardPreview | null {
    const card = this.findInHand(cardRef);
    if (!card) return null;

    const effectMul = this.isPlayerOnField('0x80') ? 2 : 1;
    const trigger = this.combat.pendingTriggers.find((tr) => tr.kind === 'damageMultiplier')?.value ?? 1;
    const dmgMul = effectMul * trigger * (this.isPlayerOnField('0xFF') ? 1.5 : 1);

    const living = this.enemies.filter((e) => e.hp > 0);
    const foe = (targetHex ? living.find((e) => sameHex(e.position, targetHex)) : undefined)
      ?? living.find((e) => {
        const range = card.range ?? { min: 1, max: 1 };
        const dist = this.grid.distance(this.player.position, e.position);
        return dist >= range.min && dist <= range.max;
      })
      ?? this.defaultFoe;

    const vulnerable = this.statusValue(foe, 'vulnerable');
    const withVulnerable = (raw: number) => raw + (vulnerable > 0 ? Math.ceil(raw * 0.5 * vulnerable) : 0);
    let jit = this.combat.jitArmed && this.hasRelic('jit_compiler') ? 4 : 0;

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
    if (relic.id === 'redundant_array') {
      this.run.bonusMaxHp += 12;
      this.player.maxHp += 12;
      this.player.hp += 12;
      this.run.carryOverHp = this.player.hp;
    }
    this.pushLog(`RELIC EQUIPPED :: ${relic.name} — ${relic.description}`);
  }

  /** Returns draft items for the post-encounter reward screen.
   *  Encounter 2 includes one relic option alongside cards. */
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
    const cardPool = CARD_LIBRARY.filter((c) => (deckCounts[c.id] ?? 0) < 2)
      .filter((c) => !c.exhaust || encounter >= DRAFT_EXHAUST_MIN_ENCOUNTER)
      .filter((c) => c.rarity !== 'rare' || encounter >= DRAFT_RARE_MIN_ENCOUNTER);
    const shuffled = this.pickWeightedCards(cardPool, 3);

    const includeRelic = this.currentEnemyTemplate.tier !== 'normal';
    const cardCount = includeRelic ? 2 : 3;
    const cards: DraftItem[] = shuffled.slice(0, cardCount).map((card) => ({ kind: 'card', card }));

    if (includeRelic) {
      const ownedIds = new Set(this.run.relics.map((r) => r.id));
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
    if (this.run.moduleId !== 'bpf') return;
    if (this.combat.pendingTriggers.some((t) => t.kind === 'damageMultiplier')) return;
    this.combat.pendingTriggers.push({ kind: 'damageMultiplier', value: 1.5 });
  }

  /** Snapshot of the run for autosave. Only valid between combats (map, rest, shop, event screens). */
  serializeRun(): RunSave {
    return {
      v: 1,
      seed: this.run.seed,
      resumeCount: this.run.resumeCount,
      moduleId: this.run.moduleId,
      ascension: this.run.ascension,
      floorIndex: this.run.floorIndex,
      currentNode: { ...this.run.currentNode },
      deck: this.run.deck.map((c) => c.id),
      relics: this.run.relics.map((r) => r.id),
      cycles: this.run.cycles,
      hp: this.player.hp,
      bonusMaxHp: this.run.bonusMaxHp,
      removalsThisRun: this.run.removalsThisRun,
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

    this.setSeed(save.seed);
    const plan = this.buildPlan();
    this.run.ascension = save.ascension;
    this.run.nextCardUid = 1;
    this.run.moduleId = mod.id;
    this.run.plan = plan;
    this.run.deck = save.deck.map((id) => this.newCopy(cardById(id)));
    this.run.relics = save.relics.flatMap((id) => RELIC_LIBRARY.find((r) => r.id === id) ?? []);
    this.run.floorIndex = save.floorIndex;
    this.run.currentNode = save.currentNode;
    this.run.cycles = save.cycles;
    this.run.bonusMaxHp = save.bonusMaxHp;
    this.run.removalsThisRun = save.removalsThisRun;
    this.run.nullDerefArmed = save.nullDerefArmed;
    this.run.stats = { ...save.runStats };
    this.run.shopStock = [];
    this.run.carryOverHp = Math.max(1, Math.min(save.hp, mod.hp + save.bonusMaxHp));

    // Rebuild the floor's combat, then mark it as already won so the snapshot is coherent.
    const act = plan[save.floorIndex].act;
    this.startCombatNode({ type: 'fight', enemyId: save.currentNode.enemyId ?? ENEMIES[0].id, minionId: save.currentNode.minionId }, act);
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
    const idx = next.nodes.findIndex((n) => n.enemyId !== undefined);
    this.enterNode(idx >= 0 ? idx : 0);
  }

  /** Enter option `index` of the next floor. Combat nodes start a fight; others only advance the floor. */
  enterNode(index: number): MapNode | null {
    const nextFloor = this.run.floorIndex + 1;
    const floor = this.run.plan[nextFloor];
    const node = floor?.nodes[index];
    if (!floor || !node) return null;

    // HP persists between nodes unless an event/rest already set a carry-over value.
    if (this.run.carryOverHp === null) this.run.carryOverHp = this.player.hp;
    this.run.floorIndex = nextFloor;
    this.run.currentNode = node;
    this.run.shopStock = [];
    if (floor.actFloor === 0 && floor.act > 0) {
      this.healPlayer(Math.round(this.player.maxHp * ACT_TRANSITION_HEAL));
    }
    if (node.enemyId) this.startCombatNode(node, floor.act);
    return node;
  }

  private startCombatNode(node: MapNode, act: number): void {
    const template = mainEnemy(node.enemyId);
    const actScale = ACT_SCALE[Math.min(act, ACT_SCALE.length - 1)];
    const tierScale = TIER_SCALE[template.tier];
    const asc = ascensionModifiers(this.run.ascension);
    this.combat.enemyHpMul = actScale.hp * tierScale.hp * asc.enemyHpMul * (template.tier === 'normal' ? 1 : asc.eliteHpMul);
    this.combat.enemyDmgMul = actScale.dmg * tierScale.dmg * asc.enemyDmgMul;
    this.combat.minionHpMul = actScale.hp * asc.enemyHpMul;
    this.combat.minionId = findMinion(node.minionId).id;
    this.reset(template.id);
  }

  private buildPlan(): FloorPlan[] {
    return generateRunPlan(
      new RNG(`${this.run.seed}:plan`),
      ENEMIES.filter((e) => e.behavior !== 'minion').map((e) => ({ id: e.id, tier: e.tier })),
    );
  }

  /** Begin a fresh run structure (floor 0 fight) for the currently selected module. */
  private startRun(): void {
    this.run.plan = this.buildPlan();
    this.run.floorIndex = 0;
    this.run.cycles = 0;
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
    const gain = this.hasRelic('data_miner') ? Math.round(base * 1.25) : base;
    this.run.cycles += gain;
    this.pushLog(`REWARD :: +${gain} cycles (${this.run.cycles} total).`);
    const repairBase = Math.round(this.player.maxHp * POST_COMBAT_REPAIR * ascensionModifiers(this.run.ascension).repairMul) + (this.hasRelic('heat_sink') ? 6 : 0);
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
    const pool = CARD_LIBRARY.filter((c) => !c.exhaust && (owned[c.id] ?? 0) < 2);
    const stock: ShopItem[] = this.pickWeightedCards(pool, 3, this.metaRng).map((card) => ({
      kind: 'card',
      card,
      price: SHOP_PRICE[card.rarity ?? 'common'],
    }));
    const ownedRelics = new Set(this.run.relics.map((r) => r.id));
    const relicPool = RELIC_LIBRARY.filter((r) => !ownedRelics.has(r.id));
    if (relicPool.length > 0) {
      stock.push({ kind: 'relic', relic: this.metaRng.pick(relicPool), price: SHOP_PRICE.relic });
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
        this.run.bonusMaxHp += effect.value;
        this.player.maxHp += effect.value;
        this.player.hp += effect.value;
        this.run.carryOverHp = this.player.hp;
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
        if (this.run.deck.length <= MIN_DECK_SIZE) break;
        const at = this.metaRng.int(0, this.run.deck.length - 1);
        const [removed] = this.run.deck.splice(at, 1);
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
      this.pushLog(`Rule fault :: ${card.name} ${playability.reason?.toLowerCase() ?? 'unavailable'}.`);
      return;
    }

    const targetFault = this.validateTargetSelection(card, targetHex);
    if (targetFault) {
      this.pushLog(`Target fault :: ${card.name} ${targetFault}.`);
      return;
    }
    this.withActor(this.player, { kind: 'card', id: card.id }, () => this.resolveCard(card, targetHex));
  }

  private resolveCard(card: DeckCard, targetHex?: HexPos): void {
    // HIGH BIT field doubles cost/effects
    const highBit = this.isPlayerOnField('0x80');
    let cpuCost = highBit ? card.cost * 2 : card.cost;
    const effectMul = highBit ? 2 : 1;
    if (highBit) this.pushLog(`HIGH BIT field :: costs doubled to ${cpuCost} CPU.`);

    // Branch predictor relic: first card each round costs 1 less
    if (this.combat.firstCardThisRound && this.hasRelic('branch_predictor')) {
      cpuCost = Math.max(0, cpuCost - 1);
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
    const playedOnDel = this.isPlayerOnField('0x7F');


    // Exhaust: the copy leaves the run instead of going to the discard pile
    if (card.exhaust) this.run.deck = this.run.deck.filter((c) => c.uid !== card.uid);
    this.emit({ type: 'card', uid: card.uid, cardId: card.id, to: card.exhaust ? 'gone' : 'discard' });
    this.changeCpu(this.player, -cpuCost);

    this.combat.selectedUid = null;
    this.run.stats.totalCardsPlayed += 1;
    this.combat.cardsPlayedThisTurn += 1;
    this.pushLog(`PLAY ${card.name} :: ${card.ascii}`);

    // NULL PTR field: 25% card fail chance
    if (this.isPlayerOnField('0x00') && this.rng.float() < 0.25) {
      this.emit({ type: 'fizzle', uid: card.uid, cardId: card.id });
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
    if (playedOnDel && this.combat.delFieldArmed && !card.exhaust && this.run.deck.length > MIN_DECK_SIZE) {
      this.combat.delFieldArmed = false;
      this.run.deck = this.run.deck.filter((c) => c.uid !== card.uid);
      this.withActor(null, { kind: 'field', id: '0x7F' }, () => this.emit({ type: 'cards', uids: [card.uid], from: 'discard', to: 'gone' }));
      this.pushLog(`Field 0x7F DEL :: ${card.name} permanently erased.`);
    }
  }

  endTurn(): void {
    this.act(() => this.endTurnInner());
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
    if (before === 'ongoing' && outcome !== 'ongoing') this.emit({ type: 'end', outcome });
    this.claimVictory();
  }

  private endTurnInner(): void {
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) return;

    this.expireStatuses(this.player);
    this.pushLog(`ROUND ${this.combat.round} -> enemy phase`);

    // Enemy armor lasts through the player's turn and drops when the enemy acts again (or is halted).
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

    for (const e of this.enemies) this.expireStatuses(e);

    if (this.enemies.some((e) => e.hp > 0)) {
      this.emit({ type: 'round', round: this.combat.round + 1 });
      this.run.stats.totalRoundsSurvived += 1;

      // netfilter passive: dropped packets damage every enemy at the start of each round
      if (this.run.moduleId === 'netfilter') {
        this.pushLog('netfilter.ko :: DROP_TABLE — dropped packets hit all enemies.');
        this.withActor(this.player, { kind: 'module', id: 'netfilter' }, () => {
          for (const e of this.enemies.filter((en) => en.hp > 0)) this.applyDamage(e, NETFILTER_DROP_DAMAGE);
        });
        if (this.enemies.every((e) => e.hp <= 0)) return;
      }

      if (this.hasRelic('kernel_patch')) this.gainRelicArmor('kernel_patch', KERNEL_PATCH_ARMOR);
      this.armBpfTrigger();

      this.combat.firstCardThisRound = true;
      this.combat.cardsPlayedThisTurn = 0;
      this.pushLog(`ROUND ${this.combat.round} :: CPU restored, armor purged.`);
      this.applyStartOfTurnStatuses(this.player);
      if (this.player.hp > 0) {
        this.applyFieldEffectsForPlayer();
        const extraRelic = this.hasRelic('cache_line') ? 1 : 0;
        const extraNvidia = this.run.moduleId === 'nvidia' ? 1 : 0;
        const handSize = 5 + extraRelic + extraNvidia;
        this.drawCards(Math.max(0, handSize - this.combat.hand.length));
      }
    }
  }

  /** Starts the fight over (or another one) with the current deck and relics. */
  reset(encounterId = this.combat.enemyId): void {
    const { minionId, enemyHpMul, minionHpMul, enemyDmgMul } = this.combat;
    this.combat = this.freshCombat({ enemyId: mainEnemy(encounterId).id, minionId, enemyHpMul, minionHpMul, enemyDmgMul });
    this.openCombat();
  }

  private freshCombat(setup: CombatSetup): CombatState {
    return {
      ...setup,
      player: this.createPlayer(),
      enemies: [
        createEnemy('e1', mainEnemy(setup.enemyId), setup.enemyHpMul, this.enemyStartOverride),
        createEnemy('e2', findMinion(setup.minionId), setup.minionHpMul),
      ],
      round: 1,
      drawPile: [],
      discardPile: [],
      hand: [],
      selectedUid: null,
      enemySkipTurns: 0,
      enemySkipCooldown: false,
      patternStep: 0,
      pendingTriggers: [],
      firstCardThisRound: true,
      cardsPlayedThisTurn: 0,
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

    // bpf.o passive: the first card each round hits harder
    this.armBpfTrigger();

    // FIREWALL relic: start each combat with 6 armor
    if (this.hasRelic('firewall')) {
      this.gainRelicArmor('firewall', 6);
    }
    // KERNEL_PATCH relic: armor also applies in round one
    if (this.hasRelic('kernel_patch')) {
      this.gainRelicArmor('kernel_patch', KERNEL_PATCH_ARMOR);
    }
    // ROOT_KIT relic: enemies start vulnerable
    if (this.hasRelic('root_kit')) {
      this.withActor(null, { kind: 'relic', id: 'root_kit' }, () => {
        for (const e of this.enemies) this.applyStatus(e, 'vulnerable', 1, 2);
      });
    }

    // nvidia: draw 6 cards (one extra); HOT_SWAP adds two more
    const startHandSize = (this.run.moduleId === 'nvidia' ? 6 : 5) + (this.hasRelic('hot_swap') ? 2 : 0);
    this.drawCards(startHandSize);
    this.pushLog('BOOT OK :: Combat initialized.');
    this.pushLog(this.currentEnemyTemplate.intro);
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
    const pool = CARD_LIBRARY.filter((c) => c.rarity === rarity && !c.exhaust);
    if (pool.length === 0) return null;
    return this.rng.shuffle([...pool])[0] ?? null;
  }

  /** Return a random relic the player does not yet own. */
  getRandomAvailableRelic(): Relic | null {
    const owned = new Set(this.run.relics.map((r) => r.id));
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
        if (this.combat.jitArmed && this.hasRelic('jit_compiler')) {
          this.combat.jitArmed = false;
          jitBonus = 4;
          this.pushLog('JIT_COMPILER :: hot path compiled — +4 damage.');
        }
        if (context.aoeEnemies) {
          for (const t of context.aoeEnemies) this.applyDamage(t, Math.round(effect.value * dmgMul) + jitBonus);
          if (context.aoeEnemies.length === 0) this.pushLog('AoE :: no targets in range.');
        } else {
          this.applyDamage(context.primaryTarget ?? this.defaultFoe, Math.round(effect.value * dmgMul) + jitBonus);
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
          this.movePlayerTo([this.player.position, context.targetHex]);
        } else {
          const path = [this.player.position];
          for (let i = 0; i < effect.value; i += 1) {
            path.push(this.grid.stepToward(path[path.length - 1], this.defaultFoe.position, this.livingEnemyHexes()));
          }
          this.movePlayerTo(path);
        }
        break;
      case 'draw':
        this.drawCards(effect.value);
        this.pushLog(`Stack warmed :: drew ${effect.value} card${effect.value === 1 ? '' : 's'}.`);
        break;
      case 'armor':
        this.applyArmor(this.player, Math.round(effect.value * mul));
        break;
      case 'enemyCpuLoss': {
        const tgt = context.primaryTarget ?? this.defaultFoe;
        const drain = Math.round(effect.value * mul);
        this.changeCpu(tgt, -drain);
        this.pushLog(`${tgt.name} throttled :: -${drain} CPU.`);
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
        this.pushEnemy(tgt, effect.value);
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
        this.moveFighter(tgt, 'pull', path);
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
      case 'stackPush': {
        const pushAmount = this.hasRelic('stack_frame') ? effect.value * 2 : effect.value;
        this.setStack(this.player.stackCount + pushAmount);
        this.pushLog(`Stack loaded :: ${this.player.stackCount} entr${this.player.stackCount === 1 ? 'y' : 'ies'} on stack.`);
        if (this.player.stackCount > 8) {
          this.applyDamage(this.player, 20);
          this.setStack(0);
          this.pushLog('STACK OVERFLOW :: −20 HP, stack flushed.');
        }
        break;
      }
      case 'stackPop': {
        const avail = this.player.stackCount;
        if (avail > 0) {
          const popped = Math.min(avail, effect.value);
          this.setStack(avail - popped);
          const burst = Math.round(popped * 4 * dmgMul);
          this.applyDamage(context.primaryTarget ?? this.defaultFoe, burst);
          this.pushLog(`Stack pop :: ${popped} entries freed → ${burst} burst damage.`);
        } else {
          this.pushLog('Stack empty :: POP yields nothing.');
        }
        break;
      }
      case 'damagePerStack': {
        const entries = Math.max(1, this.player.stackCount);
        const total = Math.round(entries * effect.value * dmgMul);
        this.applyDamage(context.primaryTarget ?? this.defaultFoe, total);
        this.pushLog(`LOOP :: ${entries} iter${entries === 1 ? '' : 's'} → ${total} damage (stack intact).`);
        break;
      }
      default:
        throw new Error(`Unsupported effect: ${(effect as CardEffect).type}`);
    }
  }

  // ── Enemy AI ───────────────────────────────────────────────────────────────

  private runEnemyTurn(): void {
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      this.withActor(enemy, { kind: 'enemy', id: enemy.id }, () => {
        this.emit({ type: 'action', target: enemy.uid });
        if (enemy === this.enemy) this.runMainEnemyTurn();
        else this.runMinionTurn(enemy);
      });
    }
  }

  private runMainEnemyTurn(): void {
    switch (this.currentEnemyTemplate.behavior) {
      case 'scheduler': this.runSchedulerTurn(); break;
      case 'sentinel':  this.runSentinelTurn();  break;
      case 'collector': this.runCollectorTurn(); break;
      case 'pattern':   this.runPatternTurn();   break;
      default:          this.runPanickerTurn();  break;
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
    if (this.isPhaseTwo(enemy) && !enemy.phaseTwo) {
      this.emit({ type: 'phase', target: enemy.uid });
      this.pushLog(template.phase2Intro);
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
      this.stepFighter(minion, 'step', this.player.position, this.occupiedHexes(minion));
      this.applyEnemyFieldEntryEffects(minion, 'step');
      this.pushLog(`${minion.name} spreads :: advancing to ${this.formatPos(minion.position)}.`);
      return;
    }
    const spec = this.currentMinion.minion ?? MINIONS[0].minion!;
    const dmg = this.dm(p2 ? spec.dmgP2 : spec.dmg);
    if (minion.cpu >= spec.cpu) {
      this.changeCpu(minion, -spec.cpu);
      this.applyDamage(this.player, dmg);
      if (spec.status) this.applyStatus(this.player, spec.status.kind, spec.status.value, spec.status.duration);
      this.pushLog(`${minion.name} ${spec.verb}s :: ${dmg} damage.`);
      return;
    }
    this.pushLog(`${minion.name} stalls :: insufficient CPU.`);
  }

  /** Scales raw enemy damage by the global tuning factor and act/tier multipliers. */
  private dm(base: number): number {
    return Math.max(1, Math.round(base * ENEMY_DAMAGE_BASE * this.combat.enemyDmgMul));
  }

  // ── Pattern enemies ────────────────────────────────────────────────────────

  private currentPatternAction(p2 = this.isPhaseTwo(this.enemy)): EnemyAction | null {
    const template = this.currentEnemyTemplate;
    const actions = p2 && template.pattern2 ? template.pattern2 : template.pattern ?? [];
    return actions.length > 0 ? actions[this.combat.patternStep % actions.length] : null;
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

    this.combat.patternStep += 1;
    const starved = this.actionStarved(action);
    if (action.cpu !== undefined && !starved) this.changeCpu(this.enemy, -action.cpu);
    const tag = starved ? ' [STARVED]' : '';

    switch (action.kind) {
      case 'armor':
        this.applyArmor(this.enemy, action.armor ?? 0);
        break;
      case 'heal': {
        const amount = this.heal(this.enemy, action.heal ?? 0);
        this.pushLog(`${template.name} ${action.label} :: restores ${amount} HP.`);
        break;
      }
      case 'attack': {
        const hits = action.hits ?? 1;
        const perHit = this.actionHitDamage(action, starved);
        for (let i = 0; i < hits && this.player.hp > 0; i += 1) this.applyDamage(this.player, perHit, i);
        if (action.status && !starved) this.applyStatus(this.player, action.status.kind, action.status.value, action.status.duration);
        this.pushLog(`${template.name} ${action.label} :: ${hits > 1 ? `${hits}x ` : ''}${perHit} damage${tag}.`);
        break;
      }
      case 'status':
        if (action.status && !starved) this.applyStatus(this.player, action.status.kind, action.status.value, action.status.duration);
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
      case 'armor': return `${action.label} :: ${this.armorIntent(action.armor ?? 0)}${tag}`;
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

    if (this.combat.round % interval === 0 && this.enemy.cpu >= 3) {
      this.changeCpu(this.enemy, -3);
      this.applyDamage(this.player, scheduledDmg);
      this.pushLog(`cron tick :: scheduled task fires for ${scheduledDmg} damage.`);
      if (p2) this.applyArmor(this.enemy, 1);
      return;
    }
    if (distance > 1) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`cron.d repositions :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    if (this.enemy.cpu >= 2) {
      this.changeCpu(this.enemy, -2);
      this.applyDamage(this.player, meleeDmg);
      this.pushLog(`cron.d executes :: ${meleeDmg} melee damage.`);
      return;
    }
    this.applyArmor(this.enemy, p2 ? 3 : 2);
  }

  private runSentinelTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    if (!this.hasStatus(this.player, 'vulnerable') && distance <= 3 && this.enemy.cpu >= 2) {
      this.changeCpu(this.enemy, -2);
      this.applyStatus(this.player, 'vulnerable', 1, 2);
      this.pushLog('heap.warden scans :: player marked vulnerable.');
      return;
    }
    if (distance <= 2 && this.enemy.cpu >= 3) {
      this.changeCpu(this.enemy, -3);
      const meleeDmg = this.dm(p2 ? 7 : 4);
      this.applyDamage(this.player, meleeDmg);
      this.applyStatus(this.player, 'root', 1, 1);
      if (p2) this.applyStatus(this.player, 'shieldBreak', 1, 2);
      this.pushLog(`heap.warden quarantines :: ${meleeDmg} dmg + root${p2 ? ' + shieldBreak' : ''}.`);
      return;
    }
    if (distance > 2) {
      if (this.tryMoveTowardPlayer()) this.pushLog(`heap.warden advances :: ${this.formatPos(this.enemy.position)}.`);
      return;
    }
    this.applyArmor(this.enemy, p2 ? 5 : 3);
  }

  private runCollectorTurn(): void {
    const distance = this.grid.distance(this.enemy.position, this.player.position);
    const p2 = this.isPhaseTwo(this.enemy);
    this.checkPhase2Transition(this.enemy, this.currentEnemyTemplate);

    if (this.player.stackCount > 0 && distance <= 2 && this.enemy.cpu >= COLLECTOR_SWEEP_CPU) {
      this.changeCpu(this.enemy, -COLLECTOR_SWEEP_CPU);
      const swept = this.player.stackCount;
      const dmg = this.dm(5 + swept);
      this.setStack(0);
      this.applyDamage(this.player, dmg);
      if (p2 && this.combat.hand.length > 0) {
        const idx = Math.floor(this.rng.float() * this.combat.hand.length);
        const discarded = this.combat.hand[idx];
        this.emit({ type: 'cards', uids: [discarded.uid], from: 'hand', to: 'discard' });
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
    this.applyStatus(this.player, 'burn', burnVal, 2);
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
    if (!starved) this.changeCpu(this.enemy, -PANICKER_ATTACK_CPU);
    this.applyDamage(this.player, dmg);
    if (p2 && !starved) this.applyStatus(this.player, 'burn', 2, 2);
    this.pushLog(`kernel.panic executes :: ${dmg} damage (round ${this.combat.round}${p2 ? ', BERSERK' : ''}${starved ? ', STARVED' : ''}).`);
  }

  // ── Draw / Damage helpers ──────────────────────────────────────────────────

  private drawCards(count: number): void {
    let missing = count;
    while (missing > 0) {
      if (this.combat.drawPile.length === 0) {
        if (this.combat.discardPile.length === 0) return;
        this.emit({ type: 'shuffle', order: this.rng.shuffle(this.combat.discardPile).map((c) => c.uid) });
      }
      const uids = this.combat.drawPile.slice(0, missing).map((c) => c.uid);
      this.emit({ type: 'cards', uids, from: 'draw', to: 'hand' });
      missing -= uids.length;
    }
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

  private applyDamage(target: FighterState, amount: number, hitIndex = 0): void {
    if (target.hp <= 0) return;
    const onPlayer = this.isPlayer(target);
    let modifiedAmount = amount;

    // Vulnerable multiplier
    const vuln = this.statusValue(target, 'vulnerable');
    if (vuln > 0) modifiedAmount += Math.ceil(amount * 0.5 * vuln);

    // INTERRUPT_MASK relic: reduce player damage by 2
    if (onPlayer && this.hasRelic('interrupt_mask')) {
      modifiedAmount = Math.max(0, modifiedAmount - 2);
    }

    const absorbed = Math.min(target.armor, modifiedAmount);
    const net = this.emitHit(target, modifiedAmount, absorbed, hitIndex);

    if (onPlayer) {
      this.run.stats.totalDamageTaken += net;
      this.runPlayerDamageGuards(target);
    } else {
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
        this.run.stats.enemiesDefeated += 1;
        if (this.hasRelic('core_dump')) {
          this.run.cycles += 4;
          this.pushLog('CORE_DUMP :: +4 cycles salvaged.');
        }
      }
    } else if (!onPlayer) {
      this.checkPhase2Transition(target, this.templateFor(target));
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
    this.emit({
      type: 'status',
      target: target.uid,
      status: kind,
      value: Math.min(cap, (current?.value ?? 0) + value),
      duration: Math.max(current?.duration ?? 0, duration),
    });
    if (kind === 'shieldBreak') this.setArmor(target, 0);
    if (!this.isPlayer(target) && this.run.moduleId === 'wireguard') {
      this.withActor(null, { kind: 'module', id: 'wireguard' }, () => this.setArmor(this.player, this.player.armor + 1));
    }
    this.pushLog(`${this.label(target)} :: ${formatStatus(kind, value, duration)}.`);
  }

  private setStatuses(target: FighterState, statuses: StatusInstance[], removed: StatusKind[]): void {
    this.emit({ type: 'statuses', target: target.uid, statuses, removed });
  }

  private applyStartOfTurnStatuses(target: FighterState): void {
    const burn = this.statusValue(target, 'burn');
    if (burn > 0) {
      const tick = burn + (!this.isPlayer(target) && this.hasRelic('fuzzer') ? 2 : 0);
      this.withActor(null, { kind: 'status', id: 'burn' }, () => this.applyDamage(target, tick));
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

  private expireStatuses(target: FighterState): void {
    if (!target.statuses.some((s) => s.kind !== 'regen')) return;
    const counted = target.statuses.map((s) => (s.kind === 'regen' ? s : { ...s, duration: s.duration - 1 }));
    const expired = counted.filter((s) => s.duration <= 0).map((s) => s.kind);
    this.setStatuses(target, counted.filter((s) => s.duration > 0), expired);
    if (expired.length > 0) this.pushLog(`${this.label(target)} status clear :: ${expired.map(formatStatusLabel).join(', ')}.`);
  }

  // ── Field effects ──────────────────────────────────────────────────────────

  private getFieldAddress(pos: HexPos): FieldAddress | null {
    return FIELD_CELLS.find((fc) => sameHex(fc.pos, pos))?.address ?? null;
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

  private applyFieldEffectsForPlayer(): void {
    this.triggerField(this.player, (address) => {
      if (address === '0xFF') {
        this.applyDamage(this.player, 10);
        this.pushLog('Field 0xFF OVERFLOW :: -10 HP burn per turn.');
      }
      if (address === '0x00') {
        this.pushLog('Field 0x00 NULL :: null pointer zone — 25% card fail this turn.');
      }
    });
  }

  private applyPlayerFieldEntryEffects(): void {
    this.triggerField(this.player, (address) => {
      if (address === '0x0D') {
        this.heal(this.player, 2);
        this.pushLog('Field 0x0D CR :: +2 HP on entry.');
        for (const e of this.enemies.filter((en) => en.hp > 0)) {
          this.pushEnemy(e, 1);
          this.pushLog(`Field 0x0D CR :: ${e.name} pushed to ${this.formatPos(e.position)}.`);
        }
      }
      if (address === '0x0A') {
        if (!this.hasStatus(this.player, 'root')
          && this.stepFighter(this.player, 'step', this.defaultFoe.position, this.livingEnemyHexes())) {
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
          this.applyDamage(enemy, 8);
          this.pushLog(`Field 0xFF OVERFLOW :: ${enemy.name} overflows — 8 damage.`);
          break;
        case '0x0D':
          if (how === 'push' && !this.hasStatus(enemy, 'root')) {
            this.pushEnemy(enemy, 1);
            this.pushLog(`Field 0x0D CR :: ${enemy.name} bounced to ${this.formatPos(enemy.position)}.`);
          }
          break;
        case '0x0A':
          if (!this.hasStatus(enemy, 'root') && this.stepFighter(enemy, 'pull', this.player.position, this.occupiedHexes(enemy))) {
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
          if (this.rng.float() < 0.25) {
            this.pushLog(`Field 0x00 NULL PTR :: ${enemy.name} dereferenced.`);
            this.queueEnemySkip();
          }
          break;
      }
    });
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

  private movePlayerTo(path: HexPos[]): void {
    this.moveFighter(this.player, 'jump', path);
    this.pushLog(`Jump complete :: moved to ${this.formatPos(this.player.position)}.`);
    this.applyPlayerFieldEntryEffects();
  }

  // ── Card playability ───────────────────────────────────────────────────────

  private evaluateCardPlayability(card: CardDefinition): CardPlayability {
    if (this.player.hp <= 0 || this.enemies.every((e) => e.hp <= 0)) {
      return { canPlay: false, reason: 'combat is over' };
    }

    const isHighBit = this.isPlayerOnField('0x80');
    let actualCost = isHighBit ? card.cost * 2 : card.cost;
    if (this.combat.firstCardThisRound && this.hasRelic('branch_predictor')) actualCost = Math.max(0, actualCost - 1);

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

    if (this.combat.enemySkipTurns > 0) return 'INTERRUPTED :: skip next turn';

    switch (this.currentEnemyTemplate.behavior) {
      case 'collector': return this.computeCollectorIntent(p2);
      case 'panicker':  return this.computePanickerIntent(p2);
      case 'pattern':   return this.computePatternIntent();
      case 'scheduler': {
        const interval = p2 ? 3 : 5;
        const dmg = this.dm(p2 ? 14 : 9);
        if (this.combat.round % interval === 0 && this.enemy.cpu >= 3) return `SCHEDULED_TASK :: ${dmg} damage${p2tag}`;
        if (distance > 1) return this.walkIntent(p2);
        if (this.enemy.cpu >= 2) return `HOURLY :: ${this.dm(p2 ? 9 : 6)} damage${p2tag}`;
        return `BUFFER :: ${this.armorIntent(p2 ? 3 : 2)}`;
      }
      case 'sentinel': {
        // The player's debuffs lose one turn before the enemy acts, so a last-turn mark is gone by then.
        const marked = this.player.statuses.some((s) => s.kind === 'vulnerable' && s.duration > 1);
        if (!marked && distance <= 3 && this.enemy.cpu >= 2) return `SCAN :: apply vulnerable${p2tag}`;
        if (distance <= 2 && this.enemy.cpu >= 3) return `QUARANTINE :: ${this.dm(p2 ? 7 : 4)} dmg + root${p2 ? ' + shieldBreak' : ''}`;
        if (distance > 2) return this.walkIntent(p2);
        return `BARRIER :: ${this.armorIntent(p2 ? 5 : 3)}`;
      }
      default: return 'IDLE';
    }
  }

  private armorIntent(amount: number): string {
    return this.hasStatus(this.enemy, 'shieldBreak') ? 'armor denied (shield break)' : `gain ${amount} armor`;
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
    const full = this.dm(Math.min(this.combat.round * (p2 ? 3 : 2), p2 ? 30 : 20));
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
      if (this.combat.enemySkipTurns > 0) intents.push('HALTED :: skip cycle');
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
    this.stepFighter(this.enemy, 'step', this.player.position, this.occupiedHexes(this.enemy));
    this.applyEnemyFieldEntryEffects(this.enemy, 'step');
    return true;
  }

  // ── Creation helpers ───────────────────────────────────────────────────────

  private createPlayer(): FighterState {
    const mod = MODULES.find((m) => m.id === this.run.moduleId) ?? MODULES[0];
    const cpuBonus = (this.hasRelic('overclock_chip') ? 2 : 0) + (this.hasRelic('memory_leak') ? 1 : 0);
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
      cpu,
      cpuMax: cpu,
      position: { ...this.playerStart },
      statuses: [],
      stackCount: 0,
    };
  }

  // ── Relic helpers ──────────────────────────────────────────────────────────

  private hasRelic(id: RelicId): boolean {
    return this.run.relics.some((r) => r.id === id);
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
}

/** The registered main enemy, or the first one for unknown ids. */
function mainEnemy(id?: string): EnemyTemplate {
  return ENEMIES.find((e) => e.id === id) ?? ENEMIES[0];
}

function createEnemy(uid: string, template: EnemyTemplate, hpMul: number, position = template.position): FighterState {
  const hp = Math.round(template.hp * hpMul);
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
  };
}

function clampAscension(level: number): number {
  return Math.max(0, Math.min(MAX_ASCENSION, Math.floor(level)));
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
