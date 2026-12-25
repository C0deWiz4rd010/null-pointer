import { describe, expect, test } from 'vitest';
import { RNG } from '../src/core/RNG';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ENEMIES, MAX_FORKS, MAX_LEAKS, MINIONS } from '../src/game/combat/enemies';
import type { EngineState } from '../src/game/combat/state';
import { BOARDS } from '../src/game/data/boards';
import { ENCOUNTERS } from '../src/game/data/encounters';
import { sameHex, type HexPos } from '../src/game/grid/HexGrid';
import { ACTS, generateRunPlan } from '../src/game/run/route';
import { describePlan } from '../src/ui/engineText';

const at = (q: number, r: number): HexPos => ({ q, r });

/** A fight against a group of an unlisted combination, changed before the first move. */
function group(ids: string[], change: (s: EngineState['combat']) => void = () => undefined, card = 'OP-001') {
  const c = new CombatSystem({ seed: 'group', deck: Array.from({ length: 6 }, () => cardById(card)) });
  const setup = c as unknown as { combat: { members: { id: string }[] } };
  setup.combat.members = ids.map((id) => ({ id }));
  c.reset();
  const state = c.capture();
  state.combat.zones = [];
  state.run.moduleId = 'ext4'; // no damage of its own
  state.combat.player.hp = state.combat.player.maxHp = 9999;
  change(state.combat);
  c.load(state);
  c.takeEvents();
  return c;
}

const living = (c: CombatSystem) => c.snapshot().enemies.filter((e) => e.hp > 0);
const nullFields = (c: CombatSystem) => c.snapshot().fieldCells.filter((z) => z.address === '0x00').map((z) => z.pos);

describe('encounters', () => {
  test('every entry is complete: known enemies, one to four figures, a leader of its tier', () => {
    const known = [...ENEMIES, ...MINIONS];
    expect(new Set(ENCOUNTERS.map((e) => e.id)).size).toBe(ENCOUNTERS.length);
    expect(ENCOUNTERS.filter((e) => e.tier === 'normal').length).toBeGreaterThanOrEqual(12);
    for (const { id, tier, members } of ENCOUNTERS) {
      expect(members.length, id).toBeLessThanOrEqual(4);
      for (const m of members) expect(known.some((e) => e.id === m.id), `${id}: ${m.id}`).toBe(true);
      expect(known.find((e) => e.id === members[0].id)?.tier, id).toBe(tier);
    }
    expect(new Set(ENCOUNTERS.map((e) => e.members.length))).toEqual(new Set([1, 2, 3, 4]));
  });

  test('no floor offers the same group twice', () => {
    for (let i = 0; i < 400; i += 1) {
      for (const { nodes } of generateRunPlan(new RNG(`s${i}:plan`), ENCOUNTERS)) {
        const ids = nodes.flatMap((n) => (n.inside ?? n).encounterId ?? []);
        expect(new Set(ids).size, `s${i}`).toBe(ids.length);
      }
    }
  });

  test('every act has fights, elites and a boss, and run plans respect the acts', () => {
    for (let i = 0; i < 40; i += 1) {
      const plan = generateRunPlan(new RNG(`acts-${i}`), ENCOUNTERS);
      expect(ENCOUNTERS.find((e) => e.id === plan[0].nodes[0].encounterId)?.opening).toBe(true);
      for (const floor of plan) {
        for (const node of floor.nodes.map((n) => n.inside ?? n).filter((n) => n.enemyId)) {
          const found = ENCOUNTERS.find((e) => e.id === node.encounterId);
          expect(found?.acts).toContain(floor.act);
          expect(found?.tier).toBe(node.type === 'fight' ? 'normal' : node.type);
          expect(found?.members[0].id).toBe(node.enemyId);
        }
      }
    }
    for (let act = 0; act < ACTS; act += 1) {
      for (const tier of ['normal', 'elite', 'boss']) expect(ENCOUNTERS.some((e) => e.tier === tier && e.acts.includes(act)), `${act} ${tier}`).toBe(true);
    }
  });

  test.each(ENCOUNTERS.map((e) => e.id))('%s starts and stays legal on every board', (encounterId) => {
    for (const { id: boardId } of BOARDS) {
      const c = new CombatSystem({ seed: 'legal', boardId, encounterId });
      const state = c.capture();
      state.combat.player.hp = state.combat.player.maxHp = 9999;
      c.load(state);
      expect(living(c)).toHaveLength(ENCOUNTERS.find((e) => e.id === encounterId)!.members.length);
      for (let round = 0; round < 9; round += 1) {
        const { player, grid } = c.snapshot();
        const spots = [player, ...living(c)].map((f) => f.position);
        expect(spots.every((p) => grid.isInside(p)), `${boardId}, round ${round}`).toBe(true);
        expect(new Set(spots.map((p) => grid.key(p))).size, `${boardId}, round ${round}`).toBe(spots.length);
        c.endTurn();
      }
    }
  });

  test('two enemies with action lists follow their own', () => {
    const c = group(['ssh-agent', 'ksoftirqd'], (s) => { s.player.position = at(0, 1); s.enemies[0].position = at(0, -1); s.enemies[1].position = at(1, 0); });
    const labels = () => c.snapshot().intents.map((i) => i.label);
    c.endTurn();
    expect(labels()).toEqual(['KEY_EXCHANGE', 'IRQ_STORM']);
    c.endTurn();
    expect(labels()).toEqual(['BRUTEFORCE', 'SOFTIRQ']);
  });
});

describe('proc.leak', () => {
  test('leaves a null field on the hex it walks off, three at most', () => {
    const c = group(['proc-leak'], (s) => { s.enemies[0].position = at(0, -2); s.enemies[0].hp = s.enemies[0].maxHp = 999; s.player.position = at(0, 2); });
    c.endTurn();
    expect(nullFields(c)).toContainEqual(at(0, -2));
    for (let i = 0; i < 12; i += 1) {
      const state = c.capture();
      state.combat.player.position = i % 2 ? at(0, 2) : at(0, -2);
      if (sameHex(state.combat.enemies[0].position, state.combat.player.position)) continue;
      c.load(state);
      c.endTurn();
      expect(nullFields(c).length).toBeLessThanOrEqual(MAX_LEAKS);
    }
    expect(nullFields(c).length).toBe(MAX_LEAKS);
  });

  test('does not overwrite special hexes, and leaks nothing when it is shoved', () => {
    const c = group(['proc-leak'], (s) => {
      s.zones = [{ address: '0x0D', pos: at(0, -2), description: '' }];
      s.enemies[0].position = at(0, -2);
    });
    c.endTurn();
    expect(c.snapshot().fieldCells.filter((z) => sameHex(z.pos, at(0, -2))).map((z) => z.address)).toEqual(['0x0D']);

    const shoved = group(['proc-leak'], (s) => { s.player.position = at(0, 1); s.enemies[0].position = at(0, 0); }, 'OP-036');
    shoved.playCard('OP-036', at(0, 0));
    expect(living(shoved)[0].position).not.toEqual(at(0, 0));
    expect(nullFields(shoved)).toEqual([]);
  });
});

describe('zombie.proc', () => {
  const kill = (s: EngineState['combat'], i: number) => { s.enemies[i].position = at(0, 1); s.enemies[i].hp = 1; };

  test('stands up two rounds later with half its HP, without a second reward', () => {
    const c = group(['cron-d', 'zombie-proc'], (s) => { kill(s, 1); s.player.position = at(0, 2); });
    c.playCard('OP-001', at(0, 1));
    expect(c.snapshot().runStats.enemiesDefeated).toBe(1);
    expect(c.snapshot().enemies[1]).toMatchObject({ hp: 0, timer: 2 });
    c.endTurn();
    expect(c.snapshot().enemies[1]).toMatchObject({ hp: 0, timer: 1 });
    c.endTurn();
    const back = c.snapshot().enemies[1];
    expect(back.hp).toBe(Math.round(back.maxHp / 2));
    expect(c.snapshot().intents.some((i) => i.uid === back.uid)).toBe(true);
    const state = c.capture();
    state.combat.enemies[1].hp = 1;
    state.combat.enemies[1].position = at(0, 1);
    state.combat.enemies[0].position = at(0, -2);
    state.combat.player.position = at(0, 2);
    c.load(state);
    c.playCard('OP-001', at(0, 1));
    expect(c.snapshot().enemies[1].hp).toBe(0);
    expect(c.snapshot().runStats.enemiesDefeated).toBe(1);
  });

  test('stays down when nobody else is left', () => {
    const c = group(['zombie-proc'], (s) => kill(s, 0));
    c.playCard('OP-001', at(0, 1));
    expect(c.snapshot().combatOutcome).toBe('victory');
    c.endTurn();
    expect(living(c)).toEqual([]);
  });

  test('takes the nearest free hex when somebody stands where it fell', () => {
    const c = group(['cron-d', 'zombie-proc'], (s) => { s.enemies[1].hp = 0; s.enemies[1].timer = 1; s.enemies[1].position = at(0, 2); s.player.position = at(0, 2); });
    c.endTurn();
    const { grid, player } = c.snapshot();
    expect(grid.distance(living(c)[1].position, player.position)).toBe(1);
  });
});

describe('fork.bomb', () => {
  test('copies itself with its current HP every three rounds, until three are alive', () => {
    const c = group(['fork-bomb'], (s) => { s.enemies[0].maxHp = 999; s.enemies[0].hp = 700; });
    const counts: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      counts.push(living(c).length);
      c.endTurn();
    }
    expect(counts.slice(0, 4)).toEqual([1, 1, 1, 2]);
    expect(Math.max(...counts)).toBe(MAX_FORKS);
    expect(living(c).every((e) => e.hp <= 700)).toBe(true);
    expect(new Set(c.snapshot().enemies.map((e) => e.uid)).size).toBe(c.snapshot().enemies.length);
  });

  test('announces the copy, and copies bring no reward', () => {
    const c = group(['fork-bomb'], (s) => { s.enemies[0].timer = 0; s.enemies[0].hp = 1; });
    const armed = c.capture();
    armed.combat.enemies[0].timer = 1;
    c.load(armed);
    c.endTurn();
    expect(c.snapshot().intents[0].label).toBe('FORK');
    c.endTurn();
    expect(living(c)).toHaveLength(2);
    const state = c.capture();
    state.combat.player.position = at(0, 2);
    state.combat.enemies[0].position = at(0, -2);
    state.combat.enemies[1].position = at(0, 1);
    c.load(state);
    c.playCard('OP-001', at(0, 1));
    expect(living(c)).toHaveLength(1);
    expect(c.snapshot().runStats.enemiesDefeated).toBe(0);
  });
});

describe('watchdog.d', () => {
  const strike = (dog: HexPos, change: (s: EngineState['combat']) => void = () => undefined) => {
    const c = group(['cron-d', 'watchdog-d'], (s) => { s.player.position = at(0, 2); s.enemies[0].position = at(0, 1); s.enemies[1].position = dog; change(s); });
    const before = c.snapshot().enemies[0].hp;
    c.playCard('OP-001', at(0, 1));
    return { c, lost: before - c.snapshot().enemies[0].hp };
  };

  test('halves blows on the enemy next to it, and only there', () => {
    const [near, far] = [strike(at(1, 0)), strike(at(0, -2))];
    expect(near.lost).toBe(Math.ceil(far.lost / 2));
    expect(near.c.snapshot().guarded).toEqual({ e1: 50 });
    expect(far.c.snapshot().guarded).toEqual({});
  });

  test('does not protect itself, nor from burn, nor once it is dead', () => {
    expect(strike(at(1, 0), (s) => { s.enemies[1].hp = 0; }).lost).toBe(strike(at(0, -2)).lost);
    const burning = group(['cron-d', 'watchdog-d'], (s) => {
      s.enemies[0].position = at(0, -2);
      s.enemies[1].position = at(0, -1);
      s.enemies[0].statuses = [{ kind: 'burn', value: 6, duration: 2 }];
    });
    const { hp } = burning.snapshot().enemies[0];
    burning.endTurn();
    expect(hp - burning.snapshot().enemies[0].hp).toBe(6);
  });

  test('runs back to whom it protects', () => {
    const c = group(['cron-d', 'watchdog-d'], (s) => { s.player.position = at(0, 2); s.enemies[0].position = at(0, -2); s.enemies[1].position = at(-2, 2); s.enemies[0].statuses = [{ kind: 'root', value: 1, duration: 9 }]; });
    for (let i = 0; i < 3; i += 1) c.endTurn();
    expect(c.snapshot().guarded).toEqual({ e1: 50 });
  });
});

describe('what groups announce', () => {
  test('a destroyed fork.bomb has no countdown left, so nothing says it returns', () => {
    const c = group(['ksoftirqd', 'fork-bomb'], (s) => {
      s.player.position = at(0, 2);
      s.enemies[0].position = at(0, -2);
      Object.assign(s.enemies[1], { position: at(0, 1), hp: 1 });
    });
    c.playCard('OP-001', at(0, 1));
    expect(c.snapshot().enemies[1]).toMatchObject({ hp: 0, timer: null });
  });

  test('marks count the vulnerable that an earlier enemy of the group adds', () => {
    let checked = 0;
    for (const board of BOARDS) {
      const c = new CombatSystem({ seed: 'marks', encounterId: 'split-brain', boardId: board.id });
      for (let i = 0; i < 6; i += 1) {
        const state = c.capture();
        state.run.moduleId = 'ext4';
        state.combat.player.hp = state.combat.player.maxHp = 9999;
        c.load(state);
        const { intents, player } = c.snapshot();
        for (const { aim, damageAt, lands, total } of intents) {
          const mark = aim?.mode === 'locked' ? aim.cells.findIndex((cell) => sameHex(cell, player.position)) : -1;
          if (mark === -1 || !lands || total === 0) continue;
          expect(damageAt[mark], `${board.id} round ${i + 1}`).toBe(total);
          checked += 1;
        }
        c.endTurn();
      }
    }
    expect(checked).toBeGreaterThan(3);
  });

  test('a guard on its way back does not claim to come closer', () => {
    const plan = { label: 'HEEL', kind: 'move', steps: [{ type: 'advance' }], aim: null, cpu: 0, starved: false, phaseTwo: false, advancesPattern: false } as const;
    expect(describePlan(plan)).toBe('HEEL: runs back to its ward');
  });
});
