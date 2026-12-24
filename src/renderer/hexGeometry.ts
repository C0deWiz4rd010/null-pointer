import type { HexPos } from '../game/grid/HexGrid';

export interface Point {
  x: number;
  y: number;
}

/** Pixel placement of the hex board inside the canvas (all values in CSS pixels). */
export interface HexLayout {
  centerX: number;
  centerY: number;
  radius: number;
}

/** Board radius in hexes (the grid is `new HexGrid(2)`: 5 cells across, 5 rows). */
const BOARD_COLS = 5;
const BOARD_ROWS = 5;

/**
 * Fits the pointy-top board into `width` x `height`. The board is roughly
 * `radius * sqrt(3) * BOARD_COLS` wide and `radius * 1.5 * BOARD_ROWS + radius / 2` tall.
 * `topInset` reserves space at the top (for the intent boxes on small screens).
 */
export function computeLayout(width: number, height: number, topInset = 0): HexLayout {
  const usable = Math.max(1, height - topInset);
  const byWidth = (width * 0.96) / (Math.sqrt(3) * BOARD_COLS);
  const byHeight = (usable * 0.94) / (1.5 * BOARD_ROWS + 0.5);
  const radius = Math.max(18, Math.min(byWidth, byHeight, 96));
  return { centerX: width / 2, centerY: topInset + usable / 2, radius };
}

export function axialToPixel(pos: HexPos, layout: HexLayout): Point {
  return {
    x: layout.centerX + layout.radius * Math.sqrt(3) * (pos.q + pos.r / 2),
    y: layout.centerY + layout.radius * 1.5 * pos.r,
  };
}

/** Corner points (flat array x0,y0,x1,y1,...) of a pointy-top hex centered at `center`. */
export function hexPoints(center: Point, radius: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(center.x + radius * Math.cos(angle), center.y + radius * Math.sin(angle));
  }
  return pts;
}

/** Diagonal lines that fill a hex, as [x0,y0,x1,y1]. */
export function hatchLines(center: Point, radius: number, gap: number): Array<[number, number, number, number]> {
  const pts = hexPoints({ x: 0, y: 0 }, radius);
  const lines: Array<[number, number, number, number]> = [];
  // Every line is x + y = c; it crosses the outline of the hex at exactly two points.
  for (let c = -radius * 1.4 + gap / 2; c < radius * 1.4; c += gap) {
    const hits: Point[] = [];
    for (let i = 0; i < 12; i += 2) {
      const [ax, ay, bx, by] = [pts[i], pts[i + 1], pts[(i + 2) % 12], pts[(i + 3) % 12]];
      const t = (c - ax - ay) / (bx - ax + by - ay);
      if (t >= 0 && t < 1) hits.push({ x: center.x + ax + (bx - ax) * t, y: center.y + ay + (by - ay) * t });
    }
    if (hits.length === 2) lines.push([hits[0].x, hits[0].y, hits[1].x, hits[1].y]);
  }
  return lines;
}

/**
 * Nearest hex to a canvas point, or null when the point is outside every hex.
 * Pass `inside` to also reject hexes that are not part of the board.
 */
export function pixelToHex(
  sx: number,
  sy: number,
  layout: HexLayout,
  inside?: (pos: HexPos) => boolean,
  tolerance = 0.9,
): HexPos | null {
  const r = layout.radius;
  if (r <= 0) return null;
  const rCoord = (sy - layout.centerY) / (r * 1.5);
  const qCoord = (sx - layout.centerX) / (r * Math.sqrt(3)) - rCoord / 2;
  const s = -qCoord - rCoord;

  let rq = Math.round(qCoord);
  let rr = Math.round(rCoord);
  const rs = Math.round(s);
  const qDiff = Math.abs(rq - qCoord);
  const rDiff = Math.abs(rr - rCoord);
  const sDiff = Math.abs(rs - s);
  if (qDiff > rDiff && qDiff > sDiff) rq = -rr - rs;
  else if (rDiff > sDiff) rr = -rq - rs;

  // `+ 0` normalises -0 to 0 so results compare equal with plain coordinates.
  const candidate = { q: rq + 0, r: rr + 0 };
  if (inside && !inside(candidate)) return null;
  const point = axialToPixel(candidate, layout);
  const dx = sx - point.x;
  const dy = sy - point.y;
  return Math.hypot(dx, dy) < r * tolerance ? candidate : null;
}

/** Label text for a plain (non-field) cell, e.g. `3,2`. */
export function formatCell(pos: HexPos): string {
  return `${(pos.q + 2).toString(16).toUpperCase()},${(pos.r + 2).toString(16).toUpperCase()}`;
}

export function hexKey(pos: HexPos): string {
  return `${pos.q},${pos.r}`;
}
