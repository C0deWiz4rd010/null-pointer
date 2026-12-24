// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { GameEvent } from '../src/game/combat/events';
import { HexGrid, sameHex, type HexPos } from '../src/game/grid/HexGrid';
import { dangerMap, moveCursor, type CursorDirection } from '../src/renderer/boardAim';
import { hatchLines, hexPoints } from '../src/renderer/hexGeometry';
import { buildHand } from '../src/ui/components/hand';
import { resolveKey, type KeyContext } from '../src/ui/keyboard';
import { revealsAnything } from '../src/ui/timeline';

const grid = new HexGrid(2);

describe('danger on the board', () => {
  test('adds up fixed attacks, chasing ones mark nothing', () => {
    const { intents } = new CombatSystem().snapshot();
    const locked = (cells: HexPos[], total: number) => ({ ...intents[0], aim: { mode: 'locked', shape: 'line', cells } as const, damageAt: cells.map(() => total) });
    const danger = dangerMap([locked([{ q: 0, r: 0 }, { q: 1, r: 0 }], 9), locked([{ q: 1, r: 0 }], 4), { ...intents[0], aim: { mode: 'chase', range: 1 }, total: 50, damageAt: [] }]);
    expect([...danger]).toEqual([['0,0', 9], ['1,0', 13]]);
  });

  test('hatching stays inside the hex', () => {
    const lines = hatchLines({ x: 100, y: 100 }, 40, 8);
    expect(lines.length).toBeGreaterThan(5);
    for (const [x0, y0, x1, y1] of lines) {
      for (const [x, y] of [[x0, y0], [x1, y1]]) expect(Math.hypot(x - 100, y - 100)).toBeLessThanOrEqual(40.01);
    }
    expect(hexPoints({ x: 0, y: 0 }, 1)).toHaveLength(12);
  });
});

describe('keyboard cursor', () => {
  test('reaches every hex and never leaves the board', () => {
    const seen = new Map<string, HexPos>([['0,0', { q: 0, r: 0 }]]);
    const queue = [...seen.values()];
    for (let pos = queue.shift(); pos; pos = queue.shift()) {
      for (const dir of ['left', 'right', 'up', 'down'] as CursorDirection[]) {
        const next = moveCursor(grid, pos, dir);
        expect(grid.isInside(next)).toBe(true);
        if (!seen.has(`${next.q},${next.r}`)) { seen.set(`${next.q},${next.r}`, next); queue.push(next); }
      }
    }
    expect(seen.size).toBe(19);
  });

  test('up and down stay in the same column', () => {
    let pos: HexPos = { q: 1, r: -2 };
    for (let i = 0; i < 4; i += 1) pos = moveCursor(grid, pos, 'down');
    expect(sameHex(pos, { q: -1, r: 2 })).toBe(true);
  });

  const ctx = (over: Partial<KeyContext> = {}): KeyContext => ({ state: 'combat', modal: null, screenKeys: new Set(), hasSelection: false, ...over });
  test('keys: arrows, Enter with a cursor only, undo with U and Ctrl+Z', () => {
    expect(resolveKey({ key: 'ArrowUp' }, ctx())).toEqual({ type: 'cursor', direction: 'up' });
    expect(resolveKey({ key: 'Enter' }, ctx()).type).toBe('none');
    expect(resolveKey({ key: 'Enter' }, ctx({ hasCursor: true })).type).toBe('confirm');
    expect(resolveKey({ key: 'Escape' }, ctx({ hasCursor: true })).type).toBe('cancel');
    expect(resolveKey({ key: 'u' }, ctx()).type).toBe('undo');
    expect(resolveKey({ key: 'z', ctrl: true }, ctx()).type).toBe('undo');
    expect(resolveKey({ key: 'z', ctrl: true }, ctx({ state: 'map' })).type).toBe('none');
    expect(resolveKey({ key: 'z', ctrl: true }, ctx({ modal: 'deck' })).type).toBe('none');
  });
});

describe('undo', () => {
  const play = (id: string) => {
    const c = new CombatSystem({ seed: 'undo', deck: Array.from({ length: 12 }, () => cardById(id)), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: 1 } });
    c.takeEvents();
    const before = c.capture();
    c.playCard(id, c.snapshot().enemy.position);
    return { c, before, reveals: revealsAnything(c.takeEvents(), before, c.capture()) };
  };

  test('a plain attack can be taken back completely', () => {
    const { c, before, reveals } = play('OP-001');
    expect(reveals).toBe(false);
    c.load(before);
    expect(c.capture()).toEqual(before);
  });

  test('drawing cards cannot be taken back', () => {
    const { c, before } = play('OP-001');
    const drawn: GameEvent = { type: 'cards', uids: ['c1'], from: 'draw', to: 'hand', seq: 1, actor: null, cause: { kind: 'rule', id: 'turn' } };
    expect(revealsAnything([drawn], before, c.capture())).toBe(true);
    expect(revealsAnything([], before, { ...before, rng: new CombatSystem({ seed: 'other' }).capture().rng })).toBe(true);
  });
});

describe('end turn button', () => {
  const button = (forecast: { damage: number; blocked: number; lethal: boolean } | null) => {
    const noop = () => {};
    const el = buildHand(new CombatSystem().snapshot(), () => null, { onCard: noop, onCancel: noop, onDeck: noop, onLog: noop, onEndTurn: noop, onUndo: noop, onAbility: noop }, { forecast, canUndo: false });
    return el.querySelector<HTMLButtonElement>('.end-turn')!;
  };

  test('tells what it costs and warns before a deadly turn', () => {
    expect(button({ damage: 8, blocked: 2, lethal: false }).textContent).toContain('You lose 8 HP');
    expect(button({ damage: 0, blocked: 2, lethal: false }).textContent).toContain('No damage');
    expect(button({ damage: 30, blocked: 0, lethal: true }).classList.contains('is-lethal')).toBe(true);
    expect(button(null).classList.contains('is-costly')).toBe(false);
  });
});

describe('module ability', () => {
  const build = (moduleId: string, aiming = false, change?: (s: ReturnType<CombatSystem['capture']>) => void) => {
    const c = new CombatSystem();
    c.selectModule(moduleId);
    const state = c.capture();
    change?.(state);
    c.load(state);
    const noop = () => undefined;
    return buildHand(c.snapshot(), () => null, { onCard: noop, onCancel: noop, onDeck: noop, onLog: noop, onEndTurn: noop, onUndo: noop, onAbility: noop }, { forecast: null, canUndo: false, aiming });
  };

  test('the button shows cost, shortcut and what is left', () => {
    const button = build('netfilter', false, (s) => { s.combat.drops = [{ q: 1, r: 1 }]; }).querySelector('.ability-button')!;
    expect(button.querySelector('.ability-cost')?.textContent).toBe('2');
    expect(button.querySelector('.ability-value')?.textContent).toBe('1/3');
    expect(button.getAttribute('aria-keyshortcuts')).toBe('Q');
    expect(button.getAttribute('aria-disabled')).toBe('false');
  });

  test('a used ability looks used and says why, and can still be focused', () => {
    const button = build('ext4').querySelector<HTMLButtonElement>('.ability-button')!;
    expect(button.classList.contains('is-spent')).toBe(true);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-label')).toContain('nothing to restore');
  });

  test('aiming offers a way out', () => {
    expect(build('wireguard', true).querySelector('.cancel-button')).not.toBeNull();
    expect(build('wireguard').querySelector('.cancel-button')).toBeNull();
  });

  test('cards show what they cost right now', () => {
    const hand = build('nvidia', false, (s) => { s.combat.costMode = 'plusOne'; });
    expect(hand.querySelectorAll('.card-cost.is-dearer')).toHaveLength(6);
  });

  test('Q uses it, but not in menus', () => {
    const ctx = { state: 'combat' as const, modal: null, screenKeys: new Set<string>(), hasSelection: false };
    expect(resolveKey({ key: 'q' }, ctx).type).toBe('ability');
    expect(resolveKey({ key: 'q' }, { ...ctx, modal: 'deck' }).type).toBe('none');
    expect(resolveKey({ key: 'q' }, { ...ctx, state: 'map' }).type).toBe('none');
  });
});
