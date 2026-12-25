import type { StatusKind } from '../cards/types';
import type { HexPos } from '../grid/HexGrid';

/** Burn has no duration: how long it lasts follows from its strength. */
interface EnemyStatus {
  kind: StatusKind;
  value: number;
  duration?: number;
}

export type EnemyTier = 'normal' | 'elite' | 'boss';

/**
 * Marked hexes of an attack: the player's hex, that plus its neighbours, a line from the enemy, a cone,
 * all hexes around the enemy, or one or two whole rows of the board through the player.
 */
export type AttackShape = 'hex' | 'blast' | 'line' | 'cone' | 'ring' | 'row' | 'cross';

export type EnemyBehavior = 'scheduler' | 'sentinel' | 'collector' | 'panicker' | 'minion' | 'pattern';

/**
 * One step of a data-driven enemy pattern. The same object drives the AI and the intent text,
 * so numbers can never drift apart.
 */
export interface EnemyAction {
  kind: 'attack' | 'armor' | 'status' | 'heal';
  label: string;
  /** Damage per hit (attack). */
  dmg?: number;
  /** Number of hits (attack), default 1. */
  hits?: number;
  /** CPU the enemy must spend; a drained enemy performs a weakened version (half damage, no status). */
  cpu?: number;
  /** Armor gained (armor). */
  armor?: number;
  /** HP restored (heal). */
  heal?: number;
  /** Status applied to the player (attack or status). */
  status?: EnemyStatus;
  /** Doubles damage while the player is below this HP fraction. */
  executeBelow?: number;
  /** Reach of attack/status actions; defaults to the template range. */
  range?: number;
  /** Hits fixed hexes for more damage instead of following the player. */
  shape?: AttackShape;
}

/**
 * What a small enemy does besides its attack. `leak`: leaves 0x00 behind where it walks; `revive`:
 * stands up again while others fight on; `fork`: copies itself; `guard`: halves blows on its neighbours; `service`:
 * every living one takes a part of the blows on `systemd`, which restarts them in phase two.
 */
export type EnemyRole = 'leak' | 'revive' | 'fork' | 'guard' | 'service';

export interface EnemyTemplate {
  id: string;
  name: string;
  archetype: string;
  hp: number;
  cpu: number;
  position: HexPos;
  behavior: EnemyBehavior;
  tier: EnemyTier;
  act?: number;
  intro: string;
  phase2Intro: string;
  /** Attack range, and the distance the enemy tries to keep. Default 1 (melee). */
  range?: number;
  pattern?: EnemyAction[];
  /** Pattern used once the enemy drops to 50% HP. */
  pattern2?: EnemyAction[];
  /** Attack parameters of a minion (the small enemies). */
  minion?: MinionSpec;
  role?: EnemyRole;
}

export interface MinionSpec {
  /** Base damage, and the damage in phase two. */
  dmg: number;
  dmgP2: number;
  /** CPU spent per attack; a minion without enough CPU stalls. */
  cpu: number;
  /** Word used in logs and intents, e.g. "leak" -> "LEAK :: 4 damage". */
  verb: string;
  status?: EnemyStatus;
  shape?: AttackShape;
}

/** Null fields a fight can have because of `leak`; the oldest one goes first. */
export const MAX_LEAKS = 3;
/** Rounds until a `revive` stands up again, with this share of its HP. */
export const REVIVE_ROUNDS = 2;
export const REVIVE_HP = 0.5;
/** Rounds between two copies of a `fork`, and how many of its kind can live at once. */
export const FORK_ROUNDS = 3;
export const MAX_FORKS = 3;
/** Share of a blow that still gets through to a neighbour of a `guard`. */
export const GUARD_SHARE = 0.5;
/** What each living unit takes off a blow on `systemd`, and the rounds one restart takes in phase two. */
export const SERVICE_SHARE = 0.25;
export const RESTART_ROUNDS = 3;
/** `kernel.panic` in phase two: one hex at the edge breaks away each round until this many are left. */
export const LAST_HEXES = 9;
export const FALL_DAMAGE = 10;

/** Minions. The first entry is the default (used outside runs and in tests). */
export const MINIONS: EnemyTemplate[] = [
  {
    id: 'proc-leak',
    name: 'proc.leak',
    archetype: 'orphaned process',
    hp: 36,
    cpu: 4,
    position: { q: -1, r: -1 },
    behavior: 'minion',
    tier: 'normal',
    intro: 'proc.leak detected :: memory drips where it dies.',
    phase2Intro: '',
    minion: { dmg: 4, dmgP2: 7, cpu: 2, verb: 'leak' },
    role: 'leak',
  },
  {
    id: 'zombie-proc',
    name: 'zombie.proc',
    archetype: 'defunct process',
    hp: 44,
    cpu: 4,
    position: { q: -1, r: -1 },
    behavior: 'minion',
    tier: 'normal',
    intro: 'zombie.proc detected :: nobody ever reaped it.',
    phase2Intro: '',
    minion: { dmg: 3, dmgP2: 5, cpu: 2, verb: 'haunt', status: { kind: 'burn', value: 2 } },
    role: 'revive',
  },
  {
    id: 'fork-bomb',
    name: 'fork.bomb',
    archetype: 'replicating process',
    hp: 26,
    cpu: 5,
    position: { q: -1, r: -1 },
    behavior: 'minion',
    tier: 'normal',
    intro: 'fork.bomb detected :: it is about to be more than one.',
    phase2Intro: '',
    minion: { dmg: 6, dmgP2: 9, cpu: 3, verb: 'detonate', shape: 'ring' },
    role: 'fork',
  },
  {
    id: 'watchdog-d',
    name: 'watchdog.d',
    archetype: 'process guard',
    hp: 40,
    cpu: 4,
    position: { q: -1, r: -1 },
    behavior: 'minion',
    tier: 'normal',
    intro: '',
    phase2Intro: '',
    minion: { dmg: 4, dmgP2: 6, cpu: 2, verb: 'bite' },
    role: 'guard',
  },
  {
    id: 'service',
    name: '*.service',
    archetype: 'supervised unit',
    hp: 24,
    cpu: 4,
    position: { q: -1, r: -1 },
    behavior: 'minion',
    tier: 'normal',
    intro: '',
    phase2Intro: '',
    minion: { dmg: 3, dmgP2: 4, cpu: 3, verb: 'exec' },
    role: 'service',
  },
];

export function findMinion(id: string | undefined): EnemyTemplate {
  return MINIONS.find((m) => m.id === id) ?? MINIONS[0];
}

/** Every kind of enemy, small ones included. Unknown ids fall back to the first minion. */
export function templateOf(id: string): EnemyTemplate {
  return ENEMIES.find((e) => e.id === id) ?? findMinion(id);
}

/** Enemies that follow a list of actions. */
export const PATTERN_ENEMIES: EnemyTemplate[] = [
  {
    id: 'ssh-agent',
    name: 'ssh.agent',
    archetype: 'remote session broker',
    hp: 70,
    cpu: 5,
    position: { q: 0, r: -2 },
    behavior: 'pattern',
    tier: 'normal',
    range: 2,
    intro: 'ssh.agent connected :: forwarding hostile credentials.',
    phase2Intro: 'PHASE 2 :: ssh.agent hijacks the session — brute force accelerates!',
    pattern: [
      { kind: 'status', label: 'KEY_EXCHANGE', cpu: 2, status: { kind: 'vulnerable', value: 1, duration: 2 } },
      { kind: 'attack', label: 'BRUTEFORCE', dmg: 4, hits: 2, cpu: 3 },
      { kind: 'attack', label: 'TUNNEL', dmg: 7, cpu: 2, shape: 'line' },
    ],
    pattern2: [
      { kind: 'attack', label: 'BRUTEFORCE', dmg: 5, hits: 3, cpu: 3 },
      { kind: 'status', label: 'KEY_EXCHANGE', cpu: 2, status: { kind: 'vulnerable', value: 1, duration: 2 } },
      { kind: 'attack', label: 'TUNNEL', dmg: 9, cpu: 2, shape: 'line' },
    ],
  },
  {
    id: 'dockerd',
    name: 'dockerd',
    archetype: 'container runtime',
    hp: 90,
    cpu: 5,
    position: { q: 1, r: -2 },
    behavior: 'pattern',
    tier: 'normal',
    range: 1,
    intro: 'dockerd awake :: containing everything, including you.',
    phase2Intro: 'PHASE 2 :: dockerd escapes the namespace — privileged mode!',
    pattern: [
      { kind: 'armor', label: 'CONTAIN', armor: 8 },
      { kind: 'attack', label: 'EXEC', dmg: 8, cpu: 2 },
      { kind: 'attack', label: 'VOLUME_MOUNT', dmg: 8, cpu: 2, shape: 'cone' },
    ],
    pattern2: [
      { kind: 'armor', label: 'PRIVILEGED', armor: 12 },
      { kind: 'attack', label: 'EXEC', dmg: 12, cpu: 2 },
      { kind: 'attack', label: 'VOLUME_MOUNT', dmg: 12, cpu: 2, shape: 'cone' },
    ],
  },
  {
    id: 'ksoftirqd',
    name: 'ksoftirqd',
    archetype: 'interrupt handler',
    hp: 60,
    cpu: 6,
    position: { q: 0, r: -2 },
    behavior: 'pattern',
    tier: 'normal',
    range: 1,
    intro: 'ksoftirqd firing :: interrupts arrive faster than you can mask them.',
    phase2Intro: 'PHASE 2 :: ksoftirqd storms — interrupt coalescing disabled!',
    pattern: [
      { kind: 'attack', label: 'IRQ_STORM', dmg: 3, hits: 4, cpu: 3, shape: 'ring' },
      { kind: 'attack', label: 'SOFTIRQ', dmg: 5, hits: 2, cpu: 2 },
    ],
    pattern2: [
      { kind: 'attack', label: 'IRQ_STORM', dmg: 3, hits: 6, cpu: 3, shape: 'ring' },
      { kind: 'attack', label: 'SOFTIRQ', dmg: 6, hits: 3, cpu: 2 },
    ],
  },
  {
    id: 'rcu-gp',
    name: 'rcu.gp',
    archetype: 'grace-period reclaimer',
    hp: 76,
    cpu: 4,
    position: { q: 1, r: -2 },
    behavior: 'pattern',
    tier: 'normal',
    range: 2,
    intro: 'rcu.gp waiting :: reclaiming memory — including yours.',
    phase2Intro: 'PHASE 2 :: rcu.gp stalls the grace period — it will not stay dead!',
    pattern: [
      { kind: 'attack', label: 'RECLAIM', dmg: 6, cpu: 2, shape: 'blast' },
      { kind: 'heal', label: 'GRACE_PERIOD', heal: 8 },
      { kind: 'attack', label: 'CALLBACK', dmg: 6, cpu: 2, status: { kind: 'burn', value: 2 } },
    ],
    pattern2: [
      { kind: 'heal', label: 'GRACE_PERIOD', heal: 12 },
      { kind: 'attack', label: 'CALLBACK', dmg: 9, cpu: 2, status: { kind: 'burn', value: 3 } },
    ],
  },
  {
    id: 'oom-killer',
    name: 'oom.killer',
    archetype: 'memory reaper',
    hp: 110,
    cpu: 6,
    position: { q: 0, r: -2 },
    behavior: 'pattern',
    tier: 'elite',
    range: 1,
    intro: 'oom.killer selected you :: badness score off the charts.',
    phase2Intro: 'PHASE 2 :: oom.killer hunts the weak — wounded targets take double!',
    pattern: [
      { kind: 'armor', label: 'SCORE_BADNESS', armor: 6 },
      { kind: 'attack', label: 'OOM_KILL', dmg: 10, cpu: 3, executeBelow: 0.35 },
      { kind: 'attack', label: 'SWAP_STORM', dmg: 7, cpu: 2, shape: 'cone' },
    ],
    pattern2: [
      { kind: 'attack', label: 'OOM_KILL', dmg: 14, cpu: 3, executeBelow: 0.5 },
      { kind: 'attack', label: 'SWAP_STORM', dmg: 9, cpu: 2, shape: 'cone' },
    ],
  },
  {
    id: 'mcelog',
    name: 'mcelog',
    archetype: 'machine-check logger',
    hp: 100,
    cpu: 7,
    position: { q: 1, r: -2 },
    behavior: 'pattern',
    tier: 'elite',
    range: 2,
    intro: 'mcelog flagged :: uncorrectable hardware errors detected.',
    phase2Intro: 'PHASE 2 :: mcelog melts down — every error is fatal!',
    pattern: [
      { kind: 'status', label: 'MACHINE_CHECK', cpu: 3, status: { kind: 'burn', value: 4 } },
      { kind: 'attack', label: 'CORRECTED_ERR', dmg: 5, hits: 2, cpu: 3, shape: 'line' },
      { kind: 'attack', label: 'FATAL_MCE', dmg: 11, cpu: 4 },
    ],
    pattern2: [
      { kind: 'status', label: 'MACHINE_CHECK', cpu: 3, status: { kind: 'burn', value: 6 } },
      { kind: 'attack', label: 'CORRECTED_ERR', dmg: 6, hits: 3, cpu: 3, shape: 'line' },
      { kind: 'attack', label: 'FATAL_MCE', dmg: 15, cpu: 4 },
    ],
  },
  {
    id: 'systemd',
    name: 'systemd',
    archetype: 'init supervisor',
    hp: 150,
    cpu: 7,
    position: { q: 0, r: -2 },
    behavior: 'pattern',
    tier: 'boss',
    range: 2,
    intro: 'systemd PID 1 :: it manages every process. Including you.',
    phase2Intro: 'PHASE 2 :: systemd enters rescue.target — failed units restart!',
    pattern: [
      { kind: 'attack', label: 'START_UNIT', dmg: 8, cpu: 3 },
      { kind: 'armor', label: 'TARGET_REACHED', armor: 10 },
      { kind: 'status', label: 'MASK_UNIT', cpu: 3, status: { kind: 'vulnerable', value: 1, duration: 2 } },
      { kind: 'attack', label: 'ISOLATE', dmg: 14, cpu: 4, shape: 'blast' },
    ],
    pattern2: [
      { kind: 'attack', label: 'START_UNIT', dmg: 11, hits: 2, cpu: 3 },
      { kind: 'status', label: 'MASK_UNIT', cpu: 3, status: { kind: 'vulnerable', value: 2, duration: 2 } },
      { kind: 'attack', label: 'ISOLATE', dmg: 18, cpu: 4, shape: 'blast' },
    ],
  },
];

/** Enemies with a behaviour of their own instead of a pattern. */
export const SCRIPTED_ENEMIES: EnemyTemplate[] = [
  {
    id: 'cron-d',
    name: 'cron.d',
    archetype: 'scheduler daemon',
    hp: 80,
    cpu: 6,
    position: { q: 0, r: -2 },
    behavior: 'scheduler',
    tier: 'normal',
    intro: 'cron.d detected :: schedules pain on a fixed interval.',
    phase2Intro: 'PHASE 2 :: cron.d accelerates — interval reduced to 3 rounds!',
  },
  {
    id: 'heap-warden',
    name: 'heap.warden',
    archetype: 'memory sentinel',
    hp: 78,
    cpu: 6,
    position: { q: 1, r: -2 },
    behavior: 'sentinel',
    range: 2,
    tier: 'normal',
    intro: 'heap.warden engaged :: quarantines unstable pointers.',
    phase2Intro: 'PHASE 2 :: heap.warden hardens — fortress mode active!',
  },
  {
    id: 'gc-daemon',
    name: 'gc.daemon',
    archetype: 'garbage collector',
    hp: 100,
    cpu: 7,
    position: { q: 0, r: -2 },
    behavior: 'collector',
    range: 2,
    tier: 'boss',
    act: 2,
    intro: 'gc.daemon online :: sweeping all allocated stack memory.',
    phase2Intro: 'PHASE 2 :: gc.daemon frenzied — two rows per sweep!',
  },
  {
    id: 'kernel-panic',
    name: 'kernel.panic',
    archetype: 'system fault daemon',
    hp: 120,
    cpu: 7,
    position: { q: 1, r: -2 },
    behavior: 'panicker',
    tier: 'boss',
    act: 2,
    intro: 'kernel.panic triggered :: BSOD sequence initiated. FINAL BOSS.',
    phase2Intro: 'PHASE 2 :: kernel.panic BERSERK — the board falls apart!',
  },
];

/** Every main enemy. */
export const ENEMIES: EnemyTemplate[] = [...SCRIPTED_ENEMIES, ...PATTERN_ENEMIES];

export interface EnemyInfo {
  id: string;
  name: string;
  archetype: string;
  tier: EnemyTier;
}

/** Display info for a registered enemy id (used by the map screen). */
export function getEnemyInfo(id: string): EnemyInfo {
  const e = [...ENEMIES, ...MINIONS].find((en) => en.id === id);
  return { id, name: e?.name ?? id, archetype: e?.archetype ?? 'unknown process', tier: e?.tier ?? 'normal' };
}
