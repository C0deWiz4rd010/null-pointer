import type { Graphics } from 'pixi.js';
import type { Effects } from './Effects';
import { STATUS_COLOR } from './Figures';
import { TILT, hexPoints, type Point } from './hexGeometry';
import type { CastForm, Recipe, Signature, StrikeForm } from './recipes';
import { COLOR } from './theme';
import { easeOutCubic, pulse } from './tween';

/** A blow touches its target this long after it began, near or far. */
export const CONTACT_MS = 100;
export const FLIGHT_MS = 150;
/** Flight of the shell of an area card. */
export const SHELL_MS = 200;

export interface Strike {
  form: StrikeForm;
  from: Point;
  to: Point;
  /** Hex radius in pixels. */
  r: number;
  colour: number;
  /** Follow-up hits come from the other side. */
  index: number;
  /** Ms until the shell of an area card comes down. */
  delay?: number;
  /** Where the target is by now, if it moves while it is struck. */
  follow?: () => Point;
}

const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp = (t: number): number => Math.min(1, Math.max(0, t));

/** A crescent: thick in the middle, pointed at both ends. */
function crescent(g: Graphics, at: Point, radius: number, from: number, to: number, width: number): void {
  const points: number[] = [];
  const steps = 10;
  for (const [side, order] of [[1, 1], [-1, -1]] as const) {
    for (let i = 0; i <= steps; i += 1) {
      const k = order > 0 ? i / steps : 1 - i / steps;
      const angle = from + (to - from) * k;
      const reach = radius + side * width * Math.sin(Math.PI * k) * 0.5;
      points.push(at.x + Math.cos(angle) * reach, at.y + Math.sin(angle) * reach);
    }
  }
  g.drawPolygon(points);
}

/** A closed link of a chain. */
function link(g: Graphics, at: Point, angle: number, size: number, colour: number, flat: boolean): void {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [long, wide] = [size, flat ? size * 0.2 : size * 0.55];
  const corners = [[-long, -wide], [long, -wide], [long, wide], [-long, wide]].flatMap(([x, y]) => [at.x + x * cos - y * sin, at.y + x * sin + y * cos]);
  g.lineStyle(size * 0.95, COLOR.ground, 0.9).drawPolygon(corners).lineStyle(size * 0.45, colour).drawPolygon(corners);
}

/** Draws how blows travel and what cards do to the board. It never touches rules, HP or time. */
export class Strikes {
  constructor(private readonly effects: Effects) {}

  /** Shows the way of a blow; `land` runs when it touches the target, at once if effects are off. */
  strike(strike: Strike, land: () => void): void {
    const { form, from, to, r, colour, index } = strike;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    switch (form) {
      case 'slash': {
        const turn = index % 2 ? -1 : 1;
        this.effects.wait(CONTACT_MS, land);
        this.effects.paint(CONTACT_MS + 170, (g, t) => {
          const k = clamp((t * (CONTACT_MS + 170) - CONTACT_MS * 0.6) / 210);
          if (k <= 0) return;
          const [start, end] = [angle - turn * 1.5, angle - turn * 1.5 + turn * 3 * easeOutCubic(clamp(k * 1.6))];
          const middle = mix(to, from, 0.12);
          g.beginFill(COLOR.ground, 0.7 * (1 - k)); crescent(g, middle, r * 0.62, start, end, r * 0.42); g.endFill();
          g.beginFill(colour, 1 - k); crescent(g, middle, r * 0.62, start, end, r * 0.28); g.endFill();
          g.beginFill(COLOR.white, 1 - k); crescent(g, middle, r * 0.66, start, end, r * 0.1); g.endFill();
        });
        return;
      }
      case 'shove':
        // Three plates of pressure that widen on their way.
        this.effects.wait(FLIGHT_MS, land);
        this.effects.paint(FLIGHT_MS + 160, (g, t) => {
          for (let i = 0; i < 3; i += 1) {
            const k = clamp(t * 1.5 - i * 0.16);
            if (k <= 0 || k >= 1) continue;
            const width = r * (0.12 + 0.12 * (1 - i / 3)) * (1 - k * 0.5);
            const at = mix(from, to, k * 1.12);
            const reach = r * (0.35 + k * 0.55);
            g.beginFill(i ? colour : COLOR.silk, (1 - k) * 0.95);
            crescent(g, { x: at.x - Math.cos(angle) * reach, y: at.y - Math.sin(angle) * reach }, reach, angle - 0.85, angle + 0.85, width * 2);
            g.endFill();
          }
        });
        return;
      case 'chain':
        this.effects.wait(FLIGHT_MS, land);
        this.effects.paint(FLIGHT_MS + 260, (g, t) => {
          const out = clamp((t * (FLIGHT_MS + 260)) / FLIGHT_MS);
          const fade = clamp((1 - t) * 3);
          const end = strike.follow?.() ?? to;
          const count = Math.max(3, Math.round(Math.hypot(end.x - from.x, end.y - from.y) / (r * 0.3)));
          const lie = Math.atan2(end.y - from.y, end.x - from.x);
          g.alpha = fade;
          for (let i = 0; i <= count * out; i += 1) {
            const at = mix(from, end, i / count);
            link(g, { x: at.x, y: at.y + Math.sin((Math.PI * i) / count) * r * 0.25 * (1 - out) }, lie, r * 0.13, colour, i % 2 === 1);
          }
        });
        return;
      case 'drain':
        // The blow goes out, then what it took comes back.
        this.packet(from, to, r, colour, land);
        this.effects.paint(520, (g, t) => {
          for (let i = 0; i < 5; i += 1) {
            const k = clamp((t * 520 - FLIGHT_MS - i * 38) / 200);
            if (k <= 0 || k >= 1) continue;
            const at = mix(to, from, k * k);
            this.chip(g, { x: at.x, y: at.y - pulse(k) * r * (0.3 + (i % 3) * 0.18) }, r * 0.08, COLOR.goldLight, k * 6 + i);
          }
        });
        return;
      case 'ember':
        this.effects.wait(FLIGHT_MS, land);
        this.effects.paint(FLIGHT_MS + 90, (g, t) => {
          for (let i = 0; i < 8; i += 1) {
            const k = clamp(t * 1.55 - i * 0.07);
            if (k <= 0 || k >= 1) continue;
            const at = mix(from, to, k);
            const sway = Math.sin(i * 2.4 + k * 7) * r * 0.16 * (1 - k);
            const size = r * (0.15 - i * 0.012);
            const y = at.y - pulse(k) * r * 0.4 + sway;
            g.beginFill(i % 3 ? colour : COLOR.goldLight, 0.95).drawPolygon([at.x - size * 0.7, y, at.x, y - size * 1.7, at.x + size * 0.7, y, at.x, y + size * 0.7]).endFill();
          }
        });
        return;
      case 'plates':
        // The entries of the stack fly one after the other.
        this.effects.wait(FLIGHT_MS, land);
        this.effects.paint(FLIGHT_MS + 60, (g, t) => {
          for (let i = 0; i < 3; i += 1) {
            const k = clamp(t * 1.5 - i * 0.18);
            if (k <= 0 || k >= 1) continue;
            const at = mix(from, to, k);
            const y = at.y - pulse(k) * r * 0.55;
            const spin = Math.cos(k * 9 + i) * r * 0.24;
            const h = r * 0.09;
            g.lineStyle(Math.max(1, r * 0.03), COLOR.ground).beginFill(i % 2 ? COLOR.gold : COLOR.silk).drawPolygon([at.x - r * 0.24, y - spin * 0.3 - h, at.x + r * 0.24, y + spin * 0.3 - h, at.x + r * 0.24, y + spin * 0.3 + h, at.x - r * 0.24, y - spin * 0.3 + h]).endFill().lineStyle();
          }
        });
        return;
      case 'blast':
        // The shell itself flies once for all (see `shell`); every target waits for it.
        this.effects.wait(strike.delay ?? 0, land);
        return;
      default:
        this.packet(from, to, r, colour, land);
    }
  }

  /** The shell of an area card, and the wave over every hex it reaches. */
  shell(from: Point, centre: Point, radius: number, r: number, colour: number, landed: () => void): void {
    this.effects.paint(SHELL_MS, (g, t) => {
      const at = mix(from, centre, t);
      const y = at.y - pulse(t) * r * 1.3;
      g.beginFill(COLOR.ground, 0.35).drawEllipse(at.x, at.y, r * 0.2, r * 0.2 * TILT).endFill();
      g.lineStyle(Math.max(1, r * 0.05), COLOR.ground).beginFill(colour).drawPolygon(hexPoints({ x: at.x, y }, r * 0.2)).endFill().lineStyle();
      g.beginFill(COLOR.silk).drawCircle(at.x, y - r * 0.04, r * 0.06).endFill();
    }, () => {
      this.effects.ring(centre, colour, r, radius * 1.75 + 0.6);
      this.effects.ring(centre, COLOR.silk, r, radius * 1.2 + 0.4);
      this.effects.burst(centre, colour, 14, 190);
      landed();
    });
  }

  /** What the player's figure does while the card acts. */
  cast(form: CastForm, foot: Point, chest: Point, r: number): void {
    switch (form) {
      case 'charge':
        this.effects.paint(420, (g, t) => {
          for (let i = 0; i < 8; i += 1) {
            const k = clamp(t * 1.4 - (i % 4) * 0.1);
            if (k <= 0 || k >= 1) continue;
            const angle = (i / 8) * Math.PI * 2 + k;
            const reach = r * 1.15 * (1 - k * k);
            const [x, y] = [chest.x + Math.cos(angle) * reach, chest.y + Math.sin(angle) * reach * 0.8];
            g.lineStyle(r * 0.07 * (0.4 + k), COLOR.amber, 0.4 + k * 0.6).moveTo(x, y).lineTo(x + Math.cos(angle) * r * 0.22, y + Math.sin(angle) * r * 0.18);
          }
        });
        break;
      case 'guard':
        // Steel plates fold up around the figure.
        this.effects.paint(460, (g, t) => {
          const up = easeOutCubic(clamp(t * 2.2));
          const fade = clamp((1 - t) * 2.2);
          for (const i of [3, 4, 5, 2, 0, 1]) {
            const [a, b] = [hexPoints(foot, r * 0.82), i * 2];
            const [x0, y0, x1, y1] = [a[b], a[b + 1], a[(b + 2) % 12], a[(b + 3) % 12]];
            const h = r * 0.62 * up;
            g.lineStyle(Math.max(1, r * 0.035), COLOR.silk, fade * 0.8).beginFill(COLOR.steel, fade * (y0 + y1 > foot.y * 2 ? 0.34 : 0.2)).drawPolygon([x0, y0, x1, y1, x1, y1 - h, x0, y0 - h]).endFill();
          }
        });
        break;
      case 'surge':
        this.effects.paint(420, (g, t) => {
          for (let i = 0; i < 6; i += 1) {
            const k = clamp(t * 1.5 - i * 0.08);
            if (k <= 0 || k >= 1) continue;
            const angle = i * 1.05 + k * 2.5;
            this.chip(g, { x: foot.x + Math.cos(angle) * r * 0.5, y: foot.y + Math.sin(angle) * r * 0.5 * TILT - k * r * 1.2 }, r * 0.08 * (1.2 - k * 0.6), i % 2 ? COLOR.goldLight : COLOR.mint, angle);
          }
        });
        break;
      case 'blast': break;
    }
  }

  /** The extra picture of the twelve rare cards. `centre`: where they land. */
  signature(name: Signature, centre: Point, r: number, recipe: Recipe): void {
    const fire = STATUS_COLOR.burn;
    switch (name) {
      case 'forkBomb':
        // One bomb becomes two, four, eight.
        this.effects.paint(520, (g, t) => {
          const step = Math.min(3, Math.floor(t * 4));
          const k = clamp(t * 4 - step);
          const count = 2 ** step;
          for (let i = 0; i < count; i += 1) {
            const angle = (i / count) * Math.PI * 2 + step * 0.4;
            const reach = r * (step * 0.75 + easeOutCubic(k) * 0.75) * (step ? 1 : 0.3);
            const at = { x: centre.x + Math.cos(angle) * reach, y: centre.y + Math.sin(angle) * reach * TILT - pulse(k) * r * 0.4 };
            g.lineStyle(Math.max(1, r * 0.05), COLOR.ground, 1 - t * 0.4).beginFill(i % 2 ? fire : COLOR.amber, 1 - t * 0.4).drawPolygon(hexPoints(at, r * (0.26 - step * 0.04))).endFill();
          }
        }, () => this.effects.burst(centre, fire, 24, 260));
        break;
      case 'rowhammer':
        // Rows of memory cells are struck one after the other, each one once: a blinking board would hurt.
        this.effects.paint(520, (g, t) => {
          for (let row = -recipe.radius; row <= recipe.radius; row += 1) {
            const blow = pulse(clamp(t * 2 - (row + recipe.radius) / (recipe.radius * 2 + 1)));
            const half = r * Math.sqrt(3) * (recipe.radius + 0.5 - Math.abs(row) * 0.5);
            const y = centre.y + row * r * 1.5 * TILT;
            g.beginFill(row % 2 ? COLOR.gold : COLOR.goldLight, blow * 0.75).drawRect(centre.x - half, y - r * 0.08, half * 2, r * 0.16).endFill();
          }
        });
        this.effects.shake(4);
        break;
      case 'meltdown':
        // The solder of the whole board runs hot from the middle outwards.
        this.effects.paint(760, (g, t) => {
          const front = easeOutCubic(t) * r * 5;
          for (let i = 0; i < 4; i += 1) {
            const reach = front - i * r * 0.75;
            if (reach > 0) g.lineStyle(r * (0.34 - i * 0.05) * (1 - t * 0.6), [COLOR.goldLight, COLOR.amber, fire, COLOR.dangerDark][i], (1 - t) * 0.5).drawEllipse(centre.x, centre.y, reach, reach * TILT);
          }
        });
        this.effects.shake(6);
        this.effects.burst(centre, fire, 30, 300);
        break;
      case 'heartbleed':
        this.effects.paint(520, (g, t) => {
          const beat = 1 + pulse(clamp(t * 2.4)) * 0.35;
          const s = r * 0.34 * beat;
          const y = centre.y - r * 0.15;
          g.lineStyle(Math.max(2, r * 0.07), COLOR.ground, 1 - t).beginFill(COLOR.danger, 1 - t)
            .drawPolygon([0, 0.95, -0.95, 0, -0.95, -0.5, -0.5, -0.8, 0, -0.42, 0.5, -0.8, 0.95, -0.5, 0.95, 0].map((v, i) => (i % 2 ? y : centre.x) + v * s)).endFill().lineStyle();
          for (let i = 0; i < 4; i += 1) g.beginFill(COLOR.danger, 1 - t).drawEllipse(centre.x + (i - 1.5) * r * 0.2, y + s + t * r * (0.6 + (i % 2) * 0.4), r * 0.05, r * 0.1).endFill();
        });
        break;
      case 'segfault':
        // The plate under the target breaks into pieces.
        this.effects.paint(480, (g, t) => {
          const foot = { x: centre.x, y: centre.y + r * 0.7 };
          const corners = hexPoints(foot, r * 0.95);
          for (let i = 0; i < 6; i += 1) {
            const drift = easeOutCubic(t) * r * 0.35;
            const angle = (Math.PI / 180) * (60 * i);
            const [dx, dy] = [Math.cos(angle) * drift, Math.sin(angle) * drift * TILT + t * t * r * 0.4];
            const b = i * 2;
            g.lineStyle(Math.max(1, r * 0.05), COLOR.ground, 1 - t).beginFill(i % 2 ? COLOR.dangerDark : COLOR.danger, (1 - t) * 0.75)
              .drawPolygon([foot.x + dx, foot.y + dy, corners[b] + dx, corners[b + 1] + dy, corners[(b + 2) % 12] + dx, corners[(b + 3) % 12] + dy]).endFill();
          }
        });
        break;
      case 'overflow':
        // A column of cells fills up and spills over the edge.
        this.effects.paint(480, (g, t) => {
          for (let i = 0; i < 7; i += 1) {
            const k = clamp(t * 2.6 - i * 0.16);
            if (k <= 0) continue;
            const spill = i > 4 ? k * r * 0.7 * (i % 2 ? 1 : -1) : 0;
            g.lineStyle(Math.max(1, r * 0.03), COLOR.ground, 1 - t).beginFill(i > 4 ? COLOR.danger : COLOR.goldLight, 1 - t).drawRect(centre.x - r * 0.3 + spill, centre.y + r * (0.55 - i * 0.2), r * 0.6, r * 0.17).endFill();
          }
        });
        break;
      case 'logicBomb':
        // A countdown ring runs out, then it goes off.
        this.effects.paint(300, (g, t) => {
          g.lineStyle(r * 0.14, COLOR.ground, 0.8).drawCircle(centre.x, centre.y, r * 0.72);
          g.lineStyle(r * 0.09, COLOR.amber).arc(centre.x, centre.y, r * 0.72, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - t));
        }, () => {
          this.effects.ring(centre, COLOR.amber, r, 1.6);
          this.effects.burst(centre, COLOR.amber, 20, 240);
        });
        break;
      case 'race':
        // Two threads chase each other around the target.
        this.effects.paint(560, (g, t) => {
          for (const [side, colour] of [[0, COLOR.mint], [Math.PI, COLOR.amber]] as const) {
            for (let i = 0; i < 7; i += 1) {
              const angle = side + t * Math.PI * 4 * (side ? 1.25 : 1) - i * 0.16;
              g.beginFill(colour, (1 - i / 7) * clamp((1 - t) * 3)).drawCircle(centre.x + Math.cos(angle) * r * 0.85, centre.y + Math.sin(angle) * r * 0.45, r * (0.1 - i * 0.01)).endFill();
            }
          }
        });
        break;
      case 'rootShell':
        // Roots of copper grow out of the plate.
        this.effects.paint(620, (g, t) => {
          const grow = easeOutCubic(clamp(t * 1.8));
          const foot = { x: centre.x, y: centre.y + r * 0.7 };
          for (let i = 0; i < 7; i += 1) {
            const angle = (i / 7) * Math.PI * 2;
            g.lineStyle({ width: r * 0.09 * (1 - t * 0.6), color: i % 2 ? COLOR.gold : STATUS_COLOR.root, alpha: clamp((1 - t) * 2.5) }).moveTo(foot.x + Math.cos(angle) * r * 0.9, foot.y + Math.sin(angle) * r * 0.9 * TILT)
              .quadraticCurveTo(foot.x + Math.cos(angle + 0.7) * r * 0.75, foot.y - r * 0.5 * grow, foot.x + Math.cos(angle + 1.2) * r * 0.3 * grow, foot.y - r * 1.15 * grow);
          }
        });
        break;
      case 'heapSpray':
        this.effects.paint(560, (g, t) => {
          for (let i = 0; i < 22; i += 1) {
            const k = clamp(t * 1.8 - (i % 8) * 0.09);
            if (k <= 0 || k >= 1) continue;
            const angle = i * 2.4;
            const reach = Math.sqrt(i / 22) * r * (recipe.radius * 1.6 + 0.6);
            this.chip(g, { x: centre.x + Math.cos(angle) * reach, y: centre.y + Math.sin(angle) * reach * TILT - (1 - k) * r * 2.2 }, r * 0.11, i % 3 ? fire : COLOR.silk, i + k * 4);
          }
        });
        break;
      case 'kill':
        // SIGKILL: struck through.
        this.effects.paint(460, (g, t) => {
          const s = r * 0.8;
          const [a, b] = [easeOutCubic(clamp(t * 4)), easeOutCubic(clamp(t * 4 - 0.7))];
          for (const [width, colour] of [[r * 0.24, COLOR.ground], [r * 0.12, COLOR.danger]] as const) {
            g.lineStyle(width, colour, clamp((1 - t) * 2));
            if (a > 0) g.moveTo(centre.x - s, centre.y - s).lineTo(centre.x - s + s * 2 * a, centre.y - s + s * 2 * a);
            if (b > 0) g.moveTo(centre.x + s, centre.y - s).lineTo(centre.x + s - s * 2 * b, centre.y - s + s * 2 * b);
          }
        });
        break;
      case 'overvolt':
        this.effects.paint(420, (g, t) => {
          for (let arc = 0; arc < 3; arc += 1) {
            const seed = arc * 11 + Math.floor(t * 3) * 5;
            g.lineStyle(r * 0.07 * (1 - t * 0.5), arc ? COLOR.amber : COLOR.silk, clamp((1 - t) * 2));
            g.moveTo(centre.x + (arc - 1) * r * 0.5, centre.y - r * 1.8);
            for (let i = 1; i <= 6; i += 1) g.lineTo(centre.x + (arc - 1) * r * 0.5 * (1 - i / 6) + Math.sin(seed + i * 4.7) * r * 0.22, centre.y - r * 1.8 + (i / 6) * r * 2);
          }
        });
        break;
    }
  }

  /** A data packet: a small chip with a trail. */
  private packet(from: Point, to: Point, r: number, colour: number, land: () => void): void {
    this.effects.bolt(from, to, colour, r, land);
  }

  private chip(g: Graphics, at: Point, size: number, colour: number, angle: number): void {
    const [c, s] = [Math.cos(angle) * size, Math.sin(angle) * size];
    g.beginFill(colour).drawPolygon([at.x + c, at.y + s, at.x - s, at.y + c, at.x - c, at.y - s, at.x + s, at.y - c]).endFill();
  }
}
