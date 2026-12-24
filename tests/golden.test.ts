import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { MODULES } from '../src/game/run/modules';
import type { CombatSnapshot } from '../src/game/combat/CombatSystem';
import type { FighterState } from '../src/game/combat/state';
import { simulateRun } from '../src/game/sim/simulate';

/**
 * Recorded bot runs: one checksum per turn for 5 modules x 5 seeds. They prove that a refactoring
 * did not change the rules. After an intended rule change, re-record in a commit of its own:
 *   UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts
 */
const FILE = join(__dirname, 'golden', 'runs.json');
const SEEDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
const RECORD = process.env.UPDATE_GOLDEN === '1';

interface Golden {
  won: boolean;
  cleared: number;
  /** One checksum per turn end, in order. */
  turns: string;
}

const fighter = (f: FighterState) => [
  f.hp, f.maxHp, f.armor, f.cpu, f.cpuMax, f.position.q, f.position.r, f.stackCount, Boolean(f.phaseTwo),
  f.statuses.map((s) => [s.kind, s.value, s.duration]),
];

/** Only rule-relevant values in a fixed order, so new snapshot fields and new texts do not matter. */
function fingerprint(s: CombatSnapshot): string {
  const state = [
    s.encounterNumber, s.nodeType, s.round, s.combatOutcome, s.cycles,
    fighter(s.player), s.enemies.map((e) => [e.name, ...fighter(e)]),
    s.hand.map((c) => c.id), s.drawPileCount, s.discardPileCount,
    s.deckContents.map((c) => c.id), s.relics.map((r) => r.id),
    s.nextChoices.map((n) => [n.type, n.enemyId ?? '', n.encounterId ?? '']),
    [s.runStats.totalDamageDealt, s.runStats.totalDamageTaken, s.runStats.totalCardsPlayed, s.runStats.enemiesDefeated],
  ];
  return createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 6);
}

function play(moduleId: string, seed: string): Golden {
  const turns: string[] = [];
  const result = simulateRun(moduleId, `golden-${seed}`, (snap) => { turns.push(fingerprint(snap)); });
  return { won: result.won, cleared: result.cleared, turns: turns.join(' ') };
}

const recorded: Record<string, Golden> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf-8')) : {};
const cases = MODULES.flatMap((m) => SEEDS.map((seed) => [m.id, seed] as const));

describe('recorded runs', () => {
  if (RECORD) {
    test('records every run', () => {
      const runs = Object.fromEntries(cases.map(([id, seed]) => [`${id}/${seed}`, play(id, seed)]));
      writeFileSync(FILE, `${JSON.stringify(runs, null, 1)}\n`);
    });
    return;
  }

  test.each(cases)('%s with seed %s plays exactly as recorded', (id, seed) => {
    const want = recorded[`${id}/${seed}`];
    expect(want, 'no recording; see the comment at the top of this file').toBeDefined();
    const got = play(id, seed);
    const [a, b] = [want.turns.split(' '), got.turns.split(' ')];
    const first = a.findIndex((sum, i) => sum !== b[i]);
    expect(first, `first difference at turn ${first + 1} of ${a.length}`).toBe(-1);
    expect(got).toEqual(want);
  });
});
