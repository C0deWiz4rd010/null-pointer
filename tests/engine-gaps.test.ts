import { describe, expect, test } from 'vitest';
import { RNG } from '../src/core/RNG';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { FIELD_CELLS } from '../src/game/combat/state';
import { cardById } from '../src/game/cards/cardById';
import type { HexPos } from '../src/game/grid/HexGrid';
import { HexGrid, sameHex } from '../src/game/grid/HexGrid';
import { PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { MINION_POOLS, generateRunPlan } from '../src/game/run/RunPlan';

interface Internals {
  enemies: Array<{ hp: number; maxHp: number; cpu: number; armor: number; position: HexPos }>;
}
const internals = (c: CombatSystem) => c as unknown as Internals;

const fieldPos = (address: string): HexPos => {
  const cell = FIELD_CELLS.find((f) => f.address === address);
  if (!cell) throw new Error(`no field ${address}`);
  return { ...cell.pos };
};
const bossHex = (c: CombatSystem) => ({ ...c.snapshot().enemy.position });
const five = (id: string) => Array.from({ length: 5 }, () => cardById(id));

describe('field zones', () => {
  test('0xFF OVERFLOW adds 50% damage', () => {
    const hit = (playerStart: HexPos) => {
      const c = new CombatSystem({ seed: 'f', deck: five('OP-001'), playerStart, enemyStart: { q: 1, r: -2 } });
      const before = c.snapshot().enemy.hp;
      c.playCard('OP-001', bossHex(c));
      return before - c.snapshot().enemy.hp;
    };
    expect(hit({ q: 2, r: -2 })).toBe(4); // neutral hex next to the boss
    expect(hit(fieldPos('0xFF'))).toBe(6);
  });

  test('0xFF OVERFLOW burns the player each round', () => {
    const c = new CombatSystem({ seed: 'f', deck: five('OP-018'), playerStart: fieldPos('0xFF'), enemyStart: { q: -2, r: 2 } });
    const before = c.snapshot().player.hp;
    c.endTurn();
    expect(c.snapshot().log.join('|')).toContain('Field 0xFF OVERFLOW :: -10 HP');
    expect(before - c.snapshot().player.hp).toBeGreaterThanOrEqual(10);
  });

  test('0x80 HIGH BIT doubles card costs', () => {
    const c = new CombatSystem({ seed: 'f', deck: five('OP-001'), playerStart: fieldPos('0x80'), enemyStart: { q: 0, r: -2 } });
    const cpu = c.snapshot().player.cpu;
    c.playCard('OP-001', bossHex(c));
    expect(cpu - c.snapshot().player.cpu).toBe(2);
  });

  test('0x00 NULL PTR makes roughly a quarter of the cards fail', () => {
    let fails = 0;
    const trials = 120;
    for (let i = 0; i < trials; i += 1) {
      const c = new CombatSystem({ seed: `null-${i}`, deck: five('OP-001'), playerStart: fieldPos('0x00'), enemyStart: { q: 0, r: -1 } });
      c.playCard('OP-001', bossHex(c));
      if (c.snapshot().log.some((l) => l.includes('NULL PTR fault'))) fails += 1;
    }
    expect(fails).toBeGreaterThan(trials * 0.12);
    expect(fails).toBeLessThan(trials * 0.4);
  });

  test('0x7F DEL permanently deletes the card that was just played', () => {
    const play = (playerStart: HexPos) => {
      const deck = Array.from({ length: 7 }, () => cardById('OP-001'));
      const c = new CombatSystem({ seed: 'f', deck, playerStart, enemyStart: { q: -1, r: 0 } });
      const before = c.snapshot().deckSize;
      c.playCard('OP-001', bossHex(c));
      return before - c.snapshot().deckSize;
    };
    expect(play({ q: -2, r: 1 })).toBe(0);
    expect(play(fieldPos('0x7F'))).toBe(1);
  });

  test('entering 0x0D heals and pushes enemies away', () => {
    const c = new CombatSystem({ seed: 'f', deck: five('OP-015'), playerStart: { q: -2, r: 1 }, enemyStart: { q: 0, r: -1 } });
    c.applyEventDamage(10);
    const hp = c.snapshot().player.hp;
    c.playCard('OP-015', fieldPos('0x0D'));
    expect(c.snapshot().player.hp).toBe(hp + 2);
    expect(c.snapshot().log.join('|')).toContain('Field 0x0D CR');
  });

  test('entering 0x0A grants CPU', () => {
    const c = new CombatSystem({ seed: 'f', deck: five('OP-015'), playerStart: { q: 1, r: 1 }, enemyStart: { q: -2, r: 0 } });
    const cpu = c.snapshot().player.cpu;
    c.playCard('OP-015', fieldPos('0x0A'));
    // JMP costs 1 and the field refunds 1.
    expect(c.snapshot().player.cpu).toBe(cpu);
  });
});

describe('status effects', () => {
  test('burn deals damage each turn and expires after its duration', () => {
    const c = new CombatSystem({ seed: 's', deck: five('OP-002'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    c.playCard('OP-002', bossHex(c)); // damage 4 + burn 2 for 2 turns
    expect(c.snapshot().enemy.statuses.find((s) => s.kind === 'burn')?.duration).toBe(2);
    const hpAfterHit = c.snapshot().enemy.hp;
    c.endTurn();
    expect(c.snapshot().enemy.hp).toBeLessThan(hpAfterHit);
    expect(c.snapshot().enemy.statuses.find((s) => s.kind === 'burn')?.duration).toBe(1);
    c.endTurn();
    expect(c.snapshot().enemy.statuses.some((s) => s.kind === 'burn')).toBe(false);
  });

  test('regen heals the player at the start of the next turn (deterministic)', () => {
    const c = new CombatSystem({ seed: 'r', deck: five('DP-023'), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: -2 } });
    c.applyEventDamage(20);
    const hp = c.snapshot().player.hp;
    c.playCard('DP-023'); // regen 3 for 3 turns
    c.endTurn(); // the boss is far away and only moves
    expect(c.snapshot().player.hp).toBe(hp + 3);
  });

  test('root blocks movement cards', () => {
    const c = new CombatSystem({ seed: 'root', deck: five('OP-015'), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: -2 } });
    // snapshot() hands out copies, so the status has to be applied to the engine's own player object.
    const engine = c as unknown as { player: unknown; applyStatus: (...a: unknown[]) => void };
    engine.applyStatus(engine.player, 'root', 1, 2, 'player');
    expect(c.snapshot().playability['OP-015'].canPlay).toBe(false);
  });
});

describe('enemy phase two', () => {
  const ids = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...PATTERN_ENEMIES.map((e) => e.id)];

  test.each(ids)('%s switches to phase two below half HP', (id) => {
    const c = new CombatSystem({ seed: `p2-${id}`, encounterId: id, deck: five('OP-001'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    const boss = internals(c).enemies[0];
    boss.hp = Math.floor(boss.maxHp * 0.5) + 2;
    expect(c.snapshot().enemy.phaseTwo).toBeFalsy();
    c.playCard('OP-001', bossHex(c));
    expect(c.snapshot().enemy.phaseTwo).toBe(true);
    expect(c.snapshot().log.join('|')).toContain('PHASE 2');
  });
});

describe('enemy behaviour', () => {
  test('gc.daemon sweeps the stack, but not when its CPU is drained', () => {
    const run = (drain: boolean) => {
      const deck = [cardById('OP-006'), cardById('OP-037'), cardById('OP-037'), cardById('OP-037'), cardById('OP-018')];
      const c = new CombatSystem({ seed: 'gc', encounterId: 'gc-daemon', deck, playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
      c.playCard('OP-006', bossHex(c)); // stack 1
      if (drain) for (let i = 0; i < 3; i += 1) c.playCard('OP-037', bossHex(c)); // 3 x -2 CPU
      c.endTurn();
      return c.snapshot();
    };
    const normal = run(false);
    expect(normal.log.join('|')).toContain('gc.daemon sweeps');
    expect(normal.playerStackCount).toBe(0);
    const starved = run(true);
    expect(starved.log.join('|')).not.toContain('gc.daemon sweeps');
    expect(starved.log.join('|')).toContain('gc.daemon corrupts');
  });

  test('phase-two gc.daemon makes you discard a card', () => {
    const deck = [cardById('OP-006'), ...five('OP-018').slice(0, 4)];
    const c = new CombatSystem({ seed: 'gc2', encounterId: 'gc-daemon', deck, playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    internals(c).enemies[0].hp = 30;
    c.playCard('OP-006', bossHex(c));
    c.endTurn();
    expect(c.snapshot().log.join('|')).toContain('gc.daemon frenzied');
  });

  test('kernel.panic escalates with the round number', () => {
    const c = new CombatSystem({ seed: 'kp', encounterId: 'kernel-panic', deck: five('OP-018'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    const loss = () => {
      const hp = c.snapshot().player.hp;
      c.endTurn();
      return hp - c.snapshot().player.hp;
    };
    const first = loss();
    c.endTurn();
    const third = loss();
    expect(third).toBeGreaterThan(first);
  });

  test.each(['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...PATTERN_ENEMIES.map((e) => e.id)])(
    '%s: the announced attack matches the damage actually dealt',
    (id) => {
      const c = new CombatSystem({ seed: `intent-${id}`, encounterId: id, deck: five('OP-018'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
      const snap = c.snapshot();
      if (snap.enemyIntentKinds[0] !== 'attack') return; // first move is a buff, debuff or heal
      const m = /(?:(\d+)x)?(\d+) (?:damage|dmg)/.exec(snap.enemyIntent);
      expect(m, snap.enemyIntent).not.toBeNull();
      const expected = Number(m?.[1] ?? 1) * Number(m?.[2]);
      c.endTurn();
      expect(snap.player.hp - c.snapshot().player.hp).toBe(expected);
    },
  );
});

describe('stack, area and conditions', () => {
  test('pushing more than 8 entries overflows for 20 damage and flushes the stack', () => {
    const c = new CombatSystem({ seed: 'st', deck: five('EX-029'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    const hp = c.snapshot().player.hp;
    c.playCard('EX-029', bossHex(c));
    c.playCard('EX-029', bossHex(c));
    expect(c.snapshot().playerStackCount).toBe(8);
    c.playCard('EX-029', bossHex(c));
    expect(c.snapshot().playerStackCount).toBe(0);
    expect(c.snapshot().log.join('|')).toContain('STACK OVERFLOW');
    expect(hp - c.snapshot().player.hp).toBe(20);
  });

  test('POP converts the whole stack into burst damage', () => {
    const deck = [cardById('OP-048'), cardById('OP-007'), ...five('OP-018').slice(0, 3)];
    const c = new CombatSystem({ seed: 'pop', deck, playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    c.playCard('OP-048'); // PUSHA: 3 entries
    const before = c.snapshot().enemy.hp;
    c.playCard('OP-007', bossHex(c));
    expect(before - c.snapshot().enemy.hp).toBe(12);
    expect(c.snapshot().playerStackCount).toBe(0);
  });

  test('area cards hit every enemy in range, and can target your own hex', () => {
    const c = new CombatSystem({ seed: 'aoe', deck: five('OP-020'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    c.selectCard('OP-020');
    expect(c.snapshot().validTargetHexes.some((h) => sameHex(h, { q: 0, r: 1 }))).toBe(true);
    const [boss, minion] = c.snapshot().enemies;
    c.playCard('OP-020', bossHex(c));
    const after = c.snapshot().enemies;
    expect(after[0].hp).toBeLessThan(boss.hp);
    expect(after[1].hp).toBeLessThan(minion.hp);
  });

  test('conditions look at the enemy you target, not at the boss', () => {
    const play = (target: 'boss' | 'minion') => {
      const c = new CombatSystem({ seed: 'cond', deck: five('OP-026'), playerStart: { q: -1, r: 0 }, enemyStart: { q: 1, r: -2 } });
      internals(c).enemies[1].cpu = 0; // JZ: +8 damage if the target has 0 CPU
      const enemy = c.snapshot().enemies[target === 'boss' ? 0 : 1];
      c.playCard('OP-026', { ...enemy.position });
      return enemy.hp - c.snapshot().enemies[target === 'boss' ? 0 : 1].hp;
    };
    expect(play('minion')).toBe(12);
    expect(play('boss')).toBe(4);
  });

  test('HP-below conditions trigger only when you are weak', () => {
    const hit = (weak: boolean) => {
      const c = new CombatSystem({ seed: 'last', deck: five('EX-039'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
      if (weak) c.applyEventDamage(c.snapshot().player.maxHp - 20);
      const before = c.snapshot().enemy.hp;
      c.playCard('EX-039', bossHex(c));
      return before - c.snapshot().enemy.hp;
    };
    expect(hit(false)).toBe(5);
    expect(hit(true)).toBe(14);
  });

  test('stack-size conditions unlock bonus draws', () => {
    const handAfter = (withStack: boolean) => {
      const deck = [cardById('OP-048'), cardById('OP-051'), ...five('OP-018').slice(0, 3), ...five('OP-018')];
      const c = new CombatSystem({ seed: 'leave', deck, playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: -2 } });
      if (withStack) c.playCard('OP-048');
      const before = c.snapshot().hand.length;
      c.playCard('OP-051');
      return c.snapshot().hand.length - before;
    };
    expect(handAfter(false)).toBe(-1);
    expect(handAfter(true)).toBe(1); // -1 for the card, +2 drawn
  });
});

describe('run flow', () => {
  test('exhaust cards leave the deck for good', () => {
    const c = new CombatSystem({ seed: 'ex', deck: five('SC-030'), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: -2 } });
    const deck = c.snapshot().deckSize;
    c.playCard('SC-030');
    expect(c.snapshot().deckSize).toBe(deck - 1);
    expect(c.snapshot().log.join('|')).toContain('EXHAUSTED');
  });

  test('defeat ends the combat and freezes the state', () => {
    const c = new CombatSystem({ seed: 'lose', deck: five('OP-018'), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    c.applyEventDamage(c.snapshot().player.maxHp); // clamps to 1 HP
    for (let i = 0; i < 6 && c.snapshot().combatOutcome === 'ongoing'; i += 1) c.endTurn();
    expect(c.snapshot().combatOutcome).toBe('defeat');
    const frozen = JSON.stringify([c.snapshot().round, c.snapshot().player.hp, c.snapshot().hand.length]);
    c.endTurn();
    c.playCard('OP-018');
    expect(JSON.stringify([c.snapshot().round, c.snapshot().player.hp, c.snapshot().hand.length])).toBe(frozen);
  });

  test('victory awards cycles exactly once and the last floor is a boss', () => {
    const c = new CombatSystem({ seed: 'win' });
    c.selectModule('ext4');
    internals(c).enemies.forEach((e) => { e.hp = 0; });
    c.endTurn();
    const cycles = c.snapshot().cycles;
    expect(c.snapshot().combatOutcome).toBe('victory');
    expect(cycles).toBeGreaterThan(0);
    c.endTurn();
    expect(c.snapshot().cycles).toBe(cycles);
  });

  test('walking all floors ends on the final boss', () => {
    const c = new CombatSystem({ seed: 'walk' });
    c.selectModule('ext4');
    let last = c.snapshot();
    for (let i = 0; i < 20 && last.encounterNumber < last.maxEncounters; i += 1) {
      const idx = Math.max(0, last.nextChoices.findIndex((n) => n.enemyId));
      c.enterNode(idx);
      last = c.snapshot();
    }
    expect(last.encounterNumber).toBe(last.maxEncounters);
    expect(last.nodeType).toBe('boss');
    expect(last.nextChoices).toEqual([]);
  });
});

describe('RNG', () => {
  test('shuffle keeps every element, does not mutate the input and is seeded', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const copy = [...input];
    const a = new RNG('seed').shuffle(input);
    expect(input).toEqual(copy);
    expect([...a].sort((x, y) => x - y)).toEqual(copy);
    expect(new RNG('seed').shuffle(input)).toEqual(a);
    expect(new RNG('other').shuffle(input)).not.toEqual(a);
  });

  test('pick returns members and throws on empty input', () => {
    const rng = new RNG('p');
    for (let i = 0; i < 50; i += 1) expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    expect(() => rng.pick([])).toThrow();
  });

  test('int is inclusive on both ends and float stays below 1', () => {
    const rng = new RNG('bounds');
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      const v = rng.int(3, 6);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(6);
      seen.add(v);
      const f = rng.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(rng.int(7, 7)).toBe(7);
  });
});

describe('hex grid edge cases', () => {
  const grid = new HexGrid(2);

  test('has 19 cells; corners have 3 neighbours and the centre 6', () => {
    expect(grid.cells).toHaveLength(19);
    expect(grid.neighbors({ q: 0, r: 0 })).toHaveLength(6);
    expect(grid.neighbors({ q: 2, r: -2 })).toHaveLength(3);
    expect(grid.isInside({ q: 3, r: 0 })).toBe(false);
  });

  test('distance is symmetric and zero only for the same hex', () => {
    for (const a of grid.cells) {
      for (const b of grid.cells) {
        expect(grid.distance(a, b)).toBe(grid.distance(b, a));
        expect(grid.distance(a, b) === 0).toBe(sameHex(a, b));
      }
    }
  });

  test('pushing at the border stops at the edge', () => {
    const edge = { q: 2, r: -2 };
    expect(grid.pushPath({ q: 1, r: -1 }, edge, 3).at(-1)).toEqual(edge);
  });

  test('a push can be blocked by occupied hexes', () => {
    const target = { q: 0, r: -1 };
    const free = grid.pushPath({ q: 0, r: 0 }, target, 1).at(-1)!;
    expect(sameHex(free, target)).toBe(false);
    const blocked = grid.neighbors(target).filter((n) => grid.distance({ q: 0, r: 0 }, n) > 1);
    expect(grid.pushPath({ q: 0, r: 0 }, target, 1, blocked).at(-1)).toEqual(target);
  });

  test('stepToward gives up when every neighbour is blocked', () => {
    const from = { q: 0, r: 0 };
    expect(grid.stepToward(from, { q: 2, r: -2 }, grid.neighbors(from))).toEqual(from);
  });

  test('reachable respects the step limit and blocked hexes', () => {
    const origin = { q: 0, r: 0 };
    expect(grid.reachable(origin, 1)).toHaveLength(6);
    expect(grid.reachable(origin, 0)).toEqual([]);
    const wall = grid.neighbors(origin);
    expect(grid.reachable(origin, 3, wall)).toEqual([]);
    expect(grid.reachable(origin, 1, [wall[0]])).toHaveLength(5);
  });
});

describe('minion variety', () => {
  const plan = (seed: string) => generateRunPlan(new RNG(`${seed}:plan`), PATTERN_ENEMIES);
  const combatNodes = (seed: string) => plan(seed).flatMap((f) => f.nodes).filter((n) => n.enemyId);

  test('every combat node names a minion from its act pool, deterministically', () => {
    for (const f of plan('mv')) {
      for (const n of f.nodes.filter((x) => x.enemyId)) expect(MINION_POOLS[f.act]).toContain(n.minionId);
    }
    expect(combatNodes('mv')).toEqual(combatNodes('mv'));
    expect(new Set(combatNodes('a').concat(combatNodes('b'), combatNodes('c')).map((n) => n.minionId)).size).toBeGreaterThan(1);
  });

  test('later acts bring different minions with their own attack', () => {
    const c = new CombatSystem({ seed: 'mv' });
    (c as unknown as { startCombatNode(n: unknown, a: number): void }).startCombatNode({ type: 'fight', enemyId: PATTERN_ENEMIES[0].id, minionId: 'fork-bomb' }, 2);
    const snap = c.snapshot();
    const minion = snap.enemies[1];
    expect(minion.name).toBe('fork.bomb');
  });
});

describe('DEL field', () => {
  test('the deleted card is also gone from the discard pile', () => {
    const c = new CombatSystem({ seed: 'del', deck: Array.from({ length: 7 }, () => cardById('OP-001')), playerStart: fieldPos('0x7F'), enemyStart: { q: 0, r: 1 } });
    const before = c.snapshot();
    c.playCard('OP-001', bossHex(c));
    const after = c.snapshot();
    expect(after.deckContents.length).toBe(before.deckContents.length - 1);
    expect(after.discardPileCount).toBe(0);
  });
});

describe('draft reroll', () => {
  test('costs rise per reroll, reset with a new draft, and need enough cycles', () => {
    const c = new CombatSystem({ seed: 'rr' });
    c.applyEventEffects([{ type: 'cycles', value: 60 }]);
    c.getDraftItems();
    expect(c.draftRerollCost()).toBe(25);
    expect(c.rerollDraft()).toHaveLength(3);
    expect(c.snapshot().cycles).toBe(35);
    expect(c.draftRerollCost()).toBe(40);
    expect(c.rerollDraft()).toBeNull();
    expect(c.snapshot().cycles).toBe(35);
    c.getDraftItems();
    expect(c.draftRerollCost()).toBe(25);
  });
});
