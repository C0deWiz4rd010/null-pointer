/** The active ability of a module. The rules live in `CombatSystem.useAbility`. */
export interface Ability {
  name: string;
  cost: number;
  limit: 'round' | 'fight';
  /** What the player has to point at; null: it works at once. */
  aim: 'hex' | 'enemy' | null;
  range: number;
  text: string;
}

export const DROP_DAMAGE = 7;
export const MAX_DROPS = 3;
export const JOURNAL_ARMOR = 12;
export const ROLLBACK_MAX = 20;
export const PARALLEL_STACK = 4;
export const PARALLEL_SHARE = 0.4;
/** What `bpf.o` may roll at the start of a round. */
export const VERIFIER_ROLLS: readonly number[] = [0.75, 1, 1.25, 1.5, 2];

export const ABILITIES: Record<string, Ability> = {
  netfilter: {
    name: 'iptables -A',
    cost: 2,
    limit: 'round',
    aim: 'hex',
    range: 3,
    text: 'Set a DROP rule on a free hex. The next enemy that enters it takes 7 damage. Up to 3 rules.',
  },
  ext4: {
    name: 'rollback',
    cost: 2,
    limit: 'fight',
    aim: null,
    range: 0,
    text: 'Restore the HP you lost in the last enemy phase, up to 20.',
  },
  nvidia: {
    name: 'nvcc -O3',
    cost: 0,
    limit: 'fight',
    aim: null,
    range: 0,
    text: 'Your cards cost half this round. Next round they cost 1 more.',
  },
  wireguard: {
    name: 'wg-quick up',
    cost: 2,
    limit: 'round',
    aim: 'enemy',
    range: 3,
    text: 'Swap places with an enemy up to 3 hexes away.',
  },
  bpf: {
    name: 'verifier retry',
    cost: 0,
    limit: 'round',
    aim: null,
    range: 0,
    text: 'Roll the damage multiplier of this round again.',
  },
};
