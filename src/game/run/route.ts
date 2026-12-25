import type { RNG } from '../../core/RNG';
import type { Encounter } from '../data/encounters';
import type { FloorPlan, MapNode, NodeType } from './RunPlan';

export const ACTS = 3;
/** Four floors with a choice of ways, then the boss. */
export const FLOORS_PER_ACT = 5;
export const TOTAL_FLOORS = ACTS * FLOORS_PER_ACT;

/** What stands on each floor of an act besides the elites, as weights. The last one is the floor before the boss. */
const WEIGHTS: ReadonlyArray<Partial<Record<NodeType, number>>> = [
  { fight: 1 },
  { fight: 44, event: 24, signal: 22, shop: 10, rest: 6 },
  { fight: 24, event: 18, signal: 20, rest: 14, shop: 12, cache: 26 },
  { rest: 30, shop: 26, fight: 22, event: 16, signal: 18, cache: 26 },
];

/** What waits behind an unknown signal. */
const BEHIND_SIGNAL: Partial<Record<NodeType, number>> = { event: 42, fight: 28, cache: 18, shop: 12 };

const COMBAT: readonly NodeType[] = ['fight', 'elite'];
const RECOVERY: readonly NodeType[] = ['rest', 'shop'];

function pickWeighted(rng: RNG, weights: Partial<Record<NodeType, number>>): NodeType {
  const entries = Object.entries(weights) as Array<[NodeType, number]>;
  let roll = rng.float() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) {
    roll -= w;
    if (roll < 0) return key;
  }
  return entries[entries.length - 1][0];
}

/** Ways between two floors that never cross: every node has a way in and a way out. */
function connect(rng: RNG, from: number, to: number): number[][] {
  const ways: number[][] = Array.from({ length: from }, () => []);
  let [i, j] = [0, 0];
  ways[0].push(0);
  while (i < from - 1 || j < to - 1) {
    const roll = rng.float();
    if (i === from - 1) j += 1;
    else if (j === to - 1) i += 1;
    else if (roll < 0.4) { i += 1; j += 1; } else if (roll < 0.72) j += 1;
    else i += 1;
    ways[i].push(j);
  }
  return ways;
}

/** The shape of an act: types and ways, not yet who waits there. */
export interface ActShape {
  types: NodeType[][];
  /** `ways[floor][node]`: the nodes of the next floor it leads to. */
  ways: number[][][];
}

/** Every way through an act, as node numbers floor by floor. */
export function pathsThrough({ types, ways }: ActShape): number[][] {
  let paths = types[0].map((_, i) => [i]);
  for (let floor = 0; floor < types.length - 1; floor += 1) paths = paths.flatMap((path) => ways[floor][path[floor]].map((next) => [...path, next]));
  return paths;
}

/** What every act promises the player. The generator draws until all of it holds; the tests check the same list. */
export const ROUTE_RULES: Readonly<Record<string, (shape: ActShape, act: number) => boolean>> = {
  'every way has a rest or a shop before the boss': (shape) => pathsThrough(shape).every((path) => path.some((n, floor) => RECOVERY.includes(shape.types[floor][n]))),
  'two elites, never on the same way': (shape) => shape.types.flat().filter((type) => type === 'elite').length === 2
    && pathsThrough(shape).every((path) => path.filter((n, floor) => shape.types[floor][n] === 'elite').length <= 1),
  'nobody is forced into an elite': ({ types, ways }) => ways.every((floor, f) => floor.every((next) => next.some((n) => types[f + 1][n] !== 'elite'))),
  'at least two fights before the boss': (shape) => pathsThrough(shape).every((path) => path.filter((n, floor) => COMBAT.includes(shape.types[floor][n])).length >= 2),
  'a fork offers different things': ({ types, ways }) => ways.every((floor, f) => floor.every((next) => {
    const offers = next.map((n) => types[f + 1][n]).filter((type) => type !== 'fight');
    return new Set(offers).size === offers.length;
  })),
  'no place twice in a row': (shape) => pathsThrough(shape).every((path) => path.every((n, floor) => {
    const type = shape.types[floor][n];
    return floor === 0 || type === 'fight' || type !== shape.types[floor - 1][path[floor - 1]];
  })),
  'one store at most, two signals at most': ({ types }) => types.flat().filter((type) => type === 'cache').length <= 1 && types.flat().filter((type) => type === 'signal').length <= 2,
  'every act has a rest and a shop': ({ types }) => RECOVERY.every((type) => types.flat().includes(type)),
  'the second floor offers a fight and something else': ({ types }) => types[1].includes('fight') && types[1].some((type) => type !== 'fight'),
  'a choice on every way': (shape) => pathsThrough(shape).every((path) => path.slice(0, 3).some((n, floor) => shape.ways[floor][n].length > 1)),
  'the first act starts gently': ({ types }, act) => act > 0 || !types[1].some((type) => type === 'shop' || type === 'rest' || type === 'elite'),
};

/** Used if luck fails for too long; it keeps every rule. */
const PLAIN_ACT = (first: number): ActShape => ({
  types: [Array.from({ length: first }, () => 'fight'), ['fight', 'event', 'fight'], ['elite', 'fight', 'elite'], ['rest', 'shop'], ['boss']],
  ways: [first === 1 ? [[0, 1, 2]] : [[0, 1], [1, 2]], [[0, 1], [1], [1, 2]], [[0], [0, 1], [1]], [[0], [0]]],
});

/** Draws the ways, then two places for the elites, then the rest so that neighbours differ. */
function draft(rng: RNG, act: number): ActShape {
  const widths = [act === 0 ? 1 : 2, rng.int(2, 3), 3, rng.int(2, 3), 1];
  const ways = widths.slice(0, -1).map((width, floor) => connect(rng, width, widths[floor + 1]));
  const types: NodeType[][] = widths.map((width, floor) => Array.from({ length: width }, () => (floor === 4 ? 'boss' : 'fight')));
  const paths = pathsThrough({ types, ways });
  const spots = widths.flatMap((width, floor) => (floor > (act === 0 ? 1 : 0) && floor < 4 ? Array.from({ length: width }, (_, n) => [floor, n] as const) : []));
  /** Whether every node before this floor can also go somewhere else than to these places. */
  const avoidable = (...places: Array<readonly [number, number]>) => places.every(([floor]) => ways[floor - 1].every((next) => next.some((n) => !places.some((p) => p[0] === floor && p[1] === n))));
  const pairs = spots.flatMap((one, i) => spots.slice(i + 1)
    .filter((two) => !paths.some((path) => path[one[0]] === one[1] && path[two[0]] === two[1]) && avoidable(one, two))
    .map((two) => [one, two]));
  const elites = pairs.length > 0 ? rng.pick(pairs) : [];
  for (const [floor, n] of elites) types[floor][n] = 'elite';
  for (let floor = 1; floor < 4; floor += 1) {
    for (let n = 0; n < widths[floor]; n += 1) {
      if (types[floor][n] === 'elite') continue;
      const weights = { ...WEIGHTS[floor] };
      // Nobody can afford a shop or needs a rest after a single fight.
      if (act === 0 && floor === 1) for (const type of RECOVERY) delete weights[type];
      ways[floor - 1].forEach((next, parent) => {
        if (!next.includes(n)) return;
        for (const near of [types[floor - 1][parent], ...next.filter((m) => m < n).map((m) => types[floor][m])]) if (near !== 'fight') delete weights[near];
      });
      // Last chance: whoever comes here without a rest or a shop finds one now, everybody else something new.
      if (floor === 3) {
        const covered = paths.every((path) => path[3] !== n || [1, 2].some((f) => RECOVERY.includes(types[f][path[f]])));
        for (const type of Object.keys(weights) as NodeType[]) if (RECOVERY.includes(type) === covered) delete weights[type];
      }
      if (Object.keys(weights).length > 0) types[floor][n] = pickWeighted(rng, weights);
    }
  }
  return { types, ways };
}

export function drawAct(rng: RNG, act: number): ActShape {
  for (let tries = 0; tries < 2000; tries += 1) {
    const shape = draft(rng, act);
    if (Object.values(ROUTE_RULES).every((rule) => rule(shape, act))) return shape;
  }
  return PLAIN_ACT(act === 0 ? 1 : 2);
}

/**
 * Builds the full run: three acts of five floors. The very first floor is a fixed fight against a group
 * marked as `opening`, so every run opens in combat. Deterministic for a given RNG.
 */
export function generateRunPlan(rng: RNG, encounters: readonly Encounter[]): FloorPlan[] {
  const plan: FloorPlan[] = [];
  for (let act = 0; act < ACTS; act += 1) {
    const { types, ways } = drawAct(rng, act);
    const here = encounters.filter((e) => e.acts.includes(act));
    const used = new Set<Encounter>();
    for (let actFloor = 0; actFloor < types.length; actFloor += 1) {
      const onFloor = new Set<Encounter>();
      /** Nothing comes back within an act before everything was offered, and never twice on one floor. */
      const group = (type: 'fight' | 'elite' | 'boss'): MapNode => {
        const from = here.filter((e) => (act === 0 && actFloor === 0 ? e.opening : e.tier === (type === 'fight' ? 'normal' : type)));
        const fresh = from.filter((e) => !used.has(e));
        const encounter = rng.pick(fresh.length > 0 ? fresh : from.filter((e) => !onFloor.has(e)));
        used.add(encounter);
        onFloor.add(encounter);
        return { type, enemyId: encounter.members[0].id, encounterId: encounter.id };
      };
      /** A signal keeps the promises of the route too: nothing that stands right before or behind it, no market too early. */
      const behind = (at: number): NodeType => {
        const weights = { ...BEHIND_SIGNAL };
        const before = plan.at(-1)?.nodes.filter((n) => n.next?.includes(at)).map((n) => n.inside?.type ?? n.type) ?? [];
        for (const near of [...before, ...ways[actFloor][at].map((n) => types[actFloor + 1][n])]) if (near !== 'fight') delete weights[near];
        if (act === 0 && actFloor === 1) delete weights.shop;
        return pickWeighted(rng, weights);
      };
      const node = (type: NodeType, at: number): MapNode => {
        if (type === 'fight' || type === 'elite' || type === 'boss') return group(type);
        return type === 'signal' ? { type, inside: node(behind(at), at) } : { type };
      };
      plan.push({ act, actFloor, nodes: types[actFloor].map((type, i) => ({ ...node(type, i), next: ways[actFloor]?.[i] ?? [] })) });
    }
  }
  return plan;
}

/** What the player can reach from the node they stand on. After a boss, every way into the next act is open. */
export function reachable(plan: readonly FloorPlan[], floorIndex: number, at: number): number[] {
  const next = plan[floorIndex + 1];
  if (!next) return [];
  return next.actFloor === 0 ? next.nodes.map((_, i) => i) : [...(plan[floorIndex]?.nodes[at]?.next ?? [])];
}
