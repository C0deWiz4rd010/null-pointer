import { Application, BLEND_MODES, BlurFilter, Container, Graphics, Rectangle, Text, type Filter } from 'pixi.js';
import type { FxLevel } from '../core/fx';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import type { IntentKind } from '../game/combat/enemyPlans';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import { dangerMap, type BoardAim } from './boardAim';
import { createCrtFilter } from './crt';
import { crtUnwarp } from './crtMath';
import {
  DEFAULT_TILE_BG,
  DEFAULT_TILE_BORDER,
  PARTICLE_GLYPHS,
  PLAYER_GLYPH,
  enemyGlyph,
  fieldAccentColor,
  fieldBgColor,
} from './glyphs';
import {
  axialToPixel,
  computeLayout,
  formatCell,
  hexKey,
  hatchLines,
  hexPoints,
  pixelToHex,
  type HexLayout,
  type Point,
} from './hexGeometry';
import { TweenPool, damp, easeOutCubic, pulse } from './tween';

type FighterSnapshot = CombatSnapshot['player'];

const PLAYER_COLOR = 0x00ff88;
const ENEMY_COLOR = 0xff00ff;
const ENEMY_P2_COLOR = 0xff2244;
const FONT_UI = 'Fira Code';
const FONT_DISPLAY = 'VT323';

interface TileView {
  cell: HexPos;
  gfx: Graphics;
  label: Text;
  hint: Text;
  key: string;
  pulsing: boolean;
}

interface EntityView {
  uid: string;
  id: string;
  isPlayer: boolean;
  container: Container;
  glow: Graphics;
  rings: Graphics;
  body: Graphics;
  flashGfx: Graphics;
  icon: Text;
  bar: Graphics;
  armorText: Text;
  p2Text: Text;
  pos: HexPos;
  x: number;
  y: number;
  tx: number;
  ty: number;
  lungeX: number;
  lungeY: number;
  hp: number;
  maxHp: number;
  hpShown: number;
  flash: number;
  bobPhase: number;
  scale: number;
  staticKey: string;
  layoutVersion: number;
  color: number;
}

interface Particle {
  text: Text;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  gravity: number;
}

/** Uids start over in every fight, so the kind of fighter is part of the key. */
const entityKey = (f: { uid: string; id: string }): string => `${f.uid}:${f.id}`;

interface Threat {
  fromId: string;
  kind: IntentKind;
  /** False if the attack would miss where the player stands now. */
  lands: boolean;
}

interface FloatingTextEntry {
  text: Text;
  baseY: number;
  age: number;
}

interface AmbientColumn {
  text: Text;
  speed: number;
  span: number;
}

const THREAT_COLOR: Partial<Record<IntentKind, number>> = { attack: 0xff3355, debuff: 0xffdd00 };

export class PixiRenderer {
  private readonly app = new Application({
    antialias: true,
    backgroundAlpha: 0,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
  });

  // Scene layers (back to front)
  private readonly world = new Container();
  private readonly ambientLayer = new Container();
  private readonly tileLayer = new Container();
  private readonly glowLayer = new Container();
  private readonly telegraphGfx = new Graphics();
  private readonly aimGfx = new Graphics();
  private readonly entityLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly floatingLayer = new Container();

  private readonly tweens = new TweenPool();
  private readonly tiles = new Map<string, TileView>();
  private readonly entities = new Map<string, EntityView>();
  private particles: Particle[] = [];
  private floatingTexts: FloatingTextEntry[] = [];
  private ambient: AmbientColumn[] = [];

  private layout: HexLayout = { centerX: 0, centerY: 0, radius: 0 };
  private layoutVersion = 0;
  private width = 0;
  private height = 0;

  private fx: FxLevel = 'full';
  private crt: Filter | null = null;
  private glowBlur = new BlurFilter(7, 2);
  private time = 0;

  private snapshot: CombatSnapshot | null = null;
  private validTargets: HexPos[] = [];
  private hover: HexPos | null = null;
  private threats: Threat[] = [];
  private danger = new Map<string, number>();
  private aim: BoardAim | null = null;
  private hexClickCallback: ((pos: HexPos) => void) | null = null;
  private hexHoverCallback: ((pos: HexPos | null, clientX: number, clientY: number) => void) | null = null;
  private textScale = 1;
  private topInset = 0;

  private shakeMagnitude = 0;
  private shakeTime = 0;

  // ── Setup ──────────────────────────────────────────────────────────────────

  async attach(host: HTMLElement): Promise<void> {
    await loadFonts();

    const canvas = this.app.view as HTMLCanvasElement;
    if (canvas.parentElement !== host) host.prepend(canvas);
    canvas.style.display = 'block';

    this.app.stage.addChild(this.world);
    this.world.addChild(this.ambientLayer, this.tileLayer, this.glowLayer, this.telegraphGfx, this.entityLayer, this.aimGfx, this.fxLayer, this.floatingLayer);

    this.resizeTo(host.clientWidth || 900, host.clientHeight || 560);
    this.applyFxLevel();

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        if (box && box.width > 0 && box.height > 0) this.resizeTo(box.width, box.height);
      }).observe(host);
    }

    this.app.ticker.add(this.update);

    canvas.addEventListener('click', (e) => {
      if (!this.hexClickCallback) return;
      const hex = this.hexAt(e.clientX, e.clientY, canvas);
      if (hex) this.hexClickCallback(hex);
    });
    canvas.addEventListener('pointermove', (e) => {
      const hex = this.hexAt(e.clientX, e.clientY, canvas);
      const same = hex === null ? this.hover === null : this.hover !== null && sameHex(hex, this.hover);
      if (same) return;
      this.hover = hex;
      this.hexHoverCallback?.(hex, e.clientX, e.clientY);
      const usable = [...this.validTargets, ...(this.snapshot?.stepTargets ?? [])];
      canvas.style.cursor = hex && usable.some((h) => sameHex(h, hex)) ? 'pointer' : 'default';
      if (this.snapshot) this.syncTiles(this.snapshot);
    });
    canvas.addEventListener('pointerleave', (e) => {
      if (this.hover === null) return;
      this.hover = null;
      this.hexHoverCallback?.(null, e.clientX, e.clientY);
      if (this.snapshot) this.syncTiles(this.snapshot);
    });
  }

  onHexClick(callback: ((pos: HexPos) => void) | null): void {
    this.hexClickCallback = callback;
  }

  /** Called when the hovered hex changes (null when the pointer leaves the board). */
  onHexHover(callback: ((pos: HexPos | null, clientX: number, clientY: number) => void) | null): void {
    this.hexHoverCallback = callback;
  }

  /** Centre of a hex in client coordinates (for tooltips). */
  hexToClient(hex: HexPos): Point {
    const box = (this.app.view as HTMLCanvasElement).getBoundingClientRect();
    const p = axialToPixel(hex, this.layout);
    return { x: box.left + p.x, y: box.top + p.y };
  }

  /** Moves the highlight without a pointer (keyboard cursor). */
  setHover(hex: HexPos | null): void {
    this.hover = hex;
    if (this.snapshot) this.syncTiles(this.snapshot);
  }

  /** Shows what the hovered hex would do; null removes it. */
  showAim(aim: BoardAim | null): void {
    this.aim = aim;
    this.drawAim();
    if (this.snapshot) this.syncTiles(this.snapshot);
  }

  private drawAim(): void {
    const g = this.aimGfx.clear();
    const path = this.aim?.push?.path;
    if (!path) return;
    const points = path.map((pos) => axialToPixel(pos, this.layout));
    const { radius } = this.layout;
    const start = points[0];
    const end = points[points.length - 1];
    if (points.length > 1) {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const wing = (turn: number) => [end.x - Math.cos(angle + turn) * radius * 0.35, end.y - Math.sin(angle + turn) * radius * 0.35] as const;
      g.lineStyle(4, 0xffffff, 0.9).moveTo(start.x, start.y).lineTo(end.x, end.y);
      g.moveTo(...wing(0.6)).lineTo(end.x, end.y).lineTo(...wing(-0.6));
    }
    if (this.aim?.push?.blocked) {
      const s = radius * 0.22;
      g.lineStyle(5, 0xff5533, 1).moveTo(end.x - s, end.y - s).lineTo(end.x + s, end.y + s).moveTo(end.x + s, end.y - s).lineTo(end.x - s, end.y + s);
    }
  }

  /** Reserves space at the top of the canvas (HTML boxes that overlap the board on small screens). */
  setTopInset(px: number): void {
    const next = Math.max(0, Math.round(px));
    if (next === this.topInset) return;
    this.topInset = next;
    if (this.width > 0) this.resizeTo(this.width, this.height);
  }

  /** Scales the text drawn on the board (hex labels, hints, armor numbers). */
  setTextScale(scale: number): void {
    const next = Math.min(1.5, Math.max(0.85, scale));
    if (next === this.textScale) return;
    this.textScale = next;
    this.layoutVersion += 1;
    for (const view of this.entities.values()) view.staticKey = '';
    if (this.snapshot) this.render(this.snapshot, this.validTargets);
  }

  setFxLevel(level: FxLevel): void {
    if (level === this.fx) return;
    this.fx = level;
    this.applyFxLevel();
  }

  getFxLevel(): FxLevel {
    return this.fx;
  }

  private applyFxLevel(): void {
    const full = this.fx === 'full';
    if (full && !this.crt) this.crt = createCrtFilter(this.width, this.height);
    this.world.filters = full && this.crt ? [this.crt] : null;
    this.glowLayer.filters = full ? [this.glowBlur] : null;
    this.ambientLayer.visible = full;
    if (this.fx === 'off') {
      this.clearTransientFx();
      this.snapEntities();
    }
  }

  private resizeTo(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.app.renderer.resize(this.width, this.height);
    this.layout = computeLayout(this.width, this.height, this.topInset);
    this.layoutVersion += 1;
    this.world.filterArea = new Rectangle(0, 0, this.width, this.height);
    if (this.crt) this.crt.uniforms.uRes = [this.width, this.height];
    this.rebuildAmbient();
    if (this.snapshot) this.render(this.snapshot, this.validTargets);
  }

  private hexAt(clientX: number, clientY: number, canvas: HTMLCanvasElement): HexPos | null {
    const rect = canvas.getBoundingClientRect();
    let sx = clientX - rect.left;
    let sy = clientY - rect.top;
    if (this.fx === 'full') {
      const p = crtUnwarp(sx, sy, rect.width || this.width, rect.height || this.height);
      sx = p.x;
      sy = p.y;
    }
    const grid = this.snapshot?.grid;
    return pixelToHex(sx, sy, this.layout, grid ? (pos) => grid.isInside(pos) : undefined);
  }

  // ── Public effects API ─────────────────────────────────────────────────────

  /** Expanding ring and data burst when an enemy dies. */
  triggerDeathFlash(pos: HexPos): void {
    if (this.layout.radius === 0) return;
    const p = axialToPixel(pos, this.layout);
    this.shockwave(p, 0xff2244, 1.4);
    this.burst(p, 0xff2244, 26, 170);
    this.shake(5);
  }

  /** Big shockwave when a boss enters phase two. */
  phaseShift(pos: HexPos): void {
    if (this.layout.radius === 0) return;
    const p = axialToPixel(pos, this.layout);
    this.shockwave(p, 0xff2244, 2.4);
    this.shockwave(p, 0xffdd00, 1.6);
    this.burst(p, 0xff2244, 30, 220);
    this.shake(7);
  }

  /** Brief screen shake. Overlapping calls never stack; the stronger one wins. */
  screenShake(intensity = 5): void {
    this.shake(intensity);
  }

  /** Floating damage / heal number plus hit feedback (flash, sparks, beam, lunge). */
  addFloatingText(pos: HexPos, amount: number, kind: 'hit' | 'heal' | 'self', actor: string | null = null): void {
    if (this.layout.radius === 0) return;
    const p = axialToPixel(pos, this.layout);

    let color: number;
    let prefix: string;
    if (kind === 'heal') { color = 0x00ff88; prefix = '+'; }
    else if (kind === 'self') { color = 0xff9900; prefix = '-'; }
    else { color = 0xff4d5c; prefix = '-'; }

    const size = Math.max(22, Math.min(40, this.layout.radius * 0.55));
    const label = new Text(`${prefix}${amount}`, {
      fontFamily: FONT_DISPLAY,
      fontSize: size,
      fill: color,
      dropShadow: true,
      dropShadowColor: 0x000000,
      dropShadowDistance: 3,
      dropShadowAlpha: 0.8,
    });
    label.anchor.set(0.5);
    const baseY = p.y - this.layout.radius * 0.4;
    label.position.set(p.x + (Math.random() - 0.5) * 20, baseY);
    this.floatingLayer.addChild(label);
    this.floatingTexts.push({ text: label, baseY, age: 0 });

    const view = this.viewAt(pos);
    if (kind === 'heal') {
      this.burst({ x: p.x, y: p.y }, 0x00ff88, 8, 70, -40);
      return;
    }
    if (view) view.flash = 1;
    this.burst(p, kind === 'self' ? 0xff9900 : 0xff4d5c, Math.min(14, 5 + Math.round(amount / 3)), 120);
    if (kind === 'hit' && actor) this.attackFx(actor, pos);
    if (amount >= 12) this.shake(Math.min(6, 2 + amount / 8));
  }

  // ── Scene sync ─────────────────────────────────────────────────────────────

  render(snapshot: CombatSnapshot, validTargetHexes: HexPos[] = []): void {
    if (this.width === 0) return;
    this.snapshot = snapshot;
    this.validTargets = validTargetHexes;
    this.danger = dangerMap(snapshot.intents);
    this.syncTiles(snapshot);
    this.syncEntities(snapshot);
    this.syncThreats(snapshot);
  }

  private tileState(snapshot: CombatSnapshot, cell: HexPos): {
    key: string; bg: number; border: number; borderAlpha: number; borderWidth: number;
    label: string; labelColor: number; hint: string; hintColor: number; pulsing: boolean; danger: number | undefined;
  } {

    const isEnemyCell = snapshot.enemies.some((en) => en.hp > 0 && sameHex(cell, en.position));
    const isValidTarget = this.validTargets.some((h) => sameHex(h, cell));
    const isPlayerCell = sameHex(cell, snapshot.player.position);
    const fieldCell = snapshot.fieldCells.find((fc) => sameHex(fc.pos, cell));
    const isHover = this.hover !== null && sameHex(this.hover, cell);
    const inBlast = this.aim?.cells.some((h) => sameHex(h, cell)) ?? false;
    const isStep = !snapshot.selectedUid && snapshot.stepTargets.some((h) => sameHex(h, cell));
    const danger = this.danger.get(hexKey(cell));

    let bg = DEFAULT_TILE_BG;
    if (inBlast) bg = 0x3a0a2b;
    else if (isEnemyCell) bg = 0x2a0818;
    else if (isPlayerCell) bg = 0x062214;
    else if (fieldCell) bg = fieldBgColor(fieldCell.address);
    if (danger !== undefined && !inBlast) bg = 0x2a0a10;
    if (isValidTarget && isHover) bg = 0x2a2a08;
    if (isStep && isHover) bg = 0x0c3a22;

    let border = DEFAULT_TILE_BORDER;
    let borderAlpha = 0.18;
    let borderWidth = 1.5;
    if (isValidTarget) { border = 0xffff00; borderAlpha = isHover ? 1 : 0.9; borderWidth = isHover ? 4 : 3; }
    else if (inBlast) { border = 0xff00ff; borderAlpha = 0.8; borderWidth = 3; }
    else if (isStep) { border = 0x00ff88; borderAlpha = isHover ? 1 : 0.6; borderWidth = isHover ? 4 : 2; }
    else if (danger !== undefined) { border = 0xff3355; borderAlpha = 0.9; borderWidth = 2.5; }
    else if (isPlayerCell) { border = 0x00ff88; borderAlpha = 0.5; borderWidth = 2; }
    else if (isEnemyCell) { border = 0xff4466; borderAlpha = 0.5; borderWidth = 2; }
    else if (fieldCell) { border = fieldAccentColor(fieldCell.address); borderAlpha = 0.55; borderWidth = 2; }
    else if (isHover) { borderAlpha = 0.9; borderWidth = 2.5; }

    const label = fieldCell ? fieldCell.address : formatCell(cell);
    const labelColor = fieldCell ? fieldAccentColor(fieldCell.address) : 0x4ab8a0;
    let hint = '';
    let hintColor = 0xffff00;
    if (danger !== undefined) { hint = `-${danger}`; hintColor = 0xffb3bc; }
    else if (isStep && snapshot.stepCost > 0) { hint = `${snapshot.stepCost} CPU`; hintColor = 0x00ff88; }

    const key = [bg, border, borderAlpha, borderWidth, label, labelColor, hint, danger ?? '', this.layoutVersion].join('|');
    return { key, bg, border, borderAlpha, borderWidth, label, labelColor, hint, hintColor, pulsing: isValidTarget, danger };
  }

  private syncTiles(snapshot: CombatSnapshot): void {
    const { radius } = this.layout;
    for (const cell of snapshot.grid.cells) {
      const id = hexKey(cell);
      let view = this.tiles.get(id);
      if (!view) {
        view = this.createTile(cell);
        this.tiles.set(id, view);
      }
      const state = this.tileState(snapshot, cell);
      view.pulsing = state.pulsing;
      if (view.key === state.key) continue;
      view.key = state.key;

      const p = axialToPixel(cell, this.layout);
      view.gfx.position.set(p.x, p.y);
      const origin = { x: 0, y: 0 };
      view.gfx.clear()
        .lineStyle(state.borderWidth, state.border, state.borderAlpha)
        .beginFill(state.bg, 0.95)
        .drawPolygon(hexPoints(origin, radius))
        .endFill()
        .lineStyle(1, state.border, state.borderAlpha * 0.35)
        .drawPolygon(hexPoints(origin, radius * 0.84));
      if (state.danger !== undefined) {
        view.gfx.lineStyle(2, 0xff3355, 0.38);
        for (const [x0, y0, x1, y1] of hatchLines(origin, radius * 0.92, Math.max(7, radius * 0.2))) view.gfx.moveTo(x0, y0).lineTo(x1, y1);
      }

      view.label.text = state.label;
      view.label.style.fill = state.labelColor;
      view.label.style.fontSize = Math.max(10, Math.min(16, radius * 0.24)) * this.textScale;
      view.hint.text = state.hint;
      view.hint.visible = state.hint !== '';
      view.hint.style.fill = state.hintColor;
      view.hint.style.fontSize = Math.max(11, Math.min(20, radius * 0.27)) * this.textScale;
      view.hint.position.set(0, radius * -0.66); // above the figure, its HP bar is below
    }
  }

  private createTile(cell: HexPos): TileView {
    const gfx = new Graphics();
    const label = new Text('', { fontFamily: FONT_UI, fontSize: 12, fill: 0x4ab8a0 });
    label.anchor.set(0.5);
    const hint = new Text('', { fontFamily: FONT_UI, fontSize: 9, fontWeight: '700', fill: 0xffff00, stroke: 0x05070d, strokeThickness: 4 });
    hint.anchor.set(0.5);
    gfx.addChild(label, hint);
    this.tileLayer.addChild(gfx);
    return { cell, gfx, label, hint, key: '', pulsing: false };
  }

  private syncEntities(snapshot: CombatSnapshot): void {
    const seen = new Set<string>();
    const fighters: Array<{ f: FighterSnapshot; isPlayer: boolean }> = [
      { f: snapshot.player, isPlayer: true },
      ...snapshot.enemies.filter((e) => e.hp > 0).map((f) => ({ f, isPlayer: false })),
    ];

    for (const { f, isPlayer } of fighters) {
      const key = entityKey(f);
      seen.add(key);
      let view = this.entities.get(key);
      const target = axialToPixel(f.position, this.layout);
      if (!view) {
        view = this.createEntity(f, isPlayer);
        view.x = view.tx = target.x;
        view.y = view.ty = target.y;
        this.entities.set(key, view);
        this.spawnIn(view);
      }
      view.pos = { ...f.position };
      view.tx = target.x;
      view.ty = target.y;
      view.hp = f.hp;
      view.maxHp = f.maxHp;
      this.refreshEntityStatic(view, f);
      if (this.fx === 'off') { view.x = view.tx; view.y = view.ty; view.hpShown = view.hp; }
      this.drawBar(view);
      this.placeEntity(view);
    }

    for (const [id, view] of [...this.entities]) {
      if (seen.has(id)) continue;
      this.entities.delete(id);
      this.dissolve(view);
    }
  }

  private createEntity({ uid, id }: FighterSnapshot, isPlayer: boolean): EntityView {
    const container = new Container();
    const glow = new Graphics();
    glow.blendMode = BLEND_MODES.ADD;
    const rings = new Graphics();
    const body = new Graphics();
    const flashGfx = new Graphics();
    const icon = new Text(isPlayer ? PLAYER_GLYPH : enemyGlyph(id), { fontFamily: FONT_UI, fontSize: 18, fontWeight: '700', fill: 0x050f15 });
    icon.anchor.set(0.5);
    const bar = new Graphics();
    const armorText = new Text('', { fontFamily: FONT_UI, fontSize: 11, fill: 0x88ccff });
    armorText.anchor.set(0.5);
    const p2Text = new Text('!!', { fontFamily: FONT_DISPLAY, fontSize: 18, fill: 0xff2244 });
    p2Text.anchor.set(0.5);
    p2Text.visible = false;

    container.addChild(rings, bar, body, flashGfx, icon, armorText, p2Text);
    this.glowLayer.addChild(glow);
    this.entityLayer.addChild(container);

    return {
      uid, id, isPlayer, container, glow, rings, body, flashGfx, icon, bar, armorText, p2Text,
      pos: { q: 0, r: 0 }, x: 0, y: 0, tx: 0, ty: 0, lungeX: 0, lungeY: 0,
      hp: 0, maxHp: 1, hpShown: -1, flash: 0, bobPhase: Math.random() * Math.PI * 2, scale: 1,
      staticKey: '', layoutVersion: -1, color: isPlayer ? PLAYER_COLOR : ENEMY_COLOR,
    };
  }

  /** Redraws the parts of an entity that only change with status, phase, armor or layout. */
  private refreshEntityStatic(view: EntityView, f: FighterSnapshot): void {
    const color = view.isPlayer ? PLAYER_COLOR : f.phaseTwo ? ENEMY_P2_COLOR : ENEMY_COLOR;
    const statusKey = f.statuses.filter((s) => s.value > 0).map((s) => s.kind).sort().join(',');
    const key = `${color}|${f.phaseTwo ? 1 : 0}|${statusKey}|${f.armor}|${this.layoutVersion}`;
    if (key === view.staticKey) return;
    view.staticKey = key;
    view.layoutVersion = this.layoutVersion;
    view.color = color;
    const r = this.layout.radius;

    view.glow.clear().beginFill(color, f.phaseTwo ? 0.5 : 0.3).drawCircle(0, 0, r * 0.58).endFill();
    view.body.clear().beginFill(color, 0.9).drawCircle(0, 0, r * 0.32).endFill();
    view.flashGfx.clear().beginFill(0xffffff, 1).drawCircle(0, 0, r * 0.34).endFill();
    view.flashGfx.alpha = 0;

    view.icon.style.fontSize = Math.max(14, Math.min(30, r * 0.4));

    const has = (kind: string) => f.statuses.some((s) => s.kind === kind && s.value > 0);
    view.rings.clear();
    if (has('burn')) view.rings.lineStyle(2.5, 0xff4422, 0.88).drawCircle(0, 0, r * 0.44);
    if (has('vulnerable')) view.rings.lineStyle(2.5, 0xffdd00, 0.8).drawCircle(0, 0, r * 0.47);
    if (has('root')) view.rings.lineStyle(2, 0x9999bb, 0.75).drawCircle(0, 0, r * 0.5);
    if (has('regen')) view.rings.lineStyle(2, 0x00ff88, 0.55).drawCircle(0, 0, r * 0.53);
    if (has('shieldBreak')) view.rings.lineStyle(2, 0xff8800, 0.7).drawCircle(0, 0, r * 0.42);

    view.armorText.visible = f.armor > 0;
    view.armorText.text = `[${f.armor}]`;
    view.armorText.style.fontSize = Math.max(10, Math.min(15, r * 0.2)) * this.textScale;
    view.armorText.position.set(r * 0.5, -r * 0.45);

    view.p2Text.visible = Boolean(f.phaseTwo);
    view.p2Text.position.set(-r * 0.5, -r * 0.45);
  }

  private drawBar(view: EntityView): void {
    const r = this.layout.radius;
    const width = r * 1.1;
    const height = Math.max(5, r * 0.085);
    const y = r * 0.52;
    const shown = Math.max(0, view.hpShown < 0 ? view.hp : view.hpShown);
    const fraction = Math.max(0, Math.min(1, shown / Math.max(1, view.maxHp)));
    const real = Math.max(0, Math.min(1, view.hp / Math.max(1, view.maxHp)));
    const color = real > 0.5 ? 0x00ff88 : real > 0.25 ? 0xffaa00 : 0xff3344;
    view.bar.clear()
      .beginFill(0x0a1a10, 0.85).drawRect(-width / 2, y, width, height).endFill()
      // The pale "trail" shows recently lost HP draining away.
      .beginFill(0xffffff, 0.35).drawRect(-width / 2, y, width * fraction, height).endFill()
      .beginFill(color, 0.95).drawRect(-width / 2, y, width * Math.min(fraction, real), height).endFill();
  }

  private placeEntity(view: EntityView): void {
    view.container.position.set(view.x + view.lungeX, view.y + view.lungeY);
    view.glow.position.set(view.x + view.lungeX, view.y + view.lungeY);
    view.container.scale.set(view.scale);
    view.glow.scale.set(view.scale);
  }

  private spawnIn(view: EntityView): void {
    if (this.fx === 'off') return;
    view.scale = 0.2;
    view.container.alpha = 0;
    this.tweens.add(260, (t) => {
      view.scale = 0.2 + 0.8 * t;
      view.container.alpha = t;
      view.glow.alpha = t;
    }, undefined, easeOutCubic);
  }

  private dissolve(view: EntityView): void {
    const finish = () => {
      view.container.destroy({ children: true });
      view.glow.destroy();
    };
    if (this.fx === 'off') { finish(); return; }
    this.tweens.add(260, (t) => {
      view.scale = 1 - 0.6 * t;
      view.container.alpha = 1 - t;
      view.glow.alpha = 1 - t;
      this.placeEntity(view);
    }, finish);
  }

  private viewAt(pos: HexPos): EntityView | undefined {
    for (const v of this.entities.values()) if (sameHex(v.pos, pos)) return v;
    return undefined;
  }

  private syncThreats(snapshot: CombatSnapshot): void {
    this.threats = [];
    for (const { uid, kind, aim, lands } of snapshot.intents) {
      const enemy = snapshot.enemies.find((e) => e.uid === uid);
      // Fixed attacks are drawn on their hexes; only a chasing enemy points at the player.
      if (enemy && aim?.mode === 'chase') this.threats.push({ fromId: entityKey(enemy), kind, lands });
    }
  }

  // ── Effects ────────────────────────────────────────────────────────────────

  /** Beam and lunge from the fighter `actor` to a hex. */
  private attackFx(actor: string, targetPos: HexPos): void {
    if (this.fx === 'off') return;
    const attacker = [...this.entities.values()].find((v) => v.uid === actor);
    const target = axialToPixel(targetPos, this.layout);
    if (!attacker) return;
    const from = { x: attacker.x, y: attacker.y };
    const color = attacker.isPlayer ? 0x1affd5 : 0xff3355;

    const beam = new Graphics();
    this.fxLayer.addChild(beam);
    this.tweens.add(200, (t) => {
      beam.clear()
        .lineStyle(Math.max(1, 5 * (1 - t)), color, 0.9 * (1 - t))
        .moveTo(from.x, from.y)
        .lineTo(target.x, target.y);
    }, () => beam.destroy());

    // Lunge toward the target and back.
    const dx = target.x - from.x;
    const dy = target.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const reach = Math.min(14, this.layout.radius * 0.28);
    this.tweens.add(170, (t) => {
      attacker.lungeX = (dx / len) * reach * pulse(t);
      attacker.lungeY = (dy / len) * reach * pulse(t);
    }, () => { attacker.lungeX = 0; attacker.lungeY = 0; });
  }

  private shockwave(p: Point, color: number, maxScale: number): void {
    if (this.fx === 'off') return;
    const ring = new Graphics().lineStyle(3, color, 1).drawCircle(0, 0, this.layout.radius * 0.5);
    ring.position.set(p.x, p.y);
    this.fxLayer.addChild(ring);
    this.tweens.add(380, (t) => {
      ring.scale.set(1 + (maxScale - 1) * t * 1.6);
      ring.alpha = 1 - t;
    }, () => ring.destroy(), easeOutCubic);
  }

  private burst(p: Point, color: number, count: number, speed: number, gravity = 90): void {
    if (this.fx === 'off') return;
    const max = this.fx === 'full' ? 150 : 60;
    const n = this.fx === 'full' ? count : Math.ceil(count / 2);
    for (let i = 0; i < n && this.particles.length < max; i += 1) {
      const glyph = PARTICLE_GLYPHS[Math.floor(Math.random() * PARTICLE_GLYPHS.length)];
      const text = new Text(glyph, { fontFamily: FONT_UI, fontSize: 12 + Math.random() * 6, fontWeight: '700', fill: color });
      text.anchor.set(0.5);
      text.position.set(p.x, p.y);
      this.fxLayer.addChild(text);
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      const life = 0.4 + Math.random() * 0.35;
      this.particles.push({ text, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life, maxLife: life, gravity });
    }
  }

  private shake(intensity: number): void {
    if (this.fx === 'off') return;
    this.shakeMagnitude = Math.max(this.shakeMagnitude, Math.min(10, intensity));
    this.shakeTime = 0;
  }

  private clearTransientFx(): void {
    this.tweens.finishAll();
    for (const p of this.particles) p.text.destroy();
    this.particles = [];
    for (const f of this.floatingTexts) f.text.destroy();
    this.floatingTexts = [];
    this.fxLayer.removeChildren().forEach((c) => c.destroy());
    this.shakeMagnitude = 0;
    this.world.position.set(0, 0);
    for (const t of this.tiles.values()) t.gfx.alpha = 1;
  }

  private snapEntities(): void {
    for (const v of this.entities.values()) {
      v.x = v.tx; v.y = v.ty; v.lungeX = 0; v.lungeY = 0; v.scale = 1; v.hpShown = v.hp;
      v.container.alpha = 1; v.glow.alpha = 1;
      this.drawBar(v);
      this.placeEntity(v);
    }
  }

  private rebuildAmbient(): void {
    for (const col of this.ambient) col.text.destroy();
    this.ambient = [];
    this.ambientLayer.removeChildren();
    const spacing = 34;
    const count = Math.max(4, Math.floor(this.width / spacing));
    const rows = Math.ceil(this.height / 16) + 6;
    for (let i = 0; i < count; i += 1) {
      let s = '';
      for (let r = 0; r < rows; r += 1) s += `${Math.random() < 0.5 ? '0' : '1'}\n`;
      const text = new Text(s.trimEnd(), { fontFamily: FONT_UI, fontSize: 13, fill: 0x1affd5, lineHeight: 16 });
      text.alpha = 0.04 + Math.random() * 0.07;
      text.position.set(i * spacing + 6, -Math.random() * this.height);
      this.ambientLayer.addChild(text);
      this.ambient.push({ text, speed: 14 + Math.random() * 30, span: rows * 16 });
    }
  }

  // ── Frame update ───────────────────────────────────────────────────────────

  private readonly update = (): void => {
    const dtMs = Math.min(100, this.app.ticker.deltaMS);
    const dt = dtMs / 1000;
    this.time += dt;
    this.tweens.tick(dtMs);

    const animated = this.fx !== 'off';

    for (const v of this.entities.values()) {
      if (animated) {
        v.x = damp(v.x, v.tx, 14, dt);
        v.y = damp(v.y, v.ty, 14, dt);
        const prevShown = v.hpShown;
        v.hpShown = damp(v.hpShown < 0 ? v.hp : v.hpShown, v.hp, 5, dt);
        if (v.hpShown !== prevShown) this.drawBar(v);
      }
      const bob = this.fx === 'full' ? Math.sin(this.time * 2 + v.bobPhase) * 1.5 : 0;
      v.container.position.set(v.x + v.lungeX, v.y + v.lungeY + bob);
      v.glow.position.set(v.x + v.lungeX, v.y + v.lungeY + bob);
      v.container.scale.set(v.scale);
      v.glow.scale.set(v.scale);
      v.glow.alpha = 0.75 + (this.fx === 'full' ? Math.sin(this.time * 3 + v.bobPhase) * 0.25 : 0);
      if (v.flash > 0) {
        v.flash = Math.max(0, v.flash - dt * 4.5);
        v.flashGfx.alpha = v.flash * 0.9;
      }
    }

    if (animated) {
      for (const t of this.tiles.values()) {
        t.gfx.alpha = t.pulsing ? 0.82 + Math.sin(this.time * 6) * 0.18 : 1;
      }
    }

    this.updateParticles(dt);
    this.updateFloating(dt);
    this.updateTelegraphs();
    this.updateAmbient(dt);
    this.updateShake(dt);
    if (this.crt) this.crt.uniforms.uTime = this.time;
  };

  private updateParticles(dt: number): void {
    if (this.particles.length === 0) return;
    this.particles = this.particles.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) { p.text.destroy(); return false; }
      p.vy += p.gravity * dt;
      p.text.x += p.vx * dt;
      p.text.y += p.vy * dt;
      p.text.alpha = Math.min(1, (p.life / p.maxLife) * 1.6);
      return true;
    });
  }

  private updateFloating(dt: number): void {
    if (this.floatingTexts.length === 0) return;
    const DURATION = 1.1;
    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.age += dt;
      const t = ft.age / DURATION;
      if (t >= 1) { ft.text.destroy(); return false; }
      ft.text.alpha = Math.max(0, 1 - t * t);
      ft.text.y = ft.baseY - t * 38;
      ft.text.scale.set(1 + t * 0.25);
      return true;
    });
  }

  private updateTelegraphs(): void {
    const g = this.telegraphGfx;
    g.clear();
    if (this.threats.length === 0 || !this.snapshot) return;
    const player = [...this.entities.values()].find((v) => v.isPlayer);
    if (!player) return;
    const animated = this.fx !== 'off';
    const r = this.layout.radius;

    for (const threat of this.threats) {
      const from = this.entities.get(threat.fromId);
      if (!from) continue;
      const color = threat.lands ? THREAT_COLOR[threat.kind] ?? 0xff3355 : 0x6f8a94;
      const dx = player.x - from.x;
      const dy = player.y - from.y;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      // Dashed line between the edges of the two entities; dashes crawl toward the target.
      const start = r * 0.42;
      const end = len - r * 0.5;
      const dash = 9;
      const gap = 7;
      const offset = animated ? (this.time * 34) % (dash + gap) : 0;
      g.lineStyle(threat.lands ? 3 : 1.5, color, threat.lands ? 0.75 : 0.4);
      for (let d = start - offset; d < end; d += dash + gap) {
        const a = Math.max(start, d);
        const b = Math.min(end, d + dash);
        if (b <= a) continue;
        g.moveTo(from.x + ux * a, from.y + uy * a).lineTo(from.x + ux * b, from.y + uy * b);
      }
      if (!threat.lands) continue;
      // Pulsing marker on the threatened hex.
      const wobble = animated ? Math.sin(this.time * 5) * 0.06 : 0;
      g.lineStyle(2.5, color, 0.7).drawCircle(player.x, player.y, r * (0.62 + wobble));
    }
  }

  private updateAmbient(dt: number): void {
    if (this.fx !== 'full') return;
    for (const col of this.ambient) {
      col.text.y += col.speed * dt;
      if (col.text.y > this.height) col.text.y = -col.span;
    }
  }

  private updateShake(dt: number): void {
    if (this.shakeMagnitude <= 0.05) {
      if (this.shakeMagnitude !== 0) { this.shakeMagnitude = 0; this.world.position.set(0, 0); }
      return;
    }
    this.shakeTime += dt;
    this.shakeMagnitude *= Math.exp(-dt * 9);
    this.world.position.set((Math.random() - 0.5) * this.shakeMagnitude * 2, (Math.random() - 0.5) * this.shakeMagnitude * 2);
  }
}

/** Waits for the bundled fonts so the first frame never renders in a fallback face. */
async function loadFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(`16px '${FONT_DISPLAY}'`),
      document.fonts.load(`400 14px '${FONT_UI}'`),
      document.fonts.load(`700 14px '${FONT_UI}'`),
    ]);
  } catch {
    // Fall back to the system monospace font.
  }
}

export function positionsOverlap(left: HexPos, right: HexPos): boolean {
  return sameHex(left, right);
}
