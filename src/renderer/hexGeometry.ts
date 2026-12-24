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
  /** Upper edge of the part of the canvas that nothing covers. */
  top: number;
}

/** Space at the edges of the canvas that is covered by the page. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The board is seen from above at an angle: depth is squashed by this factor (same value in art/kit.py). */
export const TILT = 0.75;

// What the board (`new HexGrid(2)`) needs around its centre, in hex radii. Figures rise above the last row.
const HALF_WIDTH = 4.45;
// Below the last row are the HP bar and the status tokens of a figure.
const ABOVE = 3.95;
const BELOW = 3.45;

/** Fits the pointy-top board into the part of the canvas that is not covered. */
export function computeLayout(width: number, height: number, insets: Insets = NO_INSETS): HexLayout {
  const w = Math.max(1, width - insets.left - insets.right);
  const h = Math.max(1, height - insets.top - insets.bottom);
  const radius = Math.max(16, Math.min(w / (2 * HALF_WIDTH), h / (ABOVE + BELOW), 120));
  const slack = Math.max(0, h - radius * (ABOVE + BELOW));
  return { centerX: insets.left + w / 2, centerY: insets.top + slack / 2 + radius * ABOVE, radius, top: insets.top };
}

export function axialToPixel(pos: HexPos, layout: HexLayout): Point {
  return {
    x: layout.centerX + layout.radius * Math.sqrt(3) * (pos.q + pos.r / 2),
    y: layout.centerY + layout.radius * 1.5 * TILT * pos.r,
  };
}

/** Corner points (flat array x0,y0,x1,y1,...) of a pointy-top hex lying on the board. */
export function hexPoints(center: Point, radius: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(center.x + radius * Math.cos(angle), center.y + radius * TILT * Math.sin(angle));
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
  tolerance = 0.95,
): HexPos | null {
  const r = layout.radius;
  if (r <= 0) return null;
  const rCoord = (sy - layout.centerY) / (r * 1.5 * TILT);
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
  return Math.hypot(sx - point.x, (sy - point.y) / TILT) < r * tolerance ? candidate : null;
}

export function hexKey(pos: HexPos): string {
  return `${pos.q},${pos.r}`;
}
