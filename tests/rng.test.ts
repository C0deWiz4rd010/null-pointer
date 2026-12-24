import { describe, expect, test } from 'vitest';
import { RNG, isRngState } from '../src/core/RNG';

describe('RNG', () => {
  test('produces deterministic sequences for a fixed seed', () => {
    const left = new RNG('same-seed');
    const right = new RNG('same-seed');

    const leftValues = [left.int(1, 10), left.int(1, 10), left.int(1, 10)];
    const rightValues = [right.int(1, 10), right.int(1, 10), right.int(1, 10)];

    expect(leftValues).toEqual(rightValues);
  });

  test('keeps the number sequence that seeds have always had', () => {
    const rng = new RNG('pin');
    expect(Array.from({ length: 5 }, () => rng.float())).toEqual([
      0.740355344689497, 0.8677742269858647, 0.7713459283347905, 0.9965479212027912, 0.15919708971050045,
    ]);
  });

  test('continues from a saved state, and saving does not advance the original', () => {
    const rng = new RNG('save');
    for (let i = 0; i < 37; i += 1) rng.float();
    const state = JSON.parse(JSON.stringify(rng.getState())) as unknown;
    expect(isRngState(state)).toBe(true);
    if (!isRngState(state)) return;
    const copy = RNG.fromState(state);
    const next = (r: RNG) => Array.from({ length: 100 }, () => r.float());
    const expected = next(copy);
    expect(next(rng)).toEqual(expected);
    expect(next(RNG.fromState(state))).toEqual(expected);
  });

  test('rejects damaged states', () => {
    const good = new RNG('x').getState();
    for (const bad of [null, {}, { ...good, i: 256 }, { ...good, j: 1.5 }, { ...good, S: good.S.slice(1) }, { ...good, S: good.S.map(() => 0) }]) {
      expect(isRngState(bad)).toBe(false);
    }
  });
});
