import { describe, expect, test } from 'vitest';
import { nextFxLevel, isFxLevel } from '../src/core/fx';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { MINIONS, PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { classifyIntent } from '../src/game/combat/intents';
import { HexGrid } from '../src/game/grid/HexGrid';
import { crtUnwarp } from '../src/renderer/crtMath';
import { enemyGlyph, fieldAccentColor } from '../src/renderer/glyphs';
import { axialToPixel, computeLayout, formatCell, hexPoints, pixelToHex } from '../src/renderer/hexGeometry';
import { TweenPool, damp, easeInOutQuad, easeOutCubic, pulse } from '../src/renderer/tween';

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

  test('cell labels are hex coordinates', () => {
    expect(formatCell({ q: 0, r: 0 })).toBe('2,2');
    expect(formatCell({ q: 2, r: -2 })).toBe('4,0');
  });
});

describe('crt unwarp', () => {
  test('is the identity at the centre and pushes edges outward', () => {
    const c = crtUnwarp(450, 280, 900, 560);
    expect(c.x).toBeCloseTo(450, 5);
    expect(c.y).toBeCloseTo(280, 5);
    const e = crtUnwarp(10, 10, 900, 560);
    expect(e.x).toBeLessThan(10);
    expect(e.y).toBeLessThan(10);
  });

  test('with zero curvature nothing moves', () => {
    const p = crtUnwarp(123, 45, 900, 560, 0);
    expect(p.x).toBeCloseTo(123, 8);
    expect(p.y).toBeCloseTo(45, 8);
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

  test('zero-length tweens complete immediately', () => {
    const pool = new TweenPool();
    let value = 0;
    pool.add(0, (t) => { value = t; });
    expect(value).toBe(1);
    expect(pool.size).toBe(0);
  });
});

describe('glyphs and effects level', () => {
  test('every enemy has a distinct ASCII glyph', () => {
    const ids = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...MINIONS.map((m) => m.id), ...PATTERN_ENEMIES.map((e) => e.id)];
    const glyphs = ids.map(enemyGlyph);
    expect(new Set(glyphs).size).toBe(ids.length);
    for (const g of glyphs) {
      expect(g).not.toBe('??');
      expect(/^[\x20-\x7e]+$/.test(g)).toBe(true);
    }
  });

  test('field accent colours are defined for every field address', () => {
    for (const a of ['0x0D', '0x0A', '0x80', '0x00', '0xFF', '0x7F']) expect(fieldAccentColor(a)).not.toBe(fieldAccentColor('none'));
  });

  test('fx levels cycle full -> low -> off -> full', () => {
    expect(nextFxLevel('full')).toBe('low');
    expect(nextFxLevel('low')).toBe('off');
    expect(nextFxLevel('off')).toBe('full');
    expect(isFxLevel('low')).toBe(true);
    expect(isFxLevel('max')).toBe(false);
  });
});

describe('intent classification', () => {
  test.each([
    ['SCHEDULED_TASK :: 9 damage', 'attack'],
    ['QUARANTINE :: 4 dmg + root', 'attack'],
    ['GC_SWEEP :: 7 dmg + clear stack', 'attack'],
    ['IRQ_STORM :: 4x3 damage', 'attack'],
    ['BUFFER :: gain 2 armor', 'defend'],
    ['GRACE_PERIOD :: restore 8 HP', 'defend'],
    ['SCAN :: apply vulnerable', 'debuff'],
    ['CORRUPT :: burn 2', 'debuff'],
    ['MASK_UNIT :: vulnerable 1', 'debuff'],
    ['ADVANCE :: close distance', 'move'],
    ['REPOSITION :: move closer', 'move'],
    ['SPREAD :: closing distance', 'move'],
    ['ROOTED :: advance denied', 'move'],
    ['INTERRUPTED :: skip next turn', 'idle'],
    ['HALTED :: skip cycle', 'idle'],
    ['STALL :: insufficient CPU', 'idle'],
  ])('%s -> %s', (text, kind) => {
    expect(classifyIntent(text)).toBe(kind);
  });

  test('every intent the engine produces gets a meaningful, non-idle category while enemies can act', () => {
    const ids = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...PATTERN_ENEMIES.map((e) => e.id)];
    for (const id of ids) {
      const c = new CombatSystem({ seed: `intent-${id}`, encounterId: id, playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
      const kinds = new Set<string>();
      for (let i = 0; i < 8 && c.snapshot().combatOutcome === 'ongoing'; i += 1) {
        const snap = c.snapshot();
        snap.enemyIntentKinds.forEach((k, idx) => {
          kinds.add(k);
          expect(k, snap.enemyIntents[idx]).toBe(classifyIntent(snap.enemyIntents[idx]));
        });
        expect(snap.enemyIntentKinds).toHaveLength(snap.enemyIntents.length);
        c.endTurn();
      }
      expect(kinds.has('attack') || kinds.has('debuff'), id).toBe(true);
    }
  });
});
