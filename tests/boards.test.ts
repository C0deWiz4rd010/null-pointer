import { describe, expect, test } from 'vitest';
import { RNG } from '../src/core/RNG';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ENEMIES } from '../src/game/combat/enemies';
import { ENCOUNTERS } from '../src/game/data/encounters';
import { BOARDS } from '../src/game/data/boards';
import { HexGrid, hexLine, sameHex, type HexPos } from '../src/game/grid/HexGrid';
import { assignBoards } from '../src/game/run/RunPlan';
import { generateRunPlan } from '../src/game/run/route';

const START = { q: 0, r: 2 };
const FIGHTS = ENEMIES.filter((e) => e.behavior !== 'minion').map((e) => e.id);

function fight(card: string, boardId = 'page-zero', change?: (s: ReturnType<CombatSystem['capture']>) => void) {
  const c = new CombatSystem({ seed: 'boards', boardId, deck: Array.from({ length: 6 }, () => cardById(card)) });
  const state = c.capture();
  state.combat.enemies[0].position = { q: 0, r: -2 };
  state.combat.enemies[1].position = { q: 2, r: -2 };
  change?.(state);
  c.load(state);
  c.takeEvents();
  return c;
}

describe('boards', () => {
  test('ids are unique and every board is legal', () => {
    expect(new Set(BOARDS.map((b) => b.id)).size).toBe(BOARDS.length);
    for (const { id, zones, walls } of BOARDS) {
      const special = [...zones.map((z) => z.pos), ...walls];
      const all = new HexGrid(2);
      expect(new HexGrid(2, walls).connected, id).toBe(true);
      expect(walls.length, id).toBeLessThanOrEqual(3);
      expect(special.every((a) => all.isInside(a)), id).toBe(true);
      expect(special.every((a, i) => special.findIndex((b) => sameHex(a, b)) === i), id).toBe(true);
      expect(special.some((a) => sameHex(a, START)), id).toBe(false);
    }
  });

  test.each(BOARDS.map((b) => b.id))('%s: nobody starts or ever stands in a wall or on somebody else', (boardId) => {
    for (const encounterId of FIGHTS) {
      const c = new CombatSystem({ seed: 'walls', boardId, encounterId });
      for (let round = 0; round < 6 && c.snapshot().combatOutcome === 'ongoing'; round += 1) {
        const { player, enemies, grid } = c.snapshot();
        const at = [player, ...enemies.filter((e) => e.hp > 0)].map((f) => f.position);
        expect(at.every((p) => grid.isInside(p)), `${encounterId}, round ${round}`).toBe(true);
        expect(new Set(at.map((p) => grid.key(p))).size, `${encounterId}, round ${round}`).toBe(at.length);
        c.endTurn();
      }
    }
  });

  test.each(BOARDS.map((b) => b.id))('%s: standing still is safe nowhere', (boardId) => {
    const { grid } = new CombatSystem({ boardId });
    for (const encounterId of FIGHTS) {
      const safe = grid.cells.filter((cell) => {
        const c = new CombatSystem({ seed: 'reach', boardId, encounterId });
        const state = c.capture();
        const [main, minion] = state.combat.enemies;
        state.combat.player.position = { ...cell };
        if (sameHex(main.position, cell)) main.position = { ...grid.neighbors(cell)[0] };
        minion.hp = 0;
        for (const f of [state.combat.player, main]) { f.hp = 9999; f.maxHp = 9999; }
        c.load(state);
        for (let round = 0; round < 8; round += 1) {
          c.endTurn();
          const { hp, maxHp, statuses } = c.peek().player;
          if (hp < maxHp || statuses.length > 0) return false;
        }
        return true;
      });
      expect(safe, encounterId).toEqual([]);
    }
  });

  test('a run opens on the first board and shows all others before one comes back', () => {
    for (const seed of ['a', 'b', 'c']) {
      const plain = generateRunPlan(new RNG(seed), ENCOUNTERS);
      const plan = assignBoards(plain, new RNG(`${seed}:boards`));
      const ids = plan.flatMap((f) => f.nodes).map((n) => n.inside ?? n).filter((n) => n.enemyId).map((n) => n.boardId);
      expect(ids[0]).toBe('page-zero');
      expect(new Set(ids.slice(1, BOARDS.length)).size).toBe(BOARDS.length - 1);
      expect(plan.map((f) => f.nodes.map((n) => n.enemyId))).toEqual(plain.map((f) => f.nodes.map((n) => n.enemyId)));
    }
  });
});

describe('walls', () => {
  const grid = new HexGrid(2, [{ q: 0, r: 0 }]);
  test('steps lead around them', () => {
    expect(grid.steps({ q: 0, r: 1 }, { q: 0, r: -1 })).toBe(3);
    expect(grid.closerStep({ q: -1, r: 0 }, { q: 1, r: 0 }, [])).not.toEqual({ q: 0, r: 0 });
  });
  test('lines and shoves stop there', () => {
    expect(hexLine({ q: -2, r: 0 }, { q: 2, r: 0 }, (c) => grid.isInside(c))).toEqual([{ q: -1, r: 0 }]);
    expect(grid.push({ q: -2, r: 0 }, { q: -1, r: 0 }, 2)).toEqual({ path: [{ q: -1, r: 0 }], blocked: 2, obstacle: { q: 0, r: 0 } });
  });
});

describe('field cards', () => {
  const at = (c: CombatSystem, pos: HexPos) => c.snapshot().fieldCells.filter((f) => sameHex(f.pos, pos)).map((f) => f.address);

  test('POKE replaces what is on the hex', () => {
    const c = fight('EX-046');
    c.playCard('EX-046', { q: 0, r: 0 });
    expect(at(c, { q: 0, r: 0 })).toEqual(['0xFF']);
  });

  test('MPROTECT closes a free hex, never an occupied one, and never cuts the board in two', () => {
    const c = fight('EX-047', 'page-zero', (s) => { s.combat.player.position = { q: 1, r: -2 }; s.combat.enemies[1].hp = 0; });
    const targets = c.targetsOf(cardById('EX-047'));
    expect(targets).not.toContainEqual({ q: 0, r: -2 });
    c.playCard('EX-047', { q: 1, r: -1 });
    expect(c.snapshot().grid.isInside({ q: 1, r: -1 })).toBe(false);
    expect(at(c, { q: 1, r: -1 })).toEqual([]);
    expect(c.snapshot().player.armor).toBe(4);

    const corner = fight('EX-047', 'page-zero', (s) => {
      s.combat.player.position = { q: 0, r: 1 };
      s.combat.walls = [{ q: -1, r: 1 }, { q: -1, r: 2 }, { q: -2, r: 1 }].slice(0, 2);
    });
    // -2,2 can only be left through -2,1 now.
    expect(corner.targetsOf(cardById('EX-047'))).not.toContainEqual({ q: -2, r: 1 });
  });

  test('MEMSET writes 0x00 around the player only', () => {
    const c = fight('EX-048');
    c.playCard('EX-048');
    const { grid, player, fieldCells } = c.snapshot();
    expect(grid.neighbors(player.position).every((n) => at(c, n)[0] === '0x00')).toBe(true);
    expect(at(c, player.position)).toEqual([]);
    expect(fieldCells.length).toBeGreaterThan(6);
  });

  test('MUNMAP removes a field or a wall, and only those', () => {
    const c = fight('EX-049', 'ring-buffer');
    expect(c.targetsOf(cardById('EX-049'))).toContainEqual({ q: 0, r: 0 });
    expect(c.targetsOf(cardById('EX-049'))).not.toContainEqual({ q: 1, r: 1 });
    c.playCard('EX-049', { q: 0, r: 0 });
    expect(c.snapshot().grid.isInside({ q: 0, r: 0 })).toBe(true);
    c.playCard('EX-049', { q: 1, r: 0 });
    expect(at(c, { q: 1, r: 0 })).toEqual([]);
  });

  test('a changed board ends with the fight', () => {
    const c = fight('EX-047');
    c.playCard('EX-047', { q: 0, r: 1 });
    c.reset();
    expect(c.snapshot().grid.cells).toHaveLength(19);
  });
});

test('every area card says how wide it hits', () => {
  for (const card of CARD_LIBRARY.filter((c) => c.target === 'aoe')) expect(card.radius, card.id).toBeGreaterThan(0);
});
