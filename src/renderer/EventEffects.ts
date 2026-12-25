import type { FxLevel } from '../core/fx';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import type { GameEvent, GameEventOf } from '../game/combat/events';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import type { StatusKind } from '../game/cards/types';
import type { Effects } from './Effects';
import { STATUS_COLOR, type FigureView, type Figures } from './Figures';
import { axialToPixel, type HexLayout, type Point } from './hexGeometry';
import { IMPACT, hitLevel, recipeById, type Recipe, type StrikeForm } from './recipes';
import { CONTACT_MS, SHELL_MS, Strikes } from './Strikes';
import { COLOR } from './theme';
import { GLOW } from './Tiles';
import type { TweenPool } from './tween';

/** How long the last blow of a fight is drawn out. */
export const FINALE_MS = 700;
/** No more than three flashes in a second (WCAG 2.3.1); what happens in the same moment is one flash. */
const FLASH_GAP_S = 0.34;
/** A status that follows a blow of the same fighter this closely came with it. */
const SAME_BLOW_S = 0.6;
/** Shields and ticks stand left and right of the body, so that the damage in the middle stays readable. */
const SIDE_X = 0.5;
/** How a status travels when no blow brought it. */
const STATUS_FORM: Partial<Record<StatusKind, StrikeForm>> = { burn: 'ember', root: 'chain' };
/** Every status has its own place, so that several at once stand side by side. */
const STATUS_X: Record<StatusKind, number> = { burn: 0, vulnerable: 0.62, regen: 0, shieldBreak: -0.62, root: 1.24 };

interface Play {
  cardId: string;
  nr: number;
  recipe: Recipe;
  /** Its own picture was drawn. */
  signed: boolean;
  /** When the shell of an area card comes down, in seconds of the scene. */
  landsAt: number;
}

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
  private readonly strikes: Strikes;
  /** The card that is acting. A blow keeps the one it came from, even if the next card is played before it lands. */
  private play: Play | null = null;
  /** The next card falls flat (field 0x00): it shows nothing of what it would have done. */
  fizzles = false;
  /** Number of the event in which the last enemy falls; null if somebody is still standing. */
  finale: number | null = null;
  /** Where the played card lands. */
  focus: HexPos | null = null;
  level: FxLevel = 'full';
  textScale = 1;

  constructor(private readonly tweens: TweenPool, private readonly figures: Figures, private readonly effects: Effects) {
    this.strikes = new Strikes(effects);
  }

  /** The picture that the next events change. */
  sync(snapshot: CombatSnapshot, layout: HexLayout): void {
    this.snapshot = snapshot;
    this.layout = layout;
    this.moves.clear();
  }

  update(time: number): void {
    this.time = time;
  }

  /** `then` runs when the event can be seen: for a blow, when it arrives. Sounds hang on it. */
  show(event: GameEvent, playerUid: string, then: () => void = () => undefined): void {
    const landed = event.seq !== this.finale ? then : () => {
      this.effects.slowMotion(FINALE_MS);
      then();
    };
    if (!this.snapshot || this.layout.radius === 0) { landed(); return; }
    if (event.type === 'hit') { this.hit(event, playerUid, landed); return; }
    if (event.type === 'status') { this.status(event, landed); return; }
    switch (event.type) {
      case 'card': this.card(event, playerUid); break;
      case 'fizzle': this.fizzle(playerUid); break;
      case 'move':
        this.drag(event);
        this.moves.set(event.target, event.path[event.path.length - 1]);
        break;
      case 'miss': this.miss(event.target); break;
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
      case 'drops': {
        const before = this.snapshot?.drops ?? [];
        this.changed(event.drops.filter((drop) => !before.some((old) => sameHex(old, drop))), COLOR.mint);
        // Rules that a card sets off go up where they lie.
        if (event.cause.kind === 'card') this.goOff(before.filter((old) => !event.drops.some((drop) => sameHex(old, drop))));
        break;
      }
      case 'board': this.board(event); break;
    }
    const target = 'target' in event ? this.figures.find(event.target) : undefined;
    if (target) this.figures.whenHit(target, landed);
    else landed();
  }

  // ── Cards ──────────────────────────────────────────────────────────────────

  /** What a card shows before anything happens: the shell of a blast, the plates of a shield. */
  private card(event: GameEventOf<'card'>, playerUid: string): void {
    const player = this.figures.find(playerUid);
    const recipe = recipeById(event.cardId);
    const play: Play = { cardId: event.cardId, nr: (this.play?.nr ?? 0) + 1, recipe, signed: false, landsAt: this.time + SHELL_MS / 1000 };
    this.play = play;
    if (!player || this.fizzles) return;
    const { cast, radius } = recipe;
    if (cast) this.strikes.cast(cast, this.foot(player), this.chest(player), this.layout.radius);
    if (cast !== 'blast') return;
    const centre = this.focus ? axialToPixel(this.focus, this.layout) : this.foot(player);
    this.strikes.shell(this.chest(player), centre, radius, this.layout.radius, this.colourOf(event.cardId), () => this.sign(play, centre));
  }

  /** A puff instead of an effect. */
  private fizzle(playerUid: string): void {
    this.over(playerUid, (view, r) => {
      this.effects.pop(`${view.uid}/fizzle`, this.beside(view, 0, 0.4), { tag: 'fizzle', icon: 'close', colour: COLOR.muted, size: this.size(0.5) });
      this.effects.ring(this.foot(view), COLOR.muted, r, 0.4);
      this.effects.burst(this.chest(view), COLOR.muted, 8, 70);
    });
  }

  /** Draws the picture of a rare card, once per card. */
  private sign(play: Play, at: Point): void {
    if (!play.recipe.signature || play.signed) return;
    play.signed = true;
    // Its brightness counts as one of the flashes of this second.
    this.mayFlash();
    this.strikes.signature(play.recipe.signature, at, this.layout.radius, play.recipe);
  }

  /** The card behind an event, if it is the one that is acting. */
  private playOf({ cause }: GameEvent): Play | null {
    return cause.kind === 'card' && this.play?.cardId === cause.id ? this.play : null;
  }

  /** The colour in which a card strikes. */
  private colourOf(cardId: string): number {
    const { form } = recipeById(cardId);
    return form === 'ember' || form === 'blast' ? STATUS_COLOR.burn : form === 'chain' ? COLOR.gold : form === 'drain' ? COLOR.goldLight : COLOR.mint;
  }

  /** A chain that pulls or a shove without a blow: the figure moves at once, so nothing waits for it. */
  private drag(event: GameEventOf<'move'>): void {
    if (event.actor === null || event.actor === event.target || (event.how !== 'pull' && event.how !== 'push') || this.struck(event)) return;
    const [attacker, target] = [this.figures.find(event.actor), this.figures.find(event.target)];
    if (!attacker || !target) return;
    this.figures.lunge(attacker, this.foot(target));
    this.strikes.strike({ form: event.how === 'pull' ? 'chain' : 'shove', from: this.chest(attacker), to: this.chest(target), r: this.layout.radius, colour: event.how === 'pull' ? COLOR.gold : COLOR.mint, index: 0, follow: () => this.figures.chest(target, target.at) }, () => undefined);
  }

  private goOff(cells: readonly HexPos[]): void {
    for (const cell of cells) {
      const at = axialToPixel(cell, this.layout);
      this.effects.ring(at, STATUS_COLOR.burn, this.layout.radius, 1.8);
      this.effects.burst(at, COLOR.amber, 14, 190);
    }
  }

  // ── Blows ──────────────────────────────────────────────────────────────────

  private hit(event: GameEventOf<'hit'>, playerUid: string, landed: () => void): void {
    const target = this.figures.find(event.target);
    if (!target) { landed(); return; }
    const { net, blocked, cause, hpAfter, armorAfter } = event;
    const own = event.target === playerUid && event.actor === playerUid;
    const status = cause.kind === 'status' ? cause.id as StatusKind : null;
    const colour = status ? STATUS_COLOR[status] : own ? COLOR.amber : COLOR.white;
    const level = hitLevel(net, hpAfter, target.maxHp);
    const way = this.wayOf(event, target);
    const play = this.playOf(event);
    this.deliver(event, target, event.actor === playerUid ? COLOR.mint : COLOR.danger, () => {
      landed();
      const r = this.layout.radius;
      const chest = this.chest(target);
      const flash = this.mayFlash();
      const impact = IMPACT[level];
      this.figures.wound(target, hpAfter, armorAfter);
      // The shell of an area card brings the picture itself.
      if (play && !own && play.recipe.cast !== 'blast') this.sign(play, chest);
      if (net > 0) {
        // Damage over time stands apart from blows and carries its icon.
        if (status) this.effects.pop(`${target.uid}/tick`, this.beside(target, SIDE_X), { align: 0, tag: status, amount: net, sign: '-', icon: status, colour, size: this.size(0.45) });
        else this.effects.pop(`${target.uid}/damage`, chest, { tag: own ? 'own' : 'blow', amount: net, sign: '-', colour, size: this.size(0.55), source: `${event.actor}/${cause.kind}/${cause.id}/${play?.nr}` });
        this.figures.strike(target, flash, { x: way.x * impact.push, y: way.y * impact.push });
        this.effects.burst(chest, status || own ? colour : COLOR.danger, impact.parts, 130 + impact.push * 200);
        if (!status) {
          this.effects.hitStop(impact.stop, level === 'lethal');
          this.effects.shake(impact.shake);
          if (level !== 'light') this.effects.nudge(way.x * impact.push * r * 0.22, way.y * impact.push * r * 0.22);
        }
      }
      if (blocked > 0 || net === 0) {
        this.effects.pop(`${target.uid}/shield`, this.beside(target, -SIDE_X), { align: 1, tag: 'block', amount: blocked, sign: '-', icon: 'defend', colour: COLOR.blocked, size: this.size(0.42) });
        if (flash) this.effects.ring(this.foot(target), COLOR.blocked, r, 0.8);
        this.effects.burst(chest, COLOR.blocked, 4, 110);
        if (net === 0) this.figures.strike(target, false, { x: way.x * 0.05, y: way.y * 0.05 });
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

  private status(event: GameEventOf<'status'>, landed: () => void): void {
    const target = this.figures.find(event.target);
    if (!target) { landed(); return; }
    const colour = STATUS_COLOR[event.status];
    const land = () => {
      landed();
      this.effects.ring(this.foot(target), colour, this.layout.radius, 0.6);
      this.effects.pop(`${target.uid}/${event.status}`, this.beside(target, STATUS_X[event.status], 0.1), { tag: event.status, icon: event.status, colour, size: this.size(0.6) });
    };
    if (this.struck(event)) this.figures.whenHit(target, land);
    else this.deliver(event, target, colour, land);
  }

  /** Has the actor just struck the target? Then this belongs to that blow. */
  private struck({ actor, target }: { actor: string | null; target: string }): boolean {
    return this.time - (this.blows.get(`${actor}>${target}`) ?? -SAME_BLOW_S) < SAME_BLOW_S;
  }

  /** Direction of a blow on the canvas, as a vector of length 1; nothing if nobody struck. */
  private wayOf({ actor }: GameEvent, target: FigureView): Point {
    const attacker = actor !== null && actor !== target.uid ? this.figures.find(actor) : undefined;
    if (!attacker) return { x: 0, y: 0 };
    const [a, b] = [this.foot(attacker), this.foot(target)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  }

  /** The card says how it strikes; everything else follows from the distance. */
  private formOf(event: GameEvent, far: boolean): StrikeForm {
    const form = event.cause.kind === 'card' ? recipeById(event.cause.id).form : event.type === 'status' ? STATUS_FORM[event.status] ?? 'packet' : 'packet';
    return far || form !== 'packet' ? form : 'slash';
  }

  /** Lets the actor strike or shoot. `land` runs when it arrives; the HP of the target wait for it. */
  private deliver(event: GameEvent, target: FigureView, colour: number, land: () => void): void {
    const { actor, cause } = event;
    const attacker = actor !== null && actor !== target.uid && (cause.kind === 'card' || cause.kind === 'enemy') ? this.figures.find(actor) : undefined;
    // Without anybody who strikes it is the result of a blow: a shoved body first has to arrive at the wall.
    if (!attacker) { this.figures.whenHit(target, land); return; }
    this.blows.set(`${attacker.uid}>${target.uid}`, this.time);
    const [from, to] = [this.where(attacker), this.where(target)];
    this.figures.lunge(attacker, axialToPixel(to, this.layout));
    const release = this.figures.hold(target);
    const arrive = () => { land(); release(); };
    const far = (this.snapshot?.grid.distance(from, to) ?? 0) > 1;
    this.strikes.strike({
      form: this.formOf(event, far), from: this.chest(attacker), to: this.chest(target), r: this.layout.radius,
      colour: event.type === 'hit' && cause.kind === 'card' ? this.colourOf(cause.id) : colour,
      index: event.type === 'hit' ? event.hitIndex : 0,
      delay: Math.max(0, ((this.playOf(event)?.landsAt ?? this.time) - this.time) * 1000),
    }, arrive);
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
