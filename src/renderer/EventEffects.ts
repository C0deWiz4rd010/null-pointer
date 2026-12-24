import type { FxLevel } from '../core/fx';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import type { GameEvent, GameEventOf } from '../game/combat/events';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import type { StatusKind } from '../game/cards/types';
import type { Effects } from './Effects';
import { STATUS_COLOR, type FigureView, type Figures } from './Figures';
import { axialToPixel, type HexLayout, type Point } from './hexGeometry';
import { COLOR } from './theme';
import { GLOW } from './Tiles';
import type { TweenPool } from './tween';

/** A lunge touches its target near its peak. */
const CONTACT_MS = 100;
/** No more than three flashes in a second (WCAG 2.3.1); what happens in the same moment is one flash. */
const FLASH_GAP_S = 0.34;
/** A status that follows a blow of the same fighter this closely came with it. */
const SAME_BLOW_S = 0.6;
/** Shields and ticks stand left and right of the body, so that the damage in the middle stays readable. */
const SIDE_X = 0.5;
/** Every status has its own place, so that several at once stand side by side. */
const STATUS_X: Record<StatusKind, number> = { burn: 0, vulnerable: 0.62, regen: 0, shieldBreak: -0.62, root: 1.24 };

/** Shows what happens in a fight, one event of the engine at a time. */
export class EventEffects {
  private snapshot: CombatSnapshot | null = null;
  private layout: HexLayout = { centerX: 0, centerY: 0, radius: 0, top: 0 };
  /** Where fighters went since the last picture: with instant playback, one beat holds a whole turn. */
  private readonly moves = new Map<string, HexPos>();
  private time = 0;
  private flashedAt = -1;
  /** When somebody last struck somebody, by "attacker>target". */
  private readonly blows = new Map<string, number>();
  level: FxLevel = 'full';
  textScale = 1;

  constructor(private readonly tweens: TweenPool, private readonly figures: Figures, private readonly effects: Effects) {}

  /** The picture that the next events change. */
  sync(snapshot: CombatSnapshot, layout: HexLayout): void {
    this.snapshot = snapshot;
    this.layout = layout;
    this.moves.clear();
  }

  update(time: number): void {
    this.time = time;
  }

  show(event: GameEvent, playerUid: string): void {
    if (!this.snapshot || this.layout.radius === 0) return;
    switch (event.type) {
      case 'move': this.moves.set(event.target, event.path[event.path.length - 1]); break;
      case 'hit': this.hit(event, playerUid); break;
      case 'miss': this.miss(event.target); break;
      case 'status': this.status(event); break;
      case 'heal': this.heal(event); break;
      case 'armor': if (event.delta > 0) this.armor(event); break;
      case 'armorDenied': this.over(event.target, (view, r) => this.effects.pop(`${view.uid}/shield`, this.beside(view, -SIDE_X), { align: 1, tag: 'denied', icon: 'shieldBreak', colour: COLOR.steel, size: r * 0.5 })); break;
      // A falling enemy brings its own ring.
      case 'death': if (event.target === playerUid) this.over(event.target, (view, r) => {
        this.effects.ring(this.foot(view), COLOR.danger, r, 2);
        this.effects.burst(this.chest(view), COLOR.mint, 30, 200);
        this.effects.shake(7);
      }); break;
      case 'phase': this.over(event.target, (view, r) => {
        for (const [colour, reach] of [[COLOR.danger, 4], [COLOR.amber, 2.4]]) this.effects.ring(this.foot(view), colour, r, reach);
        this.effects.burst(this.chest(view), COLOR.amber, 30, 220);
        this.effects.shake(7);
      }); break;
      case 'field': this.over(event.target, (view, r) => this.effects.ring(this.foot(view), GLOW[event.address] ?? COLOR.silk, r, 0.7)); break;
      case 'drops': this.changed(event.drops.filter((drop) => !this.snapshot?.drops.some((old) => sameHex(old, drop))), COLOR.mint); break;
      case 'board': this.board(event); break;
    }
  }

  // ── Blows ──────────────────────────────────────────────────────────────────

  private hit(event: GameEventOf<'hit'>, playerUid: string): void {
    const target = this.figures.find(event.target);
    if (!target) return;
    const { net, blocked, cause, hpAfter, armorAfter } = event;
    const own = event.target === playerUid && event.actor === playerUid;
    const status = cause.kind === 'status' ? cause.id as StatusKind : null;
    const colour = status ? STATUS_COLOR[status] : own ? COLOR.amber : COLOR.white;
    this.deliver(event, target, event.actor === playerUid ? COLOR.mint : COLOR.danger, () => {
      const r = this.layout.radius;
      const chest = this.chest(target);
      const flash = this.mayFlash();
      this.figures.wound(target, hpAfter, armorAfter);
      if (net > 0) {
        // Damage over time stands apart from blows and carries its icon.
        if (status) this.effects.pop(`${target.uid}/tick`, this.beside(target, SIDE_X), { align: 0, tag: status, amount: net, sign: '-', icon: status, colour, size: this.size(0.45) });
        else this.effects.pop(`${target.uid}/damage`, chest, { tag: own ? 'own' : 'blow', amount: net, sign: '-', colour, size: this.size(0.55) });
        this.figures.strike(target, flash);
        this.effects.burst(chest, status || own ? colour : COLOR.danger, Math.min(16, 5 + Math.round(net / 3)), 130);
        if (net >= 12) this.effects.shake(Math.min(6, 2 + net / 8));
      }
      if (blocked > 0 || net === 0) {
        this.effects.pop(`${target.uid}/shield`, this.beside(target, -SIDE_X), { align: 1, tag: 'block', amount: blocked, sign: '-', icon: 'defend', colour: COLOR.steel, size: this.size(0.42) });
        if (flash) this.effects.ring(this.foot(target), COLOR.steel, r, 0.8);
        this.effects.burst(chest, COLOR.steel, 4, 110);
      }
    });
  }

  /** The blow goes past everyone: it lands on the marked hexes, or short of a player out of reach. */
  private miss(uid: string): void {
    const attacker = this.figures.find(uid);
    const aim = this.snapshot?.intents.find((intent) => intent.uid === uid)?.aim;
    const player = this.snapshot?.player;
    if (!attacker || !aim || !player) return;
    const from = this.where(attacker);
    const cells = aim.mode === 'locked' ? [...aim.cells] : [this.towards(from, this.moves.get(player.uid) ?? player.position, aim.range)];
    if (cells.length === 0) return;
    const middle = { q: cells.reduce((sum, c) => sum + c.q, 0) / cells.length, r: cells.reduce((sum, c) => sum + c.r, 0) / cells.length };
    const goal = axialToPixel(middle, this.layout);
    const land = () => {
      const r = this.layout.radius;
      for (const cell of cells) {
        const at = axialToPixel(cell, this.layout);
        this.effects.ring(at, COLOR.muted, r, 0.5);
        this.effects.burst(at, COLOR.muted, 3, 80);
      }
      this.effects.pop(`${uid}/miss`, { x: goal.x, y: goal.y - r * 0.3 }, { tag: 'miss', icon: 'close', colour: COLOR.muted, size: this.size(0.5) });
    };
    this.figures.lunge(attacker, goal);
    const far = this.snapshot?.grid.distance(from, middle) ?? 0;
    if (far > 1.5) this.effects.bolt(this.chest(attacker), goal, COLOR.muted, this.layout.radius, land);
    else this.tweens.add(this.level === 'off' ? 0 : CONTACT_MS, () => undefined, land);
  }

  private status(event: GameEventOf<'status'>): void {
    const target = this.figures.find(event.target);
    if (!target) return;
    const colour = STATUS_COLOR[event.status];
    const land = () => {
      this.effects.ring(this.foot(target), colour, this.layout.radius, 0.6);
      this.effects.pop(`${target.uid}/${event.status}`, this.beside(target, STATUS_X[event.status], 0.1), { tag: event.status, icon: event.status, colour, size: this.size(0.6) });
    };
    if (this.time - (this.blows.get(`${event.actor}>${target.uid}`) ?? -SAME_BLOW_S) < SAME_BLOW_S) this.figures.whenHit(target, land);
    else this.deliver(event, target, colour, land);
  }

  /** Lets the actor strike or shoot. `land` runs when it arrives; the HP of the target wait for it. */
  private deliver({ actor, cause }: GameEvent, target: FigureView, colour: number, land: () => void): void {
    const attacker = actor !== null && actor !== target.uid && (cause.kind === 'card' || cause.kind === 'enemy') ? this.figures.find(actor) : undefined;
    if (!attacker) { land(); return; }
    this.blows.set(`${attacker.uid}>${target.uid}`, this.time);
    const [from, to] = [this.where(attacker), this.where(target)];
    this.figures.lunge(attacker, axialToPixel(to, this.layout));
    const release = this.figures.hold(target);
    const arrive = () => { land(); release(); };
    if ((this.snapshot?.grid.distance(from, to) ?? 0) > 1) this.effects.bolt(this.chest(attacker), this.chest(target), colour, this.layout.radius, arrive);
    else this.tweens.add(this.level === 'off' ? 0 : CONTACT_MS, () => undefined, arrive);
  }

  // ── Everything else ────────────────────────────────────────────────────────

  private heal(event: GameEventOf<'heal'>): void {
    this.over(event.target, (view, r) => {
      this.effects.pop(`${view.uid}/heal`, this.beside(view, 0, 0.45), { tag: 'heal', amount: event.amount, sign: '+', colour: COLOR.mint, size: this.size(0.55) });
      this.effects.rise(this.foot(view), COLOR.mint, r);
    });
  }

  private armor(event: GameEventOf<'armor'>): void {
    this.over(event.target, (view, r) => {
      this.effects.pop(`${view.uid}/shield`, this.beside(view, -SIDE_X), { align: 1, tag: 'armor', amount: event.delta, sign: '+', icon: 'defend', colour: COLOR.steel, size: this.size(0.42) });
      this.effects.ring(this.foot(view), COLOR.steel, r, 0.5);
    });
  }

  private board({ zones, walls, holes }: GameEventOf<'board'>): void {
    for (const hole of holes.filter((h) => !this.snapshot?.holes.some((old) => sameHex(old, h)))) {
      const at = axialToPixel(hole, this.layout);
      this.effects.burst(at, COLOR.amber, 18, 160);
      this.effects.ring(at, COLOR.danger, this.layout.radius, 0.9);
      this.effects.shake(5);
    }
    const { grid, fieldCells } = this.snapshot as CombatSnapshot;
    const address = (cell: HexPos, list: typeof fieldCells) => list.find((zone) => sameHex(zone.pos, cell))?.address;
    this.changed([...grid.cells, ...grid.walls].filter((cell) => address(cell, zones) !== address(cell, fieldCells)
      || walls.some((wall) => sameHex(wall, cell)) !== grid.isWall(cell)), COLOR.goldLight);
  }

  /** Rings on plates that are different now. */
  private changed(cells: readonly HexPos[], colour: number): void {
    for (const cell of cells) this.effects.ring(axialToPixel(cell, this.layout), colour, this.layout.radius, 0.6);
  }

  /** Runs `show` for a figure as soon as no blow is on its way to it. */
  private over(uid: string, show: (view: FigureView, radius: number) => void): void {
    const view = this.figures.find(uid);
    if (view) this.figures.whenHit(view, () => show(view, this.layout.radius));
  }

  private where(view: FigureView): HexPos {
    return this.moves.get(view.uid) ?? view.pos;
  }

  /** The point `steps` hexes from `from` on the straight way to `to`, but never on it. */
  private towards(from: HexPos, to: HexPos, steps: number): HexPos {
    const k = Math.min(0.7, steps / Math.max(1, this.snapshot?.grid.distance(from, to) ?? 1));
    return { q: from.q + (to.q - from.q) * k, r: from.r + (to.r - from.r) * k };
  }

  private foot(view: FigureView): Point {
    return axialToPixel(this.where(view), this.layout);
  }

  private chest(view: FigureView): Point {
    return this.figures.chest(view, this.where(view));
  }

  /** A place next to the body, in hex radii from its middle. */
  private beside(view: FigureView, right: number, up = 0): Point {
    const { x, y } = this.chest(view);
    return { x: x + right * this.layout.radius, y: y - up * this.layout.radius };
  }

  private size(radii: number): number {
    return Math.max(22, Math.min(64, this.layout.radius * radii)) * this.textScale;
  }

  private mayFlash(): boolean {
    if (this.time > this.flashedAt && this.time - this.flashedAt < FLASH_GAP_S) return false;
    this.flashedAt = this.time;
    return true;
  }
}
