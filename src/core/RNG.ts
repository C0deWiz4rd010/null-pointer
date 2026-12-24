import seedrandom from 'seedrandom';

/** Inner state of the generator (ARC4): plain JSON, about 1 KB. */
export interface RngState {
  i: number;
  j: number;
  S: number[];
}

const isByte = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255;

/** Is `raw` (from a save) a state this generator can continue from? */
export function isRngState(raw: unknown): raw is RngState {
  if (typeof raw !== 'object' || raw === null) return false;
  const { i, j, S } = raw as Partial<RngState>;
  return isByte(i) && isByte(j) && Array.isArray(S) && S.length === 256 && S.every(isByte) && new Set(S).size === 256;
}

export class RNG {
  private readonly generator: seedrandom.StatefulPRNG<seedrandom.State.Arc4>;

  /** With `state`, the generator continues exactly where that state was taken; the seed is ignored. */
  constructor(seed: string, state?: RngState) {
    this.generator = seedrandom(seed, { state: state ?? true });
  }

  getState(): RngState {
    const { i, j, S } = this.generator.state();
    return { i, j, S: [...S] };
  }

  static fromState(state: RngState): RNG {
    return new RNG('restored', state);
  }

  float(): number {
    return this.generator();
  }

  int(min: number, max: number): number {
    return Math.floor(this.float() * (max - min + 1)) + min;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from empty collection');
    }

    return items[this.int(0, items.length - 1)];
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];

    for (let index = copy.length - 1; index > 0; index -= 1) {
      const otherIndex = this.int(0, index);
      [copy[index], copy[otherIndex]] = [copy[otherIndex], copy[index]];
    }

    return copy;
  }
}
