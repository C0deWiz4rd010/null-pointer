/**
 * Visual effects level.
 * - `full`: CRT filter, glow blur, ambient rain, particles, tweens, shake.
 * - `low`: tweens and particles only (no shader work).
 * - `off`: nothing animated; instant movement, no shake or particles (also used for reduced motion).
 */
export type FxLevel = 'full' | 'low' | 'off';

export const FX_LEVELS: readonly FxLevel[] = ['full', 'low', 'off'];

export function nextFxLevel(level: FxLevel): FxLevel {
  return FX_LEVELS[(FX_LEVELS.indexOf(level) + 1) % FX_LEVELS.length];
}

export function isFxLevel(value: unknown): value is FxLevel {
  return value === 'full' || value === 'low' || value === 'off';
}
