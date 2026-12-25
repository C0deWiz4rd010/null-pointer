import { describe, expect, test } from 'vitest';
import { burnTicks, burnTotal } from '../src/game/combat/burn';
import { cardById } from '../src/game/cards/cardById';
import { CARD_LIBRARY, startingDeckForModule } from '../src/game/cards/CardLibrary';
import { upgradeCard } from '../src/game/cards/upgrades';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ENEMIES, MINIONS, PATTERN_ENEMIES, SCRIPTED_ENEMIES } from '../src/game/combat/enemies';
import { drainNeeded } from '../src/game/combat/enemyPlans';
import type { FighterState } from '../src/game/combat/state';
import type { HexPos } from '../src/game/grid/HexGrid';
import { MODULES } from '../src/game/run/modules';
import { setLang } from '../src/i18n';
import { cardDescription } from '../src/i18n/content';

interface Engine {
  player: FighterState;
  enemies: FighterState[];
  run: { moduleId: string };
  applyStatus(target: FighterState, kind: string, value: number, duration: number): void;
}
const engine = (c: CombatSystem) => c as unknown as Engine;
const cards = (id: string, n = 5) => Array.from({ length: n }, () => cardById(id));

/** Player and main enemy side by side, nobody else near, no module damage. */
function duel(deck = cards('OP-018'), encounterId = 'dockerd', enemyStart: HexPos = { q: 0, r: 1 }) {
  const c = new CombatSystem({ seed: 'q', encounterId, deck, playerStart: { q: 0, r: 2 }, enemyStart });
  engine(c).run.moduleId = 'ext4';
  engine(c).enemies.slice(1).forEach((e) => { e.hp = 0; });
  return c;
}
const burnOf = (f: { statuses: Array<{ kind: string; value: number; duration: number }> }) => f.statuses.find((s) => s.kind === 'burn');

describe('burn', () => {
  test('deals its strength, then halves until nothing is left', () => {
    const c = duel();
    const e = engine(c);
    e.applyStatus(e.enemies[0], 'burn', 6, 1);
    const lost: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const { hp } = c.snapshot().enemy;
      c.endTurn();
      lost.push(hp - c.snapshot().enemy.hp);
    }
    expect(lost).toEqual([6, 3, 1, 0]);
    expect(burnOf(c.snapshot().enemy)).toBeUndefined();
  });

  test('adds up in strength and always knows how many ticks are left', () => {
    const c = duel();
    const e = engine(c);
    e.applyStatus(e.enemies[0], 'burn', 3, 1);
    e.applyStatus(e.enemies[0], 'burn', 3, 9);
    expect(burnOf(c.snapshot().enemy)).toMatchObject({ value: 6, duration: 3 });
    c.endTurn();
    expect(burnOf(c.snapshot().enemy)).toMatchObject({ value: 3, duration: 2 });
  });

  test('works the same on the player', () => {
    const c = duel();
    const e = engine(c);
    e.enemies[0].position = { q: 0, r: -2 }; // too far away to hit
    e.applyStatus(e.player, 'burn', 5, 1);
    const { hp } = c.snapshot().player;
    c.endTurn();
    expect(hp - c.snapshot().player.hp).toBe(5);
    expect(burnOf(c.snapshot().player)?.value).toBe(2);
  });

  test('its totals match what the ticks add up to', () => {
    expect([0, 1, 2, 3, 6].map(burnTicks)).toEqual([0, 1, 2, 2, 3]);
    expect([0, 1, 2, 3, 6].map(burnTotal)).toEqual([0, 1, 3, 4, 10]);
  });

  test('cards name its strength and never a number of turns', () => {
    for (const card of CARD_LIBRARY) {
      const burn = card.effects.find((e) => e.status === 'burn');
      if (!burn) continue;
      expect(burn.duration, card.id).toBeUndefined();
      expect(card.description, card.id).toContain(`Burn ${burn.value}`);
      expect(card.description, card.id).not.toMatch(/turns/);
    }
  });
});

describe('the stack', () => {
  test('LOOP uses up one entry after its blow, also when upgraded', () => {
    for (const loop of [cardById('OP-045'), upgradeCard(cardById('OP-045'))]) {
      const c = duel([cardById('OP-048'), loop, ...cards('OP-018', 3)]);
      c.playCard('OP-048'); // 3 entries
      const { hp } = c.snapshot().enemy;
      c.playCard(loop.id, { q: 0, r: 1 });
      expect(hp - c.snapshot().enemy.hp).toBe(3 * loop.effects[0].value);
      expect(c.snapshot().playerStackCount).toBe(2);
    }
  });

  test('LOOP still hits once with an empty stack', () => {
    const c = duel(cards('OP-045'));
    const { hp } = c.snapshot().enemy;
    c.playCard('OP-045', { q: 0, r: 1 });
    expect(hp - c.snapshot().enemy.hp).toBe(3);
    expect(c.snapshot().playerStackCount).toBe(0);
  });

  test('an overflow hits you and every enemy next to you, nobody else', () => {
    const c = duel(cards('OP-048'));
    const e = engine(c);
    e.enemies[1].hp = 30;
    e.enemies[1].position = { q: 0, r: -2 };
    e.player.stackCount = 7;
    e.player.armor = 0;
    const before = c.snapshot();
    c.playCard('OP-048');
    const after = c.snapshot();
    expect(before.player.hp - after.player.hp).toBe(20);
    expect(before.enemy.hp - after.enemy.hp).toBe(20);
    expect(after.enemies[1].hp).toBe(30);
    expect(after.playerStackCount).toBe(0);
  });
});

describe('draining CPU', () => {
  const need = (cpu: number, cost: number) => cpu - cost + 1;

  test('3 to 5 weaken every listed action', () => {
    for (const enemy of PATTERN_ENEMIES) {
      for (const action of [...(enemy.pattern ?? []), ...(enemy.pattern2 ?? [])]) {
        if (!action.cpu) continue;
        expect(need(enemy.cpu, action.cpu), `${enemy.id} ${action.label}`).toBeGreaterThanOrEqual(3);
        expect(need(enemy.cpu, action.cpu), `${enemy.id} ${action.label}`).toBeLessThanOrEqual(5);
      }
    }
    for (const minion of MINIONS) expect(need(minion.cpu, minion.minion!.cpu), minion.id).toBeLessThanOrEqual(5);
  });

  test.each(SCRIPTED_ENEMIES.map((e) => e.id))('3 to 5 weaken whatever %s announces, in both phases', (id) => {
    const seen = new Set<string>();
    for (const half of [false, true]) {
      const c = duel(cards('OP-018'), id);
      const e = engine(c);
      e.player.maxHp = e.player.hp = 9999;
      if (half) e.enemies[0].hp = Math.floor(e.enemies[0].maxHp / 2);
      for (let round = 0; round < 12; round += 1) {
        c.endTurn();
        e.player.statuses = [];
        const snap = c.snapshot();
        const plan = snap.intents[0];
        if (plan.cpu === 0) continue;
        seen.add(plan.label);
        expect(drainNeeded(plan, snap.enemy), plan.label).toBeGreaterThanOrEqual(3);
        expect(drainNeeded(plan, snap.enemy), plan.label).toBeLessThanOrEqual(5);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  test('exactly the shown amount weakens the action, one less does not', () => {
    const c = duel(cards('OP-018'), 'ssh-agent');
    c.endTurn();
    const e = engine(c);
    const { cpu } = e.enemies[0];
    const n = drainNeeded(c.snapshot().intents[0], c.snapshot().enemy);
    expect(n).toBeGreaterThan(0);
    e.enemies[0].cpu = cpu - n + 1;
    expect(c.snapshot().intents[0].starved).toBe(false);
    e.enemies[0].cpu = cpu - n;
    expect(c.snapshot().intents[0].starved).toBe(true);
    expect(drainNeeded(c.snapshot().intents[0], c.snapshot().enemy)).toBe(0);
  });

  test('every enemy can pay for what it does', () => {
    for (const enemy of ENEMIES) expect(enemy.cpu, enemy.id).toBeGreaterThanOrEqual(4);
  });
});

describe('melee and ranged', () => {
  const single = (id: string) => cardById(id).effects.filter((e) => e.type === 'damage' && !e.condition).reduce((sum, e) => sum + e.value, 0);

  test('eight cards need contact and hit harder for it', () => {
    for (const id of ['OP-001', 'OP-006', 'OP-036', 'OP-052', 'EX-022', 'EX-036', 'EX-024', 'EX-037']) {
      expect(cardById(id).range, id).toEqual({ min: 1, max: 1 });
    }
    expect(single('OP-001')).toBeGreaterThan(single('OP-046'));
  });

  test('six cards need distance and are blocked by contact', () => {
    for (const id of ['OP-016', 'OP-046', 'SC-036', 'SC-032', 'EX-027', 'EX-023']) {
      expect(cardById(id).range, id).toEqual({ min: 2, max: 4 });
      const c = duel(cards(id));
      engine(c).player.cpu = 9;
      expect(c.targetsOf(cardById(id)), id).toEqual([]);
      engine(c).enemies[0].position = { q: 0, r: 0 };
      expect(c.targetsOf(cardById(id)), id).toEqual([{ q: 0, r: 0 }]);
    }
  });

  test('both languages name the same numbers', () => {
    const numbers = (text: string) => (text.match(/\d+/g) ?? []).sort();
    setLang('de');
    const german = CARD_LIBRARY.map((card) => [card, cardDescription(card)] as const);
    setLang('en');
    for (const [card, text] of german) expect(numbers(text), card.id).toEqual(numbers(card.description));
  });

  test('no card for contact calls itself ranged', () => {
    for (const card of CARD_LIBRARY) if (card.target === 'enemy' && card.range?.max === 1) expect(card.tags, card.id).not.toContain('ranged');
  });
});

describe('texts of upgraded cards', () => {
  const german = (id: string) => {
    setLang('de');
    const text = cardDescription(upgradeCard(cardById(id)));
    setLang('en');
    return text;
  };

  test.each([
    ['OP-013', ['3', '4'], ['3', '4']],
    ['OP-042', ['3', '4'], ['3', '4']],
    ['OP-038', ['1', '2'], ['1', '2']],
    ['OP-041', ['1', '2'], ['1', '2']],
    ['OP-045', ['4', '4', '1'], ['4', '4', '1']],
    ['OP-050', ['3', '3', '2'], ['3', '3', '2']],
    ['EX-021', ['9'], ['9']],
    ['EX-036', ['13', '5', '9'], ['13', '5', '9']],
    ['EX-049', ['3', '2'], ['3', '2']],
    ['NF-1', ['3', '2'], ['3', '2']],
    ['NF-3', ['5', '4'], ['5', '4']],
    ['BP-2', ['2'], ['2']],
    ['HP-4', ['5'], ['5']],
    ['DP-023', ['4', '3', '2'], ['4', '3', '2']],
  ])('%s+ names what it does, number by number', (id, en, de) => {
    const tail = (text: string) => (text.match(/\d+/g) ?? []).slice(-en.length);
    expect(tail(upgradeCard(cardById(id)).description), 'en').toEqual(en);
    expect(tail(german(id)), 'de').toEqual(de);
  });

  test('both languages agree on every upgraded card', () => {
    const numbers = (text: string) => (text.match(/\d+/g) ?? []).sort();
    for (const card of CARD_LIBRARY) {
      if (upgradeCard(card) !== card) expect(numbers(german(card.id)), card.id).toEqual(numbers(upgradeCard(card).description));
    }
  });
});

describe('CPU of the modules', () => {
  test('every module can pay for every card', () => {
    for (const card of CARD_LIBRARY) expect(card.cost, card.id).toBeLessThanOrEqual(Math.min(...MODULES.map((m) => m.cpu)));
  });

  test('the dearest hand of a starting deck always costs more than a round gives', () => {
    for (const mod of MODULES) {
      const costs = startingDeckForModule(mod.id).map((c) => c.cost).sort((a, b) => b - a);
      const dearest = costs.slice(0, mod.id === 'nvidia' ? 6 : 5).reduce((sum, c) => sum + c, 0);
      expect(dearest, mod.id).toBeGreaterThan(mod.cpu);
    }
  });
});
