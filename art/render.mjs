// Renders the figures, tiles and the board: node art/render.mjs [name ...]
// Needs Blender 4.5; set BLENDER to its path if it is not on the PATH. Draws on the processor; ART_DEVICE=gpu uses the graphics card.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'src', 'assets', 'art');
const SAMPLES = '96';

const FIGURES = [
  'netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf',
  'cron-d', 'heap-warden', 'ssh-agent', 'dockerd', 'ksoftirqd', 'rcu-gp',
  'proc-leak', 'zombie-proc', 'fork-bomb', 'watchdog-d', 'service',
  'oom-killer', 'mcelog', 'systemd', 'gc-daemon', 'kernel-panic',
  'prop-shop', 'prop-rest', 'prop-event', 'prop-victory', 'prop-cache', 'prop-signal',
];
const TILES = ['0', '1', '2', '0x0D', '0x0A', '0x80', '0x00', '0xFF', '0x7F', 'wall'].map((t) => `tile-${t}`);

const names = process.argv.length > 2 ? process.argv.slice(2) : [...FIGURES, ...TILES, 'board-userland', 'board-heap', 'board-ring0'];
const script = join(HERE, 'render_one.py');
const run = spawnSync(process.env.BLENDER ?? 'blender', ['-b', '--factory-startup', '--python-exit-code', '1', '-P', script, '--', OUT, SAMPLES, ...names], { encoding: 'utf-8', maxBuffer: 1 << 28 });
if (run.error) throw run.error;
const done = run.stdout.split(/\r?\n/).filter((line) => line.startsWith('DONE'));
console.log(done.join('\n'));
if (run.status !== 0 || done.length !== names.length) {
  console.error(run.stderr);
  process.exit(1);
}
