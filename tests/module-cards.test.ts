import { describe, expect, test } from 'vitest';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { cardById } from '../src/game/cards/cardById';
import { upgradeCard } from '../src/game/cards/upgrades';
import { CombatSystem, HAND_LIMIT, HEAP_SLOTS } from '../src/game/combat/CombatSystem';
import type { CombatState, FighterState } from '../src/game/combat/state';
import type { HexPos } from '../src/game/grid/HexGrid';
import { MODULES } from '../src/game/run/modules';
import { setLang } from '../src/i18n';
import { cardDescription } from '../src/i18n/content';
import { edit } from './helpers';

interface Internals {
  player: FighterState;
  enemies: FighterState[];
  combat: CombatState;
  run: { moduleId: string };
  applyStatus(target: FighterState, kind: string, value: number, duration: number, owner: string): void;
  applyDamage(target: FighterState, amount: number): void;
}
const inside = (c: CombatSystem) => c as unknown as Internals;
const ME: HexPos = { q: 0, r: 1 };
const FOE: HexPos = { q: 0, r: 0 };

/** A plain board, the enemy next to the player with plenty of HP, and these cards in hand. */
function fight(moduleId: string, ids: string[], { others = [] as HexPos[], foe = FOE } = {}) {
  const c = new CombatSystem({ seed: 'module-cards', encounterId: 'dockerd', deck: ids.map(cardById), playerStart: ME, enemyStart: foe });
  const i = inside(c);
  i.run.moduleId = moduleId;
  i.combat.zones = []; i.combat.walls = [];
  i.combat.pendingTriggers = [];
  i.enemies.length = 1 + others.length;
  i.enemies.forEach((e, n) => { e.position = { ...(n === 0 ? foe : others[n - 1]) }; e.hp = 90; e.maxHp = 90; e.armor = 0; e.cpu = 4; });
  i.player.cpu = 9; i.player.cpuMax = 9; i.player.armor = 0;
  c.takeEvents();
  return { c, i, foe: i.enemies[0], me: i.player };
}
const hand = (c: CombatSystem) => c.snapshot().hand.map((card) => card.id);
const FILL = ['OP-001', 'OP-001', 'OP-001', 'OP-001'];

describe('who gets which card', () => {
  test('every module has five cards of its own, and nobody else is ever offered them', () => {
    for (const { id } of MODULES) {
      expect(CARD_LIBRARY.filter((c) => c.module === id), id).toHaveLength(5);
      for (let n = 0; n < 40; n += 1) {
        const c = new CombatSystem();
        c.setSeed(`pool-${n}`);
        c.selectModule(id);
        const cards = c.getDraftItems().flatMap((item) => (item.kind === 'card' ? [item.card] : []));
        expect(cards.filter((card) => card.module === id), `${id} ${n}`).toHaveLength(1);
        expect(cards.every((card) => !card.module || card.module === id)).toBe(true);
        for (const item of c.openShop()) if (item.kind === 'card') expect(item.card.module ?? id).toBe(id);
        for (const rarity of ['common', 'uncommon', 'rare']) expect(c.getRandomCardByRarity(rarity)?.module ?? id).toBe(id);
      }
    }
  });
});

describe('module cards', () => {
  test('iptables -I sets a rule on a free hex, conntrack counts the rules, iptables -Z fires them', () => {
    const { c, me, foe, i } = fight('netfilter', ['NF-1', 'NF-3', 'NF-4', 'OP-001', 'OP-001', 'OP-001']);
    const spots = c.targetsOf(cardById('NF-1'));
    expect(spots).not.toContainEqual(FOE);
    expect(spots).not.toContainEqual(ME);
    c.playCard('NF-1', { q: 1, r: 0 });
    expect(c.snapshot().drops).toEqual([{ q: 1, r: 0 }]);
    c.playCard('NF-3');
    expect(me.armor).toBe(7);
    c.playCard('NF-4');
    expect(foe.hp).toBe(81);
    expect(c.snapshot().drops).toEqual([]);
    expect(i.combat.discardPile.map((x) => x.id)).toEqual(['NF-1', 'NF-3', 'NF-4']);
  });

  test('TARPIT reaches everybody next to the hex with everything it does', () => {
    const { c, i } = fight('netfilter', ['NF-5'], { others: [{ q: 1, r: 0 }] });
    c.playCard('NF-5', FOE);
    for (const e of i.enemies) {
      expect(e.hp).toBe(83);
      expect(e.cpu).toBe(1);
      expect(e.statuses.map((s) => s.kind)).toContain('root');
    }
  });

  test('commit hits with the armor and keeps it, fallocate doubles it up to 20', () => {
    const { c, me, foe } = fight('ext4', ['FS-1', 'FS-5', 'FS-5']);
    me.armor = 12;
    c.playCard('FS-1', FOE);
    expect(foe.hp).toBe(78);
    c.playCard('FS-5');
    expect(me.armor).toBe(24);
    c.playCard('FS-5');
    expect(me.armor).toBe(44);
  });

  test('snapshot gives back what the last enemy phase took, 8 at most', () => {
    const { c, me, i } = fight('ext4', ['FS-3', 'FS-3']);
    me.hp = 40;
    i.combat.lastPhaseLoss = 5;
    c.playCard('FS-3');
    expect(me.hp).toBe(45);
    i.combat.lastPhaseLoss = 30;
    c.playCard('FS-3');
    expect(me.hp).toBe(53);
  });

  test('vsync counts the stack and leaves it, RTX_ON spends it on everybody in reach', () => {
    const { c, me, i } = fight('nvidia', ['NV-2', 'NV-4', 'NV-5'], { others: [{ q: 2, r: 0 }] });
    c.playCard('NV-2', FOE);
    expect(me.stackCount).toBe(2);
    c.playCard('NV-4');
    expect(me.armor).toBe(4);
    expect(me.stackCount).toBe(2);
    i.enemies[0].hp = 90;
    c.playCard('NV-5', FOE);
    expect(i.enemies.map((e) => e.hp)).toEqual([82, 82]);
    expect(me.stackCount).toBe(0);
  });

  test('roaming trades places, and not while rooted', () => {
    const { c, me, foe, i } = fight('ext4', ['WG-2']);
    i.applyStatus(me, 'root', 1, 1, 'player');
    expect(c.snapshot().playability['WG-2']).toMatchObject({ canPlay: false, reason: { code: 'rooted' } });
    me.statuses = [];
    c.playCard('WG-2', FOE);
    expect(me.position).toEqual(FOE);
    expect(foe.position).toEqual(ME);
    expect(foe.hp).toBe(84);
  });

  test('rekey lets the burn hurt at once and leaves it burning', () => {
    const { c, foe, i } = fight('ext4', ['WG-4']);
    i.applyStatus(foe, 'burn', 4, 1, 'player');
    c.playCard('WG-4', FOE);
    expect(foe.hp).toBe(86);
    expect(foe.statuses.find((s) => s.kind === 'burn')?.value).toBe(4);
  });

  test('kprobe uses the roll and gets a new one, bpf_map uses it and keeps it', () => {
    const { c, foe, me, i } = fight('bpf', ['BP-1', 'BP-3']);
    i.combat.pendingTriggers = [{ kind: 'damageMultiplier', value: 2, roll: true }];
    c.playCard('BP-3');
    expect(me.armor).toBe(12);
    c.playCard('BP-1', FOE);
    expect(foe.hp).toBe(80);
    expect(i.combat.pendingTriggers.filter((x) => x.roll)).toHaveLength(1);
  });

  test.each([[1.5, 26], [1, 9]])('unsafe_ptr with a roll of %f deals %i', (roll, damage) => {
    const { c, foe, i } = fight('bpf', ['BP-5']);
    i.combat.pendingTriggers = [{ kind: 'damageMultiplier', value: roll, roll: true }];
    c.playCard('BP-5', FOE);
    // Rounded per hit.
    expect(Math.abs(90 - foe.hp - damage)).toBeLessThanOrEqual(2);
  });
});

describe('cards that used to do the same as others', () => {
  test('AND, INT, nice() and SEGFAULT reach groups', () => {
    const near = { others: [{ q: 1, r: 0 }] };
    const and = fight('ext4', ['OP-037'], near);
    and.c.playCard('OP-037', FOE);
    expect(and.i.enemies.map((e) => [e.hp, e.cpu])).toEqual([[88, 2], [88, 2]]);
    const int = fight('ext4', ['OP-020'], near);
    int.c.playCard('OP-020', FOE);
    expect(int.i.enemies.every((e) => e.hp === 85 && e.statuses.some((s) => s.kind === 'root'))).toBe(true);
    const nice = fight('ext4', ['SC-010'], near);
    nice.c.playCard('SC-010', ME);
    expect(nice.i.enemies.map((e) => e.cpu)).toEqual([2, 2]);
    expect(nice.me.armor).toBe(2);
    const fault = fight('ext4', ['EX-025'], near);
    fault.me.hp = 50;
    fault.c.playCard('EX-025', FOE);
    expect(fault.i.enemies.map((e) => e.hp)).toEqual([79, 79]);
    expect(fault.me.hp).toBe(44);
  });

  test('USE_AFTER_FREE takes back the last other card', () => {
    const { c, foe } = fight('ext4', ['OP-033', 'EX-021']);
    c.playCard('OP-033');
    c.playCard('EX-021', FOE);
    expect(foe.hp).toBe(83);
    expect(hand(c)).toEqual(['OP-033']);
  });

  test('SMASH_STACK hits harder behind armor, 0x80 writes its address', () => {
    const { c, foe, me } = fight('ext4', ['EX-036', 'EX-036', 'DP-009']);
    c.playCard('EX-036', FOE);
    expect(foe.hp).toBe(80);
    me.armor = 5;
    c.playCard('EX-036', FOE);
    expect(foe.hp).toBe(63);
    c.playCard('DP-009', { q: 1, r: 1 });
    expect(c.snapshot().fieldCells).toEqual([expect.objectContaining({ address: '0x80', pos: { q: 1, r: 1 } })]);
    expect(me.armor).toBe(8);
  });
});

describe('the heap', () => {
  test('a service leaves the hand, stays for the fight and is back in the deck for the next one', () => {
    const { c, i } = fight('ext4', ['HP-2', ...FILL]);
    c.playCard('HP-2');
    expect(c.snapshot().heap.map((x) => x.id)).toEqual(['HP-2']);
    expect(i.combat.discardPile).toEqual([]);
    c.endTurn();
    c.endTurn();
    expect(c.snapshot().heap.map((x) => x.id)).toEqual(['HP-2']);
    expect(c.snapshot().deckContents.map((x) => x.id)).toContain('HP-2');
  });

  test('the sixth service frees the oldest one', () => {
    const { c, i } = fight('ext4', ['HP-2', 'HP-5', 'HP-5', 'HP-2', 'HP-5']);
    for (const card of [...i.combat.hand]) c.playCard(card.uid);
    expect(c.snapshot().heap).toHaveLength(HEAP_SLOTS);
    const [oldest] = c.snapshot().heap;
    i.combat.hand.push({ ...cardById('HP-4'), uid: 'late' });
    i.player.cpu = 9;
    c.playCard('late');
    expect(c.snapshot().heap).toHaveLength(HEAP_SLOTS);
    expect(c.snapshot().heap.at(-1)?.id).toBe('HP-4');
    expect(i.combat.discardPile.map((x) => x.uid)).toEqual([oldest.uid]);
  });

  test('kworker pays for the fourth card of a round and no other', () => {
    const { c, i } = fight('ext4', ['HP-1', 'OP-033', 'OP-033', 'OP-033', 'OP-033']);
    c.playCard('HP-1');
    const costs = () => c.snapshot().playability['OP-033']?.cost;
    c.playCard('OP-033');
    expect(costs()).toBe(1);
    c.playCard('OP-033');
    expect(costs()).toBe(0);
    const before = i.player.cpu;
    c.playCard('OP-033');
    expect(i.player.cpu).toBe(before);
    expect(costs()).toBe(1);
  });

  test('swapd answers a step, inotify a status', () => {
    const { c, me, foe } = fight('ext4', ['HP-2', 'HP-5', 'WG-1']);
    c.playCard('HP-2');
    c.playCard('HP-5');
    c.stepTo(c.stepTargets()[0]);
    expect(me.armor).toBe(1);
    c.playCard('WG-1', FOE);
    // One for the burn, and one that already counts Vulnerable: 1.5, rounded.
    expect(90 - foe.hp).toBe(3);
  });

  test('oom_killer turns a dead enemy into a card and CPU', () => {
    const { c, me, i } = fight('ext4', ['HP-3', 'OP-001', 'OP-033', 'OP-033', 'OP-033', 'OP-033'], { others: [{ q: 2, r: -1 }] });
    if (!hand(c).includes('HP-3')) i.combat.hand.push(...i.combat.drawPile.splice(0));
    c.playCard('HP-3');
    const [cpu, cards] = [me.cpu, hand(c).length];
    if (i.combat.drawPile.length === 0) i.combat.drawPile.push({ ...cardById('OP-018'), uid: 'spare' });
    i.applyDamage(i.enemies[1], 200);
    expect(me.cpu).toBe(Math.min(me.cpuMax, cpu + 1));
    expect(hand(c).length).toBe(cards + 1);
  });

  test('atd hits the nearest enemy each round, and may win the fight', () => {
    const { c, i } = fight('ext4', ['HP-4', ...FILL], { others: [{ q: 2, r: -2 }] });
    c.playCard('HP-4');
    c.takeEvents();
    c.endTurn();
    const hits = c.takeEvents().filter((e) => e.type === 'hit' && e.cause.id === 'atd');
    expect(hits).toEqual([expect.objectContaining({ raw: 3, target: i.enemies[0].uid })]);
    i.enemies.length = 1;
    i.enemies[0].hp = 3;
    i.player.hp = 60;
    c.endTurn();
    expect(c.snapshot().combatOutcome).toBe('victory');
  });

  test('cpuidle turns unused CPU into armor before the enemies act', () => {
    const { c, me } = fight('ext4', ['HP-6']);
    c.playCard('HP-6');
    me.cpu = 3;
    c.takeEvents();
    c.endTurn();
    expect(c.takeEvents().find((e) => e.type === 'armor' && e.cause.id === 'cpuidle')).toMatchObject({ delta: 9 });
  });

  test('a fork of the fight has a heap of its own', () => {
    const { c } = fight('ext4', ['HP-2']);
    const copy = c.fork();
    copy.playCard('HP-2');
    expect(copy.snapshot().heap).toHaveLength(1);
    expect(c.snapshot().heap).toHaveLength(0);
  });
});

describe('nothing goes on for ever', () => {
  test('what was played this round is not reshuffled before the next one', () => {
    for (const ids of [['OP-012+', 'OP-012+', 'OP-038'], ['OP-044+', 'OP-038', 'OP-018'], ['OP-018+', 'OP-018+', 'EX-019+', 'OP-038'], ['BP-2+', 'OP-038', 'OP-018+']]) {
      const { c } = fight('nvidia', ids);
      let plays = 0;
      for (; plays < 50; plays += 1) {
        const snap = c.snapshot();
        const card = snap.hand.find((x) => snap.playability[x.id]?.canPlay);
        if (!card) break;
        c.playCard(card.uid);
      }
      expect(plays, ids.join(' ')).toBeLessThanOrEqual(ids.length);
      edit(c, (s) => { s.combat.enemySkipTurns = 1; });
      c.endTurn();
      expect(c.snapshot().hand.length, ids.join(' ')).toBeGreaterThan(0);
    }
  });

  test('a card that is good once per fight is gone after that and back in the next one', () => {
    const { c, i } = fight('nvidia', ['NV-1', ...FILL]);
    c.playCard('NV-1');
    expect([...i.combat.hand, ...i.combat.drawPile, ...i.combat.discardPile].map((x) => x.id)).not.toContain('NV-1');
    expect(c.snapshot().deckContents.map((x) => x.id)).toContain('NV-1');
  });

  test(`the hand never holds more than ${HAND_LIMIT} cards`, () => {
    const { c, i } = fight('ext4', Array.from({ length: 20 }, () => 'OP-018'));
    while (i.combat.hand.length < HAND_LIMIT) i.combat.hand.push(i.combat.drawPile.pop()!);
    const left = i.combat.drawPile.length;
    (c as unknown as { drawCards(n: number): void }).drawCards(3);
    expect(i.combat.hand).toHaveLength(HAND_LIMIT);
    expect(i.combat.drawPile).toHaveLength(left);
  });
});

describe('findings of the review', () => {
  test('oom_killer pays for kills outside the turn once the next round has begun', () => {
    const { c } = fight('ext4', [...FILL, ...FILL, ...FILL]);
    const heap = { ...cardById('HP-3'), uid: 'heap' };
    edit(c, (s) => {
      s.combat.heap = [heap];
      const [first] = s.combat.enemies;
      s.combat.enemies = [{ ...first, hp: 1, statuses: [{ kind: 'burn', value: 4, duration: 1 }] }, { ...first, uid: 'e2', position: { q: 2, r: -2 } }];
      s.combat.enemySkipTurns = 1;
    });
    c.endTurn();
    const { hand, player } = c.snapshot();
    expect([hand.length, player.cpu]).toEqual([7, player.cpuMax + 2]);
  });

  test('oom_killer counts copies as well', () => {
    const { c } = fight('ext4', [...FILL, ...FILL, ...FILL]);
    edit(c, (s) => {
      s.combat.heap = [{ ...cardById('HP-3'), uid: 'heap' }];
      s.combat.hand = [{ ...cardById('OP-001'), uid: 'mov' }];
      const [first] = s.combat.enemies;
      s.combat.enemies = [{ ...first, position: { q: 2, r: -2 } }, { ...first, uid: 'e2', hp: 1, extra: true, position: { q: ME.q, r: ME.r - 1 } }];
    });
    c.playCard('mov', { q: ME.q, r: ME.r - 1 });
    expect(c.snapshot().hand).toHaveLength(2);
  });

  test('0x80 only charges double for what it doubles', () => {
    const { c } = fight('netfilter', ['HP-4', 'NF-1', 'OP-001', ...FILL]);
    edit(c, (s) => { s.combat.zones = [{ pos: ME, address: '0x80', description: '' }]; });
    const cost = (id: string) => (c as unknown as { costOf(x: unknown): number }).costOf(cardById(id));
    expect([cost('HP-4'), cost('NF-1'), cost('OP-001')]).toEqual([2, 1, cardById('OP-001').cost * 2]);
  });

  test('HP lost in the last enemy phase come back once', () => {
    const { c } = fight('ext4', FILL);
    edit(c, (s) => { s.combat.player.hp = 50; s.combat.lastPhaseLoss = 8; s.combat.hand = ['a', 'b'].map((uid) => ({ ...cardById('FS-3'), uid })); });
    c.playCard('a');
    c.playCard('b');
    expect(c.snapshot().player.hp).toBe(58);
    expect(c.snapshot().ability.ready).toBe(false);
  });

  test('a second kworker pays for the fifth card', () => {
    const { c } = fight('ext4', FILL);
    edit(c, (s) => { s.combat.heap = ['a', 'b'].map((uid) => ({ ...cardById('HP-1'), uid })); });
    const costs = [2, 3, 4, 5].map((played) => {
      edit(c, (s) => { s.combat.cardsPlayedThisTurn = played; });
      return (c as unknown as { costOf(x: unknown): number }).costOf(cardById('OP-001'));
    });
    const { cost } = cardById('OP-001');
    expect(costs).toEqual([cost, 0, 0, cost]);
  });

  test('cryptokey+ gets cheaper, and no reward offers the module card of the last one', () => {
    expect(upgradeCard(cardById('WG-3'))).toMatchObject({ cost: 1, effects: cardById('WG-3').effects });
    const c = new CombatSystem({ seed: 'offers' });
    c.selectModule('bpf');
    let last = '';
    for (let n = 0; n < 40; n += 1) {
      const own = c.getDraftItems().flatMap((item) => (item.kind === 'card' && item.card.module ? [item.card.id] : []))[0];
      expect(own).not.toBe(last);
      last = own;
    }
  });

  test('cards around the player need no aim', () => {
    for (const id of ['SC-010', 'WG-3']) expect(new CombatSystem({ seed: 'aim' }).needsTarget(cardById(id)), id).toBe(false);
  });

  test('two cards, not two card', () => {
    for (const card of CARD_LIBRARY) for (const lang of ['en', 'de'] as const) {
      setLang(lang);
      expect(cardDescription(upgradeCard(card)), card.id).not.toMatch(/(?<!\d)([2-9]|\d\d) (card|Karte)(?!\p{L})/u);
    }
    setLang('en');
  });
});
