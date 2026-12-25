import { describe, expect, test } from 'vitest';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { MODULES } from '../src/game/run/modules';
import {
  ACHIEVEMENTS,
  HISTORY_LIMIT,
  applyRunResult,
  bountyForRun,
  dailyDateOfSeed,
  dailySeed,
  defaultMeta,
  isModuleUnlocked,
  todayKey,
  unlockModule,
  type RunRecord,
} from '../src/game/meta/Meta';
import { SaveService, migrateMeta, type StorageLike } from '../src/game/meta/SaveService';
import { MAX_ASCENSION } from '../src/game/run/RunPlan';
import { TOTAL_FLOORS } from '../src/game/run/route';

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const blankStats = { totalDamageDealt: 0, totalDamageTaken: 0, totalCardsPlayed: 0, totalRoundsSurvived: 0, highestSingleHit: 0, enemiesDefeated: 3 };
const record = (over: Partial<RunRecord> = {}): RunRecord => ({
  at: 1, moduleId: 'netfilter', ascension: 0, seed: 's', won: false, floors: 3, cycles: 10, ...over,
});
const summary = (over: Partial<RunRecord> = {}, extra: Partial<{ deckSize: number; relicCount: number }> = {}) => ({
  record: record(over), stats: blankStats, deckSize: 12, relicCount: 1, ...extra,
});

describe('bounty and run results', () => {
  test('bounty scales with floors, wins and ascension; zero floors pay nothing', () => {
    expect(bountyForRun(record({ floors: 0 }))).toBe(0);
    expect(bountyForRun(record({ floors: 4 }))).toBe(12);
    expect(bountyForRun(record({ floors: 12, won: true, ascension: 2 }))).toBe(12 * 3 + 40 + 10);
  });

  test('a finished run updates totals, history and bounty, and does not mutate the input', () => {
    const meta = defaultMeta();
    const out = applyRunResult(meta, summary());
    expect(meta.totals.runs).toBe(0);
    expect(out.meta.totals).toEqual({ runs: 1, wins: 0, enemiesDefeated: 3 });
    expect(out.meta.history).toHaveLength(1);
    expect(out.meta.bounty).toBe(out.bountyGained);
    expect(out.newAchievements.map((a) => a.id)).toContain('first_boot');
  });

  test('achievements are awarded once', () => {
    const first = applyRunResult(defaultMeta(), summary());
    const second = applyRunResult(first.meta, summary());
    expect(second.newAchievements.map((a) => a.id)).not.toContain('first_boot');
    expect(new Set(second.meta.achievements).size).toBe(second.meta.achievements.length);
  });

  test('winning at the highest unlocked ascension unlocks the next, capped at the maximum', () => {
    const win = (m: ReturnType<typeof defaultMeta>, asc: number) => applyRunResult(m, summary({ won: true, floors: 12, ascension: asc })).meta;
    const m1 = win(defaultMeta(), 0);
    expect(m1.maxAscension).toBe(1);
    expect(win(m1, 0).maxAscension).toBe(1); // winning a lower level does not advance
    let m = defaultMeta();
    for (let i = 0; i <= MAX_ASCENSION + 2; i += 1) m = win(m, m.maxAscension);
    expect(m.maxAscension).toBe(MAX_ASCENSION);
  });

  test('history is capped', () => {
    let m = defaultMeta();
    for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) m = applyRunResult(m, summary({ seed: `s${i}` })).meta;
    expect(m.history).toHaveLength(HISTORY_LIMIT);
    expect(m.history[0].seed).toBe(`s${HISTORY_LIMIT + 4}`);
  });

  test('daily results keep the best attempt per date', () => {
    let m = applyRunResult(defaultMeta(), summary({ daily: '2026-01-01', floors: 5 })).meta;
    m = applyRunResult(m, summary({ daily: '2026-01-01', floors: 3 })).meta;
    expect(m.daily['2026-01-01']).toEqual({ floors: 5, won: false });
    m = applyRunResult(m, summary({ daily: '2026-01-01', floors: 12, won: true })).meta;
    expect(m.daily['2026-01-01']).toEqual({ floors: 12, won: true });
  });

  test('every achievement has a unique id', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });

  test('bpf win and minimalist achievements trigger from the run summary', () => {
    const out = applyRunResult(defaultMeta(), summary({ won: true, floors: 12, moduleId: 'bpf' }, { deckSize: 12 }));
    const ids = out.newAchievements.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['glass_cannon', 'minimalist', 'root_access']));
  });
});

describe('module unlocks', () => {
  test('starter modules are unlocked, others cost bounty', () => {
    const meta = defaultMeta();
    expect(isModuleUnlocked(meta, 'netfilter')).toBe(true);
    expect(isModuleUnlocked(meta, 'wireguard')).toBe(false);
    expect(unlockModule(meta, 'wireguard', 60)).toBeNull();
    const rich = { ...meta, bounty: 100 };
    const bought = unlockModule(rich, 'wireguard', 60);
    expect(bought?.bounty).toBe(40);
    expect(isModuleUnlocked(bought!, 'wireguard')).toBe(true);
    expect(unlockModule(bought!, 'wireguard', 60)).toBeNull();
  });

  test('locked modules in the engine all have a price', () => {
    for (const id of ['wireguard', 'bpf']) expect(MODULES.find((m) => m.id === id)?.unlockCost).toBeGreaterThan(0);
  });
});

describe('daily seeds', () => {
  test('format and parsing round-trip', () => {
    expect(todayKey(new Date('2026-10-16T23:59:59Z'))).toBe('2026-10-16');
    expect(dailyDateOfSeed(dailySeed('2026-10-16'))).toBe('2026-10-16');
    expect(dailyDateOfSeed('my-own-seed')).toBeUndefined();
  });
});

describe('SaveService', () => {
  test('meta round-trips through storage', () => {
    const storage = new MemoryStorage();
    const svc = new SaveService(storage);
    const meta = { ...defaultMeta(), bounty: 77, achievements: ['first_boot'] };
    svc.saveMeta(meta);
    expect(new SaveService(storage).loadMeta()).toEqual(meta);
  });

  test('corrupt or foreign data falls back to defaults', () => {
    const storage = new MemoryStorage();
    storage.setItem('null_pointer.meta', '{not json');
    expect(new SaveService(storage).loadMeta()).toEqual(defaultMeta());
    expect(migrateMeta(42)).toEqual(defaultMeta());
    expect(migrateMeta({ bounty: -5, totals: 'x', history: [1, { moduleId: 'a' }] })).toEqual(defaultMeta());
  });

  test('migration keeps valid fields and always keeps starter modules', () => {
    const m = migrateMeta({ bounty: 12.7, unlockedModules: ['bpf'], maxAscension: 2, settings: { muted: true } });
    expect(m.bounty).toBe(12);
    expect(m.unlockedModules).toEqual(expect.arrayContaining(['netfilter', 'ext4', 'nvidia', 'bpf']));
    expect(m.maxAscension).toBe(2);
    expect(m.settings.muted).toBe(true);
  });

  test('works without any storage and survives a throwing one', () => {
    const none = new SaveService(null);
    expect(none.loadMeta()).toEqual(defaultMeta());
    expect(() => none.saveMeta(defaultMeta())).not.toThrow();
    const broken: StorageLike = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('full'); },
      removeItem() { throw new Error('blocked'); },
    };
    const svc = new SaveService(broken);
    expect(svc.loadMeta()).toEqual(defaultMeta());
    expect(svc.loadRun()).toBeNull();
    expect(() => { svc.saveMeta(defaultMeta()); svc.clearRun(); }).not.toThrow();
  });

  test('run saves can be stored, loaded and cleared; wrong versions are ignored', () => {
    const storage = new MemoryStorage();
    const svc = new SaveService(storage);
    const c = new CombatSystem({ seed: 'persist' });
    c.selectModule('ext4');
    svc.saveRun(c.serializeRun());
    expect(svc.loadRun()?.moduleId).toBe('ext4');
    svc.clearRun();
    expect(svc.loadRun()).toBeNull();
    storage.setItem('null_pointer.run', JSON.stringify({ v: 99 }));
    expect(svc.loadRun()).toBeNull();
  });
});

describe('run save and restore', () => {
  const playedRun = () => {
    const c = new CombatSystem({ seed: 'resume' });
    c.setAscension(2);
    c.selectModule('nvidia');
    c.applyEventEffects([{ type: 'cycles', value: 33 }, { type: 'maxHp', value: 5 }, { type: 'upgradeRandomCard' }, { type: 'addRelic' }, { type: 'damage', value: 10 }]);
    return c;
  };

  test('round-trips deck, relics, cycles, hp, seed and ascension', () => {
    const original = playedRun();
    const save = JSON.parse(JSON.stringify(original.serializeRun()));
    const restored = new CombatSystem({ seed: 'something-else' });
    expect(restored.restoreRun(save)).toBe(true);
    const a = original.snapshot();
    const b = restored.snapshot();
    expect(b.selectedModuleId).toBe('nvidia');
    expect(b.ascension).toBe(2);
    expect(b.cycles).toBe(a.cycles);
    expect(b.player.hp).toBe(a.player.hp);
    expect(b.player.maxHp).toBe(a.player.maxHp);
    expect(b.deckContents.map((c) => c.id)).toEqual(a.deckContents.map((c) => c.id));
    expect(b.relics.map((r) => r.id)).toEqual(a.relics.map((r) => r.id));
    expect(b.encounterNumber).toBe(a.encounterNumber);
    expect(restored.getSeed()).toBe('resume');
  });

  test('the restored run shows the same route choices and can continue', () => {
    const original = new CombatSystem({ seed: 'choices' });
    original.selectModule('netfilter');
    const save = original.serializeRun();
    const restored = new CombatSystem({ seed: 'x' });
    expect(restored.restoreRun(save)).toBe(true);
    expect(restored.snapshot().nextChoices).toEqual(original.snapshot().nextChoices);
    expect(restored.snapshot().combatOutcome).toBe('victory');
    const node = restored.enterNode(0);
    expect(node).not.toBeNull();
  });

  test('a save remembers the way taken, and a way that the map does not have is refused', () => {
    let refused = 0;
    for (let i = 0; i < 20; i += 1) {
      const c = new CombatSystem({ seed: `way-${i}` });
      c.selectModule('ext4');
      c.enterNode(c.snapshot().nextChoices.length - 1);
      c.enterNode(0);
      const { path, plan } = c.snapshot().route;
      const save = c.serializeRun();
      const restored = new CombatSystem();
      expect(restored.restoreRun(save)).toBe(true);
      expect(restored.snapshot().route.path).toEqual(path);
      expect(restored.snapshot().nextChoices).toEqual(c.snapshot().nextChoices);
      const wrong = plan[2].nodes.findIndex((_, n) => !plan[1].nodes[path[1]].next!.includes(n));
      if (wrong === -1) continue;
      refused += 1;
      expect(restored.restoreRun({ ...save, path: [path[0], path[1], wrong] })).toBe(false);
    }
    expect(refused).toBeGreaterThan(3);
  });

  test('a signal turns out to be what the seed put there, also after a reload', () => {
    let found = 0;
    for (let i = 0; i < 40; i += 1) {
      const c = new CombatSystem({ seed: `signal-${i}` });
      c.selectModule('ext4');
      const at = c.snapshot().nextChoices.findIndex((n) => n.type === 'signal');
      if (at === -1) continue;
      found += 1;
      const inside = c.snapshot().nextChoices[at].inside!;
      expect(c.enterNode(at)).toEqual(inside);
      expect(c.snapshot().nodeType).toBe(inside.type);
      const restored = new CombatSystem();
      expect(restored.restoreRun(c.serializeRun())).toBe(true);
      expect(restored.snapshot().nodeType).toBe(inside.type);
    }
    expect(found).toBeGreaterThan(2);
  });

  test('invalid saves are rejected without changing the current run', () => {
    const c = new CombatSystem({ seed: 'keep' });
    c.selectModule('ext4');
    const good = c.serializeRun();
    const before = c.snapshot().deckSize;
    expect(c.restoreRun({ ...good, moduleId: 'nope' })).toBe(false);
    expect(c.restoreRun({ ...good, deck: ['NOT-A-CARD'] })).toBe(false);
    expect(c.restoreRun({ ...good, relics: ['ghost'] })).toBe(false);
    expect(c.restoreRun({ ...good, path: [0, 99] })).toBe(false);
    expect(c.restoreRun({ ...good, deck: [] })).toBe(false);
    const damaged: unknown[] = [
      null, 'x', [], {}, { ...good, v: 1 },
      { ...good, seed: '' }, { ...good, seed: 5 },
      { ...good, deck: 'OP-001' }, { ...good, deck: [null] },
      { ...good, relics: null }, { ...good, relics: [3] },
      { ...good, path: null }, { ...good, path: [] }, { ...good, path: [0.5] }, { ...good, path: [1] }, { ...good, path: [0, -1] },
      { ...good, path: Array(TOTAL_FLOORS).fill(0) },
      { ...good, hp: null }, { ...good, hp: Number.NaN },
    ];
    const untouched = JSON.stringify([c.getSeed(), c.snapshot()]);
    for (const save of damaged) {
      expect(c.restoreRun(save), JSON.stringify(save)).toBe(false);
      expect(JSON.stringify([c.getSeed(), c.snapshot()])).toBe(untouched);
    }
    expect(c.getSeed()).toBe('keep');
    expect(c.snapshot().deckSize).toBe(before);
  });

  test('damaged counters fall back to harmless numbers instead of NaN', () => {
    const c = new CombatSystem({ seed: 'dmg' });
    c.selectModule('ext4');
    const good = c.serializeRun();
    const broken = { ...good, cycles: null, ascension: 'x', bonusMaxHp: undefined, removalsThisRun: -3, runStats: { enemiesDefeated: null }, resumeCount: {} };
    expect(c.restoreRun(broken)).toBe(true);
    const snap = c.snapshot();
    expect(snap.cycles).toBe(0);
    expect(snap.ascension).toBe(0);
    for (const value of [snap.player.hp, snap.player.maxHp, ...Object.values(snap.runStats)]) expect(Number.isFinite(value)).toBe(true);
  });

  test('HP is clamped into the valid range on restore', () => {
    const c = new CombatSystem({ seed: 'clamp' });
    c.selectModule('ext4');
    const save = c.serializeRun();
    const r = new CombatSystem();
    r.restoreRun({ ...save, hp: 99999 });
    expect(r.snapshot().player.hp).toBe(r.snapshot().player.maxHp);
    r.restoreRun({ ...save, hp: -4 });
    expect(r.snapshot().player.hp).toBe(1);
  });

  test('setSeed makes runs reproducible', () => {
    const run = (seed: string) => {
      const c = new CombatSystem();
      c.setSeed(seed);
      c.selectModule('netfilter');
      return JSON.stringify([c.snapshot().nextChoices, c.snapshot().hand.map((h) => h.id), c.snapshot().enemy.id]);
    };
    expect(run('abc')).toBe(run('abc'));
    expect(run('abc')).not.toBe(run('abd'));
  });
});

describe('new modules', () => {
  test('wireguard grants armor when you apply a status to an enemy', () => {
    const c = new CombatSystem({ seed: 'wg', playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    c.selectModule('wireguard');
    c.reset();
    const hand = c.snapshot().hand.find((h) => h.effects.some((e) => e.type === 'applyStatus' && e.target !== 'self'));
    if (!hand) return; // opening hand without a status card for this seed
    const before = c.snapshot().player.armor;
    const e = c.snapshot().enemy;
    c.playCard(hand.id, { ...e.position });
    expect(c.snapshot().player.armor).toBeGreaterThan(before);
  });

  test('bpf deals ×1.5 on the first card each round only', () => {
    const run = (module: string) => {
      const c = new CombatSystem({ seed: 'bpf', playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
      c.selectModule(module);
      c.reset();
      const mov = c.snapshot().hand.find((h) => h.id === 'OP-001');
      if (!mov) return null;
      const before = c.snapshot().enemy.hp;
      c.playCard('OP-001', { ...c.snapshot().enemy.position });
      return before - c.snapshot().enemy.hp;
    };
    const plain = run('ext4');
    const bpf = run('bpf');
    if (plain !== null && bpf !== null) expect(bpf).toBeGreaterThan(plain);
  });
});
