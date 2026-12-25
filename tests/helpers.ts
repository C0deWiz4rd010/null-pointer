import type { CombatSystem } from '../src/game/combat/CombatSystem';
import type { EngineState } from '../src/game/combat/state';

/** Changes the state of a fight from outside, the way a loaded save would. */
export function edit(combat: CombatSystem, change: (state: EngineState) => void): void {
  const state = combat.capture();
  change(state);
  combat.load(state);
}
