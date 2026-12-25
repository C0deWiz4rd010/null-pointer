import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { EventBody, GameEvent } from '../src/game/combat/events';
import { simulateRun } from '../src/game/sim/simulate';
import { CARD_MS, ENEMY_PHASE_MS, VICTORY_MS, Playback, buildTimeline, isPlaySpeed } from '../src/ui/timeline';

let seq = 0;
const ev = (body: EventBody, actor: string | null = 'e1'): GameEvent => ({ ...body, seq: (seq += 1), actor, cause: { kind: 'enemy', id: 'x' } });
const at = { q: 0, r: 0 };
const hit = (target: string, hitIndex = 0) => ev({ type: 'hit', target, at, raw: 3, blocked: 0, net: 3, hitIndex, hpAfter: 5, armorAfter: 0 });
const cpu = () => ev({ type: 'cpu', target: 'p', delta: -1, cpuAfter: 1 });
const total = (beats: Array<{ ms: number }>) => beats.reduce((s, b) => s + b.ms, 0);

describe('buildTimeline', () => {
  test('keeps every event once and in order, for all turns of real runs', () => {
    class Recorder extends CombatSystem {
      private checkAll(limit: number): void {
        const events = this.takeEvents();
        for (const speed of [0, 1, 2] as const) {
          const beats = buildTimeline(events, limit, speed);
          expect(beats.flatMap((b) => b.events)).toEqual(events);
          // The last blow of a won fight is drawn out on top of that.
          const finale = events.some((e) => e.type === 'end' && e.outcome === 'victory') ? VICTORY_MS : 0;
          expect(total(beats)).toBeLessThanOrEqual((speed === 0 ? 0 : (limit + finale) / speed) + 0.001);
        }
      }
      override playCard(ref: string, hex?: { q: number; r: number }): void { this.takeEvents(); super.playCard(ref, hex); this.checkAll(CARD_MS); }
      override endTurn(): void { this.takeEvents(); super.endTurn(); this.checkAll(ENEMY_PHASE_MS); }
    }
    for (const id of ['netfilter', 'bpf']) simulateRun(id, 'timeline', undefined, new Recorder());
  });

  test('only the last beat of a won fight is drawn out, and never when the game runs at once', () => {
    const events = [hit('e1'), ev({ type: 'end', outcome: 'victory' }, null)];
    const last = (list: GameEvent[], speed: 0 | 1 | 2) => buildTimeline(list, 5000, speed).at(-1)!.ms;
    const plain = last([hit('e1'), ev({ type: 'end', outcome: 'defeat' }, null)], 1);
    expect(last(events, 1)).toBe(plain + VICTORY_MS);
    expect(last(events, 2)).toBe((plain + VICTORY_MS) / 2);
    expect(last(events, 0)).toBe(0);
  });

  test('without effects there is no slow motion to wait for', () => {
    const events = [hit('e1'), ev({ type: 'end', outcome: 'victory' }, null)];
    expect(total(buildTimeline(events, 5000, 1, false))).toBe(total(buildTimeline(events, 5000, 1)) - VICTORY_MS);
  });

  test('silent events share a beat with their neighbour', () => {
    const beats = buildTimeline([cpu(), hit('p'), cpu(), hit('p', 1)], 5000);
    expect(beats.map((b) => b.events.map((e) => e.type))).toEqual([['cpu', 'hit', 'cpu'], ['hit']]);
  });

  test('a new round starts after the last blow, not together with it', () => {
    const beats = buildTimeline([hit('p'), ev({ type: 'round', round: 2, armorKept: 0 }, null), cpu()], 5000);
    expect(beats.map((b) => b.events.map((e) => e.type))).toEqual([['hit'], ['round', 'cpu']]);
  });

  test('a blast hits everyone at once, a combo hits one after the other', () => {
    expect(buildTimeline([hit('e1'), hit('e2')], 5000)).toHaveLength(1);
    expect(buildTimeline([hit('p', 0), hit('p', 1), hit('p', 2)], 5000)).toHaveLength(3);
  });

  test('nothing to show, nothing to wait for', () => {
    expect(buildTimeline([], 1000)).toEqual([]);
    expect(isPlaySpeed(2)).toBe(true);
    expect(isPlaySpeed(3)).toBe(false);
  });
});

describe('Playback', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const play = (events: GameEvent[]) => {
    const shown: Array<{ n: number; rushed: boolean }> = [];
    const onDone = vi.fn();
    const playback = new Playback();
    playback.start(buildTimeline(events, 5000), { onBeat: (e, rushed) => shown.push({ n: e.length, rushed }), onDone });
    return { shown, onDone, playback };
  };

  test('shows beats one by one and reports the end after the last pause', () => {
    const { shown, onDone, playback } = play([hit('p'), hit('p', 1)]);
    expect(shown).toHaveLength(1);
    vi.advanceTimersByTime(260);
    expect(shown).toHaveLength(2);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(140);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(playback.active).toBe(false);
  });

  test('skipping shows the rest at once, marked as rushed, and ends exactly once', () => {
    const { shown, onDone, playback } = play([hit('p'), hit('p', 1), hit('p', 2)]);
    playback.finish();
    playback.finish();
    vi.runAllTimers();
    expect(shown).toEqual([{ n: 1, rushed: false }, { n: 2, rushed: true }]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('a pressed button holds the next beat back, releasing it goes on', () => {
    const { shown, onDone, playback } = play([hit('p'), hit('p', 1)]);
    playback.hold();
    vi.advanceTimersByTime(5000);
    expect(shown).toHaveLength(1);
    playback.release();
    expect(shown).toHaveLength(2);
    vi.runAllTimers();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('finishing while held ends the timeline once', () => {
    const { shown, onDone, playback } = play([hit('p'), hit('p', 1)]);
    playback.hold();
    vi.advanceTimersByTime(5000);
    playback.finish();
    playback.release();
    vi.runAllTimers();
    expect(shown).toHaveLength(2);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('cancel drops the rest silently', () => {
    const { shown, onDone, playback } = play([hit('p'), hit('p', 1)]);
    playback.cancel();
    vi.runAllTimers();
    expect(shown).toHaveLength(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('an empty timeline is done immediately', () => {
    const { onDone } = play([]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
