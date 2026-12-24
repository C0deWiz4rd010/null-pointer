/**
 * Visual effects level.
 * - `full`: breathing figures, glowing plates, dust in the light, particles, tweens, shake.
 * - `low`: tweens and fewer particles; the board stands still while the player thinks.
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
