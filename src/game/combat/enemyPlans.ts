import type { StatusKind } from '../cards/types';
import { burnTicks } from './burn';
import { hexCone, hexLine, hexRows, sameHex, type HexGrid, type HexPos } from '../grid/HexGrid';
import { findMinion, templateOf, type AttackShape, type EnemyAction, type EnemyTemplate } from './enemies';
import type { FighterState } from './state';

/** Coarse category of a plan, used by icons, sounds and the telegraph on the board. */
export type IntentKind = 'attack' | 'debuff' | 'defend' | 'move' | 'idle';

/** One thing an enemy does during its action. */
export type PlanStep =
  | {
    type: 'attack';
    /** Damage per hit, before the player's armor and statuses. */
    damage: number;
    hits: number;
    /** Doubled while the player is below this HP fraction. */
    executeBelow?: number;
    /** Extra damage per entry on the player's stack. */
    perStack?: number;
  }
  | { type: 'status'; status: StatusKind; value: number; duration: number }
  /** Special hexes on the marked ones vanish, whoever stands there. */
  | { type: 'wipe' }
  /** Puts a copy of itself on the next free hex. */
  | { type: 'fork' }
  /** `denied`: the enemy has shield break and will not get it. */
  | { type: 'armor'; amount: number; denied: boolean }
  | { type: 'heal'; amount: number }
  /** Wipes the player's stack. */
  | { type: 'sweep' }
  /** Throws a random card out of the player's hand. */
  | { type: 'discard' }
  | { type: 'advance' };

/** How an action finds the player. */
export type Aim =
  /** Jumps one hex closer if needed; hits if the player is within `range` then. */
  | { mode: 'chase'; range: number }
  /** Hits these hexes, whoever stands there by then. */
  | { mode: 'locked'; shape: AttackShape; cells: readonly HexPos[] };

/**
 * What an enemy does next. It is decided once, right after the enemy moved, and then stays fixed:
 * the player answers an announcement that does not change. `settlePlan` fills in what the player
 * can still influence (CPU, execute threshold, stack, fields).
 */
export interface EnemyPlan {
  /** Name of the action in the terminal language, e.g. "BRUTEFORCE". */
  label: string;
  kind: IntentKind;
  steps: readonly PlanStep[];
  /** Set for every action that is meant for the player. */
  aim: Aim | null;
  cpu: number;
  /** Too little CPU: half damage and no side effects. */
  starved: boolean;
  phaseTwo: boolean;
  /** Moves the enemy on to the next entry of its action list. */
  advancesPattern: boolean;
}

/** Everything a planner may look at. */
export interface PlanContext {
  grid: HexGrid;
  enemy: FighterState;
  player: FighterState;
  /** The round at whose end the enemy acts. */
  round: number;
  phaseTwo: boolean;
  /** Whom a `guard` stays with; null if nobody is left. */
  ward: HexPos | null;
  /** May a `fork` copy itself? */
  forkRoom: boolean;
  /** Final damage per hit for a number from the templates. */
  damage: (base: number, hits: number, locked: boolean) => number;
}

/** Share of the template numbers that is left in a normal fight, and what a blow on marked hexes gains: it can be dodged. */
const ENEMY_DAMAGE_BASE = 0.75;
const LOCKED_DAMAGE = 1.5;

/** Damage per hit for a number from the templates. */
export const enemyDamage = (base: number, locked: boolean, mul = 1): number => Math.max(1, Math.round(base * ENEMY_DAMAGE_BASE * mul * (locked ? LOCKED_DAMAGE : 1)));

const has = (f: FighterState, kind: StatusKind): boolean => f.statuses.some((s) => s.kind === kind);

const status = (kind: StatusKind, value: number, duration = kind === 'burn' ? burnTicks(value) : 1): PlanStep => ({ type: 'status', status: kind, value, duration });

/** Steps that need the player to be hit. */
export const isHostile = (step: PlanStep): boolean => ['attack', 'status', 'sweep', 'discard'].includes(step.type);

/** The most important step decides the category. */
export function planKind(steps: readonly PlanStep[]): IntentKind {
  const types = new Set(steps.map((s) => s.type));
  if (types.has('attack')) return 'attack';
  if (types.has('status') || types.has('sweep') || types.has('discard')) return 'debuff';
  if (types.has('armor') || types.has('heal') || types.has('fork')) return 'defend';
  return types.has('advance') ? 'move' : 'idle';
}

function plan(ctx: PlanContext, label: string, steps: PlanStep[], extra: Partial<EnemyPlan> = {}): EnemyPlan {
  return { label, kind: planKind(steps), steps, aim: null, cpu: 0, starved: false, phaseTwo: ctx.phaseTwo, advancesPattern: false, ...extra };
}

const armor = (amount: number): PlanStep => ({ type: 'armor', amount, denied: false });

const approach = (ctx: PlanContext): EnemyPlan => plan(ctx, 'ADVANCE', [{ type: 'advance' }]);

const distance = (ctx: PlanContext): number => ctx.grid.distance(ctx.enemy.position, ctx.player.position);

const chase = (range: number): Aim => ({ mode: 'chase', range });

/** The hexes of an attack from `from` that is meant for someone on `to`. */
export function shapeCells(grid: HexGrid, shape: AttackShape, from: HexPos, to: HexPos): HexPos[] {
  switch (shape) {
    case 'hex': return [{ ...to }];
    case 'blast': return [{ ...to }, ...grid.neighbors(to)];
    case 'ring': return grid.neighbors(from);
    case 'line': return hexLine(from, to, (cell) => grid.isInside(cell));
    case 'row': return hexRows(grid, from, to, 1);
    case 'cross': return hexRows(grid, from, to, 2);
    case 'cone': return hexCone(from, to).filter((cell) => grid.isInside(cell));
  }
}

function locked(ctx: PlanContext, shape: AttackShape): Aim {
  return { mode: 'locked', shape, cells: shapeCells(ctx.grid, shape, ctx.enemy.position, ctx.player.position) };
}

/** Would this aim catch a player who does not react? A chasing enemy closes one more hex. */
function reaches(ctx: PlanContext, aim: Aim, range: number): boolean {
  if (aim.mode === 'locked' && !aim.cells.some((cell) => sameHex(cell, ctx.player.position))) return false;
  return distance(ctx) <= range + 1;
}

// ── Enemies with their own rules ──────────────────────────────────────────────

/** cron.d: marks an area anywhere on the board every few rounds, otherwise melee. */
function planScheduler(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, enemy } = ctx;
  if (ctx.round % (p2 ? 3 : 4) === 0) {
    return plan(ctx, 'SCHEDULED_TASK', [{ type: 'attack', damage: ctx.damage(p2 ? 12 : 9, 1, true), hits: 1 }, ...(p2 ? [armor(2)] : [])], { cpu: 3, aim: locked(ctx, 'blast') });
  }
  if (distance(ctx) > 2) return approach(ctx);
  if (enemy.cpu >= 2) return plan(ctx, 'HOURLY', [{ type: 'attack', damage: ctx.damage(p2 ? 9 : 6, 1, false), hits: 1 }], { cpu: 2, aim: chase(1) });
  return plan(ctx, 'BUFFER', [armor(p2 ? 3 : 2)]);
}

/** heap.warden: marks the player, then holds and hits. */
function planSentinel(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, round } = ctx;
  const vulnerable = ctx.player.statuses.some((s) => s.kind === 'vulnerable' && s.duration > 1);
  if (!vulnerable && distance(ctx) <= 3) return plan(ctx, 'SCAN', [status('vulnerable', 1, 2)], { cpu: 2, aim: chase(2) });
  if (distance(ctx) > 2) return approach(ctx);
  if (round % 4 === 0) return plan(ctx, 'BARRIER', [armor(p2 ? 6 : 4)]);
  return plan(ctx, 'QUARANTINE', [
    { type: 'attack', damage: ctx.damage(p2 ? 8 : 6, 1, true), hits: 1 },
    status('root', 1, 1),
    ...(p2 ? [status('shieldBreak', 1, 2)] : []),
  ], { cpu: 3, aim: locked(ctx, 'cone') });
}

/** gc.daemon: marks the whole row the player stands in (two in phase two) and empties it. Entries on the stack make it worse. */
function planCollector(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2 } = ctx;
  if (ctx.player.stackCount > 0 || ctx.round % 2 === 0) {
    return plan(ctx, 'GC_SWEEP', [
      { type: 'sweep' },
      { type: 'attack', damage: ctx.damage(p2 ? 9 : 7, 1, true), hits: 1, perStack: 1 },
      { type: 'wipe' },
      ...(p2 ? [{ type: 'discard' } as const] : []),
    ], { cpu: 5, aim: locked(ctx, p2 ? 'cross' : 'row') });
  }
  if (distance(ctx) > 3) return approach(ctx);
  return plan(ctx, 'CORRUPT', [{ type: 'attack', damage: ctx.damage(4, 1, false), hits: 1 }, status('burn', p2 ? 4 : 3)], { cpu: 3, aim: chase(2) });
}

/** kernel.panic: hits harder every round; every other time it hits everything around it instead. */
function planPanicker(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, round } = ctx;
  if (distance(ctx) > 2) return approach(ctx);
  const base = Math.min(4 + round * (p2 ? 2 : 1), p2 ? 22 : 14);
  if (round % 2 === 0 && distance(ctx) === 1) {
    return plan(ctx, 'STACK_DUMP', [{ type: 'attack', damage: ctx.damage(base, 1, true), hits: 1 }], { cpu: 5, aim: locked(ctx, 'ring') });
  }
  return plan(ctx, 'ESCALATE', [{ type: 'attack', damage: ctx.damage(base, 1, false), hits: 1 }, ...(p2 ? [status('burn', 3)] : [])], { cpu: 5, aim: chase(1) });
}

// ── Enemies with an action list ───────────────────────────────────────────────

function patternSteps(ctx: PlanContext, action: EnemyAction): PlanStep[] {
  const extra = action.status ? [status(action.status.kind, action.status.value, action.status.duration)] : [];
  switch (action.kind) {
    case 'armor': return [armor(action.armor ?? 0)];
    case 'heal': return [{ type: 'heal', amount: action.heal ?? 0 }];
    case 'status': return extra;
    case 'attack': {
      const hits = action.hits ?? 1;
      return [{ type: 'attack', damage: ctx.damage(action.dmg ?? 0, hits, action.shape !== undefined), hits, ...(action.executeBelow !== undefined ? { executeBelow: action.executeBelow } : {}) }, ...extra];
    }
  }
}

function planPattern(ctx: PlanContext, template: EnemyTemplate): EnemyPlan {
  const actions = (ctx.phaseTwo && template.pattern2) || template.pattern || [];
  if (actions.length === 0) return plan(ctx, 'IDLE', []);
  const action = actions[ctx.enemy.patternStep % actions.length];
  const steps = patternSteps(ctx, action);
  let aim: Aim | null = null;
  if (steps.some(isHostile)) {
    const range = action.range ?? template.range ?? 1;
    aim = action.shape ? locked(ctx, action.shape) : chase(range);
    if (!reaches(ctx, aim, range)) return approach(ctx);
  }
  return plan(ctx, action.label, steps, { aim, cpu: action.cpu ?? 0, advancesPattern: true });
}

/** Armor of a guard that has nobody to bite. */
const GUARD_ARMOR = 4;

function planMinion(ctx: PlanContext, template: EnemyTemplate): EnemyPlan {
  const spec = (template.minion ?? findMinion(undefined).minion)!;
  if (template.role === 'fork' && ctx.enemy.timer === 0 && ctx.forkRoom) return plan(ctx, 'FORK', [{ type: 'fork' }]);
  // A guard first runs back to whom it protects.
  if (ctx.ward && ctx.grid.distance(ctx.enemy.position, ctx.ward) > 1) return plan(ctx, 'HEEL', [{ type: 'advance' }]);
  const aim = spec.shape ? locked(ctx, spec.shape) : chase(1);
  if (!reaches(ctx, aim, 1)) return ctx.ward ? plan(ctx, 'STAND_GUARD', [armor(GUARD_ARMOR)]) : approach(ctx);
  return plan(ctx, spec.verb.toUpperCase(), [
    { type: 'attack', damage: ctx.damage(ctx.phaseTwo ? spec.dmgP2 : spec.dmg, 1, spec.shape !== undefined), hits: 1 },
    ...(spec.status ? [status(spec.status.kind, spec.status.value, spec.status.duration)] : []),
  ], { cpu: spec.cpu, aim });
}

/** Decides what an enemy does. Pure: no random numbers, no changes to the state. */
export function planAction(ctx: PlanContext): EnemyPlan {
  const template = templateOf(ctx.enemy.id);
  switch (template.behavior) {
    case 'scheduler': return planScheduler(ctx);
    case 'sentinel': return planSentinel(ctx);
    case 'collector': return planCollector(ctx);
    case 'panicker': return planPanicker(ctx);
    case 'pattern': return planPattern(ctx, template);
    case 'minion': return planMinion(ctx, template);
  }
}

/** The plan as it would play out right now. The announcement and the execution both use this. */
export function settlePlan(fixed: EnemyPlan, enemy: FighterState, player: FighterState, damageMul = 1): EnemyPlan {
  if (has(enemy, 'root') && fixed.steps.some((s) => s.type === 'advance')) return { ...fixed, label: 'ROOTED', steps: [] };
  const starved = fixed.cpu > enemy.cpu;
  const steps = fixed.steps.filter((s) => !starved || s.type === 'attack' || (!isHostile(s) && s.type !== 'wipe')).map((s): PlanStep => {
    if (s.type === 'armor') return { ...s, denied: has(enemy, 'shieldBreak') };
    if (s.type !== 'attack') return s;
    let damage = s.damage + (s.perStack ?? 0) * player.stackCount;
    if (s.executeBelow !== undefined && player.hp < player.maxHp * s.executeBelow) damage *= 2;
    if (starved) damage = Math.ceil(damage / 2);
    return { type: 'attack', damage: Math.round(damage * damageMul), hits: s.hits };
  });
  return { ...fixed, steps, starved, cpu: starved ? 0 : fixed.cpu };
}

/** How much CPU has to be drained to weaken this settled plan. 0: nothing to weaken, or weak already. */
export function drainNeeded(plan: Pick<EnemyPlan, 'cpu' | 'starved'>, enemy: Pick<FighterState, 'cpu'>): number {
  return plan.cpu > 0 && !plan.starved ? enemy.cpu - plan.cpu + 1 : 0;
}

/** The plan of an enemy whose turn is skipped. */
export function haltedPlan(phaseTwo: boolean): EnemyPlan {
  return { label: 'HALTED', kind: 'idle', steps: [], aim: null, cpu: 0, starved: false, phaseTwo, advancesPattern: false };
}

// ── Text ──────────────────────────────────────────────────────────────────────

const STATUS_WORD: Record<StatusKind, string> = { burn: 'burn', shieldBreak: 'shield break', root: 'root', vulnerable: 'vulnerable', regen: 'regen' };

function stepText(step: PlanStep): string {
  switch (step.type) {
    case 'attack': return `${step.hits > 1 ? `${step.hits}x` : ''}${step.damage} damage`;
    case 'status': return `${STATUS_WORD[step.status]} ${step.value}`;
    case 'armor': return step.denied ? 'armor denied (shield break)' : `gain ${step.amount} armor`;
    case 'heal': return `restore ${step.amount} HP`;
    case 'sweep': return 'clear stack';
    case 'discard': return 'discard 1 card';
    case 'advance': return 'close distance';
    case 'fork': return 'copy itself';
    case 'wipe': return 'free fields';
  }
}

const EMPTY_TEXT: Record<string, string> = { ROOTED: 'advance denied', HALTED: 'skip next turn' };

/** The announcement in the terminal language, e.g. "EXEC :: 8 damage @ chase 2 [PHASE 2]". */
export function planText(plan: EnemyPlan): string {
  const what = plan.steps.map((s) => (plan.label === 'HEEL' && s.type === 'advance' ? 'return to ward' : stepText(s))).join(' + ') || EMPTY_TEXT[plan.label] || (plan.starved ? 'fizzles (drained)' : '');
  let where = '';
  if (plan.aim && plan.steps.length > 0) where = plan.aim.mode === 'chase' ? ` @ chase ${plan.aim.range + 1}` : ` @ ${plan.aim.shape}`;
  const tags = `${plan.starved && plan.steps.length > 0 ? ' [STARVED]' : ''}${plan.phaseTwo ? ' [PHASE 2]' : ''}`;
  return what ? `${plan.label} :: ${what}${where}${tags}` : `${plan.label}${tags}`;
}
