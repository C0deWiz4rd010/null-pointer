import type { CardDefinition, CardEffectType, ServiceKind } from '../cards/types';
import { CombatSystem, type CombatSnapshot } from '../combat/CombatSystem';
import { CACHE_EVENT, cardPickOf, type EventEffect } from '../data/events';
import type { RelicId } from '../data/relics';
import { MODULES } from '../run/modules';
import { sameHex } from '../grid/HexGrid';
import { playRoundByPosition } from './positionBot';

export interface RunResult {
  moduleId: string;
  seed: string;
  won: boolean;
  /** Encounters fully cleared (0-4). */
  cleared: number;
  /** Rounds spent per cleared encounter. */
  rounds: number[];
  /** HP lost per encounter (including the fatal one). */
  hpLost: number[];
  /** Enemy actions aimed at the player, and how many of them found nobody. */
  aimed: number;
  missed: number;
  /** The bot ran out of rounds without winning or losing. Counts as not won. */
  stalled: boolean;
  /** Hands dealt, and how many of them could be played in full. */
  hands: number;
  fullHands: number;
}

export type BotKind = 'greedy' | 'position';

export interface ModuleSummary {
  moduleId: string;
  runs: number;
  winRate: number;
  avgCleared: number;
  avgRounds: number;
  avgHpLostPerFight: number;
  /** Share of enemy actions the player got out of the way of. */
  dodged: number;
  /** Share of runs that ended undecided, see `RunResult.stalled`. */
  stalled: number;
  /** Share of hands the CPU pays for completely. High means there is nothing to choose. */
  fullHands: number;
}

const MAX_ROUNDS = 40;

/** Sees the state right before every end of turn and after every fight. */
export type TurnObserver = (snapshot: CombatSnapshot) => void;

/** Rough worth of a service over a whole fight. */
const SERVICE_VALUE: Record<ServiceKind, number> = { kworker: 24, swapd: 7, oom_killer: 12, atd: 20, inotify: 8, cpuidle: 16 };

/** Rough worth of one point of the effects that only modules have. */
const MODULE_VALUE: Partial<Record<CardEffectType, number>> = {
  setDrop: 8, armorPerDrop: 1.5, fireDrops: 1.5, damagePerArmor: 14, armorDouble: 0.5, healLoss: 0.6, armorPerStack: 2.5, swap: 2, burnNow: 8, reroll: 2, armorByRoll: 1.1, recall: 4,
};

function cardValue(card: CardDefinition): number {
  let v = card.service ? SERVICE_VALUE[card.service.kind] : 0;
  for (const e of card.effects) {
    if (e.type === 'damage') v += e.value * 2;
    else if (e.type === 'applyStatus') v += e.value * 2;
    else if (e.type === 'armor') v += e.value;
    else if (e.type === 'heal') v += e.value * 0.8;
    else if (e.type === 'draw' || e.type === 'gainCpu') v += 3;
    else if (e.type === 'damagePerStack') v += e.value * 5;
    else v += e.value * (MODULE_VALUE[e.type] ?? 0) || 1;
  }
  return v / Math.max(1, card.cost);
}

/** Plays the best-valued cards at the main enemy and ignores the board. */
function playRoundGreedily(combat: CombatSystem): void {
  let progress = true;
  while (progress) {
    progress = false;
    const snap = combat.snapshot();
    if (snap.combatOutcome !== 'ongoing') return;
    const boss = snap.enemy.hp > 0 ? snap.enemy : snap.enemies.find((e) => e.hp > 0)!;
    const hurt = snap.player.hp < snap.player.maxHp * 0.5;
    const hand = [...snap.hand].sort((a, b) => {
      const ba = hurt && a.effects.some((e) => e.type === 'armor' || e.type === 'heal') ? 100 : 0;
      const bb = hurt && b.effects.some((e) => e.type === 'armor' || e.type === 'heal') ? 100 : 0;
      return bb + cardValue(b) - (ba + cardValue(a));
    });
    const dist = snap.grid.distance(snap.player.position, boss.position);
    const canStrike = hand.some((c) => {
      if (c.target !== 'enemy' && c.target !== 'aoe') return false;
      const r = c.range ?? { min: 1, max: 1 };
      return snap.playability[c.id]?.canPlay && dist >= r.min && dist <= r.max;
    });
    for (const card of hand) {
      if (!snap.playability[card.id]?.canPlay) continue;
      combat.selectCard(card.id);
      const targets = combat.snapshot().validTargetHexes;
      const needsTarget = combat.needsTarget(card);
      let hex = undefined;
      if (needsTarget) {
        if (targets.length === 0) continue;
        if (card.effects.some((e) => e.type === 'moveSelf')) {
          // Only move when out of melee reach; step toward the boss.
          if (canStrike || dist <= 1) continue;
          hex = [...targets].sort((a, b) => snap.grid.distance(a, boss.position) - snap.grid.distance(b, boss.position))[0];
        } else {
          hex = targets.find((t) => sameHex(t, boss.position)) ?? targets[0];
        }
      }
      const before = snap.runStats.totalCardsPlayed;
      combat.playCard(card.uid, hex);
      const after = combat.snapshot();
      if (after.runStats.totalCardsPlayed !== before || after.combatOutcome !== 'ongoing') {
        progress = true;
        break;
      }
    }
  }
}

/** Plays one combat to its end. */
export function playCombat(combat: CombatSystem, onTurn?: TurnObserver, bot: BotKind = 'greedy', onHand?: (state: ReturnType<CombatSystem['peek']>) => void): void {
  const playRound = bot === 'greedy' ? playRoundGreedily : playRoundByPosition;
  for (let guard = 0; guard < MAX_ROUNDS; guard += 1) {
    if (combat.snapshot().combatOutcome !== 'ongoing') return;

    onHand?.(combat.peek());
    playRound(combat);
    const end = combat.snapshot();
    if (end.combatOutcome !== 'ongoing') return;
    onTurn?.(end);
    combat.endTurn();
  }
}

/** Spend cycles in a shop: heal when hurt, otherwise the best-value affordable card. */
function visitShop(combat: CombatSystem): void {
  for (let guard = 0; guard < 6; guard += 1) {
    const snap = combat.snapshot();
    const stock = combat.openShop();
    const hurt = snap.player.hp < snap.player.maxHp * 0.6;
    const options = stock
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.price <= snap.cycles && (item.kind === 'card' || item.kind === 'relic' || (item.kind === 'heal' && hurt)));
    if (options.length === 0) return;
    options.sort((a, b) => {
      const va = a.item.kind === 'card' ? cardValue(a.item.card) : 100;
      const vb = b.item.kind === 'card' ? cardValue(b.item.card) : 100;
      return vb - va;
    });
    combat.buyShopItem(options[0].index);
  }
}

/** Boss relics from the one the bots get the most out of to the least. */
const BOSS_RELIC_ORDER: readonly RelicId[] = ['root_shell', 'golden_image', 'bare_metal', 'tainted_kernel', 'overcommit', 'huge_pages', 'preempt_rt', 'open_port'];

/** Rough worth of what an event does, in HP. */
function eventValue(effects: readonly EventEffect[], missing: number): number {
  const worth = (e: EventEffect): number => {
    switch (e.type) {
      case 'heal': return Math.min(e.value, missing);
      case 'damage': return -e.value * (missing > 40 ? 2 : 1);
      case 'cycles': return e.value * 0.35;
      case 'maxHp': return e.value * 1.5;
      case 'addRelic': return 32;
      case 'addCard': return e.rarity === 'rare' ? 18 : e.rarity === 'common' ? 2 : 9;
      case 'chance': return (e.percent * eventValue(e.good, missing) + (100 - e.percent) * eventValue(e.bad, missing)) / 100;
      default: return 13;
    }
  };
  return effects.reduce((sum, e) => sum + worth(e), 0);
}

function visitEvent(combat: CombatSystem): void {
  const { player } = combat.snapshot();
  const [best] = combat.drawEvent().choices.filter((c) => combat.canChoose(c))
    .sort((a, b) => eventValue(b.effects, player.maxHp - player.hp) - eventValue(a.effects, player.maxHp - player.hp));
  const pick = cardPickOf(best);
  const cards = pick ? [...combat.cardsFor(pick)].sort((a, b) => cardValue(b) - cardValue(a)) : [];
  combat.applyEventEffects(best.effects, (pick === 'removeCard' ? cards[cards.length - 1] : cards[0])?.id);
}

/** Chooses a node index from the next floor's options. */
function chooseNode(combat: CombatSystem): number {
  const snap = combat.snapshot();
  const choices = snap.nextChoices;
  const hpFrac = snap.player.hp / snap.player.maxHp;
  const find = (type: string) => choices.findIndex((n) => n.type === type);
  if (hpFrac < 0.55 && find('rest') >= 0) return find('rest');
  if (snap.cycles >= 70 && find('shop') >= 0) return find('shop');
  if (find('cache') >= 0) return find('cache');
  if (hpFrac > 0.75 && find('elite') >= 0) return find('elite');
  const fight = find('fight');
  if (fight >= 0) return fight;
  const boss = find('boss');
  if (boss >= 0) return boss;
  return Math.max(0, choices.findIndex((n) => n.type !== 'elite'));
}

export function simulateRun(moduleId: string, seed: string, onTurn?: TurnObserver, combat = new CombatSystem(), bot: BotKind = 'greedy'): RunResult {
  // Same order as the app, so a seed plays out the same way in both.
  combat.setSeed(seed);
  combat.setAscension(0);
  combat.selectModule(moduleId);
  const result: RunResult = { moduleId, seed, won: false, cleared: 0, rounds: [], hpLost: [], aimed: 0, missed: 0, stalled: false, hands: 0, fullHands: 0 };

  for (let guard = 0; guard < 40; guard += 1) {
    const startHp = combat.snapshot().player.hp;
    playCombat(combat, onTurn, bot, ({ hand, player }) => {
      result.hands += 1;
      if (hand.reduce((cost, card) => cost + card.cost, 0) <= player.cpu) result.fullHands += 1;
    });
    for (const event of combat.takeEvents()) {
      if (event.type === 'action' && event.aimed) result.aimed += 1;
      if (event.type === 'miss') result.missed += 1;
    }
    const end = combat.snapshot();
    onTurn?.(end);
    result.hpLost.push(startHp - end.player.hp);
    result.stalled = end.combatOutcome === 'ongoing';
    if (end.combatOutcome !== 'victory') return result;
    result.cleared += 1;
    result.rounds.push(end.round);
    if (end.encounterNumber >= end.maxEncounters) {
      result.won = true;
      return result;
    }

    // Draft: take the best-valued offered card (and any relic).
    const items = combat.getDraftItems();
    const cards = items.flatMap((i) => (i.kind === 'card' ? [i.card] : []));
    const [relic] = items.flatMap((i) => (i.kind === 'relic' ? [i.relic] : [])).sort((a, b) => BOSS_RELIC_ORDER.indexOf(a.id) - BOSS_RELIC_ORDER.indexOf(b.id));
    if (relic) combat.addRelic(relic);
    const pick = [...cards].sort((a, b) => cardValue(b) - cardValue(a))[0];
    if (pick) combat.addCardToDeck(pick);

    // Walk the map until the next combat node.
    for (let step = 0; step < 6; step += 1) {
      const node = combat.enterNode(chooseNode(combat));
      if (!node) return result;
      if (node.enemyId) break;
      if (node.type === 'rest') combat.healPlayer(combat.restHealAmount());
      else if (node.type === 'shop') visitShop(combat);
      else if (node.type === 'event') visitEvent(combat);
      else if (node.type === 'cache') combat.applyEventEffects(CACHE_EVENT.choices[0].effects);
    }
  }
  return result;
}

export function simulateModule(moduleId: string, runs: number, bot: BotKind = 'greedy', seedPrefix = 'sim'): ModuleSummary {
  const results = Array.from({ length: runs }, (_, i) => simulateRun(moduleId, `${seedPrefix}-${moduleId}-${i}`, undefined, new CombatSystem(), bot));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    moduleId,
    runs,
    winRate: results.filter((r) => r.won).length / runs,
    avgCleared: avg(results.map((r) => r.cleared)),
    avgRounds: avg(results.flatMap((r) => r.rounds)),
    avgHpLostPerFight: avg(results.flatMap((r) => r.hpLost)),
    dodged: sum(results.map((r) => r.missed)) / Math.max(1, sum(results.map((r) => r.aimed))),
    stalled: results.filter((r) => r.stalled).length / runs,
    fullHands: sum(results.map((r) => r.fullHands)) / Math.max(1, sum(results.map((r) => r.hands))),
  };
}

export function simulateAll(runs: number, bot: BotKind = 'greedy'): ModuleSummary[] {
  return MODULES.map((m) => simulateModule(m.id, runs, bot));
}
