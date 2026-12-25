import { describe, expect, test } from 'vitest';
import { cardById } from '../src/game/cards/cardById';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { GAME_EVENTS, cardPickOf } from '../src/game/data/events';
import { RELIC_LIBRARY, type RelicId } from '../src/game/data/relics';
import { edit } from './helpers';

const relic = (id: RelicId) => RELIC_LIBRARY.find((r) => r.id === id)!;

function fight(relics: RelicId[] = [], seed = 'rewards'): CombatSystem {
  const c = new CombatSystem({ seed, deck: Array.from({ length: 20 }, () => cardById('OP-001')), playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
  for (const id of relics) c.addRelic(relic(id));
  c.reset();
  return c;
}

/** One quiet round: nobody acts. */
function pass(c: CombatSystem): void {
  edit(c, (s) => { s.combat.enemySkipTurns = 1; });
  c.endTurn();
}

describe('relics of the bosses', () => {
  test('ROOT_SHELL: 2 more CPU, but no repair after a fight', () => {
    expect(fight(['root_shell']).snapshot().player.cpu).toBe(fight().snapshot().player.cpu + 2);
    const win = (ids: RelicId[]) => {
      const c = fight(ids);
      edit(c, (s) => { s.combat.player.hp = 30; s.combat.enemies = [{ ...s.combat.enemies[0], hp: 1, position: { q: 0, r: 0 } }]; });
      c.playCard('OP-001', c.snapshot().enemy.position);
      return c.snapshot().player.hp;
    };
    expect(win([])).toBeGreaterThan(30);
    expect(win(['root_shell'])).toBe(30);
  });

  test('OVERCOMMIT: 2 more cards each round, 2 HP from round 2 on, never the last one', () => {
    const c = fight(['overcommit']);
    expect(c.snapshot().hand).toHaveLength(7);
    const { hp } = c.snapshot().player;
    pass(c);
    expect(c.snapshot().hand).toHaveLength(7);
    expect(c.snapshot().player.hp).toBe(hp - 2);
    edit(c, (s) => { s.combat.player.hp = 1; });
    pass(c);
    expect(c.snapshot().player.hp).toBe(1);
  });

  test('BARE_METAL: 6 armor every round for 15 max HP', () => {
    const c = fight(['bare_metal']);
    expect(c.snapshot().player.maxHp).toBe(fight().snapshot().player.maxHp - 15);
    expect(c.snapshot().player.armor).toBe(6);
    pass(c);
    expect(c.snapshot().player.armor).toBe(6);
  });

  test('TAINTED_KERNEL: cards hit 2 harder, hits on the player 1 harder, burn stays as it is', () => {
    const dealt = (ids: RelicId[]) => {
      const c = fight(ids);
      const before = c.snapshot().enemy.hp;
      c.playCard('OP-001', c.snapshot().enemy.position);
      return before - c.snapshot().enemy.hp;
    };
    expect(dealt(['tainted_kernel'])).toBe(dealt([]) + 2);
    const burned = (ids: RelicId[]) => {
      const c = fight(ids);
      edit(c, (s) => { s.combat.player.statuses = [{ kind: 'burn', value: 4, duration: 1 }]; });
      const before = c.snapshot().player.hp;
      pass(c);
      return before - c.snapshot().player.hp;
    };
    expect(burned(['tainted_kernel'])).toBe(burned([]));
  });

  test('PREEMPT_RT: three free steps, one card less', () => {
    const c = fight(['preempt_rt']);
    expect(c.snapshot().hand).toHaveLength(4);
    const costs = [0, 1, 2, 3].map(() => {
      const cost = c.stepCost();
      c.stepTo(c.snapshot().stepTargets[0]);
      return cost;
    });
    expect(costs).toEqual([0, 0, 0, 2]);
  });

  test('GOLDEN_IMAGE upgrades the whole deck and ends the pay', () => {
    const c = fight(['golden_image']);
    expect(c.snapshot().deckContents.every((card) => card.id.endsWith('+'))).toBe(true);
    edit(c, (s) => { s.combat.enemies = [{ ...s.combat.enemies[0], hp: 1, position: { q: 0, r: 0 } }]; });
    c.playCard('OP-001+', c.snapshot().enemy.position);
    expect(c.snapshot().combatOutcome).toBe('victory');
    expect(c.snapshot().cycles).toBe(0);
  });

  test('GOLDEN_IMAGE costs 10 max HP', () => {
    expect(fight(['golden_image']).snapshot().player.maxHp).toBe(fight().snapshot().player.maxHp - 10);
  });

  test('HUGE_PAGES: 30 more max HP, one CPU missing in the first round only', () => {
    const plain = fight().snapshot().player;
    const c = fight(['huge_pages']);
    expect([c.snapshot().player.maxHp - plain.maxHp, c.snapshot().player.cpu - plain.cpu]).toEqual([30, -1]);
    pass(c);
    expect(c.snapshot().player.cpu).toBe(plain.cpu);
  });

  test('OPEN_PORT: 150 cycles at once, armor for the enemies', () => {
    const c = fight(['open_port']);
    expect(c.snapshot().cycles).toBe(fight().snapshot().cycles + 150);
    expect(c.snapshot().enemies.map((e) => e.armor)).toEqual(fight().snapshot().enemies.map((e) => e.armor + 3));
  });

  test('a relic that another one has switched off is never offered', () => {
    const offered = (owned: RelicId, tier: 'normal' | 'boss') => {
      const c = fight([owned]);
      if (tier === 'boss') edit(c, (s) => { s.combat.members = [{ id: 'kernel-panic' }]; });
      const ids = Array.from({ length: 150 }, () => (tier === 'boss' ? c.getDraftItems().flatMap((i) => (i.kind === 'relic' ? [i.relic.id] : [])) : [c.getRandomAvailableRelic()?.id]));
      return new Set(ids.flat());
    };
    expect(offered('root_shell', 'normal')).not.toContain('heat_sink');
    expect(offered('golden_image', 'normal')).not.toContain('data_miner');
    expect(offered('golden_image', 'boss')).not.toContain('open_port');
    expect(offered('bare_metal', 'boss')).toContain('open_port');
  });

  test('a boss leaves three of its own relics, an elite one rare relic, others never offer boss relics', () => {
    const c = new CombatSystem({ seed: 'tiers' });
    c.selectModule('netfilter');
    const reward = (tier: 'elite' | 'boss') => {
      const plan = c.snapshot().route.plan;
      const floor = plan.findIndex((f) => f.nodes.some((n) => n.type === tier));
      const node = plan[floor].nodes.find((n) => n.type === tier)!;
      edit(c, (s) => { s.combat.members = [{ id: node.enemyId! }]; });
      return c.getDraftItems().flatMap((i) => (i.kind === 'relic' ? [i.relic.tier] : []));
    };
    expect(reward('boss')).toEqual(['boss', 'boss', 'boss']);
    expect(reward('elite')).toEqual(['rare']);
    for (let i = 0; i < 30; i += 1) expect(c.getRandomAvailableRelic()?.tier).not.toBe('boss');
  });
});

describe('events', () => {
  test('none repeats before all others were seen, not even after loading', () => {
    let c = new CombatSystem({ seed: 'events' });
    c.selectModule('ext4');
    const seen: string[] = [];
    for (let i = 0; i < GAME_EVENTS.length; i += 1) {
      seen.push(c.drawEvent().id);
      const save = c.serializeRun();
      c = new CombatSystem({ seed: 'x' });
      expect(c.restoreRun(save)).toBe(true);
    }
    expect(new Set(seen).size).toBe(GAME_EVENTS.length);
    expect(() => c.drawEvent()).not.toThrow();
  });

  test('every choice does something, and one is always open', () => {
    for (const ev of GAME_EVENTS) {
      expect(ev.choices.every((c) => c.effects.length > 0), ev.id).toBe(true);
      expect(ev.choices.some((c) => !c.requiresCycles && !cardPickOf(c)), ev.id).toBe(true);
    }
  });

  test('a second run on the same engine draws the same events as a fresh one', () => {
    const draw = (c: CombatSystem) => {
      c.setSeed('daily');
      c.selectModule('ext4');
      return Array.from({ length: 5 }, () => c.drawEvent().id);
    };
    const c = new CombatSystem({ seed: 'first' });
    c.selectModule('ext4');
    for (let i = 0; i < 4; i += 1) c.drawEvent();
    expect(draw(c)).toEqual(draw(new CombatSystem({ seed: 'other' })));
  });

  test('no upgrade is sold that the deck has no room for', () => {
    const c = fight();
    const upgrades = (n: number) => ({ key: 'A' as const, label: '', sub: '', effects: Array.from({ length: n }, () => ({ type: 'upgradeRandomCard' as const })) });
    expect(c.canChoose(upgrades(2))).toBe(true);
    edit(c, (s) => { s.run.deck = s.run.deck.map((card, i) => (i === 0 ? card : { ...cardById('OP-001+'), uid: card.uid })); });
    expect(c.canChoose(upgrades(1))).toBe(true);
    expect(c.canChoose(upgrades(2))).toBe(false);
  });

  test('more max HP says that it also heals', () => {
    const c = new CombatSystem({ seed: 'outcomes' });
    c.selectModule('netfilter');
    expect(c.applyEventEffects([{ type: 'maxHp', value: 9 }])).toEqual([{ kind: 'maxHp', value: 9 }, { kind: 'hp', value: 9 }]);
    for (const ev of GAME_EVENTS) for (const choice of ev.choices) for (const e of choice.effects) if (e.type === 'maxHp' && e.value > 0) expect(choice.sub).toContain(`restore ${e.value} HP`);
  });

  test('outcomes tell what really happened', () => {
    const c = new CombatSystem({ seed: 'outcomes' });
    c.selectModule('netfilter');
    const max = c.snapshot().player.maxHp;
    edit(c, (s) => { s.combat.player.hp = max - 5; });
    expect(c.applyEventEffects([{ type: 'heal', value: 25 }])).toEqual([{ kind: 'hp', value: 5 }]);
    expect(c.applyEventEffects([{ type: 'maxHp', value: -6 }])).toEqual([{ kind: 'maxHp', value: -6 }]);
    expect(c.snapshot().player).toMatchObject({ hp: max - 6, maxHp: max - 6 });
    const size = c.snapshot().deckSize;
    const card = c.snapshot().deckContents[0];
    expect(c.applyEventEffects([{ type: 'copyCard' }], card.id)).toMatchObject([{ kind: 'card', card: { id: card.id } }]);
    expect(c.snapshot().deckSize).toBe(size + 1);
  });
});
