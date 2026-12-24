import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { cardById } from '../src/game/cards/cardById';
import type { FighterState } from '../src/game/combat/state';
import { PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { HexGrid, sameHex, type HexPos } from '../src/game/grid/HexGrid';

interface Internals {
  player: FighterState;
  enemies: FighterState[];
  rng: { float(): number };
  runEnemyTurn(): void;
}
const internals = (c: CombatSystem) => c as unknown as Internals;

const five = (id: string) => Array.from({ length: 5 }, () => cardById(id));
const grid = new HexGrid(2);
const ENCOUNTERS = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...PATTERN_ENEMIES.map((e) => e.id)];

function overlaps(c: CombatSystem): string[] {
  const { player, enemies } = internals(c);
  const living = [player, ...enemies.filter((e) => e.hp > 0)];
  return living.flatMap((a, i) => living.slice(i + 1)
    .filter((b) => sameHex(a.position, b.position))
    .map((b) => `${a.name} and ${b.name} on ${a.position.q},${a.position.r}`));
}

/** A passive player on `playerStart`; nobody can die, and the 0x00 roll never skips a turn. */
function passiveFight(encounterId: string, playerStart: HexPos): CombatSystem {
  const c = new CombatSystem({ seed: 'reach', encounterId, deck: five('OP-018'), playerStart });
  const engine = internals(c);
  const free = grid.cells.filter((cell) => !sameHex(cell, playerStart));
  for (const enemy of engine.enemies) {
    if (sameHex(enemy.position, playerStart)) {
      enemy.position = { ...free.find((cell) => engine.enemies.every((e) => !sameHex(e.position, cell)))! };
    }
  }
  for (const f of [engine.player, ...engine.enemies]) { f.hp = 9999; f.maxHp = 9999; }
  engine.rng.float = () => 0.99;
  return c;
}

describe('a player who stands still is never safe', () => {
  test.each(ENCOUNTERS)('%s hits or debuffs every hex within eight rounds', (id) => {
    const safe: string[] = [];
    for (const cell of grid.cells) {
      const c = passiveFight(id, cell);
      const engine = internals(c);
      engine.enemies[1].hp = 0; // judge the main enemy alone
      let hit = false;
      const run = engine.runEnemyTurn.bind(c);
      engine.runEnemyTurn = () => {
        const { hp, statuses } = structuredClone(engine.player);
        run();
        hit ||= engine.player.hp < hp || engine.player.statuses.length > statuses.length;
      };
      for (let round = 0; round < 8 && !hit; round += 1) c.endTurn();
      if (!hit) safe.push(`${cell.q},${cell.r}`);
    }
    expect(safe).toEqual([]);
  });

  test.each(ENCOUNTERS)('%s and its minion never share a hex', (id) => {
    for (const cell of grid.cells) {
      const c = passiveFight(id, cell);
      for (let round = 0; round < 8; round += 1) {
        c.endTurn();
        expect(overlaps(c), `${id}, player on ${cell.q},${cell.r}, round ${round}`).toEqual([]);
      }
    }
  });
});

describe('forced movement never stacks two units on one hex', () => {
  const jump = (from: HexPos, to: HexPos, boss: HexPos, minion: HexPos) => {
    const c = new CombatSystem({ seed: 'stack', deck: five('OP-015'), playerStart: from, enemyStart: boss });
    internals(c).enemies[1].position = { ...minion };
    c.playCard('OP-015', to);
    return c;
  };

  test('0x0D pushes the boss without landing on the minion', () => {
    expect(overlaps(jump({ q: -2, r: 1 }, { q: -1, r: 0 }, { q: 1, r: -1 }, { q: 2, r: -1 }))).toEqual([]);
  });

  test('0x0A pulls the player next to, not onto, a minion', () => {
    expect(overlaps(jump({ q: 1, r: 1 }, { q: 1, r: 0 }, { q: -2, r: 0 }, { q: 0, r: 0 }))).toEqual([]);
  });

  test('0x0A pulls the player towards the living enemy, not a dead boss', () => {
    const c = new CombatSystem({ seed: 'dead', deck: five('OP-015'), playerStart: { q: 1, r: 1 }, enemyStart: { q: -2, r: 0 } });
    const [boss, minion] = internals(c).enemies;
    boss.hp = 0;
    minion.position = { q: 2, r: -2 };
    c.playCard('OP-015', { q: 1, r: 0 });
    expect(grid.distance(c.snapshot().player.position, minion.position)).toBe(1);
  });
});

describe('0x0D bounces only enemies that were pushed onto it', () => {
  const start = (card: string, player: HexPos, boss: HexPos) => {
    const c = new CombatSystem({ seed: 'cr', deck: five(card), playerStart: player, enemyStart: boss });
    internals(c).enemies[1].position = { q: 2, r: -2 };
    return c;
  };

  test('walking across it is free', () => {
    const c = start('OP-018', { q: 1, r: 0 }, { q: -2, r: 0 });
    c.takeEvents();
    c.endTurn();
    const steps = c.takeEvents().flatMap((e) => (e.type === 'move' && e.target === 'e1' ? [e] : []));
    expect(steps.some((e) => e.path.some((p) => sameHex(p, { q: -1, r: 0 })))).toBe(true);
    expect(steps.every((e) => e.how === 'step')).toBe(true);
    expect(grid.distance(c.snapshot().enemy.position, { q: 1, r: 0 })).toBe(1);
  });

  test('a push onto it still bounces one hex further', () => {
    const push = 'OP-036';
    const c = start(push, { q: -1, r: 2 }, { q: -1, r: 1 });
    c.playCard(push, { q: -1, r: 1 });
    expect(c.snapshot().log.join('|')).toContain('Field 0x0D CR');
    expect(c.snapshot().enemy.position).toEqual({ q: -1, r: -1 });
  });
});
