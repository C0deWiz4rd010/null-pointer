import type { GameEvent } from '../game/combat/events';
import type { EngineState } from '../game/combat/state';

/**
 * Spreads the events of one command over time. The engine is long done when a timeline plays;
 * only the picture catches up, beat by beat.
 */
export interface Beat {
  /** Shown at the same moment, in order. */
  events: GameEvent[];
  /** Pause until the next beat. */
  ms: number;
}

/** 0 shows everything at once. */
export type PlaySpeed = 0 | 1 | 2;

export const isPlaySpeed = (v: unknown): v is PlaySpeed => v === 0 || v === 1 || v === 2;

/** Longest time a command may take on screen at normal speed. */
export const ENEMY_PHASE_MS = 1800;
export const CARD_MS = 900;
/** The last blow of a won fight is drawn out: this comes on top of any limit. */
export const VICTORY_MS = 750;

const HOLD: Record<GameEvent['type'], number> = {
  card: 90,
  ability: 200,
  drops: 0,
  board: 220,
  fizzle: 300,
  enemyPhase: 0,
  halted: 300,
  plan: 0,
  action: 200,
  miss: 220,
  hit: 260,
  heal: 220,
  move: 190,
  armor: 140,
  armorDenied: 180,
  cpu: 0,
  stack: 0,
  status: 170,
  statuses: 0,
  cards: 0,
  shuffle: 0,
  field: 110,
  phase: 500,
  timer: 0,
  spawn: 380,
  death: 320,
  round: 0,
  end: 350,
};

/** Follow-up hits of a multi-hit attack come faster. */
const FOLLOW_UP_HIT_MS = 140;

function hold(event: GameEvent): number {
  if (event.type === 'hit' && event.hitIndex > 0) return FOLLOW_UP_HIT_MS;
  if (event.type === 'move') return HOLD.move + 60 * (event.path.length - 2);
  return HOLD[event.type];
}

/** Hits of one blast land together; hits on the same target follow each other. */
function sameBlast(beat: Beat, event: GameEvent): boolean {
  if (event.type !== 'hit') return false;
  const hits = beat.events.filter((e) => e.type === 'hit');
  return hits.length > 0 && hits.every((e) => e.type === 'hit'
    && e.target !== event.target && e.actor === event.actor && e.cause.id === event.cause.id && e.hitIndex === event.hitIndex);
}

/**
 * Groups events into beats whose pauses add up to at most `limit` ms (before `speed`).
 * `slowMotion`: is the last blow of a won fight drawn out?
 */
export function buildTimeline(events: readonly GameEvent[], limit: number, speed: PlaySpeed = 1, slowMotion = true): Beat[] {
  if (events.length === 0) return [];
  if (speed === 0) return [{ events: [...events], ms: 0 }];

  const beats: Beat[] = [];
  for (const event of events) {
    const ms = hold(event);
    const last = beats[beats.length - 1];
    // A new round never shares the moment of the last blow, or its fresh hand would spoil it.
    if (last && event.type !== 'round' && (ms === 0 || last.ms === 0 || sameBlast(last, event))) {
      last.events.push(event);
      last.ms = Math.max(last.ms, ms);
    } else {
      beats.push({ events: [event], ms });
    }
  }
  const total = beats.reduce((sum, b) => sum + b.ms, 0);
  const scale = Math.min(1, limit / Math.max(1, total)) / speed;
  const drawnOut = slowMotion && events.some((e) => e.type === 'end' && e.outcome === 'victory');
  return beats.map((b, i) => ({ events: b.events, ms: b.ms * scale + (drawnOut && i === beats.length - 1 ? VICTORY_MS / speed : 0) }));
}

export interface PlaybackHooks {
  /** Shows one beat. `rushed`: the player skipped ahead, so no effects or sounds. */
  onBeat: (events: GameEvent[], rushed: boolean) => void;
  onDone: () => void;
}

/** Plays one timeline. Starting another one, or `finish()`, shows the rest at once. */
export class Playback {
  private rest: Beat[] = [];
  private hooks: PlaybackHooks | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private held = false;
  private due = false;

  get active(): boolean {
    return this.hooks !== null;
  }

  /**
   * Holds the next beat back while a button or key is down. Every beat rebuilds the controls, and a
   * button that vanishes between press and release would never get its click.
   */
  hold(): void {
    this.held = true;
  }

  release(): void {
    this.held = false;
    if (!this.due) return;
    this.due = false;
    this.next();
  }

  start(beats: Beat[], hooks: PlaybackHooks): void {
    this.finish();
    this.due = false;
    this.rest = [...beats];
    this.hooks = hooks;
    this.next();
  }

  finish(): void {
    if (!this.hooks) return;
    clearTimeout(this.timer);
    this.due = false;
    const events = this.rest.flatMap((b) => b.events);
    this.rest = [];
    if (events.length > 0) this.hooks.onBeat(events, true);
    this.complete();
  }

  /** Drops the timeline without showing the rest (the fight it belongs to is gone). */
  cancel(): void {
    clearTimeout(this.timer);
    this.due = false;
    this.rest = [];
    this.hooks = null;
  }

  private next = (): void => {
    if (this.held) { this.due = true; return; }
    // Beats without a pause run in the same frame.
    while (this.hooks) {
      const beat = this.rest.shift();
      if (!beat) { this.complete(); return; }
      this.hooks.onBeat(beat.events, false);
      if (beat.ms > 0) {
        this.timer = setTimeout(this.next, beat.ms);
        return;
      }
    }
  };

  private complete(): void {
    const { hooks } = this;
    this.hooks = null;
    hooks?.onDone();
  }
}

/**
 * Did an action show the player anything new, or use up a random number? Then it cannot be taken
 * back: undo must never be a way to look at the draw pile.
 */
export function revealsAnything(events: readonly GameEvent[], before: EngineState, after: EngineState): boolean {
  return events.some((e) => e.type === 'shuffle' || e.type === 'end' || (e.type === 'cards' && e.from === 'draw'))
    || JSON.stringify([before.rng, before.metaRng]) !== JSON.stringify([after.rng, after.metaRng]);
}
