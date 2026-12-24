import type { EnemyTier } from '../combat/enemies';

/** One figure of a group. `hp` and `dmg` scale it for groups that would otherwise be too strong. */
export interface Member {
  id: string;
  hp?: number;
  dmg?: number;
  /** Start hex; without it the figure takes the usual place of its kind. */
  at?: readonly [q: number, r: number];
}

export interface Encounter {
  id: string;
  tier: EnemyTier;
  /** Acts (from 0) it can appear in. */
  acts: readonly number[];
  /** The first one leads: it decides name, reward and music. */
  members: readonly [Member, ...Member[]];
  /** Simple enough for the first fight of a run. */
  opening?: boolean;
}

/** The order matters: run plans pick by index, so reordering changes all seeds. */
export const ENCOUNTERS: readonly Encounter[] = [
  // Act 1: one new idea at a time.
  { id: 'lone-timer', tier: 'normal', acts: [0], opening: true, members: [{ id: 'cron-d', hp: 1.3 }] },
  { id: 'leaky-session', tier: 'normal', acts: [0], opening: true, members: [{ id: 'ssh-agent' }, { id: 'proc-leak' }] },
  { id: 'leaky-container', tier: 'normal', acts: [0, 1], opening: true, members: [{ id: 'dockerd' }, { id: 'proc-leak' }] },
  { id: 'guarded-heap', tier: 'normal', acts: [0, 1], members: [{ id: 'heap-warden', hp: 0.9 }, { id: 'watchdog-d', at: [0, -1] }] },
  { id: 'memory-leak', tier: 'normal', acts: [0], members: [{ id: 'proc-leak', at: [0, -2] }, { id: 'proc-leak', at: [-2, 0] }, { id: 'proc-leak', at: [2, -2] }] },
  // Act 2: groups that ask who has to fall first.
  { id: 'zombie-jobs', tier: 'normal', acts: [1], members: [{ id: 'cron-d' }, { id: 'zombie-proc' }] },
  { id: 'agent-guard', tier: 'normal', acts: [1], members: [{ id: 'ssh-agent' }, { id: 'watchdog-d', at: [0, -1] }] },
  { id: 'irq-storm', tier: 'normal', acts: [1, 2], members: [{ id: 'ksoftirqd' }, { id: 'fork-bomb' }] },
  // Act 3: several dangers at once.
  { id: 'graveyard', tier: 'normal', acts: [1, 2], members: [{ id: 'rcu-gp', hp: 0.85 }, { id: 'zombie-proc', hp: 0.8, dmg: 0.8, at: [-1, -1] }, { id: 'zombie-proc', hp: 0.8, dmg: 0.8, at: [2, -1] }] },
  { id: 'split-brain', tier: 'normal', acts: [2], members: [{ id: 'ssh-agent', hp: 0.75, dmg: 0.8 }, { id: 'ksoftirqd', hp: 0.75, dmg: 0.8, at: [2, -2] }] },
  { id: 'fork-storm', tier: 'normal', acts: [2], members: [{ id: 'fork-bomb', hp: 1.5, at: [0, -2] }, { id: 'fork-bomb', hp: 1.5, at: [-2, 0] }] },
  { id: 'process-tree', tier: 'normal', acts: [2], members: [
    { id: 'zombie-proc', hp: 0.8, dmg: 0.8, at: [0, -2] }, { id: 'proc-leak', hp: 0.8, dmg: 0.8, at: [-1, -1] },
    { id: 'fork-bomb', dmg: 0.8, at: [2, -2] }, { id: 'watchdog-d', hp: 0.8, dmg: 0.8, at: [0, -1] },
  ] },
  // Elites.
  { id: 'reaper-pack', tier: 'elite', acts: [0, 1, 2], members: [{ id: 'oom-killer' }, { id: 'zombie-proc' }] },
  { id: 'machine-guard', tier: 'elite', acts: [0, 1, 2], members: [{ id: 'mcelog' }, { id: 'watchdog-d', at: [0, -1] }] },
  // One boss per act.
  { id: 'boss-gc', tier: 'boss', acts: [0], members: [{ id: 'gc-daemon' }, { id: 'proc-leak' }] },
  { id: 'boss-systemd', tier: 'boss', acts: [1], members: [{ id: 'systemd' }, { id: 'service', at: [-1, -1] }, { id: 'service', at: [2, -2] }] },
  { id: 'boss-panic', tier: 'boss', acts: [2], members: [{ id: 'kernel-panic' }, { id: 'zombie-proc' }] },
];

export const findEncounter = (id: string | undefined): Encounter | undefined => ENCOUNTERS.find((e) => e.id === id);
