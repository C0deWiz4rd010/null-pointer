import type { FieldAddress, StatusInstance, StatusKind } from '../cards/types';
import type { HexPos } from '../grid/HexGrid';
import type { EnemyPlan, IntentKind } from './enemyPlans';
import { cloneFighter, type CombatState, type DeckCard, type FieldCellDef, type FighterState } from './state';

/**
 * Everything visible that happens in a fight, in order.
 *
 * Events are not a protocol written next to the rules: the engine changes fighters, piles and the
 * round only by applying an event. So "old state + events = new state" holds, and a view can replay
 * a turn step by step with the same `applyEvent`.
 */

/** What made something happen. */
export interface Cause {
  kind: 'card' | 'enemy' | 'status' | 'field' | 'relic' | 'module' | 'heap' | 'rule';
  /** Card id, enemy id, status kind, field address, relic id, module id, kind of service or name of the rule. */
  id: string;
}

/** `lunge`: an enemy closes in as part of its attack. */
export type MoveKind = 'step' | 'lunge' | 'jump' | 'push' | 'pull';

export type Pile = 'draw' | 'hand' | 'discard' | 'heap' | 'gone';

export type EventBody =
  /** A card leaves the hand and starts to act. */
  | { type: 'card'; uid: string; cardId: string; to: 'discard' | 'heap' | 'gone' }
  /** The played card had no effect (field 0x00). */
  | { type: 'fizzle'; uid: string; cardId: string }
  /** The enemy side begins to act: its armor drops. */
  | { type: 'enemyPhase' }
  /** Enemies were halted and do not act. */
  | { type: 'halted' }
  /** An enemy decided what it does next. */
  | { type: 'plan'; target: string; plan: EnemyPlan }
  /** An enemy starts its action. */
  | { type: 'action'; target: string; label: string; kind: IntentKind; /** Meant for the player (and can miss). */ aimed: boolean; /** It goes on to the next entry of its action list. */ advances: boolean }
  | { type: 'hit'; target: string; at: HexPos; raw: number; blocked: number; net: number; hitIndex: number; hpAfter: number; armorAfter: number }
  | { type: 'heal'; target: string; at: HexPos; amount: number; hpAfter: number }
  | { type: 'move'; target: string; how: MoveKind; /** All hexes from start to end. */ path: HexPos[] }
  | { type: 'armor'; target: string; delta: number; armorAfter: number }
  /** Shield break turned armor away. */
  | { type: 'armorDenied'; target: string; amount: number }
  | { type: 'cpu'; target: string; delta: number; cpuAfter: number }
  | { type: 'stack'; target: string; delta: number; stackAfter: number }
  /** A status was applied or refreshed; value and duration are the new totals. */
  | { type: 'status'; target: string; status: StatusKind; value: number; duration: number }
  /** Statuses counted down or were removed. */
  | { type: 'statuses'; target: string; statuses: StatusInstance[]; removed: StatusKind[] }
  | { type: 'cards'; uids: string[]; from: Pile; to: Pile }
  /** The discard pile became the draw pile, in this order. */
  | { type: 'shuffle'; order: string[] }
  /** A fighter entered (or started its turn on) a special hex. */
  | { type: 'field'; target: string; address: FieldAddress }
  | { type: 'phase'; target: string }
  /** The countdown of an enemy changed, or ended for good (null). */
  | { type: 'timer'; target: string; rounds: number | null }
  /** Somebody appears on the board: a copy, or a dead enemy that stands up again under its old uid. */
  | { type: 'spawn'; target: string; how: 'fork' | 'revive'; fighter: FighterState }
  | { type: 'death'; target: string; at: HexPos }
  /** The attack found nobody. */
  | { type: 'miss'; target: string }
  /** The player used the ability of the module. */
  | { type: 'ability'; moduleId: string }
  /** The DROP rules on the board changed. */
  | { type: 'drops'; drops: HexPos[] }
  /** Special hexes, walls or holes changed; all lists are the new totals. */
  | { type: 'board'; zones: readonly FieldCellDef[]; walls: readonly HexPos[]; holes: readonly HexPos[]; falling: HexPos | null }
  /** The player's next round begins: the player's CPU refills and armor drops to `armorKept` at most. */
  | { type: 'round'; round: number; armorKept: number }
  | { type: 'end'; outcome: 'victory' | 'defeat' };

export type GameEvent = EventBody & {
  seq: number;
  /** Uid of the fighter who did it; null for statuses, fields and rules. */
  actor: string | null;
  cause: Cause;
};

export type GameEventOf<T extends EventBody['type']> = Extract<GameEvent, { type: T }>;

/** The part of the combat state that events describe. */
export type EventView = Pick<CombatState, 'player' | 'enemies' | 'round' | 'drawPile' | 'hand' | 'discardPile' | 'heap' | 'plans' | 'drops' | 'zones' | 'walls' | 'holes' | 'falling'>;

export function findFighter(view: EventView, uid: string): FighterState {
  const found = uid === view.player.uid ? view.player : view.enemies.find((e) => e.uid === uid);
  if (!found) throw new Error(`No fighter ${uid}`);
  return found;
}

const PILES = { draw: 'drawPile', hand: 'hand', discard: 'discardPile', heap: 'heap' } as const;

function moveCards(view: EventView, uids: string[], from: Pile, to: Pile): void {
  if (from === 'gone') return;
  const source = view[PILES[from]];
  const moved: DeckCard[] = [];
  for (const uid of uids) {
    const at = source.findIndex((c) => c.uid === uid);
    if (at !== -1) moved.push(...source.splice(at, 1));
  }
  if (to !== 'gone') view[PILES[to]].push(...moved);
}

/** Applies one event to the state (in place). The only place where a fight changes these values. */
export function applyEvent(view: EventView, event: EventBody): void {
  switch (event.type) {
    case 'card':
      moveCards(view, [event.uid], 'hand', event.to);
      break;
    case 'cards':
      moveCards(view, event.uids, event.from, event.to);
      break;
    case 'shuffle': {
      const all = new Map(view.discardPile.map((c) => [c.uid, c]));
      view.drawPile = event.order.flatMap((uid) => all.get(uid) ?? []);
      view.discardPile = view.discardPile.filter((c) => !event.order.includes(c.uid));
      break;
    }
    case 'enemyPhase':
      for (const e of view.enemies) if (e.hp > 0) e.armor = 0;
      break;
    case 'round':
      view.round = event.round;
      view.player.armor = Math.min(view.player.armor, event.armorKept);
      view.player.cpu = view.player.cpuMax;
      break;
    case 'hit': {
      const f = findFighter(view, event.target);
      f.hp = event.hpAfter;
      f.armor = event.armorAfter;
      break;
    }
    case 'heal': findFighter(view, event.target).hp = event.hpAfter; break;
    case 'move': findFighter(view, event.target).position = { ...event.path[event.path.length - 1] }; break;
    case 'armor': findFighter(view, event.target).armor = event.armorAfter; break;
    case 'cpu': findFighter(view, event.target).cpu = event.cpuAfter; break;
    case 'stack': findFighter(view, event.target).stackCount = event.stackAfter; break;
    case 'status': {
      const f = findFighter(view, event.target);
      const next = { kind: event.status, value: event.value, duration: event.duration };
      const known = f.statuses.some((s) => s.kind === event.status);
      f.statuses = known ? f.statuses.map((s) => (s.kind === event.status ? next : s)) : [...f.statuses, next];
      break;
    }
    case 'statuses': findFighter(view, event.target).statuses = event.statuses.map((s) => ({ ...s })); break;
    case 'plan': view.plans = { ...view.plans, [event.target]: event.plan }; break;
    case 'board': view.zones = event.zones; view.walls = event.walls; view.holes = event.holes; view.falling = event.falling; break;
    case 'drops': view.drops = event.drops; break;
    case 'phase': findFighter(view, event.target).phaseTwo = true; break;
    case 'action': if (event.advances) findFighter(view, event.target).patternStep += 1; break;
    case 'timer': findFighter(view, event.target).timer = event.rounds; break;
    case 'spawn': {
      const at = view.enemies.findIndex((e) => e.uid === event.target);
      view.enemies.splice(at === -1 ? view.enemies.length : at, 1, cloneFighter(event.fighter));
      break;
    }
    // Announcements without a state change of their own.
    case 'ability':
    case 'fizzle':
    case 'halted':
    case 'miss':
    case 'armorDenied':
    case 'field':
    case 'death':
    case 'end':
      break;
  }
}
