import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { FIELD_CELLS, type FighterState } from '../src/game/combat/state';
import { cardById } from '../src/game/cards/cardById';
import { PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { RELIC_LIBRARY } from '../src/game/data/relics';
import type { HexPos } from '../src/game/grid/HexGrid';
import { RNG } from '../src/core/RNG';
import { TOTAL_FLOORS, generateRunPlan } from '../src/game/run/RunPlan';

interface Internals {
  player: FighterState;
  enemies: FighterState[];
  combat: { round: number };
  run: { moduleId: string };
  applyStatus(target: FighterState, kind: string, value: number, duration: number, owner: string): void;
}
const internals = (c: CombatSystem) => c as unknown as Internals;
const cards = (id: string, n = 5) => Array.from({ length: n }, () => cardById(id));
const field = (address: string): HexPos => ({ ...FIELD_CELLS.find((f) => f.address === address)!.pos });
const relic = (id: string) => RELIC_LIBRARY.find((r) => r.id === id)!;
const log = (c: CombatSystem) => c.snapshot().log.join('|');

/** Boss and player next to each other on plain hexes; the minion is parked out of the way. */
function duel(encounterId: string, deck = cards('OP-018'), player: HexPos = { q: 0, r: 2 }, boss: HexPos = { q: 0, r: 1 }) {
  const c = new CombatSystem({ seed: 'rules', encounterId, deck, playerStart: player, enemyStart: boss });
  internals(c).run.moduleId = 'ext4'; // no netfilter damage between rounds
  internals(c).enemies[1].position = { q: 2, r: -2 };
  return c;
}

describe('enemy armor', () => {
  test('protects the enemy during your turn and is gone at its next turn', () => {
    const c = duel('dockerd');
    c.endTurn(); // CONTAIN: +8 armor
    expect(c.snapshot().enemy.armor).toBe(8);
    c.endTurn(); // EXEC
    expect(c.snapshot().enemy.armor).toBe(0);
  });

  test('no longer absorbs the burn tick and also expires on a skipped turn', () => {
    const c = duel('dockerd');
    c.endTurn();
    const e = internals(c);
    e.applyStatus(e.enemies[0], 'burn', 3, 2, 'enemy');
    (c as unknown as { combat: { enemySkipTurns: number } }).combat.enemySkipTurns = 1;
    const hp = c.snapshot().enemy.hp;
    c.endTurn();
    expect(hp - c.snapshot().enemy.hp).toBe(3);
    expect(c.snapshot().enemy.armor).toBe(0);
  });

  test('is erased when the enemy is pushed onto 0x7F', () => {
    const c = duel('dockerd', cards('OP-036', 7), { q: 2, r: 0 }, { q: 0, r: 1 });
    internals(c).enemies[0].armor = 20;
    c.playCard('OP-036', { q: 0, r: 1 });
    const { enemy } = c.snapshot();
    expect(enemy.position).toEqual(field('0x7F'));
    expect(enemy.armor).toBe(0);
  });
});

describe('statuses', () => {
  test('regen ticks for its full duration', () => {
    const c = new CombatSystem({ seed: 'regen', encounterId: 'heap-warden', deck: cards('DP-023', 7), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: -2 } });
    c.applyEventDamage(30);
    const e = internals(c);
    e.enemies.forEach((en) => e.applyStatus(en, 'root', 1, 9, 'enemy'));
    const hp = c.snapshot().player.hp;
    c.playCard('DP-023'); // regen 3 for 3 turns
    for (let i = 0; i < 4; i += 1) c.endTurn();
    expect(c.snapshot().player.hp).toBe(hp + 9);
    expect(c.snapshot().player.statuses).toEqual([]);
  });

  test('regen does not revive a player who burned to death', () => {
    const c = duel('cron-d');
    const e = internals(c);
    e.enemies.forEach((en) => { en.cpu = 0; en.cpuMax = 0; });
    e.applyStatus(e.player, 'burn', 50, 3, 'player');
    e.applyStatus(e.player, 'regen', 5, 3, 'player');
    e.player.hp = 10;
    c.endTurn();
    expect(c.snapshot().player.hp).toBe(0);
    expect(c.snapshot().combatOutcome).toBe('defeat');
  });

  test('root holds minions too, and the intent says so', () => {
    const c = duel('cron-d');
    const e = internals(c);
    const minion = e.enemies[1];
    const from = { ...minion.position };
    e.applyStatus(minion, 'root', 1, 2, 'enemy');
    expect(c.snapshot().intents[1].text).toContain('ROOTED');
    c.endTurn();
    expect(minion.position).toEqual(from);
  });
});

describe('dead enemies', () => {
  test('are not hit, counted or moved again', () => {
    const c = duel('cron-d', cards('OP-036'));
    c.addRelic(relic('core_dump'));
    const e = internals(c);
    const minion = e.enemies[1];
    minion.position = { q: 1, r: 1 };
    minion.hp = 1;
    const cycles = c.snapshot().cycles;
    c.playCard('OP-036', { q: 1, r: 1 }); // damage kills, the push must do nothing
    expect(minion.position).toEqual({ q: 1, r: 1 });
    c.endTurn();
    expect(c.snapshot().runStats.enemiesDefeated).toBe(1);
    expect(c.snapshot().cycles).toBe(cycles + 4);
  });

  test('an area card with two hits kills a target only once', () => {
    const twice = { ...cardById('OP-020'), effects: [{ type: 'damage' as const, value: 5 }, { type: 'damage' as const, value: 5 }] };
    const c = duel('cron-d', Array.from({ length: 5 }, () => twice));
    const e = internals(c);
    e.enemies[1].position = { q: 1, r: 1 };
    e.enemies[1].hp = 1;
    c.playCard('OP-020', { q: 0, r: 1 });
    expect(c.snapshot().runStats.enemiesDefeated).toBe(1);
  });
});

describe('announced turns', () => {
  const root = (c: CombatSystem) => internals(c).applyStatus(internals(c).enemies[0], 'root', 1, 3, 'enemy');
  const far = (id: string) => duel(id, cards('OP-018'), { q: 0, r: 2 }, { q: 0, r: -2 });

  test('kernel.panic announces the walk instead of an attack', () => {
    expect(far('kernel-panic').snapshot().intents[0].kind).toBe('move');
    expect(far('kernel-panic').snapshot().intents[0].text).toContain('ADVANCE');
  });

  test.each(['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...PATTERN_ENEMIES.map((e) => e.id)])('%s announces ROOTED when it cannot walk', (id) => {
    const c = far(id);
    root(c);
    if (c.snapshot().intents[0].kind === 'defend') return; // buffs itself from afar
    expect(c.snapshot().intents[0].text).toContain('ROOTED');
  });

  test('armor that shield break will deny is not promised', () => {
    const c = duel('dockerd');
    const e = internals(c);
    expect(c.snapshot().intents[0].text).toContain('gain 8 armor');
    e.applyStatus(e.enemies[0], 'shieldBreak', 1, 2, 'enemy');
    expect(c.snapshot().intents[0].text).toContain('armor denied');
    expect(c.snapshot().intents[0].kind).toBe('defend');
  });

  test('a rooted kernel.panic does not log a move', () => {
    const c = far('kernel-panic');
    root(c);
    c.endTurn();
    expect(log(c)).not.toContain('kernel.panic ADVANCE');
  });

  test('a rooted cron.d still announces its scheduled task', () => {
    const c = far('cron-d');
    root(c);
    internals(c).combat.round = 3;
    c.endTurn();
    expect(c.snapshot().intents[0].text).toContain('SCHEDULED_TASK');
  });

  test('heap.warden knows that vulnerable runs out before its turn', () => {
    const c = duel('heap-warden');
    c.endTurn(); // SCAN: vulnerable for 2 turns
    c.endTurn(); // QUARANTINE; vulnerable has one turn left
    const announced = c.snapshot().intents[0].text;
    c.endTurn();
    expect(announced).toContain('SCAN');
    expect(log(c)).toContain('SCAN');
  });

  test('the phase after the burn tick is announced', () => {
    const c = duel('kernel-panic');
    const e = internals(c);
    e.enemies[0].hp = Math.floor(e.enemies[0].maxHp / 2) + 2;
    e.applyStatus(e.enemies[0], 'burn', 5, 2, 'enemy');
    const announced = Number(/(\d+) damage/.exec(c.snapshot().intents[0].text)![1]);
    c.endTurn();
    expect(log(c)).toContain(`kernel.panic ESCALATE :: ${announced} damage`);
  });
});

describe('cards and relics', () => {
  test('BIT_FLIP pays its bonus only if the target already had a status', () => {
    const c = duel('cron-d', cards('EX-026'));
    const hp = () => c.snapshot().enemy.hp;
    const start = hp();
    c.playCard('EX-026', { q: 0, r: 1 });
    expect(start - hp()).toBe(3);
    const second = hp();
    c.playCard('EX-026', { q: 0, r: 1 });
    expect(second - hp()).toBe(8);
  });

  test('an armed multiplier waits for the next damage card', () => {
    const c = duel('cron-d', [cardById('OP-012'), cardById('OP-018'), ...cards('OP-001', 3)]);
    c.playCard('OP-012');
    c.playCard('OP-018'); // no damage: keeps the trigger
    const hp = c.snapshot().enemy.hp;
    c.playCard('OP-001', { q: 0, r: 1 });
    expect(hp - c.snapshot().enemy.hp).toBe(8);
  });

  test('the newest multiplier applies first, older ones wait', () => {
    const c = duel('cron-d', [cardById('SC-025'), ...cards('OP-001', 4)]);
    const e = internals(c);
    e.player.cpu = 9;
    (c as unknown as { combat: { pendingTriggers: unknown[] } }).combat.pendingTriggers.push({ kind: 'damageMultiplier', value: 1.5 }); // bpf passive
    c.playCard('SC-025'); // ×3
    const hit = () => { const hp = c.snapshot().enemy.hp; c.playCard('OP-001', { q: 0, r: 1 }); return hp - c.snapshot().enemy.hp; };
    expect([hit(), hit(), hit()]).toEqual([12, 6, 4]);
  });

  test('previews compare with the living enemy, like the card itself', () => {
    const c = duel('cron-d', cards('OP-031'));
    const e = internals(c);
    e.enemies[0].hp = 0;
    e.player.hp = 20;
    const announced = c.previewCard('OP-031')!.heal;
    c.playCard('OP-031');
    expect(announced).toBe(12);
    expect(c.snapshot().player.hp).toBe(32);
  });

  test('MEMORY_LEAK grants one more CPU every round', () => {
    const c = new CombatSystem({ seed: 'leak' });
    const before = c.snapshot().player.cpuMax;
    c.addRelic(relic('memory_leak'));
    c.reset();
    expect(c.snapshot().player.cpu).toBe(before + 1);
    c.endTurn();
    expect(c.snapshot().player.cpu).toBe(before + 1);
  });
});

describe('deck size', () => {
  test('0x7F deletes at most one card per combat', () => {
    const c = duel('cron-d', cards('OP-001', 9), field('0x7F'), { q: -2, r: 2 });
    c.playCard('OP-001', { q: -2, r: 2 });
    c.playCard('OP-001', { q: -2, r: 2 });
    expect(c.snapshot().deckSize).toBe(8);
    c.reset();
    internals(c).enemies[0].position = { q: -2, r: 2 };
    c.playCard('OP-001', { q: -2, r: 2 });
    expect(c.snapshot().deckSize).toBe(7);
  });

  test('0x7F leaves a minimal deck alone', () => {
    const c = duel('cron-d', cards('OP-001', 6), field('0x7F'), { q: -2, r: 2 });
    c.playCard('OP-001', { q: -2, r: 2 });
    expect(c.snapshot().deckSize).toBe(6);
  });

  test('0x7F judges the hex you stood on when you played the card', () => {
    const c = duel('cron-d', cards('OP-015', 9), { q: -1, r: 2 }, { q: 2, r: -1 });
    c.playCard('OP-015', field('0x7F'));
    expect(c.snapshot().player.position).toEqual(field('0x7F'));
    expect(c.snapshot().deckSize).toBe(9);
  });

  test('the shop neither offers nor performs removal from a minimal deck', () => {
    const small = new CombatSystem({ seed: 'shop', deck: cards('OP-001', 6) });
    expect(small.openShop().some((i) => i.kind === 'remove')).toBe(false);

    const c = new CombatSystem({ seed: 'shop', deck: cards('OP-001', 7) });
    c.addCycles(500);
    const at = c.openShop().findIndex((i) => i.kind === 'remove');
    expect(at).toBeGreaterThanOrEqual(0);
    (c as unknown as { run: { deck: unknown[] } }).run.deck.pop();
    expect(c.buyShopItem(at, 'OP-001').ok).toBe(false);
    expect(c.snapshot().cycles).toBe(500);
  });
});

describe('route', () => {
  const enemies = [{ id: 'n1', tier: 'normal' as const }, { id: 'n2', tier: 'normal' as const }, { id: 'e1', tier: 'elite' as const }];

  test('no shop on the second floor, where nobody can afford anything', () => {
    for (let i = 0; i < 400; i += 1) {
      const plan = generateRunPlan(new RNG(`route-${i}`), enemies);
      expect(plan).toHaveLength(TOTAL_FLOORS);
      const types = plan[1].nodes.map((n) => n.type);
      expect(types).not.toContain('shop');
      const special = types.filter((t) => t !== 'fight' && t !== 'elite');
      expect(new Set(special).size).toBe(special.length);
      expect(types.some((t) => t === 'fight' || t === 'elite')).toBe(true);
    }
  });
});
