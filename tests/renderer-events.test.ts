// @vitest-environment jsdom
import { Container, Texture, type Graphics, type Sprite, type Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FxLevel } from '../src/core/fx';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { CombatSystem, type CombatSnapshot } from '../src/game/combat/CombatSystem';
import type { EventBody, GameEvent } from '../src/game/combat/events';
import { Effects } from '../src/renderer/Effects';
import { EventEffects } from '../src/renderer/EventEffects';
import { Figures } from '../src/renderer/Figures';
import { axialToPixel, computeLayout, hexKey } from '../src/renderer/hexGeometry';
import { onLongPress } from '../src/renderer/longPress';
import type { Strikes } from '../src/renderer/Strikes';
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
        effects.updateCamera(0.01);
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
    expect(s.texts()).toEqual(['4 ×4 = 16']);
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

describe('weight of a blow', () => {
  const blow = (s: ReturnType<typeof stage>, net: number, hpAfter: number, id = 'OP-001', extra = {}) => s.show(
    { type: 'hit', target: s.enemy.uid, at: s.enemy.position, raw: net, blocked: 0, net, hitIndex: 0, hpAfter, armorAfter: 0, ...extra }, s.snapshot.player.uid, { kind: 'card', id });

  test('hits of different size add up without a wrong sum', () => {
    const s = stage();
    s.draw();
    blow(s, 4, 40);
    s.wait(140);
    blow(s, 6, 34);
    s.wait(140);
    expect(s.texts()).toEqual(['-10']);
  });

  test('only blows of one attack are counted, everything else is a plain sum', () => {
    const s = stage();
    s.draw();
    const { player } = s.snapshot;
    for (const [from, hpAfter] of [['e1', 80], ['e2', 75]] as const) {
      s.show({ type: 'hit', target: player.uid, at: player.position, raw: 5, blocked: 0, net: 5, hitIndex: 0, hpAfter, armorAfter: 0 }, from, { kind: 'enemy', id: from });
      s.wait(400);
    }
    expect(s.texts()).toEqual(['-10']);
  });

  test('a long sum stays inside a narrow window', () => {
    const s = stage();
    s.effects.scatterDust(300, 600);
    for (let i = 0; i < 4; i += 1) s.effects.pop('p', { x: 290, y: 100 }, { tag: 'blow', amount: 3, sign: '-', colour: 0, size: 30, source: 'a' });
    s.wait(300);
    const pop = s.effects.labels.children[0] as Container;
    expect(s.texts()).toEqual(['3 ×4 = 12']);
    expect(pop.x + pop.width - pop.pivot.x).toBeLessThanOrEqual(300);
  });

  const cast = (s: ReturnType<typeof stage>, cardId: string) => s.show({ type: 'card', uid: 'c', cardId, to: 'discard' }, s.snapshot.player.uid, { kind: 'card', id: cardId });
  const drawn = (s: ReturnType<typeof stage>) => {
    const spy = vi.spyOn((s.events as unknown as { strikes: Strikes }).strikes, 'signature');
    return () => spy.mock.calls.map(([name, at]) => [name, Math.round(at.x), Math.round(at.y)]);
  };

  test('the picture of a rare card belongs to its own blow', () => {
    const s = stage();
    far(s.snapshot);
    s.draw();
    const seen = drawn(s);
    cast(s, 'SC-003');
    // Damage of the module, long after a card that was never seen to hit.
    s.wait(2000);
    s.show({ type: 'hit', target: s.enemy.uid, at: s.enemy.position, raw: 2, blocked: 0, net: 2, hitIndex: 0, hpAfter: 40, armorAfter: 0 }, s.snapshot.player.uid, { kind: 'module', id: 'netfilter' });
    s.wait(300);
    expect(seen()).toEqual([]);
    // The next card is played while the blow is on its way.
    cast(s, 'EX-025');
    blow(s, 9, 30, 'EX-025');
    s.wait(50);
    cast(s, 'OP-001');
    s.wait(300);
    expect(seen().map(([name]) => name)).toEqual(['segfault']);
    // Armor that swallows everything does not hide it.
    cast(s, 'SC-003');
    blow(s, 0, 30, 'SC-003', { blocked: 10 });
    s.wait(300);
    expect(seen().map(([name]) => name)).toEqual(['segfault', 'kill']);
  });

  test.each([0, 45, 90])('an area card lands on the chosen hex and nobody is hit before (%i ms)', (gap) => {
    const s = stage();
    far(s.snapshot);
    s.draw();
    const seen = drawn(s);
    s.events.focus = { q: 0, r: -1 };
    cast(s, 'EX-028');
    if (gap) s.wait(gap);
    blow(s, 5, 30, 'EX-028');
    s.wait(190 - gap);
    expect(s.texts()).toEqual([]);
    s.wait(60);
    expect(s.texts()).toEqual(['-5']);
    const { x, y } = axialToPixel({ q: 0, r: -1 }, s.layout);
    expect(seen()).toEqual([['rowhammer', Math.round(x), Math.round(y)]]);
  });

  test('a card that fizzles shows a puff instead of its effect', () => {
    const s = stage();
    s.draw();
    const seen = drawn(s);
    const shell = vi.spyOn((s.events as unknown as { strikes: Strikes }).strikes, 'shell');
    s.events.fizzles = true;
    cast(s, 'EX-030');
    s.show({ type: 'fizzle', uid: 'c', cardId: 'EX-030' }, s.snapshot.player.uid, { kind: 'card', id: 'EX-030' });
    s.wait(400);
    expect(shell).not.toHaveBeenCalled();
    expect(seen()).toEqual([]);
    expect(s.effects.labels.children).toHaveLength(1);
  });

  test('the wall is hit after the shove, even if everything comes at once', () => {
    const s = stage();
    s.draw();
    const order: string[] = [];
    const hit = (kind: 'card' | 'rule', id: string, actor: string | null, hpAfter: number) => s.events.show({ type: 'hit', target: s.enemy.uid, at: s.enemy.position, raw: 5, blocked: 0, net: 5, hitIndex: 0, hpAfter, armorAfter: 0, seq: 0, actor, cause: { kind, id } }, s.snapshot.player.uid, () => order.push(id));
    hit('card', 'EX-024', s.snapshot.player.uid, 29);
    hit('rule', 'collision', null, 24);
    s.wait(300);
    expect(order).toEqual(['EX-024', 'collision']);
  });

  test('a killed figure falls from where the blow has thrown it', () => {
    const s = stage();
    s.snapshot.player.position = { q: -1, r: 0 };
    s.enemy.position = { q: 0, r: 0 };
    s.draw();
    s.wait(500);
    const view = s.figures.find(s.enemy.uid)!;
    s.enemy.hp = 0;
    blow(s, 14, 0);
    s.draw();
    s.wait(110);
    expect(s.figures.find(s.enemy.uid)).toBeUndefined();
    expect(view.lean).toBeGreaterThan(0.1);
    expect(view.kickX).toBeGreaterThan(0.1);
  });

  test('the sound waits for the bolt, also without effects', () => {
    for (const [fx, before] of [['full', 0], ['off', 1]] as const) {
      const s = stage(fx);
      far(s.snapshot);
      s.draw();
      const landed = vi.fn();
      const { player } = s.snapshot;
      s.events.show({ type: 'hit', target: player.uid, at: player.position, raw: 5, blocked: 0, net: 5, hitIndex: 0, hpAfter: 80, armorAfter: 0, seq: 0, actor: s.enemy.uid, cause: { kind: 'enemy', id: 'x' } }, player.uid, landed);
      expect(landed).toHaveBeenCalledTimes(before);
      s.wait(200);
      expect(landed).toHaveBeenCalledTimes(1);
    }
  });

  test('every event tells that it was seen, whoever it is about', () => {
    const s = stage();
    s.draw();
    const landed = vi.fn();
    const about = (body: EventBody) => s.events.show({ ...body, seq: 0, actor: null, cause: { kind: 'rule', id: 'x' } } as GameEvent, s.snapshot.player.uid, landed);
    about({ type: 'heal', target: 'nobody', at: { q: 0, r: 0 }, amount: 3, hpAfter: 3 });
    about({ type: 'status', target: 'nobody', status: 'burn', value: 1, duration: 1 });
    about({ type: 'hit', target: 'nobody', at: { q: 0, r: 0 }, raw: 1, blocked: 0, net: 1, hitIndex: 0, hpAfter: 1, armorAfter: 0 });
    about({ type: 'round', round: 2, armorKept: 0 });
    expect(landed).toHaveBeenCalledTimes(4);
  });

  test('the scene stands still longer the heavier the hit, and not at all for a light one or without effects', () => {
    const stops = (fx: FxLevel, net: number, hpAfter: number) => {
      const s = stage(fx);
      s.enemy.maxHp = 100;
      s.draw();
      blow(s, net, hpAfter);
      s.wait(120);
      return 1000 - s.effects.sceneTime(1000);
    };
    expect([stops('full', 3, 90), stops('full', 7, 90), stops('full', 14, 80), stops('full', 14, 0)]).toEqual([0, 45, 80, 120]);
    expect(stops('off', 14, 0)).toBe(0);
  });

  test('a volley never crawls: after a stop the scene moves on for a while', () => {
    const s = stage();
    s.effects.hitStop(80);
    expect(s.effects.sceneTime(100)).toBe(20);
    s.effects.hitStop(80);
    expect(s.effects.sceneTime(100)).toBe(100);
    s.effects.sceneTime(100);
    s.effects.hitStop(80);
    expect(s.effects.sceneTime(100)).toBe(20);
    s.effects.pace = 0;
    s.effects.sceneTime(500);
    s.effects.hitStop(80);
    expect(s.effects.sceneTime(100)).toBe(100);
  });

  test('a body gives way in the direction of the blow and comes back', () => {
    const s = stage();
    s.snapshot.player.position = { q: -1, r: 0 };
    s.enemy.position = { q: 0, r: 0 };
    s.draw();
    s.wait(500);
    blow(s, 14, 60);
    s.wait(110);
    const view = s.figures.find(s.enemy.uid)!;
    expect(view.kickX).toBeGreaterThan(0.1);
    expect(Math.abs(view.kickY)).toBeLessThan(0.02);
    s.wait(400);
    expect(view.kickX).toBeCloseTo(0);
    expect(view.lean).toBeCloseTo(0);
  });

  test.each(['full', 'low', 'off'] as const)('every card can be played without leaving anything behind (%s)', (fx) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const card of CARD_LIBRARY) {
      const s = stage(fx);
      far(s.snapshot);
      s.draw();
      s.events.focus = s.enemy.position;
      s.show({ type: 'card', uid: 'c', cardId: card.id, to: 'discard' }, s.snapshot.player.uid, { kind: 'card', id: card.id });
      s.wait(90);
      blow(s, 5, 30, card.id);
      s.wait(2200);
      expect(s.effects.layer.children, card.id).toHaveLength(0);
      expect(s.tweens.size, card.id).toBe(0);
      expect(s.effects.busy, card.id).toBe(false);
    }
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
