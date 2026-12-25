import { describe, expect, test } from 'vitest';
import { RNG } from '../src/core/RNG';
import { ENCOUNTERS } from '../src/game/data/encounters';
import { ACTS, FLOORS_PER_ACT, ROUTE_RULES, TOTAL_FLOORS, drawAct, generateRunPlan, reachable } from '../src/game/run/route';

const SEEDS = Array.from({ length: 150 }, (_, i) => `route-${i}`);
const plans = SEEDS.map((seed) => generateRunPlan(new RNG(seed), ENCOUNTERS));

describe('the branching route', () => {
  test.each(Object.keys(ROUTE_RULES))('%s', (name) => {
    for (const seed of SEEDS) for (let act = 0; act < ACTS; act += 1) expect(ROUTE_RULES[name](drawAct(new RNG(`${seed}:${act}`), act), act), `${seed} act ${act}`).toBe(true);
  });

  test.each([[0, 200], [1, 60], [2, 60]])('luck never runs out: act %i is found within a few tries', (act, tries) => {
    let draws = 0;
    for (const seed of SEEDS) {
      const rng = new RNG(seed);
      const float = rng.float.bind(rng);
      rng.float = () => { draws += 1; return float(); };
      drawAct(rng, act);
    }
    // One try takes about 20 numbers.
    expect(draws / SEEDS.length).toBeLessThan(20 * tries);
  });

  test('no act comes up again and again', () => {
    for (let act = 0; act < ACTS; act += 1) {
      const seen = new Map<string, number>();
      for (const seed of SEEDS) { const shape = JSON.stringify(drawAct(new RNG(`${seed}:${act}`), act)); seen.set(shape, (seen.get(shape) ?? 0) + 1); }
      expect(Math.max(...seen.values()), `act ${act}`).toBeLessThan(SEEDS.length / 10);
    }
  });

  test('15 floors, three acts, one boss at the end of each, one fight at the start', () => {
    for (const plan of plans) {
      expect(plan).toHaveLength(TOTAL_FLOORS);
      expect(plan[0].nodes).toEqual([expect.objectContaining({ type: 'fight' })]);
      for (const { actFloor, nodes } of plan) {
        expect(nodes.map((n) => n.type).includes('boss')).toBe(actFloor === FLOORS_PER_ACT - 1);
        expect(nodes.length).toBeLessThanOrEqual(3);
        if (actFloor === FLOORS_PER_ACT - 1) expect(nodes).toHaveLength(1);
      }
    }
  });

  test('ways never cross and leave nobody out', () => {
    for (const plan of plans) {
      plan.forEach((floor, f) => {
        if (floor.actFloor === FLOORS_PER_ACT - 1) { expect(floor.nodes[0].next).toEqual([]); return; }
        const ways = floor.nodes.flatMap((n, i) => n.next!.map((to) => [i, to]));
        for (const [a, b] of ways) for (const [c, d] of ways) expect((a - c) * (b - d)).toBeGreaterThanOrEqual(0);
        expect(new Set(ways.map(([, to]) => to)).size).toBe(plan[f + 1].nodes.length);
        for (const n of floor.nodes) expect(n.next!.length).toBeGreaterThan(0);
      });
    }
  });

  test('a way taken closes others', () => {
    let closed = 0;
    let total = 0;
    for (const plan of plans) for (let f = 1; f < plan.length - 1; f += 1) {
      if (plan[f + 1].actFloor === 0 || plan[f + 1].actFloor === FLOORS_PER_ACT - 1) continue;
      for (const n of plan[f].nodes) { total += 1; if (n.next!.length < plan[f + 1].nodes.length) closed += 1; }
    }
    expect(closed / total).toBeGreaterThan(0.5);
  });

  test('a signal hides something to do, never a rest or an elite', () => {
    const inside = plans.flat().flatMap((f) => f.nodes).filter((n) => n.type === 'signal').map((n) => n.inside!);
    expect(inside.length).toBeGreaterThan(50);
    expect(new Set(inside.map((n) => n.type))).toEqual(new Set(['event', 'fight', 'cache', 'shop']));
    for (const n of inside) expect(n.type === 'fight').toBe(n.enemyId !== undefined);
  });

  test('a signal keeps the promises of the route: no market too early, no place twice in a row', () => {
    const kind = (n: (typeof plans)[0][0]['nodes'][0]) => n.inside?.type ?? n.type;
    for (const plan of plans) {
      expect(plan[1].nodes.map(kind)).not.toContain('shop');
      plan.forEach((floor, f) => {
        if (floor.actFloor === FLOORS_PER_ACT - 1) return;
        for (const n of floor.nodes) for (const to of n.next!) if (kind(n) !== 'fight') expect(kind(plan[f + 1].nodes[to]), `floor ${f}`).not.toBe(kind(n));
      });
    }
  });

  test('after a boss every way into the next act is open', () => {
    const plan = plans[0];
    expect(reachable(plan, FLOORS_PER_ACT - 1, 0)).toEqual(plan[FLOORS_PER_ACT].nodes.map((_, i) => i));
    expect(reachable(plan, 0, 0)).toEqual(plan[0].nodes[0].next);
    expect(reachable(plan, TOTAL_FLOORS - 1, 0)).toEqual([]);
  });
});
