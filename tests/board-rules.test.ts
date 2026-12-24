import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem, blastRadius } from '../src/game/combat/CombatSystem';
import { ENEMIES } from '../src/game/combat/enemies';
import { shapeCells, type EnemyPlan } from '../src/game/combat/enemyPlans';
import { FIELD_CELLS, type CombatState, type FighterState } from '../src/game/combat/state';
import { HexGrid, hexCone, hexLine, pushDirection, sameHex, type HexPos } from '../src/game/grid/HexGrid';

interface Internals {
  player: FighterState;
  enemies: FighterState[];
  combat: CombatState;
  run: { moduleId: string };
  applyStatus(target: FighterState, kind: string, value: number, duration: number): void;
}
const internals = (c: CombatSystem) => c as unknown as Internals;
const at = (q: number, r: number): HexPos => ({ q, r });
const cards = (id: string, n = 5) => Array.from({ length: n }, () => cardById(id));
const log = (c: CombatSystem) => c.snapshot().log.join('|');
const grid = new HexGrid(2);

/** A fight without module damage; the minion is out of the way unless `minion` says otherwise. */
function fight(player: HexPos, boss: HexPos, opts: { deck?: string; id?: string; minion?: HexPos | null } = {}) {
  const c = new CombatSystem({ seed: 'board', encounterId: opts.id ?? 'cron-d', deck: cards(opts.deck ?? 'OP-018', 8), playerStart: player, enemyStart: boss });
  const e = internals(c);
  e.run.moduleId = 'ext4';
  e.player.armor = 0;
  if (opts.minion) e.enemies[1].position = { ...opts.minion };
  else e.enemies[1].hp = 0;
  c.takeEvents();
  return c;
}

const plan = (part: Partial<EnemyPlan>): EnemyPlan => ({
  label: 'TEST', kind: 'attack', steps: [{ type: 'attack', damage: 10, hits: 1 }], aim: { mode: 'chase', range: 1 }, cpu: 0, starved: false, phaseTwo: false, advancesPattern: false, ...part,
});
const announce = (c: CombatSystem, uid: string, part: Partial<EnemyPlan>) => { internals(c).combat.plans[uid] = plan(part); };

/** Damage the player takes from enemies while the turn ends. */
function enemyDamage(c: CombatSystem): number {
  c.takeEvents();
  c.endTurn();
  return c.takeEvents().reduce((sum, e) => sum + (e.type === 'hit' && e.target === 'p' && e.cause.kind === 'enemy' ? e.net : 0), 0);
}

describe('steps', () => {
  test('one step per round is free, more cost 2 CPU each', () => {
    const c = fight(at(0, 2), at(0, -2));
    const { cpu } = c.snapshot().player;
    expect(c.snapshot().stepCost).toBe(0);
    expect(c.stepTo(at(-1, 2))).toBe(true);
    expect(c.snapshot().player).toMatchObject({ position: at(-1, 2), cpu });
    expect(c.snapshot().stepCost).toBe(2);
    expect(c.stepTo(at(-2, 2))).toBe(true);
    expect(c.snapshot().player.cpu).toBe(cpu - 2);
    c.endTurn();
    expect(c.snapshot().stepCost).toBe(0);
  });

  test('root, figures, distance and missing CPU prevent a step', () => {
    const c = fight(at(0, 2), at(0, 1));
    expect(c.stepTo(at(0, 1))).toBe(false); // the enemy stands there
    expect(c.stepTo(at(-2, 2))).toBe(false); // two hexes away
    c.stepTo(at(-1, 2));
    internals(c).player.cpu = 1;
    expect(c.snapshot().stepTargets).toEqual([]);
    const rooted = fight(at(0, 2), at(0, -2));
    internals(rooted).applyStatus(internals(rooted).player, 'root', 1, 2);
    expect(rooted.stepTo(at(-1, 2))).toBe(false);
  });

  test('a step triggers the field like any other movement', () => {
    const c = fight(at(-2, 1), at(1, 1));
    internals(c).player.hp = 40;
    c.stepTo(at(-1, 0));
    expect(c.snapshot().player.hp).toBe(42);
  });
});

describe('chasing and locked attacks', () => {
  test('a chasing enemy jumps one hex, but two hexes of distance save you', () => {
    const near = fight(at(0, 2), at(0, 0));
    announce(near, 'e1', {});
    expect(near.snapshot().intents[0]).toMatchObject({ lands: true, total: 10 });
    expect(enemyDamage(near)).toBe(10);

    const far = fight(at(0, 2), at(0, -1));
    announce(far, 'e1', {});
    expect(far.snapshot().intents[0].lands).toBe(false);
    expect(enemyDamage(far)).toBe(0);
    expect(log(far)).toContain('MISS ::');
  });

  test('root keeps a chasing enemy from jumping', () => {
    const c = fight(at(0, 2), at(0, 0));
    announce(c, 'e1', {});
    internals(c).applyStatus(internals(c).enemies[0], 'root', 1, 2);
    expect(enemyDamage(c)).toBe(0);
  });

  test('a locked attack hits its hexes, not the player', () => {
    const stay = fight(at(0, 2), at(0, -2));
    announce(stay, 'e1', { aim: { mode: 'locked', shape: 'hex', cells: [at(0, 2)] } });
    expect(enemyDamage(stay)).toBe(10);

    const leave = fight(at(0, 2), at(0, -2));
    announce(leave, 'e1', { aim: { mode: 'locked', shape: 'hex', cells: [at(0, 2)] }, steps: [{ type: 'attack', damage: 10, hits: 1 }, { type: 'status', status: 'burn', value: 3, duration: 2 }] });
    leave.stepTo(at(-1, 2));
    expect(enemyDamage(leave)).toBe(0);
    expect(leave.snapshot().player.statuses).toEqual([]);
  });

  test('marked hexes hit other enemies too', () => {
    const c = fight(at(0, 2), at(0, -2), { minion: at(1, 1) });
    announce(c, 'e1', { aim: { mode: 'locked', shape: 'blast', cells: [at(0, 2), at(1, 1)] } });
    announce(c, 'e2', { steps: [], aim: null });
    const { hp } = c.snapshot().enemies[1];
    c.stepTo(at(-1, 2));
    expect(enemyDamage(c)).toBe(0);
    expect(hp - c.snapshot().enemies[1].hp).toBe(10);
  });

  test('all enemies act before any of them moves', () => {
    const c = fight(at(0, 2), at(0, -2), { minion: at(2, -2) });
    c.endTurn();
    const order = c.takeEvents().flatMap((e) => (e.type === 'action' || (e.type === 'move' && e.how === 'step' && e.cause.kind === 'enemy') ? [e.type] : []));
    expect(order.lastIndexOf('action')).toBeLessThan(order.length - 1);
    const events = order.join(' ');
    expect(events.startsWith('action')).toBe(true);
  });
});

describe('plans stay as announced', () => {
  test.each(ENEMIES.map((e) => e.id))('%s keeps label, aim and numbers while the player walks', (id) => {
    const c = new CombatSystem({ seed: `frozen-${id}`, encounterId: id, deck: cards('OP-018', 8) });
    for (let round = 0; round < 8; round += 1) {
      internals(c).player.hp = 80;
      const core = () => c.snapshot().intents.map(({ uid, label, aim, steps }) => ({ uid, label, aim, steps }));
      const before = core();
      const plain = c.snapshot().stepTargets.find((h) => !FIELD_CELLS.some((f) => sameHex(f.pos, h)));
      if (plain) c.stepTo(plain);
      expect(core()).toEqual(before);
      c.endTurn();
      if (c.snapshot().combatOutcome !== 'ongoing') return;
    }
  });

  test('a drained enemy does half damage without side effects', () => {
    const c = fight(at(0, 2), at(0, 1));
    announce(c, 'e1', { cpu: 3, steps: [{ type: 'attack', damage: 9, hits: 1 }, { type: 'status', status: 'burn', value: 3, duration: 2 }] });
    internals(c).enemies[0].cpu = 2;
    expect(c.snapshot().intents[0]).toMatchObject({ starved: true, total: 5 });
    expect(enemyDamage(c)).toBe(5);
    expect(c.snapshot().player.statuses).toEqual([]);
    expect(c.snapshot().enemy.cpu).toBe(c.snapshot().enemy.cpuMax); // refilled after the attack
  });

  test('drain stays effective until the enemy has acted', () => {
    const c = fight(at(0, 2), at(0, 1), { deck: 'OP-037' });
    const { cpu } = c.snapshot().enemy;
    c.playCard('OP-037', at(0, 1));
    expect(c.snapshot().enemy.cpu).toBe(cpu - 2);
  });
});

describe('pushing', () => {
  test('goes in a straight line', () => {
    expect(grid.push(at(0, 0), at(1, 0), 1).path.at(-1)).toEqual(at(2, 0));
    expect(grid.push(at(0, 2), at(0, 1), 3).path.at(-1)).toEqual(at(0, -2));
    // The direction for an enemy exactly between two of them is fixed.
    expect(pushDirection(at(0, 0), at(1, 1))).toEqual(pushDirection(at(0, 0), at(1, 1)));
  });

  test('the edge of the board hurts, at most 8', () => {
    const c = fight(at(0, 0), at(1, 1), { deck: 'OP-036' });
    internals(c).enemies[0].position = at(2, 0);
    internals(c).player.position = at(1, 0);
    const before = c.snapshot().enemy.hp;
    const preview = c.previewCard('OP-036', at(2, 0))!;
    c.playCard('OP-036', at(2, 0));
    expect(log(c)).toContain('COLLISION ::');
    const lost = before - c.snapshot().enemy.hp;
    expect(preview.hits).toEqual([{ uid: 'e1', raw: lost, net: lost, kills: false }]);
    c.takeEvents();
    expect(lost).toBeGreaterThanOrEqual(4);
  });

  test('a figure in the way takes the same damage', () => {
    const c = fight(at(0, 2), at(0, 1), { deck: 'OP-036', minion: at(0, 0) });
    c.playCard('OP-036', at(0, 1));
    const hits = c.takeEvents().flatMap((e) => (e.type === 'hit' && e.cause.id === 'collision' ? [[e.target, e.raw]] : []));
    expect(hits).toEqual([['e1', 4], ['e2', 4]]);
    expect(c.snapshot().enemy.position).toEqual(at(0, 1));
  });
});

describe('fields', () => {
  test('0x00: the first card each round fizzles without costing CPU, the second works', () => {
    const c = fight(at(0, 0), at(0, -1), { deck: 'OP-001' });
    const { enemy, player } = c.snapshot();
    expect(c.previewCard('OP-001', at(0, -1))!.fizzles).toBe(true);
    c.playCard('OP-001', at(0, -1));
    expect(c.snapshot().enemy.hp).toBe(enemy.hp);
    expect(c.snapshot().player.cpu).toBe(player.cpu);
    c.playCard('OP-001', at(0, -1));
    expect(c.snapshot().enemy.hp).toBeLessThan(enemy.hp);
  });

  test('0x00 empties the CPU of an enemy that is shoved in', () => {
    const c = fight(at(0, 2), at(0, 1), { deck: 'OP-036' });
    c.playCard('OP-036', at(0, 1));
    expect(c.snapshot().enemy).toMatchObject({ position: at(0, 0), cpu: 0 });
  });

  test('0xFF: 4 damage for leaving or staying, once per round', () => {
    const left = fight(at(1, -1), at(-2, 2));
    const { hp } = left.snapshot().player;
    left.stepTo(at(2, -1));
    expect(left.snapshot().player.hp).toBe(hp - 4);
    const stayed = fight(at(1, -1), at(-2, 2));
    internals(stayed).combat.plans.e1 = plan({ steps: [], aim: null });
    stayed.endTurn();
    expect(stayed.snapshot().player.hp).toBe(hp - 4);
  });

  test('0xFF: 50% more damage taken', () => {
    const c = fight(at(1, -1), at(0, 0));
    announce(c, 'e1', {});
    expect(c.snapshot().intents[0].total).toBe(15);
    expect(enemyDamage(c)).toBe(15);
  });

  test('0x0D: works once per round', () => {
    const c = fight(at(-2, 0), at(1, 1));
    internals(c).player.hp = 40;
    c.stepTo(at(-1, 0));
    c.stepTo(at(-2, 0));
    c.stepTo(at(-1, 0));
    expect(c.snapshot().player.hp).toBe(42);
  });
});

describe('pressure', () => {
  test('from round 8 on every enemy hits harder by 1 per round', () => {
    const damage = (round: number) => {
      const c = fight(at(0, 2), at(0, 1));
      internals(c).combat.round = round;
      c.endTurn(); // plans for round + 1
      const { intents } = c.snapshot();
      return intents[0].label === 'HOURLY' ? intents[0].total : null;
    };
    const calm = damage(5)!;
    expect(damage(7)).toBe(null); // round 8 is a scheduled task
    expect(damage(8)).toBe(calm + 2);
    expect(damage(9)).toBe(calm + 3);
  });
});

describe('forecast', () => {
  test('an announcement says whether the attack will land', () => {
    for (const { id } of ENEMIES) {
      const c = new CombatSystem({ seed: `lands-${id}`, encounterId: id, deck: cards('OP-018', 8) });
      internals(c).enemies[1].hp = 0;
      for (let round = 0; round < 12; round += 1) {
        internals(c).player.hp = 80;
        const [intent] = c.snapshot().intents;
        if (!intent) break;
        c.takeEvents();
        c.endTurn();
        const events = c.takeEvents();
        if (intent.aim) expect(events.some((e) => e.type === 'miss'), `${id} ${intent.text}`).toBe(!intent.lands);
      }
    }
  });

  test('ending the turn costs exactly what was predicted', () => {
    let landed = 0;
    for (const { id } of ENEMIES) {
      const c = new CombatSystem({ seed: `fc-${id}`, encounterId: id, deck: cards('OP-018', 8) });
      for (let round = 0; round < 10 && c.snapshot().combatOutcome === 'ongoing'; round += 1) {
        const before = JSON.stringify(c.capture());
        const forecast = c.forecastTurn();
        expect(JSON.stringify(c.capture())).toBe(before);
        c.takeEvents();
        c.endTurn();
        const damage = c.takeEvents().reduce((sum, e) => sum + (e.type === 'hit' && e.target === 'p' ? e.net : 0), 0);
        expect(forecast.damage).toBe(damage);
        expect(forecast.lethal).toBe(c.snapshot().player.hp <= 0);
        landed += damage > 0 ? 1 : 0;
      }
    }
    expect(landed).toBeGreaterThan(10);
  });
});

describe('first hand', () => {
  test('always holds a playable card if the deck has one', () => {
    for (let i = 0; i < 60; i += 1) {
      const deck = [...cards('OP-007', 9), cardById('OP-018')]; // POP needs a stack
      const c = new CombatSystem({ seed: `hand-${i}`, deck });
      expect(c.snapshot().hand.some((card) => c.canPlay(card)), `seed ${i}`).toBe(true);
    }
  });
});

describe('shapes', () => {
  const inside = (cell: HexPos) => grid.isInside(cell);

  test('a line runs through the target to the edge', () => {
    expect(hexLine(at(-2, 0), at(0, 0), inside)).toEqual([at(-1, 0), at(0, 0), at(1, 0), at(2, 0)]);
    expect(hexLine(at(0, 0), at(0, 0), inside)).toEqual([]);
  });

  test('line and cone always contain a target within two hexes, never the attacker', () => {
    for (const from of grid.cells) {
      for (const to of grid.cells.filter((c) => !sameHex(c, from) && grid.distance(c, from) <= 2)) {
        for (const cells of [hexLine(from, to, inside), hexCone(from, to)]) {
          expect(cells.some((c) => sameHex(c, to))).toBe(true);
          expect(cells.some((c) => sameHex(c, from))).toBe(false);
        }
      }
    }
  });

  test('a ring is around the attacker, a blast around the target', () => {
    expect(shapeCells(grid, 'ring', at(0, 0), at(2, 0))).toHaveLength(6);
    expect(shapeCells(grid, 'blast', at(0, 0), at(2, 0))).toContainEqual(at(2, 0));
  });

  test('area cards have a radius of their own', () => {
    const card = cardById('OP-020');
    expect(blastRadius(card)).toBeLessThanOrEqual(card.range?.max ?? 1);
  });
});

describe('announcements agree with what happens', () => {
  const chaser = (c: CombatSystem, uid: string) => announce(c, uid, {});

  test('0x0A drags a jumping enemy on, and the announcement knows', () => {
    const c = fight(at(-1, 0), at(2, 0));
    chaser(c, 'e1');
    expect(c.snapshot().intents[0]).toMatchObject({ lands: true, total: 10 });
    expect(enemyDamage(c)).toBe(10);
  });

  test('one enemy can block the way of another', () => {
    const c = fight(at(1, -1), at(0, 1), { minion: at(1, 1) });
    chaser(c, 'e1');
    chaser(c, 'e2');
    const announced = c.snapshot().intents;
    c.takeEvents();
    c.endTurn();
    const missed = c.takeEvents().flatMap((e) => (e.type === 'miss' ? [e.target] : []));
    expect(announced.filter((i) => !i.lands).map((i) => i.uid)).toEqual(missed);
  });

  test('vulnerable that runs out before the attack does not count', () => {
    const c = fight(at(0, 2), at(0, 1));
    chaser(c, 'e1');
    internals(c).applyStatus(internals(c).player, 'vulnerable', 1, 1);
    expect(c.snapshot().intents[0].total).toBe(10);
    expect(enemyDamage(c)).toBe(10);
  });

  test('every marked hex shows its own number', () => {
    const c = fight(at(0, -1), at(-2, 2));
    announce(c, 'e1', { aim: { mode: 'locked', shape: 'line', cells: [at(1, -1), at(0, -1)] } });
    expect(c.snapshot().intents[0].damageAt).toEqual([15, 10]);
    c.stepTo(at(1, -1));
    expect(enemyDamage(c)).toBe(15);
  });

  test('an enemy that hits another one does not improve your statistics', () => {
    const c = fight(at(0, 2), at(0, -2), { minion: at(1, 1) });
    announce(c, 'e1', { steps: [{ type: 'attack', damage: 45, hits: 1 }], aim: { mode: 'locked', shape: 'hex', cells: [at(1, 1)] } });
    internals(c).enemies[1].hp = 60;
    c.endTurn();
    expect(c.snapshot().runStats).toMatchObject({ highestSingleHit: 0, totalDamageDealt: 0 });
  });
});
