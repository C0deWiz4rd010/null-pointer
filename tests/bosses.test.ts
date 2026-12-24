import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { FALL_DAMAGE, LAST_HEXES } from '../src/game/combat/enemies';
import type { EngineState } from '../src/game/combat/state';
import { BOARDS } from '../src/game/data/boards';
import { sameHex, type HexPos } from '../src/game/grid/HexGrid';

const at = (q: number, r: number): HexPos => ({ q, r });

/** A boss encounter; the player neither dies nor does damage by itself. */
function boss(encounterId: string, change: (s: EngineState['combat']) => void = () => undefined, card = 'OP-001', boardId = 'page-zero') {
  const c = new CombatSystem({ seed: 'boss', encounterId, boardId, deck: Array.from({ length: 6 }, () => cardById(card)) });
  const state = c.capture();
  state.run.moduleId = 'ext4';
  state.combat.player.hp = state.combat.player.maxHp = 9999;
  change(state.combat);
  c.load(state);
  c.takeEvents();
  return c;
}

const edit = (c: CombatSystem, change: (s: EngineState['combat']) => void) => {
  const state = c.capture();
  change(state.combat);
  c.load(state);
};

const plan = (c: CombatSystem, uid = 'e1') => c.snapshot().intents.find((i) => i.uid === uid)!;

describe('gc.daemon', () => {
  const sweeping = (phaseTwo: boolean) => {
    const c = boss('boss-gc', (s) => {
      s.enemies[1].hp = 0;
      s.enemies[0].position = at(0, -2);
      if (phaseTwo) { s.enemies[0].hp = 40; s.enemies[0].phaseTwo = true; }
    });
    c.endTurn();
    edit(c, (s) => { s.player.position = at(0, 1); });
    return c;
  };

  test('marks a whole row through the player, two in phase two, wherever the player stands', () => {
    for (const [phaseTwo, shape] of [[false, 'row'], [true, 'cross']] as const) {
      const c = sweeping(phaseTwo);
      const { aim, label } = plan(c);
      expect(label).toBe('GC_SWEEP');
      expect(aim?.mode === 'locked' && aim.shape).toBe(shape);
      const cells = aim?.mode === 'locked' ? aim.cells : [];
      expect(cells.length).toBeGreaterThanOrEqual(phaseTwo ? 5 : 3);
    }
  });

  test('frees every special hex in the row, and only there', () => {
    const c = sweeping(false);
    const { aim } = plan(c);
    const cells = aim?.mode === 'locked' ? aim.cells : [];
    const before = c.snapshot().fieldCells;
    expect(before.some((z) => cells.some((cell) => sameHex(cell, z.pos)))).toBe(true);
    c.endTurn();
    const after = c.snapshot().fieldCells;
    expect(after).toEqual(before.filter((z) => !cells.some((cell) => sameHex(cell, z.pos))));
  });
});

describe('systemd', () => {
  const loss = (units: number) => {
    const c = boss('boss-systemd', (s) => {
      s.player.position = at(0, 2);
      s.enemies[0].position = at(0, 1);
      s.enemies.slice(1 + units).forEach((e) => { e.hp = 0; });
    }, 'EX-024');
    const before = c.snapshot().enemy.hp;
    c.playCard('EX-024', at(0, 1));
    return { lost: before - c.snapshot().enemy.hp, guarded: c.snapshot().guarded };
  };

  test('takes a quarter less damage per living unit', () => {
    const [none, one, two] = [loss(0), loss(1), loss(2)];
    expect(one.lost).toBe(Math.ceil(none.lost * 0.75));
    expect(two.lost).toBe(Math.ceil(none.lost * 0.5));
    expect([none.guarded, one.guarded, two.guarded]).toEqual([{}, { e1: 25 }, { e1: 50 }]);
  });

  test('restarts fallen units in phase two only, one at a time, every three rounds', () => {
    const c = boss('boss-systemd', (s) => { s.enemies[1].hp = 0; s.enemies[2].hp = 0; });
    const units = () => c.snapshot().enemies.slice(1).filter((e) => e.hp > 0).length;
    for (let i = 0; i < 4; i += 1) c.endTurn();
    expect(units()).toBe(0);
    edit(c, (s) => { s.enemies[0].hp = 60; s.enemies[0].phaseTwo = true; });
    const seen: number[] = [];
    for (let i = 0; i < 8; i += 1) { c.endTurn(); seen.push(units()); }
    expect(seen).toEqual([0, 0, 0, 1, 1, 1, 1, 2]);
  });

  test('its fall ends every restart', () => {
    const c = boss('boss-systemd', (s) => {
      s.player.position = at(0, 2);
      s.enemies[0].position = at(0, 1);
      s.enemies[0].hp = 1;
      s.enemies[0].phaseTwo = true;
      s.enemies[1].hp = 0;
      s.enemies[1].timer = 1;
    });
    c.playCard('OP-001', at(0, 1));
    expect(c.snapshot().enemies[1].timer).toBeNull();
    c.endTurn();
    expect(c.snapshot().enemies.map((e) => e.hp > 0)).toEqual([false, false, true]);
  });
});

describe('kernel.panic', () => {
  const panic = (boardId = 'page-zero') => boss('boss-panic', (s) => { s.enemies[0].hp = 50; s.enemies[0].phaseTwo = true; s.enemies[1].hp = 0; }, 'OP-001', boardId);

  test('phase one leaves the board alone', () => {
    const c = boss('boss-panic');
    for (let i = 0; i < 4; i += 1) c.endTurn();
    expect(c.snapshot().holes).toEqual([]);
    expect(c.snapshot().falling).toBeNull();
  });

  test.each(BOARDS.map((b) => b.id))('%s: one announced hex breaks away per round, down to nine that all stay connected', (boardId) => {
    const c = panic(boardId);
    c.endTurn();
    for (let i = 0; i < 14; i += 1) {
      const before = c.snapshot();
      c.endTurn();
      const after = c.snapshot();
      expect(after.grid.connected).toBe(true);
      expect(after.holes).toEqual(before.falling ? [...before.holes, before.falling] : before.holes);
      expect(after.fieldCells.every((z) => !after.holes.some((h) => sameHex(h, z.pos)))).toBe(true);
      const spots = [after.player, ...after.enemies.filter((e) => e.hp > 0)].map((f) => f.position);
      expect(spots.every((p) => after.grid.isInside(p))).toBe(true);
      expect(new Set(spots.map((p) => after.grid.key(p))).size).toBe(spots.length);
    }
    expect(c.snapshot().grid.cells).toHaveLength(LAST_HEXES);
    expect(c.snapshot().falling).toBeNull();
  });

  test('whoever stands on it is hurt and climbs to the next hex, and the forecast knows', () => {
    const c = panic();
    c.endTurn();
    edit(c, (s) => { s.player.position = at(0, 2); s.falling = at(0, 2); s.enemies[0].position = at(0, -2); s.plans = {}; });
    const forecast = c.forecastTurn().damage;
    const { hp } = c.snapshot().player;
    c.endTurn();
    const { player, grid } = c.snapshot();
    expect(hp - player.hp).toBe(FALL_DAMAGE);
    expect(forecast).toBe(FALL_DAMAGE);
    expect(grid.distance(player.position, at(0, 2))).toBe(1);
  });

  test('the fall also hurts enemies', () => {
    const c = panic();
    c.endTurn();
    edit(c, (s) => { s.player.position = at(0, 2); s.falling = at(0, -2); s.enemies[0].position = at(0, -2); s.enemies[0].statuses = [{ kind: 'root', value: 1, duration: 5 }]; s.enemies[0].armor = 0; s.plans = {}; });
    const { hp } = c.snapshot().enemy;
    c.endTurn();
    expect(hp - c.snapshot().enemy.hp).toBe(FALL_DAMAGE);
  });

  test('munmap cannot mend a hole', () => {
    const c = boss('boss-panic', (s) => { s.holes = [at(1, 1)]; s.walls = [at(1, 1), at(-1, 0)]; });
    const card = (c as unknown as { changeableHexes(card: unknown): HexPos[] }).changeableHexes({ effects: [{ type: 'freeCell' }] });
    expect(card.some((h) => sameHex(h, at(1, 1)))).toBe(false);
    expect(card.some((h) => sameHex(h, at(-1, 0)))).toBe(true);
  });
});
