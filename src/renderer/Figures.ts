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
import { damp, easeInOutQuad, easeOutCubic, pulse, type TweenPool } from './tween';

type FighterSnapshot = CombatSnapshot['player'];
type Intent = CombatSnapshot['intents'][number];

interface FigureView {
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
  x: number;
  y: number;
  lift: number;
  lungeX: number;
  lungeY: number;
  lean: number;
  hp: number;
  maxHp: number;
  hpShown: number;
  armor: number;
  flashLeft: number;
  phase: number;
  scale: number;
  key: string;
}

const STATUS_COLOR: Record<StatusKind, number> = { burn: 0xff7a2f, root: 0x9a8f6a, vulnerable: 0xf0b79c, regen: COLOR.mint, shieldBreak: COLOR.steel };
const INTENT_COLOR: Record<IntentKind, number> = { attack: COLOR.danger, debuff: 0xc79bff, defend: COLOR.steel, move: COLOR.silk, idle: COLOR.muted };

/** Uids start over in every fight, so the kind of fighter is part of the key. */
const viewKey = (f: { uid: string; id: string }): string => `${f.uid}:${f.id}`;

/** The rendered figures with their shadows, bars, statuses and announcements. */
export class Figures {
  readonly shadows = new Container();
  readonly layer = new Container();
  /** Bars and announcements, never hidden behind a figure. */
  readonly plates = new Container();
  readonly views = new Map<string, FigureView>();
  private layout: HexLayout = { centerX: 0, centerY: 0, radius: 0 };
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

  sync(snapshot: CombatSnapshot, layout: HexLayout): void {
    const moved = layout !== this.layout;
    this.layout = layout;
    const seen = new Set<string>();
    const living = [snapshot.player, ...snapshot.enemies.filter((e) => e.hp > 0)];
    for (const fighter of living) {
      const key = viewKey(fighter);
      seen.add(key);
      const target = axialToPixel(fighter.position, layout);
      let view = this.views.get(key);
      if (!view) {
        view = this.create(fighter, fighter === snapshot.player ? snapshot.selectedModuleId ?? '' : fighter.id, fighter === snapshot.player);
        Object.assign(view, target);
        this.views.set(key, view);
        this.appear(view);
      } else if (moved || this.fx === 'off') {
        Object.assign(view, target);
      } else if (!sameHex(view.pos, fighter.position)) {
        this.hop(view, target);
      }
      view.pos = { ...fighter.position };
      view.hp = fighter.hp;
      view.maxHp = fighter.maxHp;
      view.armor = fighter.armor;
      if (this.fx === 'off' || view.hpShown < 0) view.hpShown = view.hp;
      this.dress(view, fighter, snapshot.intents.find((i) => i.uid === fighter.uid));
      this.drawBar(view);
      this.place(view, 0);
    }
    for (const [key, view] of [...this.views]) {
      if (seen.has(key)) continue;
      this.views.delete(key);
      this.fall(view);
    }
  }

  at(pos: HexPos): FigureView | undefined {
    return [...this.views.values()].find((v) => sameHex(v.pos, pos));
  }

  /** Middle of the body of a figure, or of the air above an empty hex. */
  chest(pos: HexPos): Point {
    const p = axialToPixel(pos, this.layout);
    const view = this.at(pos);
    return { x: p.x, y: p.y - this.layout.radius * (view ? figureHeight(view.art) * 0.5 : 0.3) };
  }

  /** The hex of the front figure whose body is at this point. */
  hit(x: number, y: number): HexPos | null {
    const r = this.layout.radius;
    const hits = [...this.views.values()].filter((v) => Math.abs(x - v.x) < r * 0.5 && y < v.y && y > v.y - r * figureHeight(v.art) * 0.92);
    return hits.sort((a, b) => b.y - a.y)[0]?.pos ?? null;
  }

  strike(pos: HexPos): void {
    const view = this.at(pos);
    if (!view) return;
    view.flashLeft = 1;
    if (this.fx !== 'off') this.tweens.add(260, (t) => { view.lean = Math.sin(t * Math.PI * 3) * 0.09 * (1 - t); }, () => { view.lean = 0; });
  }

  /** Throws the figure at a hex and back. Returns where it stands. */
  lunge(uid: string, targetPos: HexPos): FigureView | undefined {
    const view = [...this.views.values()].find((v) => v.uid === uid);
    if (!view || this.fx === 'off') return view;
    const target = axialToPixel(targetPos, this.layout);
    const [dx, dy] = [target.x - view.x, target.y - view.y];
    const reach = this.layout.radius * 0.42 / (Math.hypot(dx, dy) || 1);
    this.tweens.add(230, (t) => {
      view.lungeX = dx * reach * pulse(t);
      view.lungeY = dy * reach * pulse(t);
      view.lift = this.layout.radius * 0.18 * pulse(t);
    }, () => { view.lungeX = 0; view.lungeY = 0; view.lift = 0; });
    return view;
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
      Object.assign(view, axialToPixel(view.pos, this.layout), { lift: 0, lungeX: 0, lungeY: 0, lean: 0, scale: 1, hpShown: view.hp, flashLeft: 0 });
      view.container.alpha = 1;
      view.plate.alpha = 1;
      this.drawBar(view);
      this.place(view, 0);
    }
  }

  private create({ uid }: FighterSnapshot, art: string, isPlayer: boolean): FigureView {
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
    plate.addChild(bar, hpText, statuses, intent);
    this.shadows.addChild(shadow, aura);
    this.layer.addChild(container);
    this.plates.addChild(plate);
    return {
      uid, art, isPlayer, container, shadow, aura, body, flash, plate, bar, hpText, statuses, intent,
      pos: { q: 0, r: 0 }, x: 0, y: 0, lift: 0, lungeX: 0, lungeY: 0, lean: 0,
      hp: 0, maxHp: 1, hpShown: -1, armor: 0, flashLeft: 0, phase: Math.random() * Math.PI * 2, scale: 1, key: '',
    };
  }

  /** Redraws what only changes with status, phase, announcement or size. */
  private dress(view: FigureView, f: FighterSnapshot, intent: Intent | undefined): void {
    const r = this.layout.radius;
    const active = f.statuses.filter((s) => s.value > 0);
    const texture = artTexture(view.art);
    const key = [r, this.textScale, f.phaseTwo, active.map((s) => `${s.kind}${s.value}/${s.duration}`), intent && [intent.kind, intent.lands, intent.total, intent.aim?.mode], Boolean(texture)].join('|');
    if (key === view.key) return;
    view.key = key;

    const size = texture ? (FRAME.figure.width * r) / texture.width : 1;
    for (const sprite of [view.body, view.flash]) {
      if (texture) sprite.texture = texture;
      sprite.scale.set(size);
    }
    view.body.tint = f.phaseTwo ? 0xffc2b0 : COLOR.white;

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
    view.statuses.y = r * 0.74;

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
    view.intent.y = -r * (figureHeight(view.art) + 0.12) - h / 2;
    // A crossed-out hit: it goes past you.
    if (misses) view.intent.addChild(new Graphics().lineStyle(2.5, COLOR.mint, 0.9).moveTo(-w / 2 + 3, h / 2 - 3).lineTo(w / 2 - 3, -h / 2 + 3));
  }

  private drawBar(view: FigureView): void {
    const r = this.layout.radius;
    const [w, h] = [r * 1.15, Math.max(8, r * 0.17)];
    const y = r * 0.5;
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
    const { container, body, flash, shadow, aura, plate } = view;
    const lively = this.fx === 'full';
    const breath = lively ? Math.sin(time * 2.1 + view.phase) : 0;
    const x = view.x + view.lungeX;
    const y = view.y + view.lungeY;
    container.position.set(x, y - view.lift);
    container.scale.set(view.scale);
    container.zIndex = y;
    const size = Math.abs(body.scale.x);
    for (const sprite of [body, flash]) {
      sprite.scale.y = size * (1 + breath * 0.014);
      sprite.rotation = view.lean;
    }
    flash.alpha = view.flashLeft * 0.85;
    const raised = Math.min(1, view.lift / (this.layout.radius || 1));
    shadow.position.set(x, y);
    shadow.scale.set(view.scale * (1 - raised * 0.4));
    aura.position.set(x, y);
    aura.scale.set(view.scale);
    aura.alpha = lively ? 0.75 + Math.sin(time * 3 + view.phase) * 0.25 : 0.9;
    plate.position.set(x, y);
    view.intent.x = 0;
    view.intent.pivot.y = lively ? Math.sin(time * 2.1 + view.phase + 1) * 2 : 0;
  }

  private hop(view: FigureView, target: Point): void {
    const from = { x: view.x, y: view.y };
    const height = this.layout.radius * 0.4;
    this.tweens.add(260, (t) => {
      view.x = from.x + (target.x - from.x) * t;
      view.y = from.y + (target.y - from.y) * t;
      view.lift = height * pulse(t);
    }, () => { view.lift = 0; }, easeInOutQuad);
  }

  /** Drops onto the board from above. */
  private appear(view: FigureView): void {
    if (this.fx === 'off') return;
    const height = this.layout.radius * 1.6;
    view.container.alpha = 0;
    view.plate.alpha = 0;
    view.scale = 0.7;
    this.tweens.add(380, (t) => {
      view.lift = height * (1 - t) ** 2;
      view.scale = 0.7 + 0.3 * t;
      view.container.alpha = Math.min(1, t * 2);
      view.plate.alpha = t;
    }, () => { view.scale = 1; view.lift = 0; }, easeOutCubic);
  }

  /** Tips over and breaks into parts. */
  private fall(view: FigureView): void {
    const finish = () => {
      for (const part of [view.container, view.shadow, view.aura, view.plate]) part.destroy({ children: true });
    };
    if (this.fx === 'off') { finish(); return; }
    view.plate.visible = false;
    view.aura.visible = false;
    this.effects.burst({ x: view.x, y: view.y - this.layout.radius * 0.6 }, COLOR.danger, Math.round(10 + 22 * figureHeight(view.art)), 190);
    this.tweens.add(420, (t) => {
      view.body.tint = 0x7a6a8a;
      view.lean = t * 1.1;
      view.scale = 1 - 0.35 * t;
      view.container.alpha = 1 - t ** 3;
      view.shadow.alpha = 1 - t;
      this.place(view, 0);
    }, finish, easeInOutQuad);
  }
}
