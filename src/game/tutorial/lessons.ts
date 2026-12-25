import { cardById } from '../cards/cardById';
import { CombatSystem, type CombatSnapshot } from '../combat/CombatSystem';
import type { GameEvent } from '../combat/events';
import type { Member } from '../data/encounters';
import type { HexPos } from '../grid/HexGrid';

/** `failed`: the lesson has to start over. */
export type LessonState = 'playing' | 'done' | 'failed';

/** What a lesson points at until the player has done it. */
export type LessonAnchor = 'board' | 'hand' | 'endTurn' | 'ability' | 'enemies';

/** A tiny fight about one idea. The texts live in the i18n dictionaries under `les.<id>.…`. */
export interface Lesson {
  id: 'dodge' | 'attack' | 'armor' | 'push' | 'stack' | 'rule';
  moduleId: string;
  /** The whole deck. It is never more than a hand, so every round brings the same cards. */
  cards: readonly string[];
  player: HexPos;
  enemy: Member;
  /** Says how it went, from what just happened. */
  judge: (events: readonly GameEvent[], now: CombatSnapshot) => LessonState;
  anchor: (now: CombatSnapshot) => LessonAnchor;
}

const hurt = (events: readonly GameEvent[], uid: string): boolean => events.some((e) => e.type === 'hit' && e.target === uid && e.net > 0);

/** Lessons about the enemy's turn: they are over with the round, and it must not have cost any HP. */
function unharmed(events: readonly GameEvent[], now: CombatSnapshot): LessonState {
  if (hurt(events, now.player.uid)) return 'failed';
  return events.some((e) => e.type === 'round') ? 'done' : 'playing';
}

function beaten(now: CombatSnapshot): LessonState {
  if (now.combatOutcome === 'ongoing') return 'playing';
  return now.combatOutcome === 'victory' ? 'done' : 'failed';
}

/** Done as soon as `found` shows up in what happened. The enemy can take more than one try, but not die of something else. */
const seen = (found: (events: readonly GameEvent[]) => boolean) => (events: readonly GameEvent[], now: CombatSnapshot): LessonState =>
  (found(events) ? 'done' : now.combatOutcome === 'ongoing' ? 'playing' : 'failed');

export const LESSONS: readonly Lesson[] = [
  {
    id: 'dodge',
    moduleId: 'netfilter',
    cards: [],
    player: { q: 0, r: 1 },
    enemy: { id: 'fork-bomb', at: [0, 0] },
    judge: unharmed,
    anchor: (now) => (now.stepCost > 0 ? 'endTurn' : 'board'),
  },
  {
    id: 'attack',
    moduleId: 'netfilter',
    cards: ['OP-001', 'OP-001', 'OP-002', 'OP-016'], // MOV, MOV, ADD, CALL
    player: { q: 0, r: 2 },
    enemy: { id: 'proc-leak', hp: 1 / 3, at: [0, 0] },
    judge: (_events, now) => beaten(now),
    anchor: () => 'hand',
  },
  {
    id: 'armor',
    moduleId: 'netfilter',
    cards: ['OP-033', 'SC-033', 'DP-025', 'OP-001'], // CLC, renice, ASLR, MOV
    player: { q: 0, r: 2 },
    enemy: { id: 'cron-d', dmg: 1.6, at: [0, 1] },
    judge: unharmed,
    anchor: (now) => (now.player.armor > 0 ? 'endTurn' : 'enemies'),
  },
  {
    id: 'push',
    moduleId: 'netfilter',
    cards: ['OP-036', 'OP-036', 'DP-004'], // XCHG, XCHG, 0x0D
    player: { q: 0, r: 0 },
    enemy: { id: 'cron-d', at: [0, 1] },
    judge: seen((events) => events.some((e) => e.type === 'hit' && e.cause.id === 'collision')),
    // Out of reach: walk first.
    anchor: (now) => (now.enemy.position.r - now.player.position.r > 1 ? 'board' : 'hand'),
  },
  {
    id: 'stack',
    moduleId: 'nvidia',
    cards: ['OP-006', 'EX-029', 'OP-007'], // PUSH, STACK_SMASH, POP
    player: { q: 0, r: 2 },
    enemy: { id: 'proc-leak', hp: 0.7, at: [0, 1] },
    judge: (_events, now) => beaten(now),
    anchor: () => 'hand',
  },
  {
    id: 'rule',
    moduleId: 'netfilter',
    cards: ['OP-036', 'OP-036', 'OP-001'], // XCHG, XCHG, MOV
    player: { q: 0, r: 2 },
    enemy: { id: 'cron-d', at: [0, 1] },
    // Rules vanish when they go off; setting one hurts nobody.
    judge: seen((events) => events.some((e, i) => e.type === 'drops' && events[i + 1]?.type === 'hit')),
    anchor: (now) => (now.drops.length === 0 ? 'ability' : 'hand'),
  },
];

/** The fight of a lesson: an engine of its own, so a run in progress is not touched. */
export function createLesson(lesson: Lesson): CombatSystem {
  const combat = new CombatSystem({ seed: `lesson-${lesson.id}`, moduleId: lesson.moduleId, deck: lesson.cards.map(cardById), members: [lesson.enemy], playerStart: lesson.player });
  // The special hexes come later: a lesson is about one thing.
  const state = combat.capture();
  state.combat.zones = [];
  combat.load(state);
  combat.takeEvents();
  return combat;
}
