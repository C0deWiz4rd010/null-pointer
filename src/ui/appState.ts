/**
 * Screens of the game. Modal dialogs (help, settings, deck viewer) are NOT states: they open on top
 * of any state and never change where the run is.
 */
export type AppState =
  | 'module-select'
  | 'combat'
  | 'draft'
  | 'map'
  | 'event'
  | 'rest'
  | 'shop'
  | 'gameover'
  | 'victory';

export const APP_STATES: readonly AppState[] = ['module-select', 'combat', 'draft', 'map', 'event', 'rest', 'shop', 'gameover', 'victory'];

const TRANSITIONS: Readonly<Record<AppState, readonly AppState[]>> = {
  'module-select': ['combat', 'map'], // new run, or continue a saved run (resumes on the route map)
  combat: ['draft', 'gameover', 'victory'],
  draft: ['map'],
  map: ['combat', 'event', 'rest', 'shop'],
  event: ['map'],
  rest: ['map'],
  shop: ['map'],
  gameover: ['module-select'],
  victory: ['module-select'],
};

/** Abandoning a run is allowed from any in-run state and returns to the module select. */
const IN_RUN: ReadonlySet<AppState> = new Set<AppState>(['combat', 'draft', 'map', 'event', 'rest', 'shop']);

export function canTransition(from: AppState, to: AppState): boolean {
  if (from === to) return false;
  if (to === 'module-select' && IN_RUN.has(from)) return true;
  return TRANSITIONS[from].includes(to);
}

/** States in which the player is inside a run (used by settings: "abandon run"). */
export function isInRun(state: AppState): boolean {
  return IN_RUN.has(state);
}
