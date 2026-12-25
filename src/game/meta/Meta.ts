import type { AudioSettings } from '../../audio/audioSettings';
import type { FxLevel } from '../../core/fx';
import type { RunStats } from '../combat/state';
import { MAX_ASCENSION } from '../run/RunPlan';
import { FLOORS_PER_ACT } from '../run/route';

export const META_VERSION = 1;
export const HISTORY_LIMIT = 20;

/** Modules available from the very first launch. Others are bought with Bug Bounty. */
export const STARTER_MODULES: readonly string[] = ['netfilter', 'ext4', 'nvidia'];

export interface RunRecord {
  /** Epoch ms when the run ended. */
  at: number;
  moduleId: string;
  ascension: number;
  seed: string;
  won: boolean;
  /** Floors fully cleared. */
  floors: number;
  /** How many floors a run had back then; missing in records from the time of 12 floors. */
  of?: number;
  cycles: number;
  /** Set to the date string for daily runs. */
  daily?: string;
}

export interface MetaSettings {
  muted: boolean;
  /** Visual effects level; undefined means "decide from prefers-reduced-motion". */
  fx?: FxLevel;
  /** Volume sliders; undefined means defaults. */
  audio?: AudioSettings;
  /** UI text scale (1 = default). */
  textScale?: number;
  /** True once the guided tutorial was completed or skipped. */
  tutorialDone?: boolean;
  /** UI language; undefined means detect from the browser. */
  lang?: 'en' | 'de';
  /** Play a card immediately when exactly one target is valid. Defaults to on. */
  autoTarget?: boolean;
  /** Playback speed of enemy turns and cards; 0 shows results at once. Default 1. */
  speed?: 0 | 1 | 2;
}

export interface MetaState {
  v: number;
  /** Persistent currency, earned at the end of every run. */
  bounty: number;
  unlockedModules: string[];
  /** Highest ascension level the player may choose. */
  maxAscension: number;
  achievements: string[];
  /** Kinds of enemies the player has met. */
  seen: string[];
  history: RunRecord[];
  totals: { runs: number; wins: number; enemiesDefeated: number };
  /** Best result per daily seed date (YYYY-MM-DD). */
  daily: Record<string, { floors: number; won: boolean }>;
  settings: MetaSettings;
}

export function defaultMeta(): MetaState {
  return {
    v: META_VERSION,
    bounty: 0,
    unlockedModules: [...STARTER_MODULES],
    maxAscension: 0,
    achievements: [],
    seen: [],
    history: [],
    totals: { runs: 0, wins: 0, enemiesDefeated: 0 },
    daily: {},
    settings: { muted: false },
  };
}

// ── Achievements ─────────────────────────────────────────────────────────────

export interface AchievementContext {
  record: RunRecord;
  stats: RunStats;
  deckSize: number;
  relicCount: number;
  /** Totals including the run that just ended. */
  totals: MetaState['totals'];
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  check: (ctx: AchievementContext) => boolean;
}

export const ACHIEVEMENT_BOUNTY = 10;

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first_boot', name: 'FIRST BOOT', description: 'Finish your first run (win or lose).', check: (c) => c.totals.runs >= 1 },
  { id: 'act1_clear', name: 'USERSPACE CLEARED', description: 'Clear act 1.', check: (c) => c.record.floors >= FLOORS_PER_ACT },
  { id: 'act2_clear', name: 'DRIVERS CLEARED', description: 'Clear act 2.', check: (c) => c.record.floors >= 2 * FLOORS_PER_ACT },
  { id: 'root_access', name: 'ROOT ACCESS', description: 'Win a run.', check: (c) => c.record.won },
  { id: 'ascended', name: 'ESCALATED', description: 'Win a run on ascension 3 or higher.', check: (c) => c.record.won && c.record.ascension >= 3 },
  { id: 'glass_cannon', name: 'GLASS CANNON', description: 'Win a run with bpf.o.', check: (c) => c.record.won && c.record.moduleId === 'bpf' },
  { id: 'minimalist', name: 'MINIMALIST', description: 'Win a run with 13 cards or fewer.', check: (c) => c.record.won && c.deckSize <= 13 },
  { id: 'hoarder', name: 'RELIC HOARDER', description: 'Finish a run holding 6 or more relics.', check: (c) => c.relicCount >= 6 },
  { id: 'big_hit', name: 'ZERO-DAY', description: 'Deal 40 damage with a single hit.', check: (c) => c.stats.highestSingleHit >= 40 },
  { id: 'veteran', name: 'VETERAN PROCESS', description: 'Finish 10 runs.', check: (c) => c.totals.runs >= 10 },
];

// ── Rewards ──────────────────────────────────────────────────────────────────

/** Bug Bounty for a finished run (before achievement bonuses). */
export function bountyForRun(record: RunRecord): number {
  if (record.floors <= 0) return 0;
  return record.floors * 3 + (record.won ? 40 : 0) + record.ascension * 5;
}

export interface RunOutcome {
  meta: MetaState;
  bountyGained: number;
  newAchievements: Achievement[];
}

export interface RunSummary {
  record: RunRecord;
  stats: RunStats;
  deckSize: number;
  relicCount: number;
}

/** Folds a finished run into the meta state. Pure: returns a new state. */
export function applyRunResult(meta: MetaState, summary: RunSummary): RunOutcome {
  const { record, stats } = summary;
  const totals = {
    runs: meta.totals.runs + 1,
    wins: meta.totals.wins + (record.won ? 1 : 0),
    enemiesDefeated: meta.totals.enemiesDefeated + stats.enemiesDefeated,
  };

  const earned = ACHIEVEMENTS.filter(
    (a) => !meta.achievements.includes(a.id) && a.check({ record, stats, deckSize: summary.deckSize, relicCount: summary.relicCount, totals }),
  );

  const bountyGained = bountyForRun(record) + earned.length * ACHIEVEMENT_BOUNTY;

  let maxAscension = meta.maxAscension;
  if (record.won && record.ascension >= maxAscension && maxAscension < MAX_ASCENSION) maxAscension = record.ascension + 1;

  const daily = { ...meta.daily };
  if (record.daily) {
    const prev = daily[record.daily];
    if (!prev || record.floors > prev.floors || (record.won && !prev.won)) daily[record.daily] = { floors: record.floors, won: record.won };
  }

  return {
    bountyGained,
    newAchievements: earned,
    meta: {
      ...meta,
      bounty: meta.bounty + bountyGained,
      maxAscension,
      achievements: [...meta.achievements, ...earned.map((a) => a.id)],
      history: [record, ...meta.history].slice(0, HISTORY_LIMIT),
      totals,
      daily,
    },
  };
}

// ── Module unlocks ───────────────────────────────────────────────────────────

export function isModuleUnlocked(meta: MetaState, moduleId: string): boolean {
  return meta.unlockedModules.includes(moduleId);
}

/** Buys a module with Bug Bounty. Returns the new state, or null when it cannot be bought. */
export function unlockModule(meta: MetaState, moduleId: string, cost: number): MetaState | null {
  if (isModuleUnlocked(meta, moduleId) || meta.bounty < cost) return null;
  return { ...meta, bounty: meta.bounty - cost, unlockedModules: [...meta.unlockedModules, moduleId] };
}

// ── Daily run ────────────────────────────────────────────────────────────────

/** UTC date string used for the daily seed. */
export function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function dailySeed(date: string): string {
  return `daily-${date}`;
}

/** Returns the date if `seed` is a daily seed, otherwise undefined. */
export function dailyDateOfSeed(seed: string): string | undefined {
  const match = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(seed);
  return match ? match[1] : undefined;
}
