import type { CardDefinition } from '../game/cards/types';
import type { GameEvent } from '../game/combat/events';

/** One synthesized voice inside a sound effect. Times are in seconds relative to the start of the effect. */
export interface Tone {
  /** Start offset. */
  t: number;
  /** Duration of the voice. */
  d: number;
  /** Start frequency in Hz (ignored for pure noise). */
  f: number;
  /** Optional end frequency: the pitch slides exponentially from `f` to `f2` over the duration. */
  f2?: number;
  type?: OscillatorType;
  /** Peak gain, 0..1. */
  v: number;
  /** White noise instead of an oscillator. */
  noise?: boolean;
  /** Low-pass cutoff in Hz (also used as the band for noise). */
  lp?: number;
}

export interface SfxDef {
  tones: Tone[];
  /** Minimum ms between two plays of this effect (prevents hover/spam machine-gunning). */
  cooldown?: number;
  /** Random pitch variation, as a fraction (0.04 = ±2%). Defaults to 0.04. */
  variation?: number;
}

const note = (t: number, f: number, d: number, v = 0.12, type: OscillatorType = 'square', extra: Partial<Tone> = {}): Tone => ({ t, f, d, v, type, ...extra });

export const SFX = {
  // ── Interface ────────────────────────────────────────────────────────────
  uiHover: { cooldown: 70, variation: 0.08, tones: [note(0, 1400, 0.025, 0.035, 'sine')] },
  uiClick: { cooldown: 30, tones: [note(0, 760, 0.04, 0.07, 'square'), note(0.03, 1020, 0.05, 0.05, 'square')] },
  uiBack: { tones: [note(0, 520, 0.05, 0.07, 'square'), note(0.04, 390, 0.07, 0.06, 'square')] },
  uiError: { cooldown: 120, variation: 0, tones: [note(0, 110, 0.12, 0.2, 'square', { f2: 70 }), note(0.06, 90, 0.12, 0.18, 'sawtooth')] },
  uiConfirm: { tones: [note(0, 660, 0.06, 0.09, 'triangle'), note(0.06, 990, 0.1, 0.09, 'triangle')] },
  enterNode: { tones: [note(0, 220, 0.18, 0.12, 'sawtooth', { f2: 440, lp: 1800 }), note(0.12, 440, 0.18, 0.08, 'triangle')] },

  // ── Cards ────────────────────────────────────────────────────────────────
  cardSelect: { cooldown: 40, tones: [note(0, 540, 0.04, 0.07, 'triangle'), note(0.035, 810, 0.05, 0.06, 'triangle')] },
  cardPlay: { tones: [note(0, 620, 0.06, 0.1, 'square'), note(0.02, 930, 0.05, 0.05, 'square')] },
  cardDraw: { cooldown: 50, variation: 0.1, tones: [{ t: 0, d: 0.07, f: 0, v: 0.06, noise: true, lp: 3200 }, note(0.01, 1200, 0.05, 0.04, 'sine')] },
  shuffle: { tones: [{ t: 0, d: 0.22, f: 0, v: 0.07, noise: true, lp: 2400 }, { t: 0.1, d: 0.2, f: 0, v: 0.05, noise: true, lp: 3600 }] },

  // ── Combat ───────────────────────────────────────────────────────────────
  hitLight: { cooldown: 40, tones: [note(0, 170, 0.09, 0.16, 'sawtooth', { f2: 90 }), { t: 0, d: 0.05, f: 0, v: 0.08, noise: true, lp: 2500 }] },
  hitHeavy: { cooldown: 60, tones: [note(0, 110, 0.18, 0.24, 'sawtooth', { f2: 45 }), { t: 0, d: 0.14, f: 0, v: 0.16, noise: true, lp: 1800 }, note(0.04, 70, 0.16, 0.2, 'square', { f2: 40 })] },
  hitPlayer: { cooldown: 60, tones: [note(0, 200, 0.14, 0.22, 'square', { f2: 70 }), { t: 0, d: 0.1, f: 0, v: 0.14, noise: true, lp: 1500 }] },
  /** A blow rings off a steel plate. */
  block: { cooldown: 50, tones: [note(0, 1240, 0.09, 0.09, 'triangle', { f2: 980 }), note(0, 830, 0.14, 0.09, 'triangle', { f2: 700 }), { t: 0, d: 0.03, f: 0, v: 0.12, noise: true, lp: 7000 }] },
  /** Somebody hurries over the board. */
  dash: { cooldown: 90, variation: 0.1, tones: [{ t: 0, d: 0.13, f: 0, v: 0.08, noise: true, lp: 2600 }, note(0, 210, 0.12, 0.08, 'triangle', { f2: 460 }), note(0.11, 130, 0.05, 0.1, 'sine', { f2: 80 })] },
  /** The next blow will be stronger. */
  charge: { cooldown: 120, tones: [note(0, 160, 0.32, 0.1, 'sawtooth', { f2: 640, lp: 1600 }), note(0.24, 960, 0.12, 0.07, 'triangle')] },
  /** A shoved body hits a wall or another one. */
  collision: { cooldown: 60, tones: [note(0, 95, 0.2, 0.26, 'square', { f2: 38, lp: 700 }), { t: 0, d: 0.12, f: 0, v: 0.18, noise: true, lp: 1100 }, note(0.05, 410, 0.07, 0.06, 'triangle', { f2: 240 })] },
  armor: { cooldown: 80, tones: [note(0, 330, 0.07, 0.11, 'triangle'), note(0.05, 495, 0.12, 0.1, 'triangle'), { t: 0, d: 0.05, f: 0, v: 0.05, noise: true, lp: 6000 }] },
  heal: { cooldown: 80, tones: [note(0, 880, 0.08, 0.09, 'sine'), note(0.06, 1100, 0.1, 0.08, 'sine'), note(0.12, 1320, 0.14, 0.07, 'sine')] },
  burn: { cooldown: 80, tones: [{ t: 0, d: 0.25, f: 0, v: 0.1, noise: true, lp: 1200 }, note(0, 260, 0.2, 0.08, 'sawtooth', { f2: 520 })] },
  debuff: { cooldown: 80, tones: [note(0, 400, 0.12, 0.1, 'sawtooth', { f2: 180 }), note(0.08, 150, 0.14, 0.09, 'square')] },
  push: { cooldown: 80, tones: [note(0, 140, 0.14, 0.14, 'square', { f2: 380 }), { t: 0, d: 0.08, f: 0, v: 0.07, noise: true, lp: 2000 }] },
  stack: { tones: [note(0, 300, 0.05, 0.09, 'square'), note(0.05, 450, 0.05, 0.09, 'square'), note(0.1, 600, 0.07, 0.09, 'square')] },
  cpu: { tones: [note(0, 1040, 0.05, 0.08, 'sine'), note(0.05, 1560, 0.09, 0.07, 'sine')] },
  endTurn: { tones: [note(0, 330, 0.06, 0.09, 'square'), note(0.06, 220, 0.1, 0.09, 'square')] },
  roundStart: { tones: [note(0, 440, 0.07, 0.08, 'triangle'), note(0.08, 660, 0.12, 0.08, 'triangle')] },
  lowHp: { cooldown: 4000, variation: 0, tones: [note(0, 90, 0.16, 0.22, 'sine'), note(0.22, 90, 0.2, 0.2, 'sine')] },
  enemyDeath: { cooldown: 60, tones: [note(0, 440, 0.06, 0.12, 'square'), note(0.07, 660, 0.06, 0.12, 'square'), note(0.14, 880, 0.14, 0.12, 'square'), { t: 0.05, d: 0.2, f: 0, v: 0.08, noise: true, lp: 3000 }] },
  bossDeath: { variation: 0, tones: [note(0, 140, 0.5, 0.26, 'sawtooth', { f2: 35, lp: 900 }), { t: 0, d: 0.6, f: 0, v: 0.2, noise: true, lp: 1400 }, note(0.3, 523, 0.14, 0.16, 'square'), note(0.45, 784, 0.3, 0.16, 'square')] },
  phaseTwo: { variation: 0, tones: [note(0, 220, 0.12, 0.2, 'sawtooth'), note(0.1, 330, 0.12, 0.2, 'square'), note(0.2, 220, 0.12, 0.2, 'sawtooth'), note(0.3, 440, 0.3, 0.24, 'sawtooth', { f2: 880 })] },

  // ── Run flow ─────────────────────────────────────────────────────────────
  victory: { variation: 0, tones: [note(0, 523, 0.12, 0.16), note(0.13, 659, 0.12, 0.16), note(0.26, 784, 0.12, 0.16), note(0.39, 1047, 0.3, 0.2)] },
  defeat: { variation: 0, tones: [note(0, 440, 0.18, 0.18, 'sawtooth'), note(0.17, 330, 0.18, 0.17, 'sawtooth'), note(0.34, 220, 0.22, 0.17, 'sawtooth'), note(0.51, 110, 0.5, 0.2, 'sawtooth', { f2: 55 })] },
  relic: { variation: 0, tones: [note(0, 880, 0.08, 0.12, 'sine'), note(0.09, 1100, 0.08, 0.1, 'sine'), note(0.18, 1320, 0.16, 0.12, 'sine'), note(0.18, 1760, 0.2, 0.05, 'triangle')] },
  buy: { tones: [note(0, 1318, 0.05, 0.09, 'square'), note(0.05, 1760, 0.12, 0.09, 'square')] },
  cycles: { cooldown: 100, tones: [note(0, 1568, 0.04, 0.07, 'square'), note(0.04, 2093, 0.08, 0.06, 'square')] },
  rest: { variation: 0, tones: [note(0, 392, 0.2, 0.09, 'sine'), note(0.18, 523, 0.2, 0.09, 'sine'), note(0.36, 659, 0.35, 0.09, 'sine')] },
  upgrade: { tones: [note(0, 440, 0.08, 0.1, 'triangle'), note(0.08, 660, 0.08, 0.1, 'triangle'), note(0.16, 990, 0.18, 0.12, 'triangle', { f2: 1320 })] },
  achievement: { variation: 0, tones: [note(0, 784, 0.1, 0.12, 'triangle'), note(0.1, 988, 0.1, 0.12, 'triangle'), note(0.2, 1175, 0.1, 0.12, 'triangle'), note(0.3, 1568, 0.3, 0.14, 'triangle')] },
  unlock: { variation: 0, tones: [note(0, 330, 0.1, 0.12, 'square'), note(0.1, 440, 0.1, 0.12, 'square'), note(0.2, 660, 0.1, 0.12, 'square'), note(0.3, 880, 0.25, 0.14, 'square', { f2: 1760 })] },
} as const satisfies Record<string, SfxDef>;

export type SfxId = keyof typeof SFX;

export const SFX_IDS = Object.keys(SFX) as SfxId[];

/**
 * Flavour sounds for playing a card: only what no event shows on the board. Blows, armor, statuses and
 * moves sound when they arrive there (see `eventSounds`).
 */
export function sfxForCard(card: CardDefinition): SfxId[] {
  const out: SfxId[] = ['cardPlay'];
  const add = (id: SfxId) => { if (!out.includes(id)) out.push(id); };
  if (card.service) add('charge');
  for (const e of card.effects) {
    switch (e.type) {
      case 'onNextPlayDamage': case 'reroll': add('charge'); break;
      case 'stackPush': case 'stackPop': case 'damagePerStack': case 'armorPerStack': add('stack'); break;
      case 'gainCpu': add('cpu'); break;
      case 'draw': case 'recall': add('cardDraw'); break;
      // A status of the same card sounds when it lands; once is enough.
      case 'enemyCpuLoss': case 'enemyArmorBreak': case 'skipEnemyTurn':
        if (!card.effects.some((other) => other.type === 'applyStatus' && other.status !== 'burn' && other.status !== 'regen')) add('debuff');
        break;
      default: break;
    }
  }
  return out.slice(0, 3);
}

export interface Sound {
  id: SfxId;
  volume?: number;
}

/** What an event of the fight sounds like at the moment it is seen. */
export function eventSounds(event: GameEvent, playerUid: string): Sound[] {
  switch (event.type) {
    case 'hit': {
      const shield: Sound[] = event.blocked > 0 || event.net === 0 ? [{ id: 'block', volume: event.net > 0 ? 0.6 : 1 }] : [];
      if (event.net === 0) return shield;
      if (event.cause.id === 'collision') return [{ id: 'collision' }, ...shield];
      if (event.cause.kind === 'status') return [{ id: 'burn', volume: 0.8 }, ...shield];
      return [{ id: hitSfx(event.net, event.target === playerUid), volume: Math.min(1.25, 0.8 + event.net / 40) }, ...shield];
    }
    case 'heal': return [{ id: 'heal' }];
    case 'armor': return event.delta > 0 ? [{ id: 'armor' }] : [];
    case 'status': return [{ id: event.status === 'burn' ? 'burn' : event.status === 'regen' ? 'heal' : 'debuff', volume: 0.8 }];
    case 'move': return [{ id: event.how === 'push' || event.how === 'pull' ? 'push' : 'dash', volume: event.target === playerUid ? 1 : 0.7 }];
    default: return [];
  }
}

/** Which hit sound fits an amount of damage (enemy-targeting hits). */
export function hitSfx(amount: number, onPlayer: boolean): SfxId {
  if (onPlayer) return 'hitPlayer';
  return amount >= 12 ? 'hitHeavy' : 'hitLight';
}
