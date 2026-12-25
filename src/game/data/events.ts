export type EventEffect =
  | { type: 'heal'; value: number }
  | { type: 'damage'; value: number }
  | { type: 'cycles'; value: number }
  | { type: 'maxHp'; value: number }
  | { type: 'addCard'; rarity: 'common' | 'uncommon' | 'rare' | 'exhaust' }
  | { type: 'addRelic' }
  | { type: 'upgradeRandomCard' }
  /** These three work on the card the player picks for the choice. */
  | { type: 'removeCard' }
  | { type: 'upgradeCard' }
  | { type: 'copyCard' }
  /** `percent` in 100 it goes well. The odds are always part of the text. */
  | { type: 'chance'; percent: number; good: EventEffect[]; bad: EventEffect[] };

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

export type CardPick = 'removeCard' | 'upgradeCard' | 'copyCard';

/** What the player has to pick a card for before the choice can take place, if anything. */
export function cardPickOf(choice: EventChoice): CardPick | null {
  const effect = choice.effects.find((e) => e.type === 'removeCard' || e.type === 'upgradeCard' || e.type === 'copyCard');
  return (effect?.type as CardPick | undefined) ?? null;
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

/** Every choice gives something or costs something; at least one is always open (no cycles, no card to pick). */
export const GAME_EVENTS: GameEvent[] = [
  {
    id: 'fsck',
    prompt: '★ FILESYSTEM ANOMALY ★',
    title: '$ fsck /dev/segment_0x00',
    body: 'Your memory sectors are fragmented. The repair utility can patch them, overwrite them or throw them out. It only runs once.',
    choices: [
      { key: 'A', label: 'fsck -y: Repair', sub: 'Restore 25 HP.', effects: [{ type: 'heal', value: 25 }] },
      { key: 'B', label: 'mkfs: Reformat', sub: 'Take 10 damage. Add a random rare card to your deck.', effects: [{ type: 'damage', value: 10 }, { type: 'addCard', rarity: 'rare' }] },
      { key: 'C', label: 'badblocks: Cut it out', sub: 'Remove a card of your choice from your deck.', effects: [{ type: 'removeCard' }] },
    ],
  },
  {
    id: 'core_dump',
    prompt: '★ CORE DUMP DETECTED ★',
    title: '/var/crash/segment_0x7A3F.core',
    body: 'An earlier crash left a core dump behind. There are opcodes in it, some healthy memory, and somebody who would pay for the rest.',
    choices: [
      { key: 'A', label: 'gdb core: Careful analysis', sub: 'Restore 20 HP.', effects: [{ type: 'heal', value: 20 }] },
      { key: 'B', label: 'strings core: Pull out opcodes', sub: 'Take 8 damage. Add a random rare card to your deck.', effects: [{ type: 'damage', value: 8 }, { type: 'addCard', rarity: 'rare' }] },
      { key: 'C', label: 'Sell the dump', sub: 'Gain 35 cycles.', effects: [{ type: 'cycles', value: 35 }] },
    ],
  },
  {
    id: 'strace',
    prompt: '★ UNKNOWN PROCESS TRACED ★',
    title: '$ strace -p 0x???? -e trace=all',
    body: 'You are listening in on a process nobody knows. It carries hardware. It has also noticed that somebody is listening.',
    choices: [
      { key: 'A', label: 'Grab the hardware', sub: '50%: install a random relic. Otherwise take 14 damage.', effects: [{ type: 'chance', percent: 50, good: [{ type: 'addRelic' }], bad: [{ type: 'damage', value: 14 }] }] },
      { key: 'B', label: 'Copy its calls', sub: 'Add a random uncommon card to your deck.', effects: [{ type: 'addCard', rarity: 'uncommon' }] },
      { key: 'C', label: 'kill -9', sub: 'Restore 15 HP.', effects: [{ type: 'heal', value: 15 }] },
    ],
  },
  {
    id: 'chmod',
    prompt: '★ UNAUTHORIZED EXECUTABLE ★',
    title: '-rwsr-xr-x 1 root root exploit.bin',
    body: 'A program with root rights that nobody installed. It works exactly once. The guards would like to have it, too.',
    choices: [
      { key: 'A', label: 'Keep exploit.bin', sub: 'Add a random exhaust card to your deck: very strong, works once.', effects: [{ type: 'addCard', rarity: 'exhaust' }] },
      { key: 'B', label: 'chmod 000: Lock it away', sub: 'Restore 22 HP.', effects: [{ type: 'heal', value: 22 }] },
      { key: 'C', label: 'Report it', sub: 'Gain 30 cycles.', effects: [{ type: 'cycles', value: 30 }] },
    ],
  },
  {
    id: 'modprobe',
    prompt: '★ UNVERIFIED MODULE ★',
    title: '$ modprobe 0xBAD_C0DE --force',
    body: 'An unsigned module asks to be loaded. Its signature is wrong, its hardware is excellent. It would take some of your address space for good.',
    choices: [
      { key: 'A', label: 'insmod: Load all of it', sub: 'Install a random relic. Lose 6 max HP.', effects: [{ type: 'addRelic' }, { type: 'maxHp', value: -6 }] },
      { key: 'B', label: 'Load only the opcodes', sub: 'Add a random uncommon card to your deck.', effects: [{ type: 'addCard', rarity: 'uncommon' }] },
      { key: 'C', label: 'modprobe --dry-run', sub: 'Restore 12 HP.', effects: [{ type: 'heal', value: 12 }] },
    ],
  },
  {
    id: 'cron_job',
    prompt: '★ SCHEDULED TASK HIJACKABLE ★',
    title: '/etc/cron.d/payroll',
    body: 'An orphaned job still pays out cycles every minute. You can empty it at once, tap it quietly, or have it work for you.',
    choices: [
      { key: 'A', label: 'Empty the account', sub: 'Gain 50 cycles. Take 10 damage.', effects: [{ type: 'cycles', value: 50 }, { type: 'damage', value: 10 }] },
      { key: 'B', label: 'Tap it quietly', sub: 'Gain 20 cycles.', effects: [{ type: 'cycles', value: 20 }] },
      { key: 'C', label: 'Enter a job of your own', sub: 'Pay 25 cycles. Gain 6 max HP and restore 6 HP.', requiresCycles: 25, effects: [{ type: 'cycles', value: -25 }, { type: 'maxHp', value: 6 }] },
    ],
  },
  {
    id: 'swapfile',
    prompt: '★ SPARE SWAP PARTITION ★',
    title: '/dev/sdb2 type 82 (Linux swap)',
    body: 'A partition nobody uses. It could become part of you, for a fee. Or you use it up now, or somebody else does.',
    choices: [
      { key: 'A', label: 'swapon: Merge it', sub: 'Pay 35 cycles. Gain 9 max HP and restore 9 HP.', requiresCycles: 35, effects: [{ type: 'cycles', value: -35 }, { type: 'maxHp', value: 9 }] },
      { key: 'B', label: 'Use it up', sub: 'Restore 16 HP.', effects: [{ type: 'heal', value: 16 }] },
      { key: 'C', label: 'Sell it', sub: 'Gain 25 cycles.', effects: [{ type: 'cycles', value: 25 }] },
    ],
  },
  {
    id: 'rootkit',
    prompt: '★ ROOTKIT OFFER ★',
    title: '$ ./install_rootkit.sh --silent',
    body: 'A stranger offers hooks deep in the kernel. The hardware is real. So are the side effects.',
    choices: [
      { key: 'A', label: 'Accept the hooks', sub: 'Install a random relic. Take 14 damage.', effects: [{ type: 'addRelic' }, { type: 'damage', value: 14 }] },
      { key: 'B', label: 'Only patch the code', sub: 'Upgrade 2 random cards. Lose 4 max HP.', effects: [{ type: 'upgradeRandomCard' }, { type: 'upgradeRandomCard' }, { type: 'maxHp', value: -4 }] },
      { key: 'C', label: 'Report the stranger', sub: 'Gain 30 cycles.', effects: [{ type: 'cycles', value: 30 }] },
    ],
  },
  {
    id: 'garbage_pile',
    prompt: '★ DEAD CODE CLUSTER ★',
    title: '$ find / -name "*.orig" -delete',
    body: 'Years of old opcodes. Some of it only weighs you down, some of it could still be of use.',
    choices: [
      { key: 'A', label: 'Clear out', sub: 'Remove a card of your choice from your deck.', effects: [{ type: 'removeCard' }] },
      { key: 'B', label: 'Dig through it', sub: 'Add a random common card to your deck. Gain 25 cycles.', effects: [{ type: 'addCard', rarity: 'common' }, { type: 'cycles', value: 25 }] },
      { key: 'C', label: 'Rest on the heap', sub: 'Restore 14 HP.', effects: [{ type: 'heal', value: 14 }] },
    ],
  },
  {
    id: 'forum_post',
    prompt: '★ ANSWER ON THE FORUM ★',
    title: 'Re: segfault in production (SOLVED)',
    body: 'The accepted answer is wrong. The one below it describes exactly what you already do, only better.',
    choices: [
      { key: 'A', label: 'Copy and paste', sub: 'Copy a card of your choice from your deck. Take 6 damage.', effects: [{ type: 'copyCard' }, { type: 'damage', value: 6 }] },
      { key: 'B', label: 'Understand it first', sub: 'Upgrade a random card.', effects: [{ type: 'upgradeRandomCard' }] },
      { key: 'C', label: 'Collect the bounty', sub: 'Gain 25 cycles.', effects: [{ type: 'cycles', value: 25 }] },
    ],
  },
  {
    id: 'daemon_bargain',
    prompt: '★ DAEMON BARGAIN ★',
    title: '$ sudo !!',
    body: 'A daemon with suspiciously clean logs lends out cycles. It takes its interest in integrity, now or for good.',
    choices: [
      { key: 'A', label: 'Pay with blood', sub: 'Gain 60 cycles. Take 15 damage.', effects: [{ type: 'cycles', value: 60 }, { type: 'damage', value: 15 }] },
      { key: 'B', label: 'Sign for good', sub: 'Gain 90 cycles. Lose 8 max HP.', effects: [{ type: 'cycles', value: 90 }, { type: 'maxHp', value: -8 }] },
      { key: 'C', label: 'Only take the free sample', sub: 'Gain 15 cycles.', effects: [{ type: 'cycles', value: 15 }] },
    ],
  },
  {
    id: 'logrotate',
    prompt: '★ LOG ROTATION ★',
    title: '$ logrotate -f /etc/logrotate.conf',
    body: 'Your logs have grown beyond all bounds. Whoever tidies up finds space, passwords, or something better left out.',
    choices: [
      { key: 'A', label: 'Rotate and compress', sub: 'Restore 18 HP.', effects: [{ type: 'heal', value: 18 }] },
      { key: 'B', label: 'Search for passwords', sub: '60%: gain 50 cycles. Otherwise take 8 damage.', effects: [{ type: 'chance', percent: 60, good: [{ type: 'cycles', value: 50 }], bad: [{ type: 'damage', value: 8 }] }] },
      { key: 'C', label: 'Truncate', sub: 'Remove a card of your choice from your deck. Take 5 damage.', effects: [{ type: 'removeCard' }, { type: 'damage', value: 5 }] },
    ],
  },
  {
    id: 'zero_day_market',
    prompt: '★ ZERO-DAY BROKER ★',
    title: 'tor://0day.market/lot/7',
    body: 'A broker sells working exploits. No refunds, no questions. The competition pays for a hint about where the broker sits.',
    choices: [
      { key: 'A', label: 'Buy a rare exploit', sub: 'Pay 55 cycles. Add a random rare card to your deck.', requiresCycles: 55, effects: [{ type: 'cycles', value: -55 }, { type: 'addCard', rarity: 'rare' }] },
      { key: 'B', label: 'Buy hardware', sub: 'Pay 90 cycles. Install a random relic.', requiresCycles: 90, effects: [{ type: 'cycles', value: -90 }, { type: 'addRelic' }] },
      { key: 'C', label: 'Give the competition a hint', sub: 'Gain 30 cycles. Take 5 damage.', effects: [{ type: 'cycles', value: 30 }, { type: 'damage', value: 5 }] },
    ],
  },
  {
    id: 'compiler_flags',
    prompt: '★ OPTIMIZER PASS ★',
    title: '$ gcc -O3 -march=native opcodes.c',
    body: 'The optimizer has time for you. The harder it works, the more breaks along the way.',
    choices: [
      { key: 'A', label: '-O3: Everything it has', sub: 'Upgrade 2 random cards. Take 12 damage.', effects: [{ type: 'upgradeRandomCard' }, { type: 'upgradeRandomCard' }, { type: 'damage', value: 12 }] },
      { key: 'B', label: '-O2: With care', sub: 'Pay 30 cycles. Upgrade a card of your choice.', requiresCycles: 30, effects: [{ type: 'cycles', value: -30 }, { type: 'upgradeCard' }] },
      { key: 'C', label: '-O0: Take a break', sub: 'Restore 12 HP.', effects: [{ type: 'heal', value: 12 }] },
    ],
  },
];
