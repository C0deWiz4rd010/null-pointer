import { BLEND_MODES, Container, Graphics, Sprite, Text } from 'pixi.js';
import type { FxLevel } from '../core/fx';
import { TILT, hexPoints, type Point } from './hexGeometry';
import { iconTexture } from './textures';
import { COLOR, FONT } from './theme';
import { easeOutCubic, type TweenPool } from './tween';

interface Part {
  gfx: Graphics;
  vx: number;
  vy: number;
  spin: number;
  life: number;
  maxLife: number;
  /** Height at which it lands and bounces. */
  floor: number;
}

interface Mote {
  gfx: Graphics;
  speed: number;
  phase: number;
}

export interface PopStyle {
  /** What it counts; only equal tags add up. */
  tag: string;
  amount?: number;
  sign?: '-' | '+' | '';
  icon?: Parameters<typeof iconTexture>[0];
  colour: number;
  size: number;
  /** Which part of it stands at the given point: 0 its left edge, 0.5 its middle, 1 its right edge. */
  align?: number;
  /** What struck. Equal blows from the same source are counted: "3 ×4 = 12". */
  source?: string;
}

interface Pop {
  root: Container;
  tag: string;
  total: number;
  since: number;
  hits: number;
  source: string | undefined;
  /** What every hit so far did; null if they differed or came from several sources. */
  each: number | null;
}

/** Blows this close together count as one attack. */
const SUM_SECONDS = 0.6;
const GRAVITY = 620;
/** After the scene stood still it moves on for at least this long, so that a volley never crawls. */
const STOP_GAP_MS = 160;
/** How fast the scene runs in slow motion. */
const SLOW_PACE = 0.25;
const METALS = [COLOR.gold, COLOR.steel, COLOR.silk, COLOR.ink];

/** Everything short-lived: flying parts, numbers, rings, bolts, shaking and the dust in the light. */
export class Effects {
  readonly layer = new Container();
  /** Numbers and icons, never hidden behind parts and bolts. */
  readonly labels = new Container();
  readonly dust = new Container();
  private parts: Part[] = [];
  private motes: Mote[] = [];
  private readonly pops = new Map<string, Pop>();
  private clock = 0;
  /** Width of the canvas. */
  private width = Infinity;
  private shakeStrength = 0;
  /** The camera gives way in the direction of a blow and comes back. */
  private readonly push: Point = { x: 0, y: 0 };
  private stopLeft = 0;
  /** Rest of the slow motion, in ms of real time. */
  private slowLeft = 0;
  private sinceStop = STOP_GAP_MS;
  /** Playing speed: 2 halves every stop, 0 has none. */
  pace = 1;
  private level: FxLevel = 'full';

  constructor(private readonly tweens: TweenPool, private readonly world: Container) {}

  /** Is anything flying or shaking apart from the tweens? */
  get busy(): boolean {
    return this.parts.length > 0 || this.shakeStrength > 0 || this.push.x !== 0 || this.push.y !== 0 || this.stopLeft > 0 || this.slowLeft > 0;
  }

  /** The scene stands still for a moment, so that a blow has weight. */
  hitStop(ms: number, now = false): void {
    if (this.level === 'off' || this.pace === 0 || ms <= 0 || (!now && this.stopLeft <= 0 && this.sinceStop < STOP_GAP_MS)) return;
    this.stopLeft = Math.max(this.stopLeft, ms / this.pace);
  }

  /** The scene runs slowly for a while: the last blow of a fight. */
  slowMotion(ms: number): void {
    if (this.level !== 'off' && this.pace !== 0) this.slowLeft = ms / this.pace;
  }

  /** How much of a frame reaches the scene; the rest is swallowed by a stop or by slow motion. */
  sceneTime(dtMs: number): number {
    const swallowed = Math.min(this.stopLeft, dtMs);
    this.stopLeft -= swallowed;
    this.sinceStop = swallowed > 0 ? 0 : this.sinceStop + dtMs;
    const slowed = Math.min(this.slowLeft, dtMs - swallowed);
    this.slowLeft -= slowed;
    return dtMs - swallowed - slowed * (1 - SLOW_PACE);
  }

  /** Something drawn anew in every frame for `ms`; `draw` starts with an empty sheet. */
  paint(ms: number, draw: (g: Graphics, t: number) => void, done: () => void = () => undefined): void {
    if (this.level === 'off') { done(); return; }
    const gfx = new Graphics();
    this.layer.addChild(gfx);
    this.tweens.add(ms, (t) => { gfx.clear(); draw(gfx, t); }, () => { gfx.destroy(); done(); });
  }

  /** Runs `then` after `ms` of the scene, at once if effects are off. */
  wait(ms: number, then: () => void): void {
    this.tweens.add(this.level === 'off' ? 0 : ms, () => undefined, then);
  }

  setLevel(level: FxLevel): void {
    this.level = level;
    this.dust.visible = level === 'full';
  }

  /** Dust motes drifting through the lamp light. */
  scatterDust(width: number, height: number): void {
    this.width = width;
    this.dust.removeChildren().forEach((c) => c.destroy());
    this.motes = Array.from({ length: Math.round(Math.min(26, (width * height) / 45000)) }, () => {
      const gfx = new Graphics().beginFill(COLOR.goldLight).drawCircle(0, 0, 0.8 + Math.random() * 1.6).endFill();
      gfx.blendMode = BLEND_MODES.ADD;
      gfx.position.set(Math.random() * width, Math.random() * height);
      this.dust.addChild(gfx);
      return { gfx, speed: 4 + Math.random() * 9, phase: Math.random() * 7 };
    });
  }

  /** A burst of small components: chips, nuts and sparks. */
  burst(at: Point, colour: number, count: number, speed: number): void {
    if (this.level === 'off') return;
    const max = this.level === 'full' ? 140 : 50;
    const n = this.level === 'full' ? count : Math.ceil(count / 2);
    for (let i = 0; i < n && this.parts.length < max; i += 1) {
      const size = 2 + Math.random() * 4;
      const fill = i % 2 ? colour : METALS[i % METALS.length];
      const gfx = new Graphics().beginFill(fill);
      if (i % 3 === 0) gfx.drawPolygon(hexPoints({ x: 0, y: 0 }, size));
      else gfx.drawRect(-size, -size / 2, size * 2, size);
      gfx.endFill();
      gfx.position.set(at.x, at.y);
      this.layer.addChild(gfx);
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      const life = 0.5 + Math.random() * 0.45;
      this.parts.push({ gfx, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v * 0.6 - speed * 0.9, spin: (Math.random() - 0.5) * 16, life, maxLife: life, floor: at.y + 8 + Math.random() * 26 });
    }
  }

  /** Soft lights that rise (healing). */
  rise(at: Point, colour: number, radius: number): void {
    if (this.level === 'off') return;
    for (let i = 0; i < 9; i += 1) {
      const gfx = new Graphics().beginFill(colour, 0.9).drawRect(-2, -6, 4, 12).drawRect(-6, -2, 12, 4).endFill();
      const x = at.x + (Math.random() - 0.5) * radius * 1.2;
      const y = at.y + (Math.random() - 0.3) * radius * 0.5;
      const scale = 0.4 + Math.random() * 0.6;
      this.layer.addChild(gfx);
      this.tweens.add(500 + Math.random() * 400, (t) => {
        gfx.position.set(x, y - t * radius * 1.1);
        gfx.scale.set(scale * (1 - t * 0.4));
        gfx.alpha = 1 - t * t;
      }, () => gfx.destroy());
    }
  }

  /** Ring that runs over the board. */
  ring(at: Point, colour: number, radius: number, reach: number): void {
    if (this.level === 'off') return;
    const gfx = new Graphics();
    gfx.position.set(at.x, at.y);
    this.layer.addChild(gfx);
    this.tweens.add(420, (t) => {
      gfx.clear().lineStyle(Math.max(1, radius * 0.14 * (1 - t)), colour, 1 - t).drawEllipse(0, 0, radius * (0.4 + reach * t), radius * (0.4 + reach * t) * TILT);
    }, () => gfx.destroy(), easeOutCubic);
  }

  /** A glowing bolt from one figure to another; `hit` runs when it arrives. */
  bolt(from: Point, to: Point, colour: number, radius: number, hit: () => void): void {
    if (this.level === 'off') { hit(); return; }
    const gfx = new Graphics();
    gfx.blendMode = BLEND_MODES.ADD;
    this.layer.addChild(gfx);
    const tail = 0.28;
    const at = (t: number): Point => {
      const k = Math.min(1, Math.max(0, t));
      return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k - Math.sin(Math.PI * k) * radius * 0.35 };
    };
    this.tweens.add(150, (t) => {
      const head = at(t);
      gfx.clear();
      for (let i = 0; i < 5; i += 1) {
        const [a, b] = [at(t - (tail * i) / 5), at(t - (tail * (i + 1)) / 5)];
        gfx.lineStyle(radius * 0.16 * (1 - i / 5), colour, 0.9 - i * 0.16).moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      gfx.lineStyle().beginFill(COLOR.white, 0.9).drawCircle(head.x, head.y, radius * 0.09).endFill();
    }, () => { gfx.destroy(); hit(); });
  }

  /**
   * A number or an icon that pops up over a figure and fades. One place shows one pop at a time:
   * the next blow of the same kind within a moment adds up in it instead of covering it.
   */
  pop(place: string, at: Point, { tag, amount = 0, sign = '', icon, colour, size, align = 0.5, source }: PopStyle): void {
    const old = this.pops.get(place);
    const more = old?.tag === tag && this.clock - old.since < SUM_SECONDS ? old : null;
    const total = amount + (more?.total ?? 0);
    const hits = 1 + (more?.hits ?? 0);
    const each = !more || (more.each === amount && more.source === source) ? amount : null;
    const counted = source !== undefined && hits > 1 && each !== null;
    old?.root.destroy({ children: true });

    const root = new Container();
    const text = total === 0 ? '' : counted ? `${each} ×${hits} = ${total}` : `${sign}${total}`;
    const big = size * (1 + Math.min(0.5, total / 50)) * (counted ? 0.8 : 1);
    let width = 0;
    if (icon) {
      // A dark disc behind the icon: it has to stand out from any figure.
      const disc = new Graphics().beginFill(COLOR.ground, 0.95).lineStyle(Math.max(2, big * 0.07), colour).drawCircle(0, 0, big * 0.52).endFill();
      const picture = new Sprite(iconTexture(icon));
      picture.anchor.set(0.5);
      picture.width = picture.height = big * 0.72;
      picture.tint = colour;
      disc.addChild(picture);
      root.addChild(disc);
      width = big * 1.1;
      disc.x = width / 2;
    }
    if (text) {
      const label = new Text(text, { fontFamily: FONT, fontWeight: '800', fontSize: big, fill: colour, stroke: COLOR.ground, strokeThickness: Math.max(4, big * 0.2), lineJoin: 'round' });
      label.anchor.set(0, 0.5);
      label.x = width;
      width += label.width;
      root.addChild(label);
    }
    root.pivot.x = width * align;
    // A long sum keeps inside the window, and above the shield number beside it.
    const [left, right] = [width * align * 1.15 + 4, width * (1 - align) * 1.15 + 4];
    const x = left + right > this.width ? this.width / 2 : Math.min(this.width - right, Math.max(left, at.x));
    const y = at.y - (counted ? big * 0.9 : 0);
    this.labels.addChild(root);
    this.pops.set(place, { root, tag, total, since: this.clock, hits, source, each });

    const still = this.level === 'off';
    this.tweens.add(1050, (t) => {
      if (root.destroyed) return;
      const grow = Math.min(1, t * 7);
      root.position.set(x, y - (still ? 0 : big * (2.1 * t - 1.3 * t * t)));
      root.scale.set(still ? 1 : grow < 1 ? 0.5 + grow * 0.8 : 1.3 - Math.min(0.3, (t - 1 / 7) * 1.6));
      root.alpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
    }, () => {
      if (root.destroyed) return;
      root.destroy({ children: true });
      this.pops.delete(place);
    });
    root.position.set(x, y);
  }

  /** Overlapping calls never stack; the stronger one wins. */
  shake(strength: number): void {
    if (this.level !== 'off') this.shakeStrength = Math.max(this.shakeStrength, Math.min(10, strength));
  }

  /** Pushes the camera along the direction of a blow. */
  nudge(x: number, y: number): void {
    if (this.level === 'off') return;
    this.push.x = Math.max(-8, Math.min(8, this.push.x + x));
    this.push.y = Math.max(-8, Math.min(8, this.push.y + y));
  }

  /** The camera moves on while the scene stands still. */
  updateCamera(dt: number): void {
    const { push } = this;
    if (this.shakeStrength === 0 && push.x === 0 && push.y === 0) return;
    this.shakeStrength = this.shakeStrength > 0.05 ? this.shakeStrength * Math.exp(-dt * 9) : 0;
    const back = Math.exp(-dt * 11);
    push.x = Math.abs(push.x) > 0.05 ? push.x * back : 0;
    push.y = Math.abs(push.y) > 0.05 ? push.y * back : 0;
    this.world.position.set(push.x + (Math.random() - 0.5) * this.shakeStrength * 2, push.y + (Math.random() - 0.5) * this.shakeStrength * 2);
  }

  update(dt: number, time: number, height: number): void {
    this.clock = time;
    this.parts = this.parts.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) { p.gfx.destroy(); return false; }
      p.vy += GRAVITY * dt;
      p.gfx.x += p.vx * dt;
      p.gfx.y += p.vy * dt;
      if (p.gfx.y > p.floor && p.vy > 0) { p.gfx.y = p.floor; p.vy *= -0.35; p.vx *= 0.5; p.spin *= 0.4; }
      p.gfx.rotation += p.spin * dt;
      p.gfx.alpha = Math.min(1, (p.life / p.maxLife) * 2.5);
      return true;
    });

    if (this.level === 'full') {
      for (const { gfx, speed, phase } of this.motes) {
        gfx.y -= speed * dt;
        gfx.x += Math.sin(time * 0.5 + phase) * speed * dt * 0.6;
        gfx.alpha = 0.16 + Math.sin(time * 0.8 + phase) * 0.12;
        if (gfx.y < -4) gfx.y = height + 4;
      }
    }
  }

  clear(): void {
    this.slowLeft = 0;
    for (const p of this.parts) p.gfx.destroy();
    this.parts = [];
    for (const layer of [this.layer, this.labels]) layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.pops.clear();
    this.shakeStrength = this.stopLeft = this.push.x = this.push.y = 0;
    this.world.position.set(0, 0);
  }
}
