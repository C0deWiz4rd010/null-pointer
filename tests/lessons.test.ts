import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { HexPos } from '../src/game/grid/HexGrid';
import { LESSONS, createLesson, type Lesson, type LessonState } from '../src/game/tutorial/lessons';
import { t, type I18nKey } from '../src/i18n';

type Move = (c: CombatSystem) => void;
const play = (name: string): Move => (c) => {
  const { hand, enemy } = c.snapshot();
  const card = hand.find((x) => x.name === name);
  if (!card) throw new Error(`${name} is not in the hand`);
  c.playCard(card.uid, card.target === 'enemy' ? enemy.position : undefined);
};
const step = (q: number, r: number): Move => (c) => { c.stepTo({ q, r }); };
const ability = (hex: HexPos): Move => (c) => { c.useAbility(hex); };
const end: Move = (c) => { c.endTurn(); };

function run(lesson: Lesson, moves: Move[]): LessonState[] {
  const c = createLesson(lesson);
  return moves.map((move) => {
    move(c);
    return lesson.judge(c.takeEvents(), c.snapshot());
  });
}

const SOLUTIONS: Record<Lesson['id'], Move[]> = {
  dodge: [step(0, 2), end],
  attack: [step(0, 1), play('MOV'), play('MOV')],
  armor: [play('CLC'), play('renice'), end],
  push: [play('XCHG'), step(0, 1), play('XCHG')],
  stack: [play('PUSH'), play('STACK_SMASH'), play('POP')],
  rule: [ability({ q: 0, r: 0 }), play('XCHG')],
};

describe('lessons', () => {
  test.each(LESSONS.map((l) => [l.id, l] as const))('%s can be solved, and only the last move solves it', (id, lesson) => {
    const states = run(lesson, SOLUTIONS[id]);
    expect(states.at(-1)).toBe('done');
    expect(states.slice(0, -1).every((s) => s === 'playing')).toBe(true);
  });

  test('ending the turn unprepared fails the lessons about the enemy turn', () => {
    for (const id of ['dodge', 'armor'] as const) expect(run(LESSONS.find((l) => l.id === id)!, [end])).toEqual(['failed']);
  });

  test('armor from one card alone is not enough', () => {
    expect(run(LESSONS.find((l) => l.id === 'armor')!, [play('CLC'), end]).at(-1)).toBe('failed');
  });

  test('stepping away does not help against an enemy that follows, and it starts far enough away to show its arrows', () => {
    const lesson = LESSONS.find((l) => l.id === 'armor')!;
    const start = createLesson(lesson).snapshot();
    expect(start.grid.distance(start.player.position, start.enemy.position)).toBe(2);
    expect(start.stepTargets.length).toBeGreaterThan(0);
    for (const hex of start.stepTargets) expect(run(lesson, [step(hex.q, hex.r), end]).at(-1), JSON.stringify(hex)).toBe('failed');
  });

  test('cards that were not played stay in the hand, as the second lesson says', () => {
    const c = new CombatSystem({ seed: 'hand' });
    const before = c.snapshot().hand.map((card) => card.uid);
    c.endTurn();
    expect(c.snapshot().hand.map((card) => card.uid)).toEqual(expect.arrayContaining(before));
  });

  test('the passive of the module does not solve the lesson about its ability', () => {
    expect(run(LESSONS.find((l) => l.id === 'rule')!, [end])).toEqual(['playing']);
  });

  test('a lesson has one enemy, no special hexes and its whole deck in the hand', () => {
    for (const lesson of LESSONS) {
      const snap = createLesson(lesson).snapshot();
      expect(snap.enemies, lesson.id).toHaveLength(1);
      expect(snap.fieldCells, lesson.id).toEqual([]);
      expect(snap.hand.length, lesson.id).toBe(lesson.cards.length);
    }
  });

  test('every state of a lesson has its words, and touch screens are not told about keys', () => {
    for (const { id } of LESSONS) {
      for (const part of ['title', 'body', 'touch', 'done', 'failed']) expect(t(`les.${id}.${part}` as I18nKey), `${id}.${part}`).not.toMatch(/^les\./);
      expect(t(`les.${id}.touch` as I18nKey)).not.toMatch(/\[|click|point at/i);
    }
  });
});
