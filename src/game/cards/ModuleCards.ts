import type { CardDefinition } from './types';

/** Five cards per module. They only turn up in drafts, shops and events of their own module. */
export const MODULE_CARDS: readonly CardDefinition[] = [
  // ── netfilter.ko: traps, shoves, starving the enemy ───────────────────────
  {
    id: 'NF-1', name: 'iptables -I', ascii: '-I INPUT 1 -j DROP', module: 'netfilter', cost: 1, rarity: 'common',
    description: 'Set a DROP rule on a free hex up to 3 hexes away. Draw 1 card.',
    tags: ['netfilter', 'trap', 'draw'], target: 'hex', range: { min: 1, max: 3 },
    effects: [{ type: 'setDrop', value: 0 }, { type: 'draw', value: 1 }],
  },
  {
    id: 'NF-2', name: 'REJECT', ascii: '-j REJECT --with rst', module: 'netfilter', cost: 1, rarity: 'common',
    description: 'Deal 5 damage and push the target 2 hexes.',
    tags: ['netfilter', 'damage', 'push'], target: 'enemy', range: { min: 1, max: 2 },
    effects: [{ type: 'damage', value: 5 }, { type: 'push', value: 2 }],
  },
  {
    id: 'NF-3', name: 'conntrack', ascii: '--state ESTABLISHED', module: 'netfilter', cost: 1, rarity: 'uncommon',
    description: 'Gain 4 armor, and 3 more for every DROP rule on the board.',
    tags: ['netfilter', 'armor', 'trap'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'armor', value: 4 }, { type: 'armorPerDrop', value: 3 }],
  },
  {
    id: 'NF-4', name: 'iptables -Z', ascii: 'iptables -Z FORWARD', module: 'netfilter', cost: 1, rarity: 'uncommon',
    description: 'Every DROP rule goes off: 9 damage to enemies on it and next to it. The rules are used up.',
    tags: ['netfilter', 'trap', 'aoe', 'damage'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'fireDrops', value: 9 }],
  },
  {
    id: 'NF-5', name: 'TARPIT', ascii: '-j TARPIT', module: 'netfilter', cost: 2, rarity: 'rare',
    description: 'Select a hex; all enemies on it and next to it take 7 damage, lose 3 CPU and are rooted for 1 round.',
    tags: ['netfilter', 'aoe', 'cpu', 'root'], target: 'aoe', range: { min: 0, max: 3 }, radius: 1,
    effects: [{ type: 'damage', value: 7 }, { type: 'enemyCpuLoss', value: 3 }, { type: 'applyStatus', status: 'root', value: 1, duration: 1, target: 'enemy' }],
  },

  // ── ext4.ko: armor that stays, and what it can do ─────────────────────────
  {
    id: 'FS-1', name: 'commit', ascii: 'jbd2: commit', module: 'ext4', cost: 1, rarity: 'uncommon',
    description: 'Deal as much damage as you have armor. You keep the armor.',
    tags: ['ext4', 'damage', 'armor'], target: 'enemy', range: { min: 1, max: 2 },
    effects: [{ type: 'damagePerArmor', value: 1 }],
  },
  {
    id: 'FS-2', name: 'fsync()', ascii: 'fsync(fd)', module: 'ext4', cost: 1, rarity: 'common',
    description: 'Gain 6 armor and restore 3 HP.',
    tags: ['ext4', 'armor', 'heal'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'armor', value: 6 }, { type: 'heal', value: 3 }],
  },
  {
    id: 'FS-3', name: 'snapshot', ascii: 'lvcreate -s', module: 'ext4', cost: 1, rarity: 'uncommon',
    description: 'Restore the HP you lost in the last enemy phase, up to 8.',
    tags: ['ext4', 'heal'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'healLoss', value: 8 }],
  },
  {
    id: 'FS-4', name: 'inode_lock', ascii: 'inode_lock(dir)', module: 'ext4', cost: 2, rarity: 'common',
    description: 'Deal 9 damage and gain 9 armor.',
    tags: ['ext4', 'damage', 'armor'], target: 'enemy', range: { min: 1, max: 2 },
    effects: [{ type: 'damage', value: 9 }, { type: 'armor', value: 9 }],
  },
  {
    id: 'FS-5', name: 'fallocate', ascii: 'fallocate -l 2x', module: 'ext4', cost: 2, rarity: 'rare', ephemeral: true,
    description: 'Double your armor, by up to 20.',
    tags: ['ext4', 'armor'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'armorDouble', value: 20 }],
  },

  // ── nvidia.ko: fill the stack, then hit everything ────────────────────────
  {
    id: 'NV-1', name: 'cuda_init', ascii: 'cuInit(0)', module: 'nvidia', cost: 0, rarity: 'common', ephemeral: true,
    description: 'Push 2 entries onto the stack. Draw 1 card.',
    tags: ['nvidia', 'stack', 'draw'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'stackPush', value: 2 }, { type: 'draw', value: 1 }],
  },
  {
    id: 'NV-2', name: 'dispatch', ascii: 'cuLaunchKernel()', module: 'nvidia', cost: 1, rarity: 'common',
    description: 'Deal 5 damage and push 2 entries onto the stack.',
    tags: ['nvidia', 'damage', 'stack', 'ranged'], target: 'enemy', range: { min: 1, max: 3 },
    effects: [{ type: 'damage', value: 5 }, { type: 'stackPush', value: 2 }],
  },
  {
    id: 'NV-3', name: 'SIMD', ascii: 'vmulps zmm0', module: 'nvidia', cost: 2, rarity: 'uncommon',
    description: 'Deal 4 damage 3 times.',
    tags: ['nvidia', 'damage', 'multihit', 'ranged'], target: 'enemy', range: { min: 1, max: 4 },
    effects: [{ type: 'damage', value: 4 }, { type: 'damage', value: 4 }, { type: 'damage', value: 4 }],
  },
  {
    id: 'NV-4', name: 'vsync', ascii: 'vblank_mode=1', module: 'nvidia', cost: 1, rarity: 'uncommon',
    description: 'Gain 2 armor for every stack entry. The stack stays.',
    tags: ['nvidia', 'armor', 'stack'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'armorPerStack', value: 2 }],
  },
  {
    id: 'NV-5', name: 'RTX_ON', ascii: 'traceRays()', module: 'nvidia', cost: 3, rarity: 'rare',
    description: 'Select a hex; all enemies within 2 hexes of it take 4 damage per stack entry (minimum 4). Uses up the stack.',
    tags: ['nvidia', 'aoe', 'damage', 'stack'], target: 'aoe', range: { min: 0, max: 3 }, radius: 2,
    effects: [{ type: 'damagePerStack', value: 4, spends: 99 }],
  },

  // ── wireguard.ko: every ailment is armor, distance is life ────────────────
  {
    id: 'WG-1', name: 'handshake', ascii: 'Noise_IKpsk2', module: 'wireguard', cost: 1, rarity: 'common',
    description: 'Apply Burn 2 and Vulnerable 1 for 2 rounds.',
    tags: ['wireguard', 'burn', 'vulnerable', 'ranged'], target: 'enemy', range: { min: 1, max: 3 },
    effects: [{ type: 'applyStatus', status: 'burn', value: 2, target: 'enemy' }, { type: 'applyStatus', status: 'vulnerable', value: 1, duration: 2, target: 'enemy' }],
  },
  {
    id: 'WG-2', name: 'roaming', ascii: 'endpoint = new', module: 'wireguard', cost: 2, rarity: 'common',
    description: 'Swap places with an enemy and deal 6 damage to it.',
    tags: ['wireguard', 'move', 'damage'], target: 'enemy', range: { min: 1, max: 3 },
    effects: [{ type: 'swap', value: 0 }, { type: 'damage', value: 6 }],
  },
  {
    id: 'WG-3', name: 'cryptokey', ascii: 'ChaCha20Poly1305', module: 'wireguard', cost: 2, rarity: 'uncommon',
    description: 'All enemies within 2 hexes of you get Burn 3. Gain 2 armor.',
    tags: ['wireguard', 'aoe', 'burn', 'armor'], target: 'aoe', range: { min: 0, max: 0 }, radius: 2, upgradesCost: true,
    effects: [{ type: 'applyStatus', status: 'burn', value: 3, target: 'enemy' }, { type: 'armor', value: 2 }],
  },
  {
    id: 'WG-4', name: 'rekey', ascii: 'REKEY_AFTER_TIME', module: 'wireguard', cost: 1, rarity: 'uncommon',
    description: 'The target takes damage equal to its Burn at once. It keeps burning.',
    tags: ['wireguard', 'burn', 'damage', 'ranged'], target: 'enemy', range: { min: 1, max: 4 },
    effects: [{ type: 'burnNow', value: 1 }],
  },
  {
    id: 'WG-5', name: 'allowed-ips', ascii: '0.0.0.0/0, ::/0', module: 'wireguard', cost: 2, rarity: 'rare',
    description: 'Apply Burn 4, Vulnerable 1 for 2 rounds, Shield Break for 2 rounds and Root for 1 round.',
    tags: ['wireguard', 'burn', 'vulnerable', 'root'], target: 'enemy', range: { min: 1, max: 4 },
    effects: [
      { type: 'applyStatus', status: 'burn', value: 4, target: 'enemy' }, { type: 'applyStatus', status: 'vulnerable', value: 1, duration: 2, target: 'enemy' },
      { type: 'applyStatus', status: 'shieldBreak', value: 1, duration: 2, target: 'enemy' }, { type: 'applyStatus', status: 'root', value: 1, duration: 1, target: 'enemy' },
    ],
  },

  // ── bpf.o: playing with the roll of the round ─────────────────────────────
  {
    id: 'BP-1', name: 'kprobe', ascii: 'SEC("kprobe/…")', module: 'bpf', cost: 1, rarity: 'common',
    description: 'Deal 5 damage, then roll the damage multiplier of this round again.',
    tags: ['bpf', 'damage', 'ranged'], target: 'enemy', range: { min: 1, max: 3 },
    effects: [{ type: 'damage', value: 5 }, { type: 'reroll', value: 0 }],
  },
  {
    id: 'BP-2', name: 'tail_call', ascii: 'bpf_tail_call()', module: 'bpf', cost: 0, rarity: 'common', ephemeral: true,
    description: 'Roll the damage multiplier of this round again. Draw 1 card.',
    tags: ['bpf', 'draw'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'reroll', value: 0 }, { type: 'draw', value: 1 }],
  },
  {
    id: 'BP-3', name: 'bpf_map', ascii: 'bpf_map_lookup()', module: 'bpf', cost: 1, rarity: 'uncommon',
    description: 'Gain 6 armor times the damage multiplier of this round. The multiplier stays.',
    tags: ['bpf', 'armor'], target: 'none', range: { min: 0, max: 0 },
    effects: [{ type: 'armorByRoll', value: 6 }],
  },
  {
    id: 'BP-4', name: 'jit_spray', ascii: 'bpf_jit_enable=1', module: 'bpf', cost: 2, rarity: 'uncommon',
    description: 'Deal 3 damage 4 times.',
    tags: ['bpf', 'damage', 'multihit', 'ranged'], target: 'enemy', range: { min: 1, max: 3 },
    effects: [{ type: 'damage', value: 3 }, { type: 'damage', value: 3 }, { type: 'damage', value: 3 }, { type: 'damage', value: 3 }],
  },
  {
    id: 'BP-5', name: 'unsafe_ptr', ascii: '*(u64 *)(r1 + off)', module: 'bpf', cost: 2, rarity: 'rare',
    description: 'Deal 9 damage. If the damage multiplier is at least ×1.5, deal 9 more.',
    tags: ['bpf', 'damage', 'conditional'], target: 'enemy', range: { min: 1, max: 2 },
    effects: [{ type: 'damage', value: 9 }, { type: 'damage', value: 9, condition: { kind: 'rollAtLeast', value: 1.5 } }],
  },
];

/** Services for the heap: once played they stay for the rest of the fight. */
export const HEAP_CARDS: readonly CardDefinition[] = [
  {
    id: 'HP-1', name: 'kworker', ascii: 'kworker/0:1', cost: 3, rarity: 'rare', service: { kind: 'kworker', value: 4 },
    description: 'Heap: the 4th card you play each round costs nothing. A second kworker pays for the 5th.',
    tags: ['heap', 'cpu'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
  {
    id: 'HP-2', name: 'swapd', ascii: 'kswapd0', cost: 1, rarity: 'uncommon', service: { kind: 'swapd', value: 1 },
    description: 'Heap: whenever you move, gain 1 armor.',
    tags: ['heap', 'move', 'armor'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
  {
    id: 'HP-3', name: 'oom_killer', ascii: 'oom_score_adj', cost: 1, rarity: 'uncommon', service: { kind: 'oom_killer', value: 2 },
    description: 'Heap: whenever an enemy dies, gain 2 CPU and draw 2 cards.',
    tags: ['heap', 'cpu', 'draw'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
  {
    id: 'HP-4', name: 'atd', ascii: 'at now + 1 round', cost: 2, rarity: 'uncommon', service: { kind: 'atd', value: 3 },
    description: 'Heap: at the start of each round the nearest enemy takes 3 damage.',
    tags: ['heap', 'damage'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
  {
    id: 'HP-5', name: 'inotify', ascii: 'IN_ATTRIB', cost: 1, rarity: 'uncommon', service: { kind: 'inotify', value: 1 },
    description: 'Heap: whenever you apply a status effect to an enemy, it takes 1 damage.',
    tags: ['heap', 'damage'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
  {
    id: 'HP-6', name: 'cpuidle', ascii: 'C6 state', cost: 2, rarity: 'rare', service: { kind: 'cpuidle', value: 3 },
    description: 'Heap: at the end of your turn, gain 3 armor for every unused CPU.',
    tags: ['heap', 'armor', 'cpu'], target: 'none', range: { min: 0, max: 0 }, effects: [],
  },
];
