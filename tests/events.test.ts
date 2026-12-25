import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { applyEvent, type EventView, type GameEvent } from '../src/game/combat/events';
import { MODULES } from '../src/game/run/modules';
import { playCombat, simulateRun } from '../src/game/sim/simulate';

/** What events describe, with cards reduced to their uid. */
function project(view: EventView) {
  const uids = (pile: EventView['hand']) => pile.map((c) => c.uid);
  return { round: view.round, player: view.player, enemies: view.enemies, draw: uids(view.drawPile), hand: uids(view.hand), discard: uids(view.discardPile) };
}

/** Checks after every engine command that the old state plus its events gives the new state. */
class CheckedCombat extends CombatSystem {
  checked = 0;
  seen: GameEvent[] = [];

  private check(command: () => void): void {
    const shown = this.capture().combat;
    this.takeEvents();
    command();
    const events = this.takeEvents();
    for (const e of events) applyEvent(shown, e);
    expect(project(shown)).toEqual(project(this.capture().combat));
    this.checked += 1;
    this.seen.push(...events);
  }

  override playCard(ref: string, hex?: { q: number; r: number }): void { this.check(() => super.playCard(ref, hex)); }
  override endTurn(): void { this.check(() => super.endTurn()); }
}

const fight = (id: string, encounterId = 'cron-d') => {
  const c = new CombatSystem({ seed: 'ev', encounterId, deck: Array.from({ length: 7 }, () => cardById(id)), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: 1 } });
  c.takeEvents();
  return c;
};

describe('events', () => {
  test('old state + events = new state, over whole runs with every module', () => {
    const types = new Set<string>();
    const ruleNames = new Set<string>(); // 'setup' belongs to the opening only
    const watch = (c: CheckedCombat) => {
      expect(c.checked).toBeGreaterThan(3);
      expect(c.seen.map((e) => e.seq)).toEqual([...c.seen.map((e) => e.seq)].sort((a, b) => a - b));
      c.seen.forEach((e) => types.add(e.type));
      c.seen.forEach((e) => { if (e.cause.kind === 'rule' && e.cause.id !== 'repair') ruleNames.add(e.cause.id); });
    };
    for (const mod of MODULES) {
      for (let i = 0; i < 6; i += 1) {
        const c = new CheckedCombat();
        simulateRun(mod.id, `events-${i}`, undefined, c);
        watch(c);
      }
    }
    // The bot rarely lives to see the last boss break the board.
    const last = new CheckedCombat({ seed: 'last', encounterId: 'kernel-panic' });
    const { enemies, player } = last as unknown as { enemies: Array<{ hp: number; maxHp: number }>; player: { hp: number; maxHp: number } };
    enemies[0].hp = enemies[0].maxHp / 2;
    player.hp = player.maxHp = 400;
    last.takeEvents();
    playCombat(last);
    watch(last);
    expect(ruleNames).toEqual(new Set(['turn', 'end', 'collision', 'fall']));
    for (const t of ['card', 'hit', 'heal', 'move', 'armor', 'cpu', 'status', 'statuses', 'cards', 'shuffle', 'field', 'phase', 'death', 'round', 'enemyPhase', 'action', 'end', 'stack', 'plan', 'miss']) {
      expect([...types], t).toContain(t);
    }
  });

  test('a hit reports raw, blocked and net damage, who did it and why', () => {
    const c = fight('OP-001');
    (c as unknown as { enemies: Array<{ armor: number }> }).enemies[0].armor = 3;
    const hpBefore = c.snapshot().enemy.hp;
    c.playCard('OP-001', { q: 0, r: 1 });
    const hit = c.takeEvents().find((e) => e.type === 'hit');
    expect(hit).toMatchObject({ target: 'e1', actor: 'p', cause: { kind: 'card', id: 'OP-001' }, raw: 6, blocked: 3, net: 3, hitIndex: 0, hpAfter: hpBefore - 3, armorAfter: 0 });
  });

  test('burn damage has no actor and names the status', () => {
    const c = fight('OP-001');
    (c as unknown as { applyStatus(...a: unknown[]): void; enemies: unknown[] }).applyStatus((c as unknown as { enemies: unknown[] }).enemies[0], 'burn', 3, 2);
    c.endTurn();
    expect(c.takeEvents().find((e) => e.type === 'hit')).toMatchObject({ target: 'e1', actor: null, cause: { kind: 'status', id: 'burn' }, net: 3 });
  });

  test('movement names every hex on the way', () => {
    const c = fight('OP-001');
    (c as unknown as { enemies: Array<{ position: unknown }> }).enemies[1].position = { q: 2, r: -2 };
    c.endTurn();
    const move = c.takeEvents().find((e) => e.type === 'move' && e.target === 'e2');
    expect(move).toMatchObject({ actor: 'e2', how: 'step' });
    expect(move?.type === 'move' && move.path[0]).toEqual({ q: 2, r: -2 });
  });

  test('the fight ends with exactly one end event', () => {
    const c = fight('OP-001');
    for (const e of (c as unknown as { enemies: Array<{ hp: number }> }).enemies) e.hp = Math.min(e.hp, 1);
    (c as unknown as { enemies: Array<{ hp: number }> }).enemies[1].hp = 0;
    c.playCard('OP-001', { q: 0, r: 1 });
    c.playCard('OP-001', { q: 0, r: 1 });
    c.endTurn();
    const events = c.takeEvents();
    expect(events.filter((e) => e.type === 'end')).toMatchObject([{ outcome: 'victory' }]);
    expect(events.findIndex((e) => e.type === 'death')).toBeLessThan(events.findIndex((e) => e.type === 'end'));
  });
});
