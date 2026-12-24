// @vitest-environment jsdom
import { Container, Texture, type Graphics, type Sprite, type Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FxLevel } from '../src/core/fx';
import { CombatSystem, type CombatSnapshot } from '../src/game/combat/CombatSystem';
import type { EventBody, GameEvent } from '../src/game/combat/events';
import { Effects } from '../src/renderer/Effects';
import { EventEffects } from '../src/renderer/EventEffects';
import { Figures } from '../src/renderer/Figures';
import { axialToPixel, computeLayout, hexKey } from '../src/renderer/hexGeometry';
import { onLongPress } from '../src/renderer/longPress';
import { COLOR } from '../src/renderer/theme';
import { Tiles } from '../src/renderer/Tiles';
import { TweenPool } from '../src/renderer/tween';

/** Pictures that have arrived. */
const pictures = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../src/renderer/textures', async (load) => ({ ...await load<object>(), artTexture: (name: string) => pictures.get(name) }));

/** jsdom has no canvas: enough of one for Pixi to measure and draw text. */
function fakeCanvas(): void {
  const context = new Proxy({}, {
    get: (_, name) => (name === 'measureText' ? (text: string) => ({ width: text.length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : name === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
}

/** The scene without a screen: figures, effects and a clock. */
function stage(fx: FxLevel = 'full') {
  const tweens = new TweenPool();
  const effects = new Effects(tweens, new Container());
  const figures = new Figures(tweens, effects);
  const events = new EventEffects(tweens, figures, effects);
  effects.setLevel(fx);
  figures.setLevel(fx);
  events.level = fx;
  const layout = computeLayout(1200, 800);
  const snapshot = new CombatSystem().snapshot();
  let time = 0;
  const api = {
    tweens, effects, figures, events, layout, snapshot,
    enemy: snapshot.enemies[0],
    player: () => figures.find(snapshot.player.uid)!,
    draw: (at = layout, targets = [] as { q: number; r: number }[]) => { figures.sync(snapshot, at, targets); events.sync(snapshot, at); },
    wait: (ms: number) => {
      for (let left = ms; left > 0; left -= 10) {
        time += 0.01;
        events.update(time);
        tweens.tick(10);
        figures.update(0.01, time);
        effects.update(0.01, time, 800);
      }
    },
    show: (body: EventBody, actor: string | null = null, cause: GameEvent['cause'] = { kind: actor ? 'enemy' : 'status', id: actor ? 'x' : 'burn' }) => {
      events.show({ ...body, seq: 0, actor, cause } as GameEvent, snapshot.player.uid);
    },
    /** Everything that is written over the figures. */
    texts: () => effects.labels.children.flatMap((pop) => (pop as Container).children.filter((c) => 'text' in c).map((c) => (c as Text).text)),
    hit: (net: number, hpAfter: number, blocked = 0) => {
      const { player } = snapshot;
      player.hp = hpAfter;
      api.show({ type: 'hit', target: player.uid, at: player.position, raw: net + blocked, blocked, net, hitIndex: 0, hpAfter, armorAfter: 0 }, api.enemy.uid);
    },
  };
  return api;
}

const far = (s: CombatSnapshot) => { s.player.position = { q: 0, r: 2 }; s.enemies[0].position = { q: 0, r: -2 }; };

beforeEach(fakeCanvas);
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pictures.clear(); });

describe('figures', () => {
  test('the figure follows the module that is played', () => {
    const s = stage();
    s.snapshot.selectedModuleId = 'netfilter';
    s.draw();
    expect(s.player().art).toBe('netfilter');
    s.snapshot.selectedModuleId = 'ext4';
    s.draw();
    expect(s.player().art).toBe('ext4');
    expect([...s.figures.views.values()].filter((v) => v.isPlayer)).toHaveLength(1);
  });

  test('a new layout during a hop leaves the figure on its hex', () => {
    const s = stage();
    s.snapshot.player.position = { q: 0, r: 0 };
    s.draw();
    s.wait(500);
    s.snapshot.player.position = { q: 1, r: 0 };
    s.draw();
    s.wait(90);
    const small = computeLayout(700, 500);
    s.draw(small);
    s.wait(500);
    const { x, y } = axialToPixel({ q: 1, r: 0 }, small);
    expect(s.player().x).toBeCloseTo(x);
    expect(s.player().y).toBeCloseTo(y);
  });

  test('the status tokens leave the HP number free', () => {
    const s = stage();
    s.snapshot.player.statuses = [{ kind: 'burn', value: 3, duration: 2 }];
    for (const [w, h] of [[1440, 900], [393, 852]]) {
      const layout = computeLayout(w, h);
      s.draw(layout);
      const { statuses } = s.player();
      const barBottom = layout.radius * 0.5 + Math.max(8, layout.radius * 0.17);
      expect(statuses.y + statuses.getLocalBounds().top).toBeGreaterThanOrEqual(barBottom);
    }
  });

  test('the bubble of a boss in the last row stays below the top bar', () => {
    const s = stage();
    s.enemy.id = 'kernel-panic';
    s.enemy.position = { q: 1, r: -2 };
    const layout = computeLayout(1440, 900, { top: 75, right: 300, bottom: 262, left: 280 });
    s.draw(layout);
    s.wait(600);
    const view = s.figures.find(s.enemy.uid)!;
    expect(view.bubble.h).toBeGreaterThan(0);
    expect(view.intent.y - view.bubble.h).toBeGreaterThanOrEqual(75);
  });

  test('a reset leaves nothing of the last fight behind', () => {
    const s = stage();
    s.draw();
    s.figures.reset();
    expect(s.figures.views.size).toBe(0);
    for (const layer of [s.figures.layer, s.figures.plates, s.figures.bubbles, s.figures.shadows]) expect(layer.children).toHaveLength(0);
  });
});

describe('events on the board', () => {
  test('HP fall when the bolt arrives, not when it leaves', () => {
    const s = stage();
    far(s.snapshot);
    s.draw();
    const { hp } = s.snapshot.player;
    s.hit(10, hp - 10);
    s.draw();
    s.wait(80);
    expect(s.player().hp).toBe(hp);
    expect(s.texts()).toEqual([]);
    s.wait(100);
    expect(s.player().hp).toBe(hp - 10);
    expect(s.texts()).toEqual(['-10']);
  });

  test('an enemy that is shot dead stands until the bolt arrives', () => {
    const s = stage();
    far(s.snapshot);
    s.draw();
    const { enemy } = s;
    enemy.hp = 0;
    s.show({ type: 'hit', target: enemy.uid, at: enemy.position, raw: 9, blocked: 0, net: 9, hitIndex: 0, hpAfter: 0, armorAfter: 0 }, s.snapshot.player.uid, { kind: 'card', id: 'x' });
    s.draw();
    s.wait(80);
    expect(s.figures.find(enemy.uid)).toBeDefined();
    s.wait(100);
    expect(s.figures.find(enemy.uid)).toBeUndefined();
  });

  test.each(['full', 'low', 'off'] as const)('hits in a row add up in one number (%s)', (fx) => {
    const s = stage(fx);
    s.draw();
    for (const hp of [96, 92, 88, 84]) { s.hit(4, hp); s.draw(); s.wait(140); }
    s.wait(110);
    expect(s.texts()).toEqual(['-16']);
    s.wait(700);
    s.hit(5, 79);
    s.wait(160);
    expect(s.texts()).toEqual(['-5']);
  });

  test('a blocked hit shows what the armor took, a dodged one still happens', () => {
    const s = stage();
    s.draw();
    s.hit(0, s.snapshot.player.hp, 6);
    s.wait(200);
    expect(s.texts()).toEqual(['-6']);
    expect(s.effects.labels.children).toHaveLength(1);
    s.wait(1200);
    expect(s.effects.labels.children).toHaveLength(0);
    s.snapshot.intents = [{ uid: s.enemy.uid, kind: 'attack', total: 0, lands: false, aim: { mode: 'locked', shape: 'line', cells: [{ q: 0, r: 0 }] } } as never];
    s.draw();
    s.show({ type: 'miss', target: s.enemy.uid }, s.enemy.uid);
    s.wait(200);
    expect(s.effects.labels.children).toHaveLength(1);
  });

  test('damage over time stands apart from blows', () => {
    const s = stage();
    s.draw();
    s.hit(4, 90);
    s.wait(150);
    const { player } = s.snapshot;
    s.show({ type: 'hit', target: player.uid, at: player.position, raw: 3, blocked: 0, net: 3, hitIndex: 0, hpAfter: 87, armorAfter: 0 });
    expect(s.texts().sort()).toEqual(['-3', '-4']);
  });

  test('a figure flashes at most three times in a second', () => {
    const s = stage();
    s.draw();
    let flashes = 0;
    let before = 0;
    for (let i = 0; i < 10; i += 1) {
      s.hit(1, 90 - i);
      for (let k = 0; k < 10; k += 1) {
        s.wait(10);
        if (s.player().flashLeft > before) flashes += 1;
        before = s.player().flashLeft;
      }
    }
    expect(flashes).toBeGreaterThan(0);
    expect(flashes).toBeLessThanOrEqual(3);
  });

  test('ending everything while a bolt is flying leaves no broken tween behind', () => {
    const s = stage();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    far(s.snapshot);
    s.draw();
    s.hit(10, 80);
    s.wait(20);
    s.tweens.finishAll();
    s.effects.clear();
    expect(s.tweens.size).toBe(0);
    s.wait(100);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('long press', () => {
  const touch = (type: string, x = 50, y = 50, pointerType = 'touch') => Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), { pointerType, isPrimary: true });
  const setup = (shows = true) => {
    vi.useFakeTimers();
    const el = document.createElement('canvas');
    const hold = vi.fn(() => shows);
    const click = vi.fn();
    onLongPress(el, hold);
    el.addEventListener('click', click);
    return { el, hold, click };
  };

  test('a resting finger asks once and does not click', () => {
    const { el, hold, click } = setup();
    el.dispatchEvent(touch('pointerdown'));
    el.dispatchEvent(touch('pointermove', 54, 53));
    vi.advanceTimersByTime(420);
    expect(hold.mock.calls).toEqual([[50, 50, false]]);
    el.dispatchEvent(touch('pointerup'));
    el.dispatchEvent(touch('click'));
    expect(click).not.toHaveBeenCalled();
    // The next tap is a normal one.
    el.dispatchEvent(touch('pointerdown'));
    el.dispatchEvent(touch('pointerup'));
    el.dispatchEvent(touch('click'));
    expect(click).toHaveBeenCalledOnce();
  });

  test('taps, swipes and the mouse stay what they are', () => {
    const { el, hold, click } = setup();
    el.dispatchEvent(touch('pointerdown'));
    el.dispatchEvent(touch('pointermove', 70, 50));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(touch('pointerdown'));
    vi.advanceTimersByTime(200);
    el.dispatchEvent(touch('pointerup'));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(touch('pointerdown', 50, 50, 'mouse'));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(touch('click', 50, 50, 'mouse'));
    expect(hold).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledOnce();
  });

  test('a press beside the board still clicks', () => {
    const { el, click } = setup(false);
    el.dispatchEvent(touch('pointerdown'));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(touch('click'));
    expect(click).toHaveBeenCalledOnce();
  });
});

const focus = { hover: null, aim: null, validTargets: [] as { q: number; r: number }[], textScale: 1 };
const board = computeLayout(1200, 800);

/** Picture and painted areas of one plate; the plates lie in the order of the cells and then the walls. */
function plate(tiles: Tiles, snapshot: ReturnType<CombatSystem['snapshot']>, cell: { q: number; r: number }) {
  const index = [...snapshot.grid.cells, ...snapshot.grid.walls].findIndex((c) => hexKey(c) === hexKey(cell));
  const [body, , , marks] = (tiles.floor.children[index] as Container).children as [Sprite, Graphics, Sprite, Graphics];
  return { body, fills: marks.geometry.graphicsData.filter((d) => d.fillStyle.visible).map((d) => d.fillStyle.color) };
}

describe('plates', () => {
  test('a plate with its own picture is not covered while another picture is missing', () => {
    const snapshot = new CombatSystem().snapshot();
    snapshot.stepTargets = [];
    snapshot.intents = [];
    const tiles = new Tiles();
    const field = snapshot.fieldCells[0];
    tiles.sync(snapshot, board, focus);
    expect(plate(tiles, snapshot, field.pos).fills).toEqual([COLOR.mask]);
    pictures.set(`tile-${field.address}`, Texture.WHITE);
    tiles.sync(snapshot, board, focus);
    expect(plate(tiles, snapshot, field.pos).fills).toEqual([]);
  });

  test('targets stand out from the plates that cannot be chosen', () => {
    const snapshot = new CombatSystem().snapshot();
    const tiles = new Tiles();
    const [target, other] = snapshot.grid.cells;
    tiles.sync(snapshot, board, { ...focus, validTargets: [target] });
    expect(plate(tiles, snapshot, target).fills).toContain(COLOR.silk);
    expect(plate(tiles, snapshot, target).body.tint).toBe(COLOR.white);
    expect(plate(tiles, snapshot, other).body.tint).not.toBe(COLOR.white);
    tiles.sync(snapshot, board, focus);
    expect(plate(tiles, snapshot, other).body.tint).toBe(COLOR.white);
  });
});

describe('blows of an area card', () => {
  test('statuses that follow the blows on several enemies fire no second volley', () => {
    const s = stage();
    s.draw();
    const bolts = vi.spyOn(s.effects, 'bolt');
    const lunges = vi.spyOn(s.figures, 'lunge');
    const by = [s.snapshot.player.uid, { kind: 'card', id: 'OP-020' }] as const;
    const targets = s.snapshot.enemies;
    for (const e of targets) s.show({ type: 'hit', target: e.uid, at: e.position, raw: 4, blocked: 0, net: 4, hitIndex: 0, hpAfter: e.hp - 4, armorAfter: 0 }, ...by);
    const fired = [bolts.mock.calls.length, lunges.mock.calls.length];
    s.wait(200);
    for (const e of targets) s.show({ type: 'status', target: e.uid, status: 'burn', value: 2, duration: 2 }, ...by);
    expect([bolts.mock.calls.length, lunges.mock.calls.length]).toEqual(fired);
    expect(fired[1]).toBe(targets.length);
  });
});

describe('long press', () => {
  test('the context menu that Android opens on a hold is no right click', () => {
    const el = document.createElement('canvas');
    onLongPress(el, () => true);
    const rightClick = vi.fn();
    el.addEventListener('contextmenu', rightClick);
    const press = (pointerType: string) => {
      el.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType, isPrimary: true, clientX: 1, clientY: 1 }));
      el.dispatchEvent(new Event('contextmenu', { cancelable: true }));
    };
    press('touch');
    expect(rightClick).not.toHaveBeenCalled();
    press('mouse');
    expect(rightClick).toHaveBeenCalledTimes(1);
  });
});
