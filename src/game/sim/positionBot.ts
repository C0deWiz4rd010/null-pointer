import type { CombatSystem } from '../combat/CombatSystem';
import { burnTotal } from '../combat/burn';
import type { HexPos } from '../grid/HexGrid';

/**
 * A bot that uses the board: for every option (card on every target, step, step then card) it plays
 * the rest of the round on a copy of the fight and compares what is left. It knows no tricks of
 * individual cards or enemies, so its lead over the greedy bot shows how much position matters.
 */

const MAX_ACTIONS = 25;
/** What a service is worth to the bot when the enemies still have 40 HP or more. */
const SERVICE_BONUS = 9;

type Action = { card: string; hex?: HexPos } | { step: HexPos } | { ability: true; hex?: HexPos };

function perform(combat: CombatSystem, action: Action): void {
  if ('step' in action) combat.stepTo(action.step);
  else if ('ability' in action) combat.useAbility(action.hex);
  else combat.playCard(action.card, action.hex);
}

/** Value of a fight after the enemy phase. */
function judge(before: CombatSystem): number {
  const trial = before.fork();
  trial.endTurn();
  const { player, enemies, outcome } = trial.peek();
  if (outcome === 'defeat') return -1000;
  if (outcome === 'victory') return 1000 + player.hp;
  let value = player.hp + player.stackCount * 0.7;
  for (const s of player.statuses) {
    if (s.kind === 'burn') value -= burnTotal(s.value);
    if (s.kind === 'vulnerable') value -= 3;
    if (s.kind === 'regen') value += s.value * s.duration * 0.7;
  }
  for (const e of enemies) {
    if (e.hp <= 0) continue;
    value -= 10 + e.hp * 0.6;
    for (const s of e.statuses) {
      if (s.kind === 'burn') value += burnTotal(s.value) * 0.8;
      if (s.kind === 'vulnerable') value += 2;
    }
  }
  return value;
}

/** Cards in hand with every hex they can go to. */
function cardActions(combat: CombatSystem): Action[] {
  const actions: Action[] = [];
  const seen = new Set<string>();
  for (const card of combat.peek().hand) {
    if (seen.has(card.id) || !combat.canPlay(card)) continue;
    seen.add(card.id);
    if (combat.needsTarget(card)) for (const hex of combat.targetsOf(card)) actions.push({ card: card.uid, hex });
    else actions.push({ card: card.uid });
  }
  return actions;
}

/** The module ability with every hex it can go to. What only pays off later has a rule of its own below. */
function abilityActions(combat: CombatSystem): Action[] {
  const { ready, targets, aim, moduleId } = combat.abilityState();
  if (!ready || moduleId === 'bpf' || moduleId === 'nvidia') return [];
  return aim ? targets.map((hex) => ({ ability: true, hex })) : [{ ability: true }];
}

/** `nvidia.ko` and `bpf.o` gain nothing at once: half costs pay off with a full hand, a new roll after a bad one. */
function investInAbility(combat: CombatSystem): boolean {
  const { ready, moduleId, value } = combat.abilityState();
  if (!ready) return false;
  const { hand, player } = combat.peek();
  if (moduleId === 'nvidia') return hand.reduce((sum, c) => sum + c.cost, 0) > player.cpu + 1;
  return moduleId === 'bpf' && (value ?? 2) <= 1 && player.cpu > 2 && hand.some((c) => c.effects.some((e) => e.type === 'damage'));
}

/** Drawing cards and gaining CPU only pay off later, so they get a small bonus of their own. */
function bonus(combat: CombatSystem, action: Action): number {
  if ('step' in action) return 0;
  if ('ability' in action) return combat.abilityState().moduleId === 'netfilter' ? 2 : 0;
  const card = combat.peek().hand.find((c) => c.uid === action.card);
  // A service pays off round after round: early in a fight more than late.
  const service = card?.service ? SERVICE_BONUS * Math.min(1, combat.peek().enemies.reduce((sum, e) => sum + Math.max(0, e.hp), 0) / 40) : 0;
  return service + (card?.effects ?? []).reduce((sum, e) => sum + (e.type === 'draw' ? e.value * 1.5 : e.type === 'gainCpu' ? e.value : 0), 0);
}

function bestAction(combat: CombatSystem): Action | null {
  let best: Action | null = null;
  let bestValue = judge(combat) + 0.05;
  const consider = (first: Action, state: CombatSystem, extra: number) => {
    const value = judge(state) + extra;
    if (value > bestValue) { best = first; bestValue = value; }
  };
  for (const action of [...cardActions(combat), ...abilityActions(combat)]) {
    const next = combat.fork();
    perform(next, action);
    consider(action, next, bonus(combat, action));
  }
  for (const hex of combat.stepTargets()) {
    const step: Action = { step: hex };
    const moved = combat.fork();
    perform(moved, step);
    const cost = combat.stepCost() * 0.5;
    consider(step, moved, -cost);
    if (combat.stepCost() > 0) continue;
    for (const action of [...cardActions(moved), ...abilityActions(moved)]) {
      const next = moved.fork();
      perform(next, action);
      consider(step, next, bonus(moved, action));
    }
  }
  return best;
}

/** Plays the player's part of one round. */
export function playRoundByPosition(combat: CombatSystem): void {
  for (let i = 0; i < MAX_ACTIONS && combat.peek().outcome === 'ongoing'; i += 1) {
    if (investInAbility(combat)) combat.useAbility();
    const action = bestAction(combat);
    if (!action) return;
    perform(combat, action);
  }
}
