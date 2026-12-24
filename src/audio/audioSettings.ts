export interface AudioSettings {
  /** Linear slider values in [0, 1]; the engine maps them to gain with a perceptual curve. */
  master: number;
  sfx: number;
  music: number;
}

export const DEFAULT_AUDIO: AudioSettings = { master: 0.8, sfx: 0.9, music: 0.45 };

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Slider value -> gain. Squaring approximates perceived loudness. */
export function volumeToGain(v: number): number {
  const c = clamp01(v);
  return c * c;
}

/** Brings arbitrary stored data into valid audio settings (missing fields use defaults). */
export function sanitizeAudio(raw: unknown): AudioSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_AUDIO };
  const r = raw as Record<string, unknown>;
  const pick = (key: keyof AudioSettings): number => {
    const v = r[key];
    return typeof v === 'number' && Number.isFinite(v) ? clamp01(v) : DEFAULT_AUDIO[key];
  };
  return { master: pick('master'), sfx: pick('sfx'), music: pick('music') };
}
