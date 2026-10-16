/** Procedural music: pure note logic. The Web Audio side lives in MusicPlayer.ts. */

export type Mood = 'menu' | 'map' | 'combat' | 'boss';

export type Voice = 'pad' | 'bass' | 'arp' | 'kick' | 'hat' | 'lead';

export interface MusicEvent {
  voice: Voice;
  /** MIDI note number (unused by kick and hat). */
  midi: number;
  /** Length in 16th-note steps. */
  steps: number;
  /** Velocity 0..1. */
  vel: number;
}

export const STEPS_PER_BAR = 16;
export const BARS_PER_LOOP = 4;
export const STEPS_PER_LOOP = STEPS_PER_BAR * BARS_PER_LOOP;

export const midiToFreq = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Beats per minute per mood. */
export const TEMPO: Record<Mood, number> = { menu: 68, map: 82, combat: 110, boss: 126 };

/** Seconds per 16th note. */
export const stepSeconds = (mood: Mood, intensity = 0): number => 60 / (TEMPO[mood] + intensity * 4) / 4;

/** i - VI - III - VII in A minor: Am, F, C, G (triads, low register). */
export const CHORDS: ReadonlyArray<readonly [number, number, number]> = [
  [45, 48, 52],
  [41, 45, 48],
  [48, 52, 55],
  [43, 47, 50],
];

/** Pentatonic offsets used for the lead line (relative to the chord root, two octaves up). */
const LEAD_STEPS = [0, 3, 5, 7, 10, 12];

export function chordAt(step: number): readonly [number, number, number] {
  const bar = Math.floor((step % STEPS_PER_LOOP) / STEPS_PER_BAR);
  return CHORDS[bar % CHORDS.length];
}

/** Arpeggio contour over one beat group; indexes into the chord (with octave wrap). */
const ARP_CONTOUR = [0, 1, 2, 1, 0, 2, 1, 2];

/**
 * Notes that start on `step` for the given mood and intensity (0..3).
 * Fully deterministic, so loops are stable and the layers are unit-testable.
 */
export function stepEvents(step: number, mood: Mood, intensity = 0): MusicEvent[] {
  const events: MusicEvent[] = [];
  const s = ((step % STEPS_PER_LOOP) + STEPS_PER_LOOP) % STEPS_PER_LOOP;
  const inBar = s % STEPS_PER_BAR;
  const chord = chordAt(s);
  const fight = mood === 'combat' || mood === 'boss';
  const level = Math.min(3, Math.max(0, intensity)) + (mood === 'boss' ? 1 : 0);

  // Pad: sustained chord at the start of each bar.
  if (inBar === 0) {
    for (const note of chord) events.push({ voice: 'pad', midi: note + 12, steps: STEPS_PER_BAR, vel: fight ? 0.55 : 0.8 });
  }

  // Bass: pulsing eighths in fights, whole-note root otherwise.
  if (fight) {
    if (inBar % 2 === 0) events.push({ voice: 'bass', midi: chord[0] - 12 + (inBar % 8 === 6 ? 7 : 0), steps: 2, vel: 0.75 });
  } else if (inBar === 0 && mood === 'map') {
    events.push({ voice: 'bass', midi: chord[0] - 12, steps: STEPS_PER_BAR, vel: 0.5 });
  }

  // Arpeggio: gentle eighths on the map, sixteenths in fights.
  if (mood === 'map' && inBar % 2 === 0) {
    const i = ARP_CONTOUR[(inBar / 2) % ARP_CONTOUR.length];
    events.push({ voice: 'arp', midi: chord[i % 3] + 24, steps: 2, vel: 0.35 });
  } else if (fight && (level >= 1 ? true : inBar % 2 === 0)) {
    const i = ARP_CONTOUR[inBar % ARP_CONTOUR.length];
    const octave = inBar % 4 === 3 && level >= 2 ? 36 : 24;
    events.push({ voice: 'arp', midi: chord[i % 3] + octave, steps: 1, vel: 0.28 + level * 0.04 });
  }

  // Drums.
  if (fight && (level >= 1 || mood === 'boss') && inBar % 4 === 0) events.push({ voice: 'kick', midi: 0, steps: 1, vel: 0.9 });
  if (fight && level >= 2 && inBar % 2 === 1) events.push({ voice: 'hat', midi: 0, steps: 1, vel: 0.35 });
  if (fight && level >= 3 && inBar % 4 === 2) events.push({ voice: 'kick', midi: 0, steps: 1, vel: 0.7 });

  // Lead: sparse melody over the quiet title screen.
  if (mood === 'menu' && inBar % 8 === 4) {
    const lead = LEAD_STEPS[(Math.floor(s / 4) * 3) % LEAD_STEPS.length];
    events.push({ voice: 'lead', midi: chord[0] + 24 + lead, steps: 6, vel: 0.4 });
  }

  return events;
}
