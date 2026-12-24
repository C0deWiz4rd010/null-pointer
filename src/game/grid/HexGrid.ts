export interface HexPos {
  q: number;
  r: number;
}

export const DIRECTIONS: readonly HexPos[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export class HexGrid {
  /** Every hex a figure can stand on. */
  readonly cells: HexPos[];

  /** `walls` are left out of the board: nobody enters them, and shoves and lines stop there. */
  constructor(readonly radius = 2, readonly walls: readonly HexPos[] = []) {
    this.cells = [];

    for (let q = -radius; q <= radius; q += 1) {
      for (let r = -radius; r <= radius; r += 1) {
        const s = -q - r;
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) <= radius && !walls.some((w) => w.q === q && w.r === r)) {
          this.cells.push({ q, r });
        }
      }
    }
  }

  key(pos: HexPos): string {
    return `${pos.q},${pos.r}`;
  }

  isInside(pos: HexPos): boolean {
    return this.cells.some((cell) => cell.q === pos.q && cell.r === pos.r);
  }

  isWall(pos: HexPos): boolean {
    return this.walls.some((wall) => sameHex(wall, pos));
  }

  neighbors(pos: HexPos): HexPos[] {
    return DIRECTIONS.map((direction) => ({ q: pos.q + direction.q, r: pos.r + direction.r })).filter((cell) => this.isInside(cell));
  }

  distance(a: HexPos, b: HexPos): number {
    return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
  }

  /** Steps on foot from `from` to `to` around the walls; Infinity without a way. */
  steps(from: HexPos, to: HexPos): number {
    if (this.walls.length === 0) return this.distance(from, to);
    const seen = new Set([this.key(from)]);
    let ring = [from];
    for (let n = 0; ring.length > 0; n += 1) {
      if (ring.some((cell) => sameHex(cell, to))) return n;
      ring = ring.flatMap((cell) => this.neighbors(cell)).filter((cell) => !seen.has(this.key(cell)) && seen.add(this.key(cell)));
    }
    return Infinity;
  }

  /** Can everybody still reach every hex? */
  get connected(): boolean {
    return this.reachable(this.cells[0], this.cells.length).length === this.cells.length - 1;
  }

  stepToward(from: HexPos, to: HexPos, blocked: HexPos[] = []): HexPos {
    const blockedKeys = new Set(blocked.map((cell) => this.key(cell)));

    const candidates = this.neighbors(from)
      .filter((candidate) => !blockedKeys.has(this.key(candidate)))
      .sort((left, right) => this.steps(left, to) - this.steps(right, to));

    return candidates[0] ?? from;
  }

  /**
   * The next hex on the way to `to`, or null if every way closer is blocked. Hexes in `avoid` are
   * only taken when there is no other. With `detour`, a step to the side counts as well.
   */
  closerStep(from: HexPos, to: HexPos, blocked: HexPos[], avoid: HexPos[] = [], detour = false): HexPos | null {
    const now = this.steps(from, to);
    const rank = (cell: HexPos) => this.steps(cell, to) * 2 + (avoid.some((a) => sameHex(a, cell)) ? 1 : 0);
    const options = this.neighbors(from)
      .filter((cell) => !blocked.some((b) => sameHex(b, cell)) && this.steps(cell, to) < now + (detour ? 1 : 0))
      .sort((a, b) => rank(a) - rank(b));
    return options[0] ?? null;
  }

  /**
   * Moves `target` up to `steps` hexes in one fixed direction away from `origin`. The edge of the
   * board or a figure stops it: the steps left over are `blocked`, `obstacle` is the hex it ran into.
   */
  push(origin: HexPos, target: HexPos, steps: number, occupied: HexPos[] = []): PushResult {
    const dir = pushDirection(origin, target);
    const path = [target];
    for (let done = 0; done < steps; done += 1) {
      const last = path[path.length - 1];
      const next = { q: last.q + dir.q, r: last.r + dir.r };
      if (!this.isInside(next) || occupied.some((cell) => sameHex(cell, next))) {
        return { path, blocked: steps - done, obstacle: next };
      }
      path.push(next);
    }
    return { path, blocked: 0, obstacle: null };
  }

  /**
   * BFS: all hexes reachable from `from` within `maxSteps` steps, excluding start hex.
   * Cells in `blocked` are treated as impassable.
   */
  reachable(from: HexPos, maxSteps: number, blocked: HexPos[] = []): HexPos[] {
    const blockedKeys = new Set(blocked.map((cell) => this.key(cell)));
    const visited = new Set<string>();
    const queue: Array<{ pos: HexPos; steps: number }> = [{ pos: from, steps: 0 }];
    const result: HexPos[] = [];

    visited.add(this.key(from));

    while (queue.length > 0) {
      const { pos, steps } = queue.shift()!;

      if (!sameHex(pos, from)) {
        result.push(pos);
      }

      if (steps >= maxSteps) continue;

      for (const neighbor of this.neighbors(pos)) {
        const k = this.key(neighbor);
        if (!visited.has(k) && !blockedKeys.has(k)) {
          visited.add(k);
          queue.push({ pos: neighbor, steps: steps + 1 });
        }
      }
    }

    return result;
  }
}

export interface PushResult {
  /** All hexes from start to end. */
  path: HexPos[];
  /** Steps that did not happen because something was in the way. */
  blocked: number;
  /** The hex (possibly outside the board) that stopped the push. */
  obstacle: HexPos | null;
}

export function sameHex(left: HexPos, right: HexPos): boolean {
  return left.q === right.q && left.r === right.r;
}

/** Position in the plane, in units of one hex. */
const flat = (pos: HexPos) => ({ x: pos.q + pos.r / 2, y: pos.r * (Math.sqrt(3) / 2) });

/** Angle in degrees (0-180) between the ways from `from` to two hexes. */
function angleBetween(from: HexPos, a: HexPos, b: HexPos): number {
  const o = flat(from);
  const u = { x: flat(a).x - o.x, y: flat(a).y - o.y };
  const v = { x: flat(b).x - o.x, y: flat(b).y - o.y };
  const cos = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/** The hex direction closest to "from origin to target"; exactly between two, the first one clockwise wins. */
export function pushDirection(origin: HexPos, target: HexPos): HexPos {
  const angle = (dir: HexPos) => angleBetween(origin, { q: origin.q + dir.q, r: origin.r + dir.r }, target);
  return DIRECTIONS.reduce((best, dir) => (angle(dir) < angle(best) - 0.001 ? dir : best));
}

function roundHex(q: number, r: number): HexPos {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq + 0, r: rr + 0 };
}

/** The straight line from `from` (excluded) through `to`, as long as `inside` holds. */
export function hexLine(from: HexPos, to: HexPos, inside: (cell: HexPos) => boolean): HexPos[] {
  const n = (Math.abs(from.q - to.q) + Math.abs(from.r - to.r) + Math.abs(from.q + from.r - to.q - to.r)) / 2;
  if (n === 0) return [];
  const cells: HexPos[] = [];
  for (let k = 1; k < 20; k += 1) {
    // The tiny offset keeps lines along an edge on one side.
    const cell = roundHex(from.q + ((to.q - from.q) * k) / n + 1e-6, from.r + ((to.r - from.r) * k) / n + 2e-6);
    if (!inside(cell)) break;
    cells.push(cell);
  }
  return cells;
}

/** Whole rows of the board through `to`: the first along the way from `from`, then the next ones clockwise. */
export function hexRows(grid: HexGrid, from: HexPos, to: HexPos, count: number): HexPos[] {
  const { q, r } = pushDirection(from, to);
  const first = DIRECTIONS.findIndex((d) => d.q === q && d.r === r);
  const axes = Array.from({ length: count }, (_, i) => DIRECTIONS[(first + i) % 6]);
  return grid.cells.filter((cell) => axes.some((d) => (cell.q - to.q) * d.r === (cell.r - to.r) * d.q));
}

/** The hex in front of `from` towards `to`, and the three behind it. Always contains a `to` within two hexes. */
export function hexCone(from: HexPos, to: HexPos): HexPos[] {
  const dir = pushDirection(from, to);
  const near = { q: from.q + dir.q, r: from.r + dir.r };
  const far = DIRECTIONS.map((d) => ({ q: near.q + d.q, r: near.r + d.r }))
    .filter((cell) => angleBetween(from, near, cell) < 31);
  return [near, ...far];
}