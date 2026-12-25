// Runs every quality gate and prints one line per gate (full output only for failures).
// Usage: npm run check            all gates
//        npm run check -- --quick  without build and e2e
import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

const quick = process.argv.includes('--quick');

function run(name, command) {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command, { shell: true, env: { ...process.env, NO_COLOR: '1', NODE_NO_WARNINGS: '1' } });
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('close', (code) => {
      const summary = stripVTControlCharacters(output).split('\n').filter((l) => /^\s*(Tests|Test Files)\s|^\s+\d+ (passed|failed|skipped|flaky)/.test(l)).map((l) => l.trim()).join(' | ');
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} ${((Date.now() - started) / 1000).toFixed(1)}s ${summary}`);
      if (code !== 0) console.log(output.split('\n').slice(-120).join('\n'));
      resolve(code === 0);
    });
  });
}

// Two waves keep the machine responsive and the browser tests free of CPU contention.
const results = await Promise.all([
  run('typecheck', 'npm run typecheck'),
  run('lint', 'npm run lint'),
  run('unit', 'npm test'),
]);
if (!quick) {
  results.push(...await Promise.all([
    run('build', 'npx vite build && node scripts/budget.mjs'),
    run('e2e', 'npm run test:e2e'),
  ]));
}
process.exit(results.every(Boolean) ? 0 : 1);
