import type { CombatSnapshot } from '../game/combat/CombatSystem';
import { FALL_DAMAGE } from '../game/combat/enemies';
import type { HexGrid, HexPos } from '../game/grid/HexGrid';

export type CursorDirection = 'left' | 'right' | 'up' | 'down';

/** What the hovered hex would do: hexes in the blast, and the way of a shoved enemy. */
export interface BoardAim {
  cells: readonly HexPos[];
  push: { path: readonly HexPos[]; blocked: boolean } | null;
}

const key = (pos: HexPos) => `${pos.q},${pos.r}`;

/** Total damage announced for every marked hex: by attacks on fixed hexes, and by the one that breaks away. */
export function dangerMap(intents: CombatSnapshot['intents'], falling: HexPos | null = null): Map<string, number> {
  const danger = new Map<string, number>(falling ? [[key(falling), FALL_DAMAGE]] : []);
  for (const { aim, damageAt } of intents) {
    if (aim?.mode !== 'locked') continue;
    aim.cells.forEach((cell, i) => danger.set(key(cell), (danger.get(key(cell)) ?? 0) + (damageAt[i] ?? 0)));
  }
  return danger;
}

/** The next hex for the keyboard cursor. Up and down zigzag, so that the cursor stays in its column. */
export function moveCursor(grid: HexGrid, { q, r }: HexPos, direction: CursorDirection): HexPos {
  const even = r % 2 === 0;
  const options: Record<CursorDirection, HexPos[]> = {
    left: [{ q: q - 1, r }],
    right: [{ q: q + 1, r }],
    up: even ? [{ q, r: r - 1 }, { q: q + 1, r: r - 1 }] : [{ q: q + 1, r: r - 1 }, { q, r: r - 1 }],
    down: even ? [{ q: q - 1, r: r + 1 }, { q, r: r + 1 }] : [{ q, r: r + 1 }, { q: q - 1, r: r + 1 }],
  };
  return options[direction].find((cell) => grid.isInside(cell) || grid.isWall(cell)) ?? { q, r };
}
