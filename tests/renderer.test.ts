import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { nextFxLevel, isFxLevel } from '../src/core/fx';
import { artUrl } from '../src/core/art';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { ENEMIES, MINIONS } from '../src/game/combat/enemies';
import { RELIC_LIBRARY } from '../src/game/data/relics';
import { HexGrid } from '../src/game/grid/HexGrid';
import { MODULES } from '../src/game/run/modules';
import { axialToPixel, computeLayout, hexPoints, pixelToHex } from '../src/renderer/hexGeometry';
import { TweenPool, damp, easeInOutQuad, easeOutCubic, pulse } from '../src/renderer/tween';
import { CARD_PICTURES } from '../src/ui/art/pictures';
import { punches } from '../src/ui/art/punch';
import { RELIC_PICTURES } from '../src/ui/art/relics';

describe('hex geometry', () => {
  const grid = new HexGrid(2);

  test('every cell round-trips through pixel space at several canvas sizes', () => {
    for (const [w, h] of [[900, 560], [375, 300], [1400, 800], [320, 640]]) {
      const layout = computeLayout(w, h);
      for (const cell of grid.cells) {
        const p = axialToPixel(cell, layout);
        expect(pixelToHex(p.x, p.y, layout, (h) => grid.isInside(h))).toEqual(cell);
      }
    }
  });

  test('the whole board fits inside the canvas', () => {
    for (const [w, h] of [[900, 560], [375, 300], [1400, 800], [320, 640], [240, 200]]) {
      const layout = computeLayout(w, h);
      for (const cell of grid.cells) {
        const p = axialToPixel(cell, layout);
        for (let i = 0; i < 12; i += 2) {
          const corners = hexPoints(p, layout.radius);
          expect(corners[i]).toBeGreaterThanOrEqual(-0.5);
          expect(corners[i]).toBeLessThanOrEqual(w + 0.5);
          expect(corners[i + 1]).toBeGreaterThanOrEqual(-0.5);
          expect(corners[i + 1]).toBeLessThanOrEqual(h + 0.5);
        }
      }
    }
  });

  test('clicks outside the board hit nothing', () => {
    const layout = computeLayout(900, 560);
    const inside = (h: { q: number; r: number }) => grid.isInside(h);
    expect(pixelToHex(2, 2, layout, inside)).toBeNull();
    expect(pixelToHex(898, 558, layout, inside)).toBeNull();
  });

  test('the board stays clear of the panels around it', () => {
    const insets = { top: 120, right: 300, bottom: 260, left: 280 };
    const layout = computeLayout(1440, 900, insets);
    for (const cell of grid.cells) {
      const p = axialToPixel(cell, layout);
      const corners = hexPoints(p, layout.radius);
      for (let i = 0; i < 12; i += 2) {
        expect(corners[i]).toBeGreaterThanOrEqual(insets.left);
        expect(corners[i]).toBeLessThanOrEqual(1440 - insets.right);
        expect(corners[i + 1]).toBeGreaterThanOrEqual(insets.top);
        expect(corners[i + 1]).toBeLessThanOrEqual(900 - insets.bottom);
      }
    }
  });
});

describe('tweening', () => {
  test('easing curves hit their endpoints', () => {
    for (const f of [easeOutCubic, easeInOutQuad]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
    }
    expect(pulse(0)).toBeCloseTo(0, 10);
    expect(pulse(0.5)).toBeCloseTo(1, 10);
    expect(pulse(1)).toBeCloseTo(0, 10);
  });

  test('damp converges monotonically and never overshoots', () => {
    let v = 0;
    let last = 0;
    for (let i = 0; i < 200; i += 1) {
      v = damp(v, 100, 14, 1 / 60);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(100);
      last = v;
    }
    expect(v).toBe(100);
  });

  test('damp is frame-rate independent', () => {
    let fast = 0;
    for (let i = 0; i < 60; i += 1) fast = damp(fast, 100, 8, 1 / 60);
    let slow = 0;
    for (let i = 0; i < 30; i += 1) slow = damp(slow, 100, 8, 1 / 30);
    expect(Math.abs(fast - slow)).toBeLessThan(0.5);
  });

  test('the pool runs tweens to completion exactly once and then forgets them', () => {
    const pool = new TweenPool();
    const seen: number[] = [];
    let done = 0;
    pool.add(100, (t) => seen.push(t), () => { done += 1; });
    pool.tick(40);
    pool.tick(40);
    expect(pool.size).toBe(1);
    pool.tick(40);
    pool.tick(40);
    expect(done).toBe(1);
    expect(seen[seen.length - 1]).toBe(1);
    expect(pool.size).toBe(0);
  });

  test('finishAll ends every tween properly instead of dropping it', () => {
    const pool = new TweenPool();
    let value = 0;
    let done = 0;
    pool.add(100, (t) => { value = t; }, () => { done += 1; });
    pool.tick(30);
    pool.finishAll();
    expect(value).toBe(1);
    expect(done).toBe(1);
    expect(pool.size).toBe(0);
  });

  test('finishAll also ends what the end of a tween starts', () => {
    const pool = new TweenPool();
    let done = 0;
    pool.add(100, () => undefined, () => pool.add(100, () => undefined, () => { done += 1; }));
    pool.finishAll();
    expect(done).toBe(1);
    expect(pool.size).toBe(0);
  });

  test('a broken tween is dropped and the others go on', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = new TweenPool();
    let value = 0;
    pool.add(100, () => { throw new Error('destroyed'); });
    pool.add(100, (t) => { value = t; });
    pool.tick(50);
    pool.tick(50);
    expect(value).toBe(1);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  test('zero-length tweens complete immediately', () => {
    const pool = new TweenPool();
    let value = 0;
    pool.add(0, (t) => { value = t; });
    expect(value).toBe(1);
    expect(pool.size).toBe(0);
  });
});

describe('pictures', () => {
  test('every module, enemy, place and tile has a rendered picture', () => {
    const enemies = [...ENEMIES, ...MINIONS].map((e) => e.id);
    const places = ['prop-shop', 'prop-rest', 'prop-event', 'prop-victory', 'board-userland', 'board-heap', 'board-ring0'];
    const tiles = ['0', '0x0D', '0x0A', '0x80', '0x00', '0xFF', '0x7F'].map((t) => `tile-${t}`);
    expect([...MODULES.map((m) => m.id), ...enemies, ...places, ...tiles].filter((id) => !artUrl(id))).toEqual([]);
  });

  test('the styles only name files that exist', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    const named = [...css.matchAll(/url\(['"]?(\.[^'")]+)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((file) => !existsSync(join('src', file)))).toEqual([]);
  });

  test('every card and relic has its own drawing', () => {
    expect(CARD_LIBRARY.filter((c) => !CARD_PICTURES[c.id]?.length).map((c) => c.id)).toEqual([]);
    expect(RELIC_LIBRARY.filter((r) => !RELIC_PICTURES[r.id]?.length).map((r) => r.id)).toEqual([]);
    expect(new Set(Object.values(CARD_PICTURES).map((p) => p.join())).size).toBe(Object.keys(CARD_PICTURES).length);
  });

  test('card names are punched in the real card code', () => {
    expect(punches('A')).toEqual([12, 1]);
    expect(punches('m')).toEqual([11, 4]);
    expect(punches('Z')).toEqual([0, 9]);
    expect(punches('7')).toEqual([7]);
    expect(punches(' ')).toEqual([]);
  });
});

describe('effects level', () => {
  test('fx levels cycle full -> low -> off -> full', () => {
    expect(nextFxLevel('full')).toBe('low');
    expect(nextFxLevel('low')).toBe('off');
    expect(nextFxLevel('off')).toBe('full');
    expect(isFxLevel('low')).toBe(true);
    expect(isFxLevel('max')).toBe(false);
  });
});
