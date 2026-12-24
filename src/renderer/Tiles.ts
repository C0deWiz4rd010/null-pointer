import { BLEND_MODES, Container, Graphics, Sprite, Text } from 'pixi.js';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import { dangerMap, type BoardAim } from './boardAim';
import { axialToPixel, hatchLines, hexKey, hexPoints, type HexLayout } from './hexGeometry';
import { artTexture, iconTexture, FRAME } from './textures';
import { COLOR, FONT } from './theme';

interface TileView {
  cell: HexPos;
  root: Container;
  body: Sprite;
  /** Light of the hot and charged tiles; breathes with full effects. */
  glow: Graphics;
  /** A DROP rule waiting for an enemy. */
  rule: Sprite;
  marks: Graphics;
  /** Front edge of a target, drawn over the figure that hides the rest of the plate. */
  front: Graphics;
  key: string;
  pulsing: boolean;
  /** The plate broke away; its fall began at this moment (null: before it was first drawn). */
  gone: { since: number | null } | null;
}

interface Badge {
  root: Container;
  plate: Graphics;
  text: Text;
  key: string;
}

/** What is currently aimed at, apart from the fight itself. */
export interface TileFocus {
  hover: HexPos | null;
  aim: BoardAim | null;
  validTargets: readonly HexPos[];
  textScale: number;
}

/** Tint of what cannot be chosen while something is aimed. */
export const DIMMED = 0x857a99;

/** Seconds a plate takes to fall. */
const FALL_S = 0.6;

export const GLOW: Record<string, number> = { '0xFF': COLOR.danger, '0x80': COLOR.amber, '0x0A': COLOR.mint };

/** The plates of the board with everything that is painted on them. */
export class Tiles {
  /** Below the figures. */
  readonly floor = new Container();
  /** Marks around the feet of the figures, above them. */
  readonly fronts = new Container();
  /** Numbers, above the figures. */
  readonly badges = new Container();
  private readonly views = new Map<string, TileView>();
  private readonly plates = new Map<string, Badge>();
  private time = 0;

  sync(snapshot: CombatSnapshot, layout: HexLayout, focus: TileFocus): void {
    const danger = dangerMap(snapshot.intents, snapshot.falling, snapshot.fallDamage);
    for (const cell of [...snapshot.grid.cells, ...snapshot.grid.walls]) {
      const id = hexKey(cell);
      const view = this.views.get(id) ?? this.create(cell);
      const field = snapshot.fieldCells.find((fc) => sameHex(fc.pos, cell));
      const p = axialToPixel(cell, layout);
      const hole = snapshot.holes.some((h) => sameHex(h, cell));
      if (!hole || !view.gone) view.gone = hole ? { since: view.key === '' ? null : this.time } : null;
      if (!hole) {
        view.root.visible = true;
        view.root.alpha = view.root.scale.x = view.root.scale.y = 1;
      } else if (view.gone?.since === null) view.root.visible = false;
      view.root.position.set(p.x, p.y);
      view.front.position.set(p.x, p.y);
      const texture = artTexture(`tile-${snapshot.grid.isWall(cell) ? 'wall' : field?.address ?? Math.abs(cell.q * 5 + cell.r * 3) % 3}`);
      if (texture) {
        view.body.texture = texture;
        view.body.scale.set((FRAME.tile.width * layout.radius) / texture.width);
      }
      view.rule.visible = snapshot.drops.some((drop) => sameHex(drop, cell));
      view.rule.width = view.rule.height = layout.radius * 0.7;
      this.drawMarks(view, snapshot, layout.radius, focus, danger.get(id), field?.address, Boolean(texture));
      this.drawBadge(cell, snapshot, layout, focus, danger.get(id));
    }
  }

  /** Ends every fall at once. */
  settle(): void {
    for (const { root, gone } of this.views.values()) {
      if (!gone) continue;
      gone.since = null;
      root.visible = false;
    }
  }

  /** Breathing light and pulsing targets. */
  animate(time: number, lively: boolean): void {
    this.time = time;
    for (const { root, gone } of this.views.values()) {
      if (!gone || !root.visible) continue;
      const t = lively && gone.since !== null ? (time - gone.since) / FALL_S : 1;
      root.visible = t < 1;
      if (t >= 1) gone.since = null;
      root.alpha = 1 - t * t;
      root.scale.set(1 - 0.45 * t * t);
    }
    for (const { glow, marks, front, pulsing } of this.views.values()) {
      glow.alpha = lively ? 0.75 + Math.sin(time * 2.2 + glow.x) * 0.25 : 0.8;
      marks.alpha = front.alpha = pulsing && lively ? 0.82 + Math.sin(time * 6) * 0.18 : 1;
    }
  }

  private create(cell: HexPos): TileView {
    const root = new Container();
    const body = new Sprite();
    body.anchor.set(0.5, FRAME.tile.anchorY);
    const glow = new Graphics();
    glow.blendMode = BLEND_MODES.ADD;
    const marks = new Graphics();
    const rule = new Sprite(iconTexture('netfilter'));
    rule.anchor.set(0.5);
    rule.tint = COLOR.mint;
    rule.visible = false;
    root.addChild(body, glow, rule, marks);
    this.floor.addChild(root);
    const front = this.fronts.addChild(new Graphics());
    const view: TileView = { cell, root, body, glow, rule, marks, front, key: '', pulsing: false, gone: null };
    this.views.set(hexKey(cell), view);
    return view;
  }

  private drawMarks(view: TileView, snapshot: CombatSnapshot, radius: number, focus: TileFocus, danger: number | undefined, field: string | undefined, pictured: boolean): void {
    const { cell, marks, glow, front } = view;
    const target = focus.validTargets.some((h) => sameHex(h, cell));
    const hover = focus.hover !== null && sameHex(focus.hover, cell);
    const blast = focus.aim?.cells.some((h) => sameHex(h, cell)) ?? false;
    const step = !snapshot.selectedUid && snapshot.stepTargets.some((h) => sameHex(h, cell));
    // While something is aimed, the plates that cannot be chosen step back.
    const dim = focus.validTargets.length > 0 && !target;
    view.pulsing = target && !hover;
    const falling = snapshot.falling !== null && sameHex(snapshot.falling, cell);
    const key = [target, hover, blast, step, danger, field, radius, pictured, dim, falling].join('|');
    if (key === view.key) return;
    view.key = key;

    const o = { x: 0, y: 0 };
    const rim = radius * 0.88;
    const line = Math.max(2, radius * 0.045);
    marks.clear();
    glow.clear();
    front.clear();
    view.body.tint = dim ? DIMMED : COLOR.white;
    // Its picture is not there (yet).
    if (!pictured) marks.beginFill(COLOR.mask).drawPolygon(hexPoints(o, radius * 0.95)).endFill();
    if (field && GLOW[field] !== undefined) {
      for (const [size, alpha] of [[0.8, 0.05], [0.6, 0.06], [0.4, 0.08]]) glow.beginFill(GLOW[field], alpha).drawPolygon(hexPoints(o, radius * size)).endFill();
    }

    if (danger !== undefined) {
      marks.beginFill(COLOR.dangerDark, 0.42).drawPolygon(hexPoints(o, rim)).endFill();
      marks.lineStyle(Math.max(3, radius * 0.09), COLOR.danger, 0.75);
      for (const [x0, y0, x1, y1] of hatchLines(o, radius * 0.8, Math.max(9, radius * 0.27))) marks.moveTo(x0, y0).lineTo(x1, y1);
      marks.lineStyle(line * 1.4, COLOR.danger, 1).drawPolygon(hexPoints(o, rim)).lineStyle();
    }
    if (falling) {
      // Cracks from the middle to the corners.
      const corners = hexPoints(o, rim);
      for (const [width, colour] of [[line * 3, COLOR.ground], [line, COLOR.amber]]) {
        marks.lineStyle(width, colour, 1);
        for (let i = 0; i < 12; i += 2) {
          const [x, y] = [corners[i], corners[i + 1]];
          marks.moveTo(x, y).lineTo(x * 0.6 - y * 0.12, y * 0.6 + x * 0.07).lineTo(x * 0.34 + y * 0.1, y * 0.34 - x * 0.06);
        }
        marks.drawPolygon(corners).lineStyle();
      }
    }
    if (blast) marks.beginFill(COLOR.goldLight, 0.4).lineStyle(line * 1.4, COLOR.goldLight, 1).drawPolygon(hexPoints(o, rim)).endFill().lineStyle();
    if (target) {
      // Bone white with a dark seam: every plate already has a gold rim.
      const width = line * (hover ? 2.6 : 1.8);
      marks.lineStyle(width * 2, COLOR.ground, 0.8).drawPolygon(hexPoints(o, rim)).lineStyle();
      marks.beginFill(COLOR.silk, hover ? 0.5 : 0.3).lineStyle(width, COLOR.silk, 1).drawPolygon(hexPoints(o, rim)).endFill().lineStyle();
      const [x0, y0, x1, y1, x2, y2] = hexPoints(o, rim).slice(2); // right, front and left corner
      for (const [thick, colour] of [[width * 2, COLOR.ground], [width, COLOR.silk]]) {
        front.lineStyle({ width: thick, color: colour, cap: 'round' as never, join: 'round' as never }).moveTo(x0, y0).lineTo(x1, y1).lineTo(x2, y2);
      }
    } else if (step) {
      const alpha = danger === undefined ? 0.2 : 0;
      marks.beginFill(COLOR.mint, hover ? 0.45 : alpha).lineStyle(line * (hover ? 1.8 : 1), COLOR.mint, hover ? 1 : 0.85).drawPolygon(hexPoints(o, danger === undefined ? rim : radius * 0.76)).endFill().lineStyle();
    } else if (hover) {
      marks.lineStyle(line, COLOR.silk, 0.7).drawPolygon(hexPoints(o, rim)).lineStyle();
    }
  }

  /** Damage that standing here would cost, or the price of a second step. */
  private drawBadge(cell: HexPos, snapshot: CombatSnapshot, layout: HexLayout, focus: TileFocus, danger: number | undefined): void {
    const id = hexKey(cell);
    const step = !snapshot.selectedUid && snapshot.stepCost > 0 && snapshot.stepTargets.some((h) => sameHex(h, cell));
    const down = snapshot.combatOutcome === 'ongoing' ? snapshot.enemies.find((e) => e.hp <= 0 && e.timer !== null && sameHex(e.position, cell)) : undefined;
    const text = danger !== undefined ? String(danger) : step ? `${snapshot.stepCost} CPU` : down ? `\u21bb ${down.timer}` : '';
    let badge = this.plates.get(id);
    if (badge) badge.root.visible = text !== '';
    if (text === '') return;
    if (!badge) {
      const plate = new Graphics();
      const label = new Text('', { fontFamily: FONT, fontWeight: '700', fontSize: 14, fill: COLOR.white });
      label.anchor.set(0.5);
      const root = new Container();
      root.addChild(plate, label);
      this.badges.addChild(root);
      badge = { root, plate, text: label, key: '' };
      this.plates.set(id, badge);
    }
    const { x, y } = axialToPixel(cell, layout);
    const taken = [snapshot.player, ...snapshot.enemies].some((f) => f.hp > 0 && sameHex(f.position, cell));
    // Beside the feet of a figure, clear of the bubble of the figure in front; otherwise in the middle of the plate.
    badge.root.position.set(taken ? x - layout.radius * 0.62 : x, taken ? y + layout.radius * 0.16 : y);
    const key = `${text}|${layout.radius}|${focus.textScale}`;
    if (key === badge.key) return;
    badge.key = key;
    badge.text.text = text;
    badge.text.style.fontSize = Math.max(13, Math.min(30, layout.radius * 0.36)) * focus.textScale;
    const w = badge.text.width + layout.radius * 0.2;
    const h = badge.text.height * 0.92;
    badge.plate.clear().beginFill(danger !== undefined ? COLOR.dangerDark : COLOR.ink, 0.95).lineStyle(1.5, danger !== undefined ? COLOR.white : COLOR.mint, 0.85).drawRoundedRect(-w / 2, -h / 2, w, h, h * 0.3).endFill();
  }
}
