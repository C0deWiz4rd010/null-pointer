export type EventEffect =
  | { type: 'heal'; value: number }
  | { type: 'damage'; value: number }
  | { type: 'cycles'; value: number }
  | { type: 'maxHp'; value: number }
  | { type: 'addCard'; rarity: 'common' | 'uncommon' | 'rare' | 'exhaust' }
  | { type: 'addRelic' }
  | { type: 'removeRandomCard' }
  | { type: 'upgradeRandomCard' };

export interface EventChoice {
  key: 'A' | 'B' | 'C';
  label: string;
  sub: string;
  effects: EventEffect[];
  /** Cycles the player must hold to pick this option (the cost itself is a `cycles` effect). */
  requiresCycles?: number;
}

export interface GameEvent {
  id: string;
  prompt: string;
  title: string;
  body: string;
  choices: EventChoice[];
}

/** What waits in a store on the map. Unlike the events it is never drawn at random. */
export const CACHE_EVENT: GameEvent = {
  id: 'cache',
  prompt: '★ UNCLAIMED ALLOCATION ★',
  title: '$ ls /var/cache/unclaimed',
  body: 'A crate that no process ever freed. The lock is open and nobody is watching, but you can only carry one thing out.',
  choices: [
    { key: 'A', label: 'Take the hardware', sub: 'Install a random relic.', effects: [{ type: 'addRelic' }] },
    { key: 'B', label: 'Take the opcode', sub: 'Add a random rare card to your deck.', effects: [{ type: 'addCard', rarity: 'rare' }] },
    { key: 'C', label: 'Take the cycles', sub: 'Gain 45 cycles.', effects: [{ type: 'cycles', value: 45 }] },
  ],
};

const LEAVE = (label: string, sub = 'Nothing happens.'): EventChoice => ({ key: 'C', label, sub, effects: [] });

export const GAME_EVENTS: GameEvent[] = [
  {
    id: 'fsck',
    prompt: '★ FILESYSTEM ANOMALY ★',
    title: '$ fsck /dev/segment_0x00',
    body: 'Your memory sectors are fragmented. A repair utility offers to patch your allocation table. Decide how to proceed before the next sector scan.',
    choices: [
      { key: 'A', label: 'fsck -y — Heal scan buffer', sub: 'Restore 25 HP from freed buffer space.', effects: [{ type: 'heal', value: 25 }] },
      { key: 'B', label: 'mkfs — Reformat and inject', sub: 'Add a random RARE opcode to your deck.', effects: [{ type: 'addCard', rarity: 'rare' }] },
      LEAVE('fsck -n — Ignore warning', 'Nothing happens. Risk remains.'),
    ],
  },
  {
    id: 'core_dump',
    prompt: '★ CORE DUMP DETECTED ★',
    title: '/var/crash/segment_0x7A3F.core',
    body: 'A previous crash left a core dump in volatile memory. Analysing it could yield valuable opcodes — or expose more corruption. The dump is decaying. Decide quickly.',
    choices: [
      { key: 'A', label: 'gdb core — Safe analysis', sub: 'Restore 20 HP from stable memory regions.', effects: [{ type: 'heal', value: 20 }] },
      { key: 'B', label: 'strings core — Extract opcodes', sub: 'Take 8 damage from unstable parsing. Add a random RARE card.', effects: [{ type: 'damage', value: 8 }, { type: 'addCard', rarity: 'rare' }] },
      LEAVE('rm core — Discard safely', 'Nothing. The dump is overwritten.'),
    ],
  },
  {
    id: 'strace',
    prompt: '★ UNKNOWN PROCESS TRACED ★',
    title: '$ strace -p 0x???? -e trace=all',
    body: "You have intercepted a system call trace from an unidentified process. It contains fragments of an unknown module's hardware interface. Time-sensitive: the process is about to self-terminate.",
    choices: [
      { key: 'A', label: 'Harvest rare opcode', sub: 'Add a random RARE card to your deck.', effects: [{ type: 'addCard', rarity: 'rare' }] },
      { key: 'B', label: 'Install hardware relic', sub: 'Install a random hardware RELIC from the trace.', effects: [{ type: 'addRelic' }] },
      { key: 'C', label: 'SIGKILL process', sub: 'Safe termination. Restore 15 HP.', effects: [{ type: 'heal', value: 15 }] },
    ],
  },
  {
    id: 'chmod',
    prompt: '★ UNAUTHORIZED EXECUTABLE ★',
    title: '-rwsr-xr-x 1 root root exploit.bin',
    body: 'A SUID exploit binary has been found with root-level permissions. Executing it is dangerous but may grant extraordinary power. The binary is self-deleting in 3 cycles.',
    choices: [
      { key: 'A', label: './exploit.bin — Execute', sub: 'Add a once-per-run EXHAUST opcode to your deck.', effects: [{ type: 'addCard', rarity: 'exhaust' }] },
      { key: 'B', label: 'chmod 000 — Quarantine', sub: 'Restore 22 HP. The binary is locked.', effects: [{ type: 'heal', value: 22 }] },
      LEAVE('shred — Destroy permanently', 'Nothing. The binary is wiped.'),
    ],
  },
  {
    id: 'modprobe',
    prompt: '★ UNVERIFIED MODULE ★',
    title: '$ modprobe 0xBAD_C0DE --force',
    body: 'An unsigned kernel module is requesting load access. Its signature is invalid but its capabilities are tantalising. Loading it bypasses the module verifier — one-way operation.',
    choices: [
      { key: 'A', label: 'insmod — Force load', sub: 'Add a random UNCOMMON opcode to your deck.', effects: [{ type: 'addCard', rarity: 'uncommon' }] },
      { key: 'B', label: 'insmod + hardware lock', sub: 'Install a random hardware RELIC.', effects: [{ type: 'addRelic' }] },
      { key: 'C', label: 'modprobe --dry-run', sub: 'Safe pass. Restore 12 HP.', effects: [{ type: 'heal', value: 12 }] },
    ],
  },
  {
    id: 'cron_job',
    prompt: '★ SCHEDULED TASK HIJACKABLE ★',
    title: '/etc/cron.d/payroll',
    body: 'An orphaned cron entry still pays out compute credits every minute. Rewriting it is noisy; deleting it is safe.',
    choices: [
      { key: 'A', label: 'crontab -e — Hijack the payout', sub: 'Gain 45 cycles. Take 10 damage from the audit trap.', effects: [{ type: 'cycles', value: 45 }, { type: 'damage', value: 10 }] },
      { key: 'B', label: 'crontab -r — Remove entry', sub: 'Safe cleanup. Restore 12 HP.', effects: [{ type: 'heal', value: 12 }] },
      LEAVE('Walk away'),
    ],
  },
  {
    id: 'swapfile',
    prompt: '★ SPARE SWAP PARTITION ★',
    title: '/dev/sdb2 type 82 (Linux swap)',
    body: 'An unused swap partition could be merged into your address space — for a fee paid in cycles to the allocator.',
    choices: [
      { key: 'A', label: 'swapon — Merge partition', sub: 'Pay 35 cycles. +8 max HP (and heal 8).', requiresCycles: 35, effects: [{ type: 'cycles', value: -35 }, { type: 'maxHp', value: 8 }] },
      { key: 'B', label: 'Sell the partition', sub: 'Gain 25 cycles.', effects: [{ type: 'cycles', value: 25 }] },
      LEAVE('Ignore it'),
    ],
  },
  {
    id: 'rootkit',
    prompt: '★ ROOTKIT OFFER ★',
    title: '$ ./install_rootkit.sh --silent',
    body: 'A stranger process offers deep hooks into the kernel. The hardware is real. The side effects are also real.',
    choices: [
      { key: 'A', label: 'Accept the hooks', sub: 'Gain a random RELIC. Take 12 damage.', effects: [{ type: 'addRelic' }, { type: 'damage', value: 12 }] },
      { key: 'B', label: 'Report to the admin', sub: 'Gain 30 cycles as bounty.', effects: [{ type: 'cycles', value: 30 }] },
      LEAVE('Block the port'),
    ],
  },
  {
    id: 'garbage_pile',
    prompt: '★ DEAD CODE CLUSTER ★',
    title: '$ find / -name "*.orig" -delete',
    body: 'Years of leftover opcodes bloat your instruction cache. Purging dead weight sharpens the whole deck.',
    choices: [
      { key: 'A', label: 'Purge one card', sub: 'Remove a random card from your deck. Gain 15 cycles.', effects: [{ type: 'removeRandomCard' }, { type: 'cycles', value: 15 }] },
      { key: 'B', label: 'Archive everything', sub: 'Restore 14 HP.', effects: [{ type: 'heal', value: 14 }] },
      LEAVE('Leave it cached'),
    ],
  },
  {
    id: 'forum_post',
    prompt: '★ ANSWER ON THE FORUM ★',
    title: 'Re: segfault in production (SOLVED)',
    body: 'The accepted answer is wrong, but the second answer contains a very interesting opcode.',
    choices: [
      { key: 'A', label: 'Copy-paste the snippet', sub: 'Add a random UNCOMMON card. Take 8 damage.', effects: [{ type: 'addCard', rarity: 'uncommon' }, { type: 'damage', value: 8 }] },
      { key: 'B', label: 'Collect the bounty', sub: 'Gain 20 cycles.', effects: [{ type: 'cycles', value: 20 }] },
      LEAVE('Close the tab'),
    ],
  },
  {
    id: 'daemon_bargain',
    prompt: '★ DAEMON BARGAIN ★',
    title: '$ sudo !!',
    body: 'A daemon with suspiciously clean logs offers compute credits — you only need to lend it some integrity.',
    choices: [
      { key: 'A', label: 'Lend integrity', sub: 'Gain 60 cycles. Take 15 damage.', effects: [{ type: 'cycles', value: 60 }, { type: 'damage', value: 15 }] },
      { key: 'B', label: 'Counter-offer', sub: 'Gain 20 cycles. Take 3 damage.', effects: [{ type: 'cycles', value: 20 }, { type: 'damage', value: 3 }] },
      LEAVE('Decline'),
    ],
  },
  {
    id: 'logrotate',
    prompt: '★ LOG ROTATION ★',
    title: '$ logrotate -f /etc/logrotate.conf',
    body: 'Your logs have grown past sane limits. Rotating them frees space — and reveals what was hiding in them.',
    choices: [
      { key: 'A', label: 'Rotate and compress', sub: 'Restore 18 HP.', effects: [{ type: 'heal', value: 18 }] },
      { key: 'B', label: 'Grep for credentials', sub: 'Gain 25 cycles.', effects: [{ type: 'cycles', value: 25 }] },
      { key: 'C', label: 'Truncate the lot', sub: 'Remove a random card from your deck.', effects: [{ type: 'removeRandomCard' }] },
    ],
  },
  {
    id: 'zero_day_market',
    prompt: '★ ZERO-DAY BROKER ★',
    title: 'tor://0day.market/lot/7',
    body: 'A broker sells working exploits for cycles. No refunds, no questions.',
    choices: [
      { key: 'A', label: 'Buy a rare exploit', sub: 'Pay 55 cycles. Add a random RARE card.', requiresCycles: 55, effects: [{ type: 'cycles', value: -55 }, { type: 'addCard', rarity: 'rare' }] },
      { key: 'B', label: 'Buy a hardware relic', sub: 'Pay 90 cycles. Gain a random RELIC.', requiresCycles: 90, effects: [{ type: 'cycles', value: -90 }, { type: 'addRelic' }] },
      LEAVE('Close the circuit'),
    ],
  },
  {
    id: 'compiler_flags',
    prompt: '★ OPTIMIZER PASS ★',
    title: '$ gcc -O3 -march=native opcodes.c',
    body: 'An aggressive optimizer pass could tighten one of your opcodes. Sometimes it also breaks things.',
    choices: [
      { key: 'A', label: '-O3 — Optimize', sub: 'Upgrade a random card (+). Take 6 damage.', effects: [{ type: 'upgradeRandomCard' }, { type: 'damage', value: 6 }] },
      { key: 'B', label: '-O0 — Keep it safe', sub: 'Restore 10 HP.', effects: [{ type: 'heal', value: 10 }] },
      LEAVE('Skip the build'),
    ],
  },
];
