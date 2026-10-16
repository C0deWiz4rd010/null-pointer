import type { CardDefinition } from '../cards/types';
import { CombatSystem, MODULES } from '../combat/CombatSystem';
import { sameHex } from '../grid/HexGrid';

export interface RunResult {
  moduleId: string;
  seed: string;
  won: boolean;
  /** Encounters fully cleared (0-4). */
  cleared: number;
  /** Rounds spent per cleared encounter. */
  rounds: number[];
  /** HP lost per encounter (including the fatal one). */
  hpLost: number[];
}

export interface ModuleSummary {
  moduleId: string;
  runs: number;
  winRate: number;
  avgCleared: number;
  avgRounds: number;
  avgHpLostPerFight: number;
}

const MAX_ROUNDS = 40;

function cardValue(card: CardDefinition): number {
  let v = 0;
  for (const e of card.effects) {
    if (e.type === 'damage') v += e.value * 2;
    else if (e.type === 'applyStatus') v += e.value * 2;
    else if (e.type === 'armor') v += e.value;
    else if (e.type === 'heal') v += e.value * 0.8;
    else if (e.type === 'draw' || e.type === 'gainCpu') v += 3;
    else v += 1;
  }
  return v / Math.max(1, card.cost);
}

/** Plays one combat greedily. Returns the combat outcome. */
function playCombat(combat: CombatSystem): void {
  for (let guard = 0; guard < MAX_ROUNDS; guard += 1) {
    if (combat.snapshot().combatOutcome !== 'ongoing') return;

    let progress = true;
    while (progress) {
      progress = false;
      const snap = combat.snapshot();
      if (snap.combatOutcome !== 'ongoing') return;
      const boss = snap.enemy.hp > 0 ? snap.enemy : snap.enemies.find((e) => e.hp > 0)!;
      const hurt = snap.player.hp < snap.player.maxHp * 0.5;
      const hand = [...snap.hand].sort((a, b) => {
        const ba = hurt && a.effects.some((e) => e.type === 'armor' || e.type === 'heal') ? 100 : 0;
        const bb = hurt && b.effects.some((e) => e.type === 'armor' || e.type === 'heal') ? 100 : 0;
        return bb + cardValue(b) - (ba + cardValue(a));
      });
      for (const card of hand) {
        if (!snap.playability[card.id]?.canPlay) continue;
        combat.selectCard(card.id);
        const targets = combat.snapshot().validTargetHexes;
        const needsTarget = card.target === 'enemy' || card.target === 'aoe' || card.effects.some((e) => e.type === 'moveSelf');
        let hex = undefined;
        if (needsTarget) {
          if (targets.length === 0) continue;
          if (card.effects.some((e) => e.type === 'moveSelf')) {
            // Only move when out of melee reach; step toward the boss.
            const dist = snap.grid.distance(snap.player.position, boss.position);
            if (dist <= 2) continue;
            hex = [...targets].sort((a, b) => snap.grid.distance(a, boss.position) - snap.grid.distance(b, boss.position))[0];
          } else {
            hex = targets.find((t) => sameHex(t, boss.position)) ?? targets[0];
          }
        }
        const before = snap.player.cpu + snap.hand.length;
        combat.playCard(card.id, hex);
        const after = combat.snapshot();
        if (after.player.cpu + after.hand.length !== before || after.combatOutcome !== 'ongoing') {
          progress = true;
          break;
        }
      }
    }
    if (combat.snapshot().combatOutcome !== 'ongoing') return;
    combat.endTurn();
  }
}

export function simulateRun(moduleId: string, seed: string): RunResult {
  const combat = new CombatSystem({ seed });
  combat.selectModule(moduleId);
  const result: RunResult = { moduleId, seed, won: false, cleared: 0, rounds: [], hpLost: [] };

  for (let enc = 1; enc <= combat.snapshot().maxEncounters; enc += 1) {
    const startHp = combat.snapshot().player.hp;
    playCombat(combat);
    const end = combat.snapshot();
    result.hpLost.push(startHp - end.player.hp);
    if (end.combatOutcome !== 'victory') return result;
    result.cleared += 1;
    result.rounds.push(end.round);
    if (enc === end.maxEncounters) {
      result.won = true;
      return result;
    }
    // Draft: take the best-valued offered card.
    const items = combat.getDraftItems();
    const cards = items.flatMap((i) => (i.kind === 'card' ? [i.card] : []));
    const relic = items.find((i) => i.kind === 'relic');
    if (relic && relic.kind === 'relic') combat.addRelic(relic.relic);
    const pick = [...cards].sort((a, b) => cardValue(b) - cardValue(a))[0];
    if (pick) combat.addCardToDeck(pick);
    combat.advanceEncounter();
  }
  return result;
}

export function simulateModule(moduleId: string, runs: number, seedPrefix = 'sim'): ModuleSummary {
  const results = Array.from({ length: runs }, (_, i) => simulateRun(moduleId, `${seedPrefix}-${moduleId}-${i}`));
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    moduleId,
    runs,
    winRate: results.filter((r) => r.won).length / runs,
    avgCleared: avg(results.map((r) => r.cleared)),
    avgRounds: avg(results.flatMap((r) => r.rounds)),
    avgHpLostPerFight: avg(results.flatMap((r) => r.hpLost)),
  };
}

export function simulateAll(runs: number): ModuleSummary[] {
  return MODULES.map((m) => simulateModule(m.id, runs));
}
