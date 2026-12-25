export type RelicId =
  | 'overclock_chip'
  | 'firewall'
  | 'cache_line'
  | 'watchdog_timer'
  | 'stack_frame'
  | 'interrupt_mask'
  | 'memory_leak'
  | 'branch_predictor'
  | 'null_dereference'
  | 'heat_sink'
  | 'data_miner'
  | 'redundant_array'
  | 'hot_swap'
  | 'jit_compiler'
  | 'core_dump'
  | 'swap_partition'
  | 'kernel_patch'
  | 'root_kit'
  | 'fuzzer'
  | 'root_shell'
  | 'overcommit'
  | 'bare_metal'
  | 'tainted_kernel'
  | 'preempt_rt'
  | 'golden_image'
  | 'huge_pages'
  | 'open_port';

/** Common ones lie around everywhere, rare ones are guarded by elites, those of the bosses have a price. */
export type RelicTier = 'common' | 'rare' | 'boss';

export interface Relic {
  id: RelicId;
  tier: RelicTier;
  name: string;
  description: string;
}

export const RELIC_LIBRARY: Relic[] = [
  {
    id: 'overclock_chip',
    tier: 'rare',
    name: 'OVERCLOCK_CHIP',
    description: '+2 max CPU every combat.',
  },
  {
    id: 'firewall',
    tier: 'common',
    name: 'FIREWALL',
    description: 'Start each combat with 6 armor.',
  },
  {
    id: 'cache_line',
    tier: 'rare',
    name: 'CACHE_LINE',
    description: 'Draw 1 extra card at the start of each round.',
  },
  {
    id: 'watchdog_timer',
    tier: 'common',
    name: 'WATCHDOG_TIMER',
    description: 'When HP drops below 25, auto-gain 8 armor (once per combat).',
  },
  {
    id: 'stack_frame',
    tier: 'common',
    name: 'STACK_FRAME',
    description: 'PUSH loads 2 stack entries instead of 1.',
  },
  {
    id: 'interrupt_mask',
    tier: 'rare',
    name: 'INTERRUPT_MASK',
    description: 'Reduce all damage taken by 2.',
  },
  {
    id: 'memory_leak',
    tier: 'rare',
    name: 'MEMORY_LEAK',
    description: 'Gain 1 extra CPU at the start of each round.',
  },
  {
    id: 'branch_predictor',
    tier: 'rare',
    name: 'BRANCH_PREDICTOR',
    description: 'The first card played each round costs 1 less CPU.',
  },
  {
    id: 'null_dereference',
    tier: 'rare',
    name: 'NULL_DEREFERENCE',
    description: 'Once per run: survive a lethal hit with exactly 1 HP.',
  },
  {
    id: 'heat_sink',
    tier: 'common',
    name: 'HEAT_SINK',
    description: 'After each combat, repair 6 extra HP.',
  },
  {
    id: 'data_miner',
    tier: 'common',
    name: 'DATA_MINER',
    description: 'Gain 25% more cycles from combat rewards.',
  },
  {
    id: 'redundant_array',
    tier: 'rare',
    name: 'REDUNDANT_ARRAY',
    description: '+12 max HP for the rest of the run.',
  },
  {
    id: 'hot_swap',
    tier: 'common',
    name: 'HOT_SWAP',
    description: 'Draw 2 extra cards at the start of each combat.',
  },
  {
    id: 'jit_compiler',
    tier: 'common',
    name: 'JIT_COMPILER',
    description: 'Your first damage effect each combat deals +4 damage.',
  },
  {
    id: 'core_dump',
    tier: 'common',
    name: 'CORE_DUMP',
    description: 'Gain 4 cycles for every enemy you defeat.',
  },
  {
    id: 'swap_partition',
    tier: 'common',
    name: 'SWAP_PARTITION',
    description: 'Once per combat, when HP falls below 30%, restore 15 HP.',
  },
  {
    id: 'kernel_patch',
    tier: 'common',
    name: 'KERNEL_PATCH',
    description: 'Gain 2 armor at the start of every round.',
  },
  {
    id: 'root_kit',
    tier: 'rare',
    name: 'ROOT_KIT',
    description: 'Enemies start each combat vulnerable for 2 rounds.',
  },
  {
    id: 'fuzzer',
    tier: 'common',
    name: 'FUZZER',
    description: 'Burn ticks on enemies deal +2 damage.',
  },
  {
    id: 'root_shell',
    tier: 'boss',
    name: 'ROOT_SHELL',
    description: '2 more CPU each round. Fights no longer repair you.',
  },
  {
    id: 'overcommit',
    tier: 'boss',
    name: 'OVERCOMMIT',
    description: 'Draw 2 more cards each round. From round 2 on, lose 2 HP at the start of each round, never the last one.',
  },
  {
    id: 'bare_metal',
    tier: 'boss',
    name: 'BARE_METAL',
    description: 'Gain 6 armor at the start of every round. 15 less max HP.',
  },
  {
    id: 'tainted_kernel',
    tier: 'boss',
    name: 'TAINTED_KERNEL',
    description: 'Hits from your cards deal 2 more damage. Hits on you deal 1 more.',
  },
  {
    id: 'preempt_rt',
    tier: 'boss',
    name: 'PREEMPT_RT',
    description: 'The first 3 steps each round are free. Draw 1 card less each round.',
  },
  {
    id: 'golden_image',
    tier: 'boss',
    name: 'GOLDEN_IMAGE',
    description: 'Upgrades every card in your deck, once. 10 less max HP, and fights no longer pay cycles.',
  },
  {
    id: 'huge_pages',
    tier: 'boss',
    name: 'HUGE_PAGES',
    description: '30 more max HP. 1 less CPU in the first round of each fight.',
  },
  {
    id: 'open_port',
    tier: 'boss',
    name: 'OPEN_PORT',
    description: '150 cycles at once, and fights pay twice the cycles. Enemies start each fight with 3 armor.',
  },
];
