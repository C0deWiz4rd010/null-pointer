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
  | 'fuzzer';

export interface Relic {
  id: RelicId;
  name: string;
  ascii: string;
  description: string;
}

export const RELIC_LIBRARY: Relic[] = [
  {
    id: 'overclock_chip',
    name: 'OVERCLOCK_CHIP',
    ascii: 'CPU_MAX += 2',
    description: '+2 max CPU every combat.',
  },
  {
    id: 'firewall',
    name: 'FIREWALL',
    ascii: 'IPTABLES -A',
    description: 'Start each combat with 6 armor.',
  },
  {
    id: 'cache_line',
    name: 'CACHE_LINE',
    ascii: 'L1_PREFETCH',
    description: 'Draw 1 extra card at the start of each round.',
  },
  {
    id: 'watchdog_timer',
    name: 'WATCHDOG_TIMER',
    ascii: 'WDT_RESET',
    description: 'When HP drops below 25, auto-gain 8 armor (once per combat).',
  },
  {
    id: 'stack_frame',
    name: 'STACK_FRAME',
    ascii: 'PUSH×2',
    description: 'PUSH loads 2 stack entries instead of 1.',
  },
  {
    id: 'interrupt_mask',
    name: 'INTERRUPT_MASK',
    ascii: 'IRQ_MASK',
    description: 'Reduce all damage taken by 2.',
  },
  {
    id: 'memory_leak',
    name: 'MEMORY_LEAK',
    ascii: 'UNCLAIMED_HEAP',
    description: 'Gain 1 extra CPU at the start of each round.',
  },
  {
    id: 'branch_predictor',
    name: 'BRANCH_PREDICTOR',
    ascii: 'SPECULATIVE_EX',
    description: 'The first card played each round costs 1 less CPU.',
  },
  {
    id: 'null_dereference',
    name: 'NULL_DEREFERENCE',
    ascii: '*(0x00) → 1HP',
    description: 'Once per run: survive a lethal hit with exactly 1 HP.',
  },
  {
    id: 'heat_sink',
    name: 'HEAT_SINK',
    ascii: 'THERMAL_PAD',
    description: 'After each combat, repair 6 extra HP.',
  },
  {
    id: 'data_miner',
    name: 'DATA_MINER',
    ascii: 'HASH_RATE ×1.25',
    description: 'Gain 25% more cycles from combat rewards.',
  },
  {
    id: 'redundant_array',
    name: 'REDUNDANT_ARRAY',
    ascii: 'RAID_1',
    description: '+12 max HP for the rest of the run.',
  },
  {
    id: 'hot_swap',
    name: 'HOT_SWAP',
    ascii: 'PCIe_HOTPLUG',
    description: 'Draw 2 extra cards at the start of each combat.',
  },
  {
    id: 'jit_compiler',
    name: 'JIT_COMPILER',
    ascii: 'TRACE_COMPILE',
    description: 'Your first damage effect each combat deals +4 damage.',
  },
  {
    id: 'core_dump',
    name: 'CORE_DUMP',
    ascii: 'SALVAGE_PAGES',
    description: 'Gain 4 cycles for every enemy you defeat.',
  },
  {
    id: 'swap_partition',
    name: 'SWAP_PARTITION',
    ascii: 'PAGE_OUT',
    description: 'Once per combat, when HP falls below 30%, restore 15 HP.',
  },
  {
    id: 'kernel_patch',
    name: 'KERNEL_PATCH',
    ascii: 'LIVEPATCH',
    description: 'Gain 2 armor at the start of every round.',
  },
  {
    id: 'root_kit',
    name: 'ROOT_KIT',
    ascii: 'HOOK_SYSCALL',
    description: 'Enemies start each combat vulnerable for 2 rounds.',
  },
  {
    id: 'fuzzer',
    name: 'FUZZER',
    ascii: 'AFL++ --crash',
    description: 'Burn ticks on enemies deal +2 damage.',
  },
];
