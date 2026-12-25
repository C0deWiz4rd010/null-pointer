import { HexGrid, type HexPos } from '../grid/HexGrid';
import { ENEMIES, MINIONS, templateOf, type EnemyTemplate } from './enemies';
import { enemyDamage, planAction, type EnemyPlan } from './enemyPlans';
import { ENCOUNTERS } from '../data/encounters';
import { ACT_SCALE, TIER_SCALE } from '../run/RunPlan';
import type { FighterState } from './state';

/** Something an enemy can announce. */
export interface EnemyMove {
  plan: EnemyPlan;
  /** Highest damage per hit in a normal fight; more than the plan says if the blow grows from round to round. */
  most: number;
}

/** Every enemy, the big ones first. */
export const BESTIARY: readonly EnemyTemplate[] = [...ENEMIES, ...MINIONS];

/** By then every blow that grows from round to round has reached its limit. */
const ROUNDS = 10;
const PLAYER: HexPos = { q: 0, r: 2 };
const DISTANCES: readonly HexPos[] = [{ q: 0, r: 1 }, { q: 0, r: 0 }, { q: 0, r: -1 }, { q: 0, r: -2 }];
/** Every enemy walks; only what it does besides that is worth a line. */
const WALKING: ReadonlySet<string> = new Set(['ADVANCE', 'HEEL', 'IDLE']);

function fighter(template: EnemyTemplate, position: HexPos): FighterState {
  const { id, name, archetype, hp, cpu } = template;
  return { uid: id, id, name, archetype, hp, maxHp: hp, armor: 0, cpu, cpuMax: cpu, position, statuses: [], stackCount: 0, power: 1, patternStep: 0, timer: null };
}

const damageOf = (plan: EnemyPlan): number => plan.steps.reduce((most, step) => (step.type === 'attack' ? Math.max(most, step.damage) : most), 0);

/** How strong an enemy is in the act where the player meets it first, in a group that does not change it. */
export function usual(id: string): { act: number; hp: number; dmgMul: number } {
  const template = templateOf(id);
  const act = Math.min(...ENCOUNTERS.filter((e) => e.members.some((m) => m.id === id)).flatMap((e) => e.acts));
  const [actScale, tierScale] = [ACT_SCALE[act], TIER_SCALE[template.tier]];
  return { act, hp: Math.round(template.hp * actScale.hp * tierScale.hp), dmgMul: actScale.dmg * tierScale.dmg };
}

/**
 * What an enemy does in one of its phases, found by asking its own planner in every situation that
 * matters to it. So the page can never say anything else than the fight.
 */
export function movesOf(id: string, phaseTwo: boolean): EnemyMove[] {
  const template = templateOf(id);
  const { dmgMul } = usual(id);
  const grid = new HexGrid(2);
  const actions = (phaseTwo && template.pattern2) || template.pattern || [];
  const found = new Map<string, EnemyMove>();
  for (let round = 1; round <= ROUNDS; round += 1) {
    for (const at of DISTANCES) {
      for (const marked of [false, true]) {
        for (const timer of template.role === 'fork' ? [1, 0] : [null]) {
          const enemy = { ...fighter(template, at), patternStep: (round - 1) % Math.max(1, actions.length), timer };
          const player: FighterState = { ...enemy, uid: 'p', position: PLAYER, stackCount: marked ? 1 : 0, statuses: marked ? [{ kind: 'vulnerable', value: 1, duration: 2 }] : [] };
          for (const ward of template.role === 'guard' ? [null, at] : [null]) {
            const plan = planAction({ grid, enemy, player, round, phaseTwo, ward, forkRoom: true, damage: (base, _hits, locked) => enemyDamage(base, locked, dmgMul) });
            if (WALKING.has(plan.label)) continue;
            const known = found.get(plan.label);
            if (known) known.most = Math.max(known.most, damageOf(plan));
            else found.set(plan.label, { plan, most: damageOf(plan) });
          }
        }
      }
    }
  }
  return [...found.values()];
}
