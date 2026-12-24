export interface ModuleDefinition {
  id: string;
  name: string;
  archetype: string;
  emoji: string;
  flavor: string;
  passive: string;
  hp: number;
  cpu: number;
  complexity: string;
  /** Bug Bounty price to unlock; undefined means available from the start. */
  unlockCost?: number;
}

export const MODULES: ModuleDefinition[] = [
  {
    id: 'netfilter',
    name: 'netfilter.ko',
    archetype: 'packet filter daemon',
    emoji: '🔥',
    flavor: '"DROP everything. ACCEPT nothing."',
    passive: 'All enemies take 6 damage at the start of each round.',
    hp: 90,
    cpu: 8,
    complexity: '★★☆☆☆',
  },
  {
    id: 'ext4',
    name: 'ext4.ko',
    archetype: 'journaling filesystem',
    emoji: '💾',
    flavor: '"Your data is safe. Probably."',
    passive: 'Start each combat with 4 armor.',
    hp: 120,
    cpu: 8,
    complexity: '★★★☆☆',
  },
  {
    id: 'nvidia',
    name: 'nvidia.ko',
    archetype: 'GPU compute daemon',
    emoji: '🎮',
    flavor: '"One core is never enough."',
    passive: 'Draw 1 extra card per round (hand size: 6).',
    hp: 70,
    cpu: 9,
    complexity: '★★★★☆',
  },
  {
    id: 'wireguard',
    name: 'wireguard.ko',
    archetype: 'encrypted tunnel',
    emoji: '🔐',
    flavor: '"Every packet is a handshake."',
    passive: 'Gain 1 armor each time you apply a status effect to an enemy.',
    hp: 85,
    cpu: 8,
    complexity: '★★★☆☆',
    unlockCost: 60,
  },
  {
    id: 'bpf',
    name: 'bpf.o',
    archetype: 'verifier-bypassing probe',
    emoji: '🧬',
    flavor: '"It passed the verifier. Mostly."',
    passive: 'The first damage card each round deals ×1.5 damage.',
    hp: 90,
    cpu: 10,
    complexity: '★★★★★',
    unlockCost: 100,
  },
];
