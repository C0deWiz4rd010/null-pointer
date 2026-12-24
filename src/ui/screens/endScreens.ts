import { MODULES } from '../../game/run/modules';
import type { RunStats } from '../../game/combat/state';
import type { RunOutcome } from '../../game/meta/Meta';
import { t, type I18nKey } from '../../i18n';
import { h } from '../dom';
import type { Screen } from './types';

export interface EndView {
  stats: RunStats;
  /** Floors cleared. */
  cleared: number;
  maxFloors: number;
  moduleId: string;
  seed: string;
  /** Link that starts the same seed for someone else. */
  shareUrl: string;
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
    statBox(t('end.floors'), `${view.cleared}/${view.maxFloors}`),
    statBox(t('end.damageDealt'), String(stats.totalDamageDealt)),
    statBox(t('end.damageTaken'), String(stats.totalDamageTaken)),
    statBox(t('end.cardsPlayed'), String(stats.totalCardsPlayed)),
    statBox(t('end.rounds'), String(stats.totalRoundsSurvived)),
    statBox(t('end.bestHit'), t('end.dmg', { n: stats.highestSingleHit })));
}

function copyButton(label: string, aria: string, text: string): HTMLButtonElement {
  const button = h('button', { class: 'action-button', type: 'button', text: label, aria: { label: aria } });
  button.addEventListener('click', () => {
    const clip = navigator.clipboard;
    if (!clip) { button.textContent = t('common.copyFailed'); return; }
    clip.writeText(text).then(() => { button.textContent = t('common.copied'); }, () => { button.textContent = t('common.copyFailed'); });
  });
  return button;
}

/** Seed, bounty and achievement summary shown on both end screens. */
export function buildRunRewards(view: EndView): HTMLElement {
  return h('div', { class: 'run-rewards' },
    h('div', { class: 'run-reward-row' },
      h('span', { text: t('end.seed', { seed: view.seed }) }),
      h('span', { class: 'run-reward-actions' },
        copyButton(t('common.copy'), t('end.copySeedAria'), view.seed),
        copyButton(t('end.copyLink'), t('end.copyLinkAria'), view.shareUrl))),
    view.outcome && h('div', { class: 'run-reward-row', text: t('end.bounty', { gained: view.outcome.bountyGained, total: view.bounty }) }),
    ...(view.outcome?.newAchievements ?? []).map((a) => h('div', { class: 'run-reward-row achievement', text: t('end.achievement', { name: t(`ach.${a.id}.name` as I18nKey), desc: t(`ach.${a.id}.desc` as I18nKey) }) })),
    view.newAscension !== null && h('div', { class: 'run-reward-row achievement', text: t('end.ascUnlocked', { n: view.newAscension }) }),
  );
}

export function buildGameOver(view: EndView, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const addr = `0x${Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
  const el = h('div', { class: 'outcome-screen gameover-screen' },
    h('div', { class: 'outcome-tag danger', text: t('end.overTag') }),
    h('h2', { class: 'outcome-title', id: 'screen-title', text: t('end.overTitle') }),
    h('pre', { class: 'bsod-art', text: `*** STOP: 0x0000007B\n  INACCESSIBLE_BOOT_DEVICE\n  Module: ${mod?.name ?? view.moduleId}\n  Segment_0x00 has been garbage collected.\n  Memory freed: ${addr}` }),
    statsGrid(view),
    buildRunRewards(view),
    h('button', { class: 'action-button primary outcome-reboot', type: 'button', text: t('end.reboot'), dataset: { autofocus: '1' }, on: { click: again } }),
  );
  return { el, keys: { r: again } };
}

export function buildVictory(view: EndView, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const el = h('div', { class: 'outcome-screen victory-screen' },
    h('div', { class: 'outcome-tag victory-tag', text: t('end.winTag') }),
    h('h2', { class: 'outcome-title victory-title', id: 'screen-title', text: t('end.winTitle') }),
    h('pre', { class: 'victory-art', text: `Module: ${mod?.name ?? view.moduleId}\n  Segment_0x00 survived.\n  kernel.panic :: TERMINATED\n  Garbage collector :: OFFLINE\n  All daemons :: KILLED` }),
    statsGrid(view),
    buildRunRewards(view),
    h('button', { class: 'action-button primary outcome-reboot victory-btn', type: 'button', text: t('end.newRun'), dataset: { autofocus: '1' }, on: { click: again } }),
  );
  return { el, keys: { r: again } };
}
