import type { StatusKind } from '../cards/types';
import type { HexGrid } from '../grid/HexGrid';
import { ENEMIES, findMinion, type EnemyAction, type EnemyTemplate } from './enemies';
import type { FighterState } from './state';

/** Coarse category of a plan, used by icons, sounds and the telegraph on the board. */
export type IntentKind = 'attack' | 'debuff' | 'defend' | 'move' | 'idle';

/** One thing an enemy does during its action. All numbers are final (before the player's armor and statuses). */
export type PlanStep =
  | { type: 'attack'; damage: number; hits: number }
  | { type: 'status'; status: StatusKind; value: number; duration: number }
  /** `denied`: the enemy has shield break and will not get it. */
  | { type: 'armor'; amount: number; denied: boolean }
  | { type: 'heal'; amount: number }
  /** Wipes the player's stack. */
  | { type: 'sweep' }
  /** Throws a random card out of the player's hand. */
  | { type: 'discard' }
  | { type: 'advance' };

/**
 * What an enemy does next. The announcement on screen and the execution both read this object,
 * so they cannot disagree.
 */
export interface EnemyPlan {
  /** Name of the action in the terminal language, e.g. "BRUTEFORCE". */
  label: string;
  kind: IntentKind;
  steps: PlanStep[];
  cpu: number;
  /** Too little CPU: a weaker version of the action. */
  starved: boolean;
  phaseTwo: boolean;
  /** Moves the enemy on to the next entry of its action list. */
  advancesPattern: boolean;
}

/** Everything a planner may look at. For announcements the engine passes the expected values. */
export interface PlanContext {
  grid: HexGrid;
  enemy: FighterState;
  player: FighterState;
  round: number;
  patternStep: number;
  phaseTwo: boolean;
  /** Is the player still vulnerable when the enemy acts? */
  playerVulnerable: boolean;
  /** Scales the raw numbers of the templates. */
  damage: (base: number) => number;
}

const has = (f: FighterState, kind: StatusKind): boolean => f.statuses.some((s) => s.kind === kind);

const status = (kind: StatusKind, value: number, duration: number): PlanStep => ({ type: 'status', status: kind, value, duration });

/** The most important step decides the category. */
export function planKind(steps: readonly PlanStep[]): IntentKind {
  const types = new Set(steps.map((s) => s.type));
  if (types.has('attack')) return 'attack';
  if (types.has('status') || types.has('sweep') || types.has('discard')) return 'debuff';
  if (types.has('armor') || types.has('heal')) return 'defend';
  return types.has('advance') ? 'move' : 'idle';
}

function plan(ctx: PlanContext, label: string, steps: PlanStep[], extra: Partial<EnemyPlan> = {}): EnemyPlan {
  return { label, kind: planKind(steps), steps, cpu: 0, starved: false, phaseTwo: ctx.phaseTwo, advancesPattern: false, ...extra };
}

function armor(ctx: PlanContext, amount: number): PlanStep {
  return { type: 'armor', amount, denied: has(ctx.enemy, 'shieldBreak') };
}

/** Walk closer; a rooted enemy still means to, but stays where it is. */
function approach(ctx: PlanContext): EnemyPlan {
  return has(ctx.enemy, 'root') ? plan(ctx, 'ROOTED', [], { kind: 'move' }) : plan(ctx, 'ADVANCE', [{ type: 'advance' }]);
}

const distance = (ctx: PlanContext): number => ctx.grid.distance(ctx.enemy.position, ctx.player.position);

// ── Enemies with their own rules ──────────────────────────────────────────────

/** cron.d: strikes from anywhere every few rounds, otherwise melee. */
function planScheduler(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, enemy } = ctx;
  if (ctx.round % (p2 ? 3 : 5) === 0 && enemy.cpu >= 3) {
    return plan(ctx, 'SCHEDULED_TASK', [{ type: 'attack', damage: ctx.damage(p2 ? 14 : 9), hits: 1 }, ...(p2 ? [armor(ctx, 1)] : [])], { cpu: 3 });
  }
  if (distance(ctx) > 1) return approach(ctx);
  if (enemy.cpu >= 2) return plan(ctx, 'HOURLY', [{ type: 'attack', damage: ctx.damage(p2 ? 9 : 6), hits: 1 }], { cpu: 2 });
  return plan(ctx, 'BUFFER', [armor(ctx, p2 ? 3 : 2)]);
}

/** heap.warden: marks the player, then holds and hits. */
function planSentinel(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, enemy } = ctx;
  const dist = distance(ctx);
  if (!ctx.playerVulnerable && dist <= 3 && enemy.cpu >= 2) return plan(ctx, 'SCAN', [status('vulnerable', 1, 2)], { cpu: 2 });
  if (dist <= 2 && enemy.cpu >= 3) {
    return plan(ctx, 'QUARANTINE', [
      { type: 'attack', damage: ctx.damage(p2 ? 7 : 4), hits: 1 },
      status('root', 1, 1),
      ...(p2 ? [status('shieldBreak', 1, 2)] : []),
    ], { cpu: 3 });
  }
  if (dist > 2) return approach(ctx);
  return plan(ctx, 'BARRIER', [armor(ctx, p2 ? 5 : 3)]);
}

const SWEEP_CPU = 5;

/** gc.daemon: punishes stack entries that lie around. */
function planCollector(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, enemy, player } = ctx;
  const dist = distance(ctx);
  if (player.stackCount > 0 && dist <= 2 && enemy.cpu >= SWEEP_CPU) {
    return plan(ctx, 'GC_SWEEP', [
      { type: 'sweep' },
      { type: 'attack', damage: ctx.damage(5 + player.stackCount), hits: 1 },
      ...(p2 ? [{ type: 'discard' } as const] : []),
    ], { cpu: SWEEP_CPU });
  }
  if (dist > 2) return approach(ctx);
  return plan(ctx, 'CORRUPT', [status('burn', p2 ? 3 : 2, 2)]);
}

const ESCALATE_CPU = 6;

/** kernel.panic: hits harder every round. */
function planPanicker(ctx: PlanContext): EnemyPlan {
  const { phaseTwo: p2, enemy } = ctx;
  if (distance(ctx) > 1) return approach(ctx);
  const starved = enemy.cpu < ESCALATE_CPU;
  const full = ctx.damage(Math.min(ctx.round * (p2 ? 3 : 2), p2 ? 30 : 20));
  return plan(ctx, 'ESCALATE', [
    { type: 'attack', damage: starved ? Math.ceil(full / 2) : full, hits: 1 },
    ...(p2 && !starved ? [status('burn', 2, 2)] : []),
  ], { cpu: starved ? 0 : ESCALATE_CPU, starved });
}

// ── Enemies with an action list ───────────────────────────────────────────────

function patternSteps(ctx: PlanContext, action: EnemyAction, starved: boolean): PlanStep[] {
  const extra = action.status && !starved ? [status(action.status.kind, action.status.value, action.status.duration)] : [];
  switch (action.kind) {
    case 'armor': return [armor(ctx, action.armor ?? 0)];
    case 'heal': return [{ type: 'heal', amount: action.heal ?? 0 }];
    case 'status': return extra;
    case 'attack': {
      let damage = ctx.damage(action.dmg ?? 0);
      if (action.executeBelow !== undefined && ctx.player.hp < ctx.player.maxHp * action.executeBelow) damage *= 2;
      return [{ type: 'attack', damage: starved ? Math.ceil(damage / 2) : damage, hits: action.hits ?? 1 }, ...extra];
    }
  }
}

function planPattern(ctx: PlanContext, template: EnemyTemplate): EnemyPlan {
  const actions = (ctx.phaseTwo && template.pattern2) || template.pattern || [];
  if (actions.length === 0) return plan(ctx, 'IDLE', []);
  const action = actions[ctx.patternStep % actions.length];
  const needsReach = action.kind === 'attack' || action.kind === 'status';
  if (needsReach && distance(ctx) > (action.range ?? template.range ?? 1)) return approach(ctx);

  const starved = action.cpu !== undefined && ctx.enemy.cpu < action.cpu;
  const steps = patternSteps(ctx, action, starved);
  return plan(ctx, action.label, steps, {
    kind: action.kind === 'status' ? 'debuff' : planKind(steps),
    cpu: starved ? 0 : action.cpu ?? 0,
    starved,
    advancesPattern: true,
  });
}

function planMinion(ctx: PlanContext, template: EnemyTemplate): EnemyPlan {
  const spec = (template.minion ?? findMinion(undefined).minion)!;
  if (distance(ctx) > 1) return approach(ctx);
  if (ctx.enemy.cpu < spec.cpu) return plan(ctx, 'STALL', [], { starved: true });
  return plan(ctx, spec.verb.toUpperCase(), [
    { type: 'attack', damage: ctx.damage(ctx.phaseTwo ? spec.dmgP2 : spec.dmg), hits: 1 },
    ...(spec.status ? [status(spec.status.kind, spec.status.value, spec.status.duration)] : []),
  ], { cpu: spec.cpu });
}

/** Decides what an enemy does. Pure: no random numbers, no changes to the state. */
export function planAction(ctx: PlanContext): EnemyPlan {
  const template = ENEMIES.find((e) => e.id === ctx.enemy.id) ?? findMinion(ctx.enemy.id);
  switch (template.behavior) {
    case 'scheduler': return planScheduler(ctx);
    case 'sentinel': return planSentinel(ctx);
    case 'collector': return planCollector(ctx);
    case 'panicker': return planPanicker(ctx);
    case 'pattern': return planPattern(ctx, template);
    case 'minion': return planMinion(ctx, template);
  }
}

/** The plan of an enemy whose turn is skipped. */
export function haltedPlan(phaseTwo: boolean): EnemyPlan {
  return { label: 'HALTED', kind: 'idle', steps: [], cpu: 0, starved: false, phaseTwo, advancesPattern: false };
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
  }
}

const EMPTY_TEXT: Record<string, string> = { ROOTED: 'advance denied', HALTED: 'skip next turn', STALL: 'insufficient CPU' };

/** The announcement in the terminal language, e.g. "EXEC :: 8 damage [PHASE 2]". */
export function planText(plan: EnemyPlan): string {
  const what = plan.steps.map(stepText).join(' + ') || EMPTY_TEXT[plan.label] || (plan.starved ? 'fizzles (drained)' : '');
  const tags = `${plan.starved && plan.steps.length > 0 ? ' [STARVED]' : ''}${plan.phaseTwo ? ' [PHASE 2]' : ''}`;
  return what ? `${plan.label} :: ${what}${tags}` : `${plan.label}${tags}`;
}
