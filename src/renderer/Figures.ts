import { BLEND_MODES, Container, Graphics, Sprite, Text } from 'pixi.js';
import type { FxLevel } from '../core/fx';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import type { IntentKind } from '../game/combat/enemyPlans';
import type { StatusKind } from '../game/cards/types';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import type { Effects } from './Effects';
import { TILT, axialToPixel, type HexLayout, type Point } from './hexGeometry';
import { FRAME, artTexture, figureHeight, iconTexture } from './textures';
import { COLOR, FONT } from './theme';
import { DIMMED } from './Tiles';
import { damp, easeInOutQuad, easeOutCubic, pulse, type TweenPool } from './tween';

type FighterSnapshot = CombatSnapshot['player'];
type Intent = CombatSnapshot['intents'][number];

export interface FigureView {
  uid: string;
  art: string;
  isPlayer: boolean;
  /** Position on the board; `scale` is 1 unless the figure is appearing or falling. */
  container: Container;
  shadow: Graphics;
  aura: Graphics;
  /** The picture, its foot at (0, 0). */
  body: Sprite;
  /** The same picture again, added on top when hit. */
  flash: Sprite;
  plate: Container;
  bar: Graphics;
  hpText: Text;
  statuses: Container;
  intent: Container;
  pos: HexPos;
  /** Where it is drawn, in hex coordinates: between two hexes during a hop. */
  at: HexPos;
  /** The same place on the canvas. */
  x: number;
  y: number;
  /** Offsets in hex radii, so that a new layout cannot tear them apart. */
  lift: number;
  lungeX: number;
  lungeY: number;
  lean: number;
  /** Counts hops and lunges: a tween whose number is no longer the last one has nothing to say. */
  hops: number;
  lunges: number;
  /** A hit throws the body back, in hex radii. */
  kickX: number;
  kickY: number;
  kicks: number;
  /** Blows on their way to it. Its HP and its fall wait for them. */
  holds: number;
  due: { hp: number; armor: number } | null;
  dying: boolean;
  /** Side on which it falls: away from the last blow. */
  fallsTo: number;
  after: Array<() => void>;
  hp: number;
  maxHp: number;
  hpShown: number;
  armor: number;
  flashLeft: number;
  phase: number;
  /** Bottom of the bubble above its foot, and half its size. */
  bubble: { y: number; w: number; h: number };
  scale: number;
  key: string;
}

export const STATUS_COLOR: Record<StatusKind, number> = { burn: 0xff7a2f, root: 0x9a8f6a, vulnerable: 0xf0b79c, regen: COLOR.mint, shieldBreak: COLOR.steel };
const INTENT_COLOR: Record<IntentKind, number> = { attack: COLOR.danger, debuff: 0xc79bff, defend: COLOR.steel, move: COLOR.silk, idle: COLOR.muted };

/** Top and height of the HP bar below the foot of a figure. */
const BAR_Y = 0.5;
const barHeight = (radius: number): number => Math.max(8, radius * 0.17);

/** The rendered figures with their shadows, bars, statuses and announcements. */
export class Figures {
  readonly shadows = new Container();
  readonly layer = new Container();
  /** Bars and announcements, never hidden behind a figure. */
  readonly plates = new Container();
  /** What the enemies announce, above everything else on the board. */
  readonly bubbles = new Container();
  readonly views = new Map<string, FigureView>();
  private layout: HexLayout = { centerX: 0, centerY: 0, radius: 0, top: 0 };
  private fx: FxLevel = 'full';
  private textScale = 1;

  constructor(private readonly tweens: TweenPool, private readonly effects: Effects) {
    this.layer.sortableChildren = true;
  }

  setLevel(level: FxLevel): void {
    this.fx = level;
  }

  setTextScale(scale: number): void {
    this.textScale = scale;
  }

  sync(snapshot: CombatSnapshot, layout: HexLayout, validTargets: readonly HexPos[] = []): void {
    this.layout = layout;
    const seen = new Set<string>();
    const living = [snapshot.player, ...snapshot.enemies.filter((e) => e.hp > 0)];
    for (const fighter of living) {
      const isPlayer = fighter === snapshot.player;
      const art = isPlayer ? snapshot.selectedModuleId ?? '' : fighter.id;
      // Uids start over in every fight, so the picture is part of the key.
      const key = `${fighter.uid}:${art}`;
      seen.add(key);
      let view = this.views.get(key);
      if (!view) {
        view = this.create(fighter, art, isPlayer);
        this.views.set(key, view);
        this.appear(view);
      } else if (!sameHex(view.pos, fighter.position)) {
        this.hop(view, fighter.position);
      }
      view.pos = { ...fighter.position };
      view.maxHp = fighter.maxHp;
      view.dying = false;
      if (view.holds > 0) view.due = { hp: fighter.hp, armor: fighter.armor };
      else { view.hp = fighter.hp; view.armor = fighter.armor; }
      if (this.fx === 'off' || view.hpShown < 0) view.hpShown = view.hp;
      const dim = !isPlayer && validTargets.length > 0 && !validTargets.some((hex) => sameHex(hex, fighter.position));
      this.dress(view, fighter, snapshot.intents.find((i) => i.uid === fighter.uid), dim);
      this.drawBar(view);
      this.place(view, 0);
    }
    for (const [key, view] of [...this.views]) {
      if (seen.has(key)) continue;
      view.dying = true;
      if (view.holds === 0) this.remove(key, view);
    }
  }

  find(uid: string): FigureView | undefined {
    return [...this.views.values()].find((v) => v.uid === uid);
  }

  /** Middle of the body of a figure that stands on `pos`. */
  chest(view: FigureView, pos: HexPos): Point {
    const p = axialToPixel(pos, this.layout);
    return { x: p.x, y: p.y - this.layout.radius * figureHeight(view.art) * 0.5 };
  }

  /** A blow is on its way: HP and fall of the figure wait until the returned function is called. */
  hold(view: FigureView): () => void {
    view.holds += 1;
    return () => {
      view.holds -= 1;
      if (view.holds > 0) return;
      if (view.due) Object.assign(view, view.due);
      view.due = null;
      this.drawBar(view);
      for (const run of view.after.splice(0)) run();
      if (view.dying) this.remove(`${view.uid}:${view.art}`, view);
    };
  }

  /** Runs `run` when no blow is on its way to the figure any more. */
  whenHit(view: FigureView, run: () => void): void {
    if (view.holds > 0) view.after.push(run);
    else run();
  }

  /** Values after one of several blows. */
  wound(view: FigureView, hp: number, armor: number): void {
    if (view.holds === 0) return;
    Object.assign(view, { hp, armor });
    this.drawBar(view);
  }

  /** Takes every figure off the board at once. */
  reset(): void {
    for (const view of this.views.values()) this.destroy(view);
    this.views.clear();
  }

  /** The hex of the front figure whose body is at this point. */
  hit(x: number, y: number): HexPos | null {
    const r = this.layout.radius;
    const hits = [...this.views.values()].filter((v) => Math.abs(x - v.x) < r * 0.5 && y < v.y && y > v.y - r * figureHeight(v.art) * 0.92);
    return hits.sort((a, b) => b.y - a.y)[0]?.pos ?? null;
  }

  /** Throws a figure that was hit back along `push` (hex radii). `flash`: it also lights up. */
  strike(view: FigureView, flash: boolean, push: Point = { x: 0, y: 0 }): void {
    if (flash) view.flashLeft = 1;
    if (this.fx === 'off') return;
    const id = view.kicks += 1;
    const side = push.x === 0 ? 1 : Math.sign(push.x);
    view.fallsTo = side;
    const lean = side * (0.09 + Math.hypot(push.x, push.y) * 0.3);
    // At its furthest point at once: a stop right after the hit holds this picture.
    Object.assign(view, { kickX: push.x, kickY: push.y, lean });
    this.tweens.add(280, (t) => {
      if (view.kicks !== id) return;
      const back = (1 - t) ** 2;
      view.kickX = push.x * back;
      view.kickY = push.y * back;
      view.lean = Math.cos(t * Math.PI * 2.5) * lean * back;
    });
  }

  /** Throws the figure at a point and back. */
  lunge(view: FigureView, target: Point): void {
    if (this.fx === 'off') return;
    const [dx, dy] = [target.x - view.x, target.y - view.y];
    const reach = 0.42 / (Math.hypot(dx, dy) || 1);
    const id = view.lunges += 1;
    this.tweens.add(230, (t) => {
      if (view.lunges !== id) return;
      view.lungeX = dx * reach * pulse(t);
      view.lungeY = dy * reach * pulse(t);
      view.lift = 0.18 * pulse(t);
    });
  }

  update(dt: number, time: number): void {
    for (const view of this.views.values()) {
      if (this.fx !== 'off' && view.hpShown !== view.hp) {
        view.hpShown = damp(view.hpShown, view.hp, 5, dt);
        this.drawBar(view);
      }
      if (view.flashLeft > 0) view.flashLeft = Math.max(0, view.flashLeft - dt * 4.5);
      this.place(view, time);
    }
  }

  /** Puts everything at its final place (effects off, fight over). */
  snap(): void {
    for (const view of this.views.values()) {
      Object.assign(view, { at: { ...view.pos }, lift: 0, lungeX: 0, lungeY: 0, kickX: 0, kickY: 0, lean: 0, scale: 1, hpShown: view.hp, flashLeft: 0 });
      view.container.alpha = 1;
      view.plate.alpha = view.intent.alpha = 1;
      this.drawBar(view);
      this.place(view, 0);
    }
  }

  private create({ uid, position }: FighterSnapshot, art: string, isPlayer: boolean): FigureView {
    const container = new Container();
    const [shadow, aura, bar] = [new Graphics(), new Graphics(), new Graphics()];
    const [body, flash] = [new Sprite(), new Sprite()];
    for (const sprite of [body, flash]) sprite.anchor.set(0.5, FRAME.figure.anchorY);
    flash.blendMode = BLEND_MODES.ADD;
    flash.alpha = 0;
    aura.blendMode = BLEND_MODES.ADD;
    container.addChild(body, flash);
    const hpText = new Text('', { fontFamily: FONT, fontWeight: '700', fontSize: 14, fill: COLOR.white, stroke: COLOR.ground, strokeThickness: 3, lineJoin: 'round' });
    hpText.anchor.set(0.5);
    const [plate, statuses, intent] = [new Container(), new Container(), new Container()];
    plate.addChild(bar, hpText, statuses);
    this.shadows.addChild(shadow, aura);
    this.layer.addChild(container);
    this.plates.addChild(plate);
    this.bubbles.addChild(intent);
    return {
      uid, art, isPlayer, container, shadow, aura, body, flash, plate, bar, hpText, statuses, intent,
      pos: { ...position }, at: { ...position }, x: 0, y: 0, lift: 0, lungeX: 0, lungeY: 0, lean: 0, hops: 0, lunges: 0, kickX: 0, kickY: 0, kicks: 0, fallsTo: 1,
      holds: 0, due: null, dying: false, after: [], bubble: { y: 0, w: 0, h: 0 },
      hp: 0, maxHp: 1, hpShown: -1, armor: 0, flashLeft: 0, phase: Math.random() * Math.PI * 2, scale: 1, key: '',
    };
  }

  /** Redraws what only changes with status, phase, announcement or size. */
  private dress(view: FigureView, f: FighterSnapshot, intent: Intent | undefined, dim: boolean): void {
    const r = this.layout.radius;
    const active = f.statuses.filter((s) => s.value > 0);
    const texture = artTexture(view.art);
    const key = [r, this.textScale, f.phaseTwo, active.map((s) => `${s.kind}${s.value}/${s.duration}`), intent && [intent.kind, intent.lands, intent.total, intent.aim?.mode], Boolean(texture), dim].join('|');
    if (key === view.key) return;
    view.key = key;

    const size = texture ? (FRAME.figure.width * r) / texture.width : 1;
    for (const sprite of [view.body, view.flash]) {
      if (texture) sprite.texture = texture;
      sprite.scale.set(size);
    }
    view.body.tint = dim ? DIMMED : f.phaseTwo ? 0xffc2b0 : COLOR.white;

    view.shadow.clear();
    for (const [grow, alpha] of [[1.18, 0.12], [1.06, 0.18], [0.96, 0.3]]) view.shadow.beginFill(0x0a0412, alpha).drawEllipse(r * 0.07, r * 0.07, r * 0.64 * grow, r * 0.64 * grow * TILT).endFill();
    view.aura.clear();
    const rings = [...(f.phaseTwo ? [COLOR.danger] : []), ...active.map((s) => STATUS_COLOR[s.kind])];
    rings.forEach((colour, i) => view.aura.lineStyle(Math.max(2, r * 0.05), colour, 0.75).drawEllipse(0, 0, r * (0.71 + i * 0.07), r * (0.71 + i * 0.07) * TILT));

    view.statuses.removeChildren().forEach((c) => c.destroy({ children: true }));
    const token = Math.max(9, r * 0.16);
    active.forEach((status, i) => {
      const g = new Graphics().beginFill(COLOR.ground, 0.95).lineStyle(1.5, STATUS_COLOR[status.kind]).drawCircle(0, 0, token).endFill();
      const icon = new Sprite(iconTexture(status.kind));
      icon.anchor.set(0.5);
      icon.width = icon.height = token * 1.5;
      icon.tint = STATUS_COLOR[status.kind];
      g.addChild(icon);
      g.x = (i - (active.length - 1) / 2) * token * 2.2;
      view.statuses.addChild(g);
    });
    view.statuses.y = r * BAR_Y + barHeight(r) + token + 2;

    this.drawIntent(view, intent);
  }

  /** Bubble above the head: what the enemy will do and what it costs you. */
  private drawIntent(view: FigureView, intent: Intent | undefined): void {
    view.intent.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!intent) return;
    const r = this.layout.radius;
    const misses = intent.aim !== null && !intent.lands;
    const colour = misses ? COLOR.muted : INTENT_COLOR[intent.kind];
    const size = Math.max(16, Math.min(34, r * 0.38)) * this.textScale;
    const icon = new Sprite(iconTexture(intent.kind));
    icon.anchor.set(0, 0.5);
    icon.width = icon.height = size;
    icon.tint = colour;
    const text = new Text(intent.total > 0 ? String(intent.total) : '', { fontFamily: FONT, fontWeight: '800', fontSize: size, fill: misses ? COLOR.muted : COLOR.white });
    text.anchor.set(0, 0.5);
    const gap = text.text ? size * 0.16 : 0;
    const width = size + gap + (text.text ? text.width : 0);
    icon.x = -width / 2;
    text.x = -width / 2 + size + gap;
    const pad = size * 0.28;
    const [w, h] = [width + pad * 2, size * 1.24];
    const bubble = new Graphics()
      .beginFill(COLOR.ground, misses ? 0.75 : 0.94).lineStyle(2, colour, misses ? 0.5 : 1)
      .drawRoundedRect(-w / 2, -h / 2, w, h, h * 0.28).endFill().lineStyle()
      .beginFill(colour, misses ? 0.5 : 1).drawPolygon([-h * 0.18, h / 2, h * 0.18, h / 2, 0, h * 0.72]).endFill();
    view.intent.addChild(bubble, icon, text);
    view.bubble = { y: r * (figureHeight(view.art) + 0.12) + h / 2, w: w / 2, h: h / 2 };
    // A crossed-out hit: it goes past you.
    if (misses) view.intent.addChild(new Graphics().lineStyle(2.5, COLOR.mint, 0.9).moveTo(-w / 2 + 3, h / 2 - 3).lineTo(w / 2 - 3, -h / 2 + 3));
  }

  private drawBar(view: FigureView): void {
    const r = this.layout.radius;
    const [w, h] = [r * 1.15, barHeight(r)];
    const y = r * BAR_Y;
    const part = (value: number) => Math.max(0, Math.min(1, value / Math.max(1, view.maxHp))) * (w - 4);
    const colour = view.isPlayer ? COLOR.mint : COLOR.danger;
    const g = view.bar.clear().beginFill(COLOR.ground, 0.95).drawRoundedRect(-w / 2, y, w, h, h / 2).endFill();
    // The pale trail shows recently lost HP draining away.
    if (part(view.hpShown) > 1) g.beginFill(COLOR.silk, 0.55).drawRoundedRect(-w / 2 + 2, y + 2, part(view.hpShown), h - 4, h / 2 - 2).endFill();
    if (part(view.hp) > 1) g.beginFill(colour).drawRoundedRect(-w / 2 + 2, y + 2, part(view.hp), h - 4, h / 2 - 2).endFill();
    if (view.armor > 0) {
      const s = h * 0.95;
      const x = -w / 2;
      g.beginFill(COLOR.steel).lineStyle(2, COLOR.ground).drawPolygon([x - s, y - s * 0.35, x, y - s * 0.75, x + s, y - s * 0.35, x + s * 0.8, y + s * 0.9, x, y + s * 1.55, x - s * 0.8, y + s * 0.9]).endFill().lineStyle();
    }
    const text = view.armor > 0 ? `${view.armor}` : '';
    if (!view.bar.children.length) {
      const label = new Text('', { fontFamily: FONT, fontWeight: '800', fontSize: 12, fill: COLOR.ink });
      label.anchor.set(0.5);
      view.bar.addChild(label);
    }
    const armor = view.bar.children[0] as Text;
    armor.text = text;
    armor.style.fontSize = Math.max(11, h * 1.15);
    armor.position.set(-w / 2, y + h * 0.36);
    view.hpText.text = String(Math.max(0, Math.round(view.hp)));
    view.hpText.style.fontSize = Math.max(12, Math.min(22, r * 0.24)) * this.textScale;
    view.hpText.position.set(0, y + h / 2);
  }

  private place(view: FigureView, time: number): void {
    const { container, body, flash, shadow, aura, plate, intent, bubble } = view;
    const r = this.layout.radius;
    const lively = this.fx === 'full';
    const breath = lively ? Math.sin(time * 2.1 + view.phase) : 0;
    Object.assign(view, axialToPixel(view.at, this.layout));
    const x = view.x + (view.lungeX + view.kickX) * r;
    const y = view.y + (view.lungeY + view.kickY) * r;
    container.position.set(x, y - view.lift * r);
    container.scale.set(view.scale);
    container.zIndex = y;
    const size = Math.abs(body.scale.x);
    for (const sprite of [body, flash]) {
      sprite.scale.y = size * (1 + breath * 0.014);
      sprite.rotation = view.lean;
    }
    flash.alpha = view.flashLeft * 0.85;
    const raised = Math.min(1, view.lift);
    shadow.position.set(x, y);
    shadow.scale.set(view.scale * (1 - raised * 0.4));
    aura.position.set(x, y);
    aura.scale.set(view.scale);
    aura.alpha = lively ? 0.75 + Math.sin(time * 3 + view.phase) * 0.25 : 0.9;
    plate.position.set(x, y);
    // A tall figure in the last row reaches under the top bar: its bubble moves down, beside the head.
    const top = y - bubble.y;
    const lowest = this.layout.top + bubble.h + 6;
    const beside = Math.min(1, Math.max(0, lowest - top) / (r * 0.5 || 1));
    intent.position.set(x + beside * (r * 0.42 + bubble.w), Math.max(top, lowest));
    intent.pivot.y = lively ? Math.sin(time * 2.1 + view.phase + 1) * 2 : 0;
  }

  private hop(view: FigureView, target: HexPos): void {
    const from = view.at;
    const id = view.hops += 1;
    if (this.fx === 'off') { view.at = { ...target }; return; }
    this.tweens.add(260, (t) => {
      if (view.hops !== id) return;
      view.at = { q: from.q + (target.q - from.q) * t, r: from.r + (target.r - from.r) * t };
      view.lift = 0.4 * pulse(t);
    }, undefined, easeInOutQuad);
  }

  /** Drops onto the board from above. */
  private appear(view: FigureView): void {
    if (this.fx === 'off') return;
    view.container.alpha = 0;
    view.plate.alpha = view.intent.alpha = 0;
    view.scale = 0.7;
    this.tweens.add(380, (t) => {
      view.lift = 1.6 * (1 - t) ** 2;
      view.scale = 0.7 + 0.3 * t;
      view.container.alpha = Math.min(1, t * 2);
      view.plate.alpha = view.intent.alpha = t;
    }, () => { view.scale = 1; view.lift = 0; }, easeOutCubic);
  }

  private destroy(view: FigureView): void {
    for (const part of [view.container, view.shadow, view.aura, view.plate, view.intent]) part.destroy({ children: true });
  }

  /** Tips over and breaks into parts. */
  private remove(key: string, view: FigureView): void {
    this.views.delete(key);
    if (this.fx === 'off') { this.destroy(view); return; }
    view.plate.visible = view.intent.visible = false;
    view.aura.visible = false;
    this.effects.ring(view, COLOR.danger, this.layout.radius, 1.3);
    this.effects.shake(5);
    this.effects.burst({ x: view.x, y: view.y - this.layout.radius * 0.6 }, COLOR.danger, Math.round(10 + 22 * figureHeight(view.art)), 190);
    // It falls from where the last blow has thrown it.
    view.kicks += 1;
    view.lunges += 1;
    const { lean, kickX, kickY } = view;
    this.tweens.add(420, (t) => {
      if (t > 0) view.body.tint = 0x7a6a8a;
      view.lean = lean + (1.1 * view.fallsTo - lean) * t;
      Object.assign(view, { kickX: kickX * (1 - t), kickY: kickY * (1 - t) });
      view.scale = 1 - 0.35 * t;
      view.container.alpha = 1 - t ** 3;
      view.shadow.alpha = 1 - t;
      this.place(view, 0);
    }, () => this.destroy(view), easeInOutQuad);
  }
}
