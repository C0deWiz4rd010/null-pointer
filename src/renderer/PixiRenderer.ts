import { Application, BLEND_MODES, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { FxLevel } from '../core/fx';
import type { CombatSnapshot } from '../game/combat/CombatSystem';
import type { GameEvent } from '../game/combat/events';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import type { BoardAim } from './boardAim';
import { Effects } from './Effects';
import { EventEffects } from './EventEffects';
import { Figures } from './Figures';
import { TILT, axialToPixel, computeLayout, pixelToHex, NO_INSETS, type HexLayout, type Insets, type Point } from './hexGeometry';
import { onLongPress } from './longPress';
import { FRAME, dropBoard, loadBoard, loadTextures } from './textures';
import { COLOR, FONT } from './theme';
import { Tiles } from './Tiles';
import { TweenPool } from './tween';

/** Draws the fight: the circuit board, its plates, the figures and what happens to them. */
export class PixiRenderer {
  private readonly app = new Application({
    antialias: true,
    backgroundAlpha: 0,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
  });

  private readonly world = new Container();
  private readonly board = new Sprite();
  private attached = false;
  /** The act whose board is wanted, the one that is loading or there, and the one that is shown. */
  private wantedAct = 0;
  private act: number | null = null;
  private shownAct: number | null = null;
  private readonly vignette = new Sprite();
  /** Red light on the board while a boss is in its second phase. */
  private readonly alarm = new Sprite();
  private rage = 0;
  private readonly tiles = new Tiles();
  private readonly tracks = new Graphics();
  private readonly aimGfx = new Graphics();
  private readonly tweens = new TweenPool();
  private readonly effects = new Effects(this.tweens, this.world);
  private readonly figures = new Figures(this.tweens, this.effects);
  private readonly events = new EventEffects(this.tweens, this.figures, this.effects);
  /** The figures on the board, by uid and kind. */
  readonly entities = this.figures.views;

  private layout: HexLayout = { centerX: 0, centerY: 0, radius: 0, top: 0 };
  private width = 0;
  private height = 0;
  private insets: Insets = NO_INSETS;
  private fx: FxLevel = 'full';
  private time = 0;
  private textScale = 1;
  private active = true;

  private snapshot: CombatSnapshot | null = null;
  private validTargets: readonly HexPos[] = [];
  private hover: HexPos | null = null;
  private aim: BoardAim | null = null;
  private hexClickCallback: ((pos: HexPos) => void) | null = null;
  private hexHoldCallback: ((pos: HexPos, clientX: number, clientY: number) => void) | null = null;
  private hexHoverCallback: ((pos: HexPos | null, clientX: number, clientY: number) => void) | null = null;

  // ── Setup ──────────────────────────────────────────────────────────────────

  async attach(host: HTMLElement): Promise<void> {
    await loadFonts();
    const canvas = this.app.view as HTMLCanvasElement;
    if (canvas.parentElement !== host) host.prepend(canvas);
    canvas.style.display = 'block';

    this.vignette.anchor.set(0.5);
    this.vignette.texture = vignetteTexture();
    this.alarm.anchor.set(0.5);
    this.alarm.texture = glowTexture();
    this.alarm.blendMode = BLEND_MODES.ADD;
    this.alarm.alpha = 0;
    this.app.stage.addChild(this.world);
    this.world.addChild(
      this.board, this.vignette, this.alarm, this.tiles.floor, this.tracks, this.figures.shadows, this.figures.layer,
      this.effects.dust, this.tiles.fronts, this.aimGfx, this.figures.plates, this.tiles.badges, this.figures.bubbles,
      this.effects.layer, this.effects.labels,
    );

    this.resizeTo(host.clientWidth || 900, host.clientHeight || 560);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        if (box && box.width > 0 && box.height > 0) this.resizeTo(box.width, box.height);
      }).observe(host);
    }
    this.app.ticker.add(this.update);
    this.listen(canvas);
    // The menu is usable at once; the pictures appear when they are there.
    void loadTextures().then(() => {
      this.relayout();
    });
    this.board.anchor.set(0.5, FRAME.board.anchorY);
    this.attached = true;
    void this.showBoard(this.wantedAct);
  }

  /** Loads the board of an act (from 0) before its first fight opens. */
  prepareBoard(act: number): void {
    this.wantedAct = act;
    if (this.attached) void this.showBoard(act);
  }

  /** Every act is played on a board of its own. The old one stays until the new one is there. */
  private async showBoard(act: number): Promise<void> {
    if (act === this.act) return;
    this.act = act;
    const picture = await loadBoard(act);
    if (this.act !== act) {
      if (this.shownAct !== act) dropBoard(act);
      return;
    }
    if (!picture) {
      // Asked for again later, but not with every step.
      setTimeout(() => { if (this.act === act) this.act = null; }, 3000);
      return;
    }
    const old = this.shownAct;
    this.shownAct = act;
    this.board.texture = picture;
    this.relayout();
    if (!this.active) this.drawStill();
    if (old !== null && old !== act) dropBoard(old);
  }

  private listen(canvas: HTMLCanvasElement): void {
    // First, so that it can swallow the click after a long press.
    onLongPress(canvas, (x, y, sliding) => {
      const hex = this.hexAt(x, y, canvas);
      if (!hex || !this.hexHoldCallback) return false;
      if (sliding && this.hover && sameHex(hex, this.hover)) return true;
      this.setHover(hex);
      this.hexHoldCallback(hex, x, y);
      return true;
    });
    canvas.addEventListener('click', (e) => {
      const hex = this.hexAt(e.clientX, e.clientY, canvas);
      if (hex) this.hexClickCallback?.(hex);
    });
    // A finger cannot hover: it taps or rests.
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const hex = this.hexAt(e.clientX, e.clientY, canvas);
      const same = hex === null ? this.hover === null : this.hover !== null && sameHex(hex, this.hover);
      if (same) return;
      this.hover = hex;
      this.hexHoverCallback?.(hex, e.clientX, e.clientY);
      canvas.style.cursor = hex && this.usable(hex) ? 'pointer' : 'default';
      this.syncTiles();
    });
    canvas.addEventListener('pointerleave', (e) => {
      if (this.hover === null || e.pointerType === 'touch') return;
      this.hover = null;
      this.hexHoverCallback?.(null, e.clientX, e.clientY);
      this.syncTiles();
    });
  }

  onHexClick(callback: ((pos: HexPos) => void) | null): void {
    this.hexClickCallback = callback;
  }

  /** Called when the hovered hex changes (null when the pointer leaves the board). */
  onHexHover(callback: ((pos: HexPos | null, clientX: number, clientY: number) => void) | null): void {
    this.hexHoverCallback = callback;
  }

  /** Called when a finger rests on a hex, and for every hex it then slides to. The click on release is swallowed. */
  onHexHold(callback: ((pos: HexPos, clientX: number, clientY: number) => void) | null): void {
    this.hexHoldCallback = callback;
  }

  /** Centre of a hex in client coordinates (for tooltips). */
  hexToClient(hex: HexPos): Point {
    const box = (this.app.view as HTMLCanvasElement).getBoundingClientRect();
    const p = axialToPixel(hex, this.layout);
    return { x: box.left + p.x, y: box.top + p.y };
  }

  /** The hex under a point of the window. */
  hexAtClient(clientX: number, clientY: number): HexPos | null {
    return this.hexAt(clientX, clientY, this.app.view as HTMLCanvasElement);
  }

  /** Moves the highlight without a pointer (keyboard cursor). */
  setHover(hex: HexPos | null): void {
    this.hover = hex;
    this.syncTiles();
  }

  /** Shows what the hovered hex would do; null removes it. */
  showAim(aim: BoardAim | null): void {
    this.aim = aim;
    this.drawAim();
    this.syncTiles();
  }

  /** Space at the edges of the canvas that the page covers. Panels that breathe by a few pixels do not move the board. */
  setInsets(next: Insets): void {
    const same = (Object.keys(next) as Array<keyof Insets>).every((side) => Math.abs(next[side] - this.insets[side]) < 4);
    if (same) return;
    this.insets = next;
    this.relayout();
  }

  /** Scales the text drawn on the board. */
  setTextScale(scale: number): void {
    const next = Math.min(1.5, Math.max(0.85, scale));
    if (next === this.textScale) return;
    this.textScale = next;
    this.events.textScale = next;
    this.figures.setTextScale(next);
    this.redraw();
  }

  setFxLevel(level: FxLevel): void {
    this.fx = level;
    this.effects.setLevel(level);
    this.figures.setLevel(level);
    this.events.level = level;
    if (level === 'off') this.settle();
  }

  /** Ends everything that moves at its final place. */
  private settle(): void {
    this.tweens.finishAll();
    this.effects.clear();
    this.figures.snap();
    this.tiles.settle();
    this.light(this.raging() ? 1 : 0);
  }

  /** Takes the figures of the last fight off the board; the next ones arrive as new. */
  resetFight(): void {
    this.tweens.finishAll();
    this.effects.clear();
    this.figures.reset();
    this.snapshot = null;
    this.aim = null;
    this.hover = null;
    this.light(0);
    this.drawAim();
  }

  /** Stops drawing while another screen covers the board; the last picture is a finished one. */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    if (active) this.app.ticker.start();
    else {
      this.app.ticker.stop();
      this.drawStill();
    }
  }

  private drawStill(): void {
    this.settle();
    this.app.render();
  }

  getFxLevel(): FxLevel {
    return this.fx;
  }

  private resizeTo(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.app.renderer.resize(this.width, this.height);
    this.effects.scatterDust(this.width, this.height);
    this.relayout();
    // Resizing clears the canvas, and the next frame comes too late to hide that.
    this.app.render();
  }

  private relayout(): void {
    if (this.width === 0) return;
    this.layout = computeLayout(this.width, this.height, this.insets);
    const { centerX, centerY, radius } = this.layout;
    this.board.position.set(centerX, centerY);
    if (this.board.texture.width > 1) this.board.scale.set((FRAME.board.width * radius) / this.board.texture.width);
    this.vignette.position.set(centerX, centerY);
    // Fully dark at the edge of the window, or before the picture ends on very wide and very tall ones.
    this.vignette.width = Math.min(Math.max(this.width * 2, radius * 30), (radius * FRAME.board.width * 0.5) / VIGNETTE_REACH);
    this.vignette.height = Math.min(Math.max(this.height * 2, radius * 24), (radius * FRAME.board.height * (1 - FRAME.board.anchorY)) / VIGNETTE_REACH);
    this.alarm.position.set(centerX, centerY);
    this.alarm.width = radius * 17;
    this.alarm.height = radius * 14;
    this.drawAim();
    this.redraw();
  }

  private redraw(): void {
    if (this.snapshot) this.render(this.snapshot, this.validTargets);
  }

  private usable(hex: HexPos): boolean {
    return [...this.validTargets, ...(this.snapshot?.selectedUid ? [] : this.snapshot?.stepTargets ?? [])].some((h) => sameHex(h, hex));
  }

  /** Figures are taller than their hex: a point on a body means that figure, unless only the hex behind it can be used. */
  private hexAt(clientX: number, clientY: number, canvas: HTMLCanvasElement): HexPos | null {
    const rect = canvas.getBoundingClientRect();
    const [x, y] = [clientX - rect.left, clientY - rect.top];
    const grid = this.snapshot?.grid;
    const ground = pixelToHex(x, y, this.layout, grid ? (pos) => grid.isInside(pos) || grid.isWall(pos) : undefined);
    const body = this.figures.hit(x, y);
    return [body, ground].find((hex) => hex && this.usable(hex)) ?? body ?? ground;
  }

  // ── Effects ────────────────────────────────────────────────────────────────

  /** Shows one event of the fight. Call it before `render` draws the state after it. `landed` runs when the blow arrives. */
  showEvent(event: GameEvent, playerUid: string, landed: () => void = () => undefined): void {
    if (this.active) this.events.show(event, playerUid, landed);
    else landed();
  }

  /** Where the card that is played next lands. */
  aimCard(target: HexPos | null): void {
    this.events.focus = target;
  }

  /** Call it before the events of a command are shown. `pace`: how fast they follow each other (0: all at once). */
  beginEvents(events: readonly GameEvent[], pace: number): void {
    this.effects.pace = pace;
    this.events.fizzles = events.some((e) => e.type === 'fizzle');
    const won = events.some((e) => e.type === 'end' && e.outcome === 'victory');
    this.events.finale = won ? finalBlow(events) : null;
  }

  // ── Scene ──────────────────────────────────────────────────────────────────

  render(snapshot: CombatSnapshot, validTargetHexes: readonly HexPos[] = []): void {
    this.snapshot = snapshot;
    this.validTargets = validTargetHexes;
    if (this.width === 0) return;
    // While another screen covers the board, the next one may already be on its way.
    if (this.active) this.prepareBoard(snapshot.act);
    this.syncTiles();
    this.figures.sync(snapshot, this.layout, validTargetHexes);
    this.events.sync(snapshot, this.layout);
    if (!this.active) this.drawStill();
  }

  private syncTiles(): void {
    if (this.snapshot && this.width > 0) this.tiles.sync(this.snapshot, this.layout, { hover: this.hover, aim: this.aim, validTargets: this.validTargets, textScale: this.textScale });
  }

  /** Way of a shoved enemy, with a cross where it is stopped. */
  private drawAim(): void {
    const g = this.aimGfx.clear();
    const path = this.aim?.push?.path;
    if (!path) return;
    const points = path.map((pos) => axialToPixel(pos, this.layout));
    const { radius } = this.layout;
    const [start, end] = [points[0], points[points.length - 1]];
    if (points.length > 1) {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const wing = (turn: number) => [end.x - Math.cos(angle + turn) * radius * 0.4, end.y - Math.sin(angle + turn) * radius * 0.4] as const;
      for (const [width, colour] of [[radius * 0.2, COLOR.ground], [radius * 0.11, COLOR.goldLight]]) {
        g.lineStyle({ width, color: colour, cap: 'round' as never, join: 'round' as never }).moveTo(start.x, start.y).lineTo(end.x, end.y);
        g.moveTo(...wing(0.6)).lineTo(end.x, end.y).lineTo(...wing(-0.6));
      }
    }
    if (this.aim?.push?.blocked) {
      const s = radius * 0.24;
      for (const [width, colour] of [[radius * 0.2, COLOR.ground], [radius * 0.11, COLOR.danger]]) {
        g.lineStyle(width, colour).moveTo(end.x - s, end.y - s).lineTo(end.x + s, end.y + s).moveTo(end.x + s, end.y - s).lineTo(end.x - s, end.y + s);
      }
    }
  }

  private readonly update = (): void => {
    const frameMs = Math.min(100, this.app.ticker.deltaMS);
    this.effects.updateCamera(frameMs / 1000);
    const dtMs = this.effects.sceneTime(frameMs);
    const dt = dtMs / 1000;
    this.time += dt;
    this.events.update(this.time);
    this.lightUp(dt);
    this.tweens.tick(dtMs);
    this.figures.update(dt, this.time);
    this.tiles.animate(this.time, this.fx === 'full');
    this.drawTracks();
    this.effects.update(dt, this.time, this.height);
    // With fewer effects hardly anything moves between two blows: no need for every frame.
    this.app.ticker.maxFPS = this.fx === 'full' || this.tweens.size > 0 || this.effects.busy ? 0 : 20;
  };

  /** The second phase of a boss changes the whole arena, not only its plate. */
  private lightUp(dt: number): void {
    const goal = this.raging() ? 1 : 0;
    if (goal === 0 && this.rage === 0) return;
    const next = this.fx === 'off' ? goal : goal > this.rage ? Math.min(goal, this.rage + dt / RAGE_S) : Math.max(goal, this.rage - dt / RAGE_S);
    this.light(next);
  }

  private raging(): boolean {
    const { snapshot } = this;
    return snapshot !== null && snapshot.enemyTier === 'boss' && snapshot.enemies[0].hp > 0 && snapshot.enemies[0].phaseTwo === true;
  }

  private light(rage: number): void {
    this.rage = rage;
    this.board.tint = mix(0xffffff, 0xff8a78, rage);
    // Slow enough to breathe instead of flash: one swell takes three seconds.
    const swell = this.fx === 'full' ? Math.sin((this.time * Math.PI * 2) / 3) * 0.12 : 0;
    this.alarm.alpha = rage * (0.42 + swell);
  }

  /** Footsteps from every enemy that will follow the player; they walk towards its target. */
  private drawTracks(): void {
    const g = this.tracks.clear();
    if (!this.snapshot) return;
    const views = [...this.entities.values()];
    const player = views.find((v) => v.isPlayer);
    if (!player) return;
    const r = this.layout.radius;
    for (const { uid, aim, lands } of this.snapshot.intents) {
      const from = views.find((v) => v.uid === uid);
      if (!from || aim?.mode !== 'chase') continue;
      const [dx, dy] = [player.x - from.x, player.y - from.y];
      const length = Math.hypot(dx, dy);
      if (length < r) continue;
      const [ux, uy] = [dx / length, dy / length];
      const gap = r * 0.34;
      const offset = this.fx === 'off' ? 0 : (this.time * r * 0.45) % gap;
      g.beginFill(lands ? COLOR.danger : COLOR.muted, lands ? 0.95 : 0.5);
      for (let d = r * 0.72 + offset; d < length - r * 0.72; d += gap) {
        const [x, y] = [from.x + ux * d, from.y + uy * d];
        const s = r * (lands ? 0.1 : 0.07);
        // Small arrow heads lying on the board.
        g.drawPolygon([x + ux * s * 1.5, y + uy * s * 1.5, x - ux * s - uy * s, y - uy * s + ux * s * TILT, x - ux * s + uy * s, y - uy * s - ux * s * TILT]);
      }
      g.endFill();
    }
  }
}

/** The hit that felled the last enemy. Its figure is gone by the time the death itself is shown. */
export function finalBlow(events: readonly GameEvent[]): number | null {
  const death = events.filter((e) => e.type === 'death').at(-1);
  if (!death) return null;
  const blow = events.filter((e) => e.type === 'hit' && e.seq < death.seq && 'target' in death && e.target === death.target).at(-1);
  return (blow ?? death).seq;
}

/** How long the board takes to turn red, in seconds. */
const RAGE_S = 0.9;

function mix(from: number, to: number, share: number): number {
  const part = (shift: number) => Math.round(((from >> shift) & 255) + (((to >> shift) & 255) - ((from >> shift) & 255)) * share) << shift;
  return part(16) | part(8) | part(0);
}

function glowTexture(): Texture {
  const size = 256;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 70, 40, 0.15)');
  gradient.addColorStop(0.55, 'rgba(255, 60, 30, 0.5)');
  gradient.addColorStop(1, 'rgba(255, 60, 30, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

/** Where the vignette is fully dark, as a part of its width and height. */
const VIGNETTE_REACH = 0.36;

/** Darkness towards the edges of the board picture. */
function vignetteTexture(): Texture {
  const size = 256;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * VIGNETTE_REACH);
  gradient.addColorStop(0, 'rgba(26, 15, 43, 0)');
  gradient.addColorStop(0.55, 'rgba(26, 15, 43, 0.42)');
  gradient.addColorStop(1, 'rgba(26, 15, 43, 1)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

/** Waits for the bundled fonts so the first frame never renders in a fallback face. */
async function loadFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all(['700', '800'].map((weight) => document.fonts.load(`${weight} 16px '${FONT}'`)));
  } catch {
    // Fall back to the system font.
  }
}
