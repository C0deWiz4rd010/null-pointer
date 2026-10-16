import { MODULES, type RunStats } from '../../game/combat/CombatSystem';
import type { RunOutcome } from '../../game/meta/Meta';
import { h } from '../dom';
import type { Screen } from './types';

export interface EndView {
  stats: RunStats;
  /** Floors cleared. */
  cleared: number;
  maxFloors: number;
  moduleId: string;
  seed: string;
  bounty: number;
  outcome: RunOutcome | null;
  newAscension: number | null;
}

function statBox(label: string, value: string): HTMLElement {
  return h('div', { class: 'run-stat' }, h('span', { class: 'label', text: label }), h('span', { class: 'stat-value', text: value }));
}

function statsGrid(view: EndView): HTMLElement {
  const { stats } = view;
  return h('div', { class: 'run-stats' },
    statBox('FLOORS', `${view.cleared}/${view.maxFloors}`),
    statBox('DAMAGE DEALT', String(stats.totalDamageDealt)),
    statBox('DAMAGE TAKEN', String(stats.totalDamageTaken)),
    statBox('CARDS PLAYED', String(stats.totalCardsPlayed)),
    statBox('ROUNDS', String(stats.totalRoundsSurvived)),
    statBox('BEST HIT', `${stats.highestSingleHit} dmg`));
}

/** Seed, bounty and achievement summary shown on both end screens. */
export function buildRunRewards(view: EndView): HTMLElement {
  const copy = h('button', { class: 'action-button', type: 'button', text: 'COPY', aria: { label: 'Copy seed' } });
  copy.addEventListener('click', () => {
    const clip = navigator.clipboard;
    if (!clip) { copy.textContent = 'COPY FAILED'; return; }
    clip.writeText(view.seed).then(() => { copy.textContent = 'COPIED'; }, () => { copy.textContent = 'COPY FAILED'; });
  });
  return h('div', { class: 'run-rewards' },
    h('div', { class: 'run-reward-row' }, h('span', { text: `SEED ${view.seed}` }), copy),
    view.outcome && h('div', { class: 'run-reward-row', text: `BUG BOUNTY +${view.outcome.bountyGained} (total ${view.bounty})` }),
    ...(view.outcome?.newAchievements ?? []).map((a) => h('div', { class: 'run-reward-row achievement', text: `★ ACHIEVEMENT: ${a.name} — ${a.description}` })),
    view.newAscension !== null && h('div', { class: 'run-reward-row achievement', text: `★ ASCENSION ${view.newAscension} UNLOCKED` }),
  );
}

export function buildGameOver(view: EndView, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const addr = `0x${Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
  const el = h('div', { class: 'outcome-screen gameover-screen' },
    h('div', { class: 'outcome-tag danger', text: 'KERNEL PANIC' }),
    h('h2', { class: 'outcome-title', id: 'screen-title', text: 'Segment_0x00 :: TERMINATED' }),
    h('pre', { class: 'bsod-art', text: `*** STOP: 0x0000007B\n  INACCESSIBLE_BOOT_DEVICE\n  Module: ${mod?.name ?? view.moduleId}\n  Segment_0x00 has been garbage collected.\n  Memory freed: ${addr}` }),
    statsGrid(view),
    buildRunRewards(view),
    h('button', { class: 'action-button primary outcome-reboot', type: 'button', text: 'REBOOT :: select new module [R]', dataset: { autofocus: '1' }, on: { click: again } }),
  );
  return { el, keys: { r: again } };
}

export function buildVictory(view: EndView, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const el = h('div', { class: 'outcome-screen victory-screen' },
    h('div', { class: 'outcome-tag victory-tag', text: 'RUN COMPLETE' }),
    h('h2', { class: 'outcome-title victory-title', id: 'screen-title', text: 'ROOT ACCESS RESTORED' }),
    h('pre', { class: 'victory-art', text: `Module: ${mod?.name ?? view.moduleId}\n  Segment_0x00 survived.\n  kernel.panic :: TERMINATED\n  Garbage collector :: OFFLINE\n  All daemons :: KILLED` }),
    statsGrid(view),
    buildRunRewards(view),
    h('button', { class: 'action-button primary outcome-reboot victory-btn', type: 'button', text: 'NEW RUN :: select module [R]', dataset: { autofocus: '1' }, on: { click: again } }),
  );
  return { el, keys: { r: again } };
}
