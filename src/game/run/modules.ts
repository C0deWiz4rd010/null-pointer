export interface ModuleDefinition {
  id: string;
  name: string;
  archetype: string;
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
    flavor: '"DROP everything. ACCEPT nothing."',
    passive: 'All enemies take 3 damage at the start of each round.',
    hp: 104,
    cpu: 5,
    complexity: '★★☆☆☆',
  },
  {
    id: 'ext4',
    name: 'ext4.ko',
    archetype: 'journaling filesystem',
    flavor: '"Your data is safe. Probably."',
    passive: 'Start each combat with 4 armor. Up to 12 armor stays from round to round.',
    hp: 120,
    cpu: 5,
    complexity: '★★★☆☆',
  },
  {
    id: 'nvidia',
    name: 'nvidia.ko',
    archetype: 'GPU compute daemon',
    flavor: '"One core is never enough."',
    passive: 'Draw 1 extra card per round. With 4 or more stack, single hits deal 40% to all other enemies.',
    hp: 88,
    cpu: 5,
    complexity: '★★★★☆',
  },
  {
    id: 'wireguard',
    name: 'wireguard.ko',
    archetype: 'encrypted tunnel',
    flavor: '"Every packet is a handshake."',
    passive: 'Gain 1 armor each time you apply a status effect to an enemy.',
    hp: 66,
    cpu: 4,
    complexity: '★★★☆☆',
    unlockCost: 60,
  },
  {
    id: 'bpf',
    name: 'bpf.o',
    archetype: 'verifier-bypassing probe',
    flavor: '"It passed the verifier. Mostly."',
    passive: 'Each round rolls a multiplier from ×0.75 to ×2 for your next damage card.',
    hp: 100,
    cpu: 5,
    complexity: '★★★★★',
    unlockCost: 100,
  },
];
