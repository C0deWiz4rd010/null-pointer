import { MODULES } from '../../game/run/modules';
import type { RunStats } from '../../game/combat/state';
import type { RunOutcome } from '../../game/meta/Meta';
import { t, type I18nKey } from '../../i18n';
import { figure, icon, withKeys } from '../art/pictures';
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
    ...(view.outcome?.newAchievements ?? []).map((a) => h('div', { class: 'run-reward-row achievement' }, icon('trophy'), t('end.achievement', { name: t(`ach.${a.id}.name` as I18nKey), desc: t(`ach.${a.id}.desc` as I18nKey) }))),
    view.newAscension !== null && h('div', { class: 'run-reward-row achievement' }, icon('star'), t('end.ascUnlocked', { n: view.newAscension })),
  );
}

function endScreen(view: EndView, won: boolean, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const el = h('div', { class: `outcome-screen end-screen ${won ? 'victory-screen' : 'gameover-screen'}` },
    h('div', { class: 'end-stage' },
      figure(won ? 'prop-victory' : 'kernel-panic', 'end-back'),
      figure(view.moduleId, 'end-front')),
    h('div', { class: 'end-body' },
      h('div', { class: `outcome-tag${won ? '' : ' danger'}`, text: `${t(won ? 'end.winTag' : 'end.overTag')} · ${mod?.name ?? view.moduleId}` }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t(won ? 'end.winTitle' : 'end.overTitle') }),
      statsGrid(view),
      buildRunRewards(view),
      h('button', { class: 'action-button primary outcome-reboot', type: 'button', dataset: { autofocus: '1' }, on: { click: again } }, ...withKeys(t(won ? 'end.newRun' : 'end.reboot')))),
  );
  return { el, keys: { r: again } };
}

export const buildGameOver = (view: EndView, again: () => void): Screen => endScreen(view, false, again);

export const buildVictory = (view: EndView, again: () => void): Screen => endScreen(view, true, again);
