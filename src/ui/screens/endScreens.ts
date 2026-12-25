import { MODULES } from '../../game/run/modules';
import type { RunStats } from '../../game/combat/state';
import type { RunOutcome } from '../../game/meta/Meta';
import { t, type I18nKey } from '../../i18n';
import { cardById } from '../../game/cards/cardById';
import type { CardDefinition, StatusKind } from '../../game/cards/types';
import { templateOf } from '../../game/combat/enemies';
import type { GameEvent } from '../../game/combat/events';
import type { Relic } from '../../game/data/relics';
import { cardPicture, figure, icon, relicPicture, withKeys } from '../art/pictures';
import { h } from '../dom';
import { statusName } from '../engineText';
import type { Screen } from './types';

/** The blow that ended a run. */
export interface LastBlow {
  cause: GameEvent['cause'];
  /** What the enemy was doing. */
  action: string;
  damage: number;
}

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
  deck: readonly CardDefinition[];
  relics: readonly Relic[];
  /** Only after a defeat; null if the run was given up. */
  lastBlow: LastBlow | null;
}

/** Who or what it was, in words. */
function sourceOf({ cause: { kind, id }, action }: LastBlow, relics: readonly Relic[]): string {
  switch (kind) {
    case 'enemy': return t('end.byEnemy', { name: templateOf(id).name, action });
    case 'status': return statusName(id as StatusKind);
    case 'field': return t('end.byField', { address: id });
    case 'relic': return relics.find((r) => r.id === id)?.name ?? id;
    case 'card': return cardById(id).name;
    default: return t('end.byFall');
  }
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

/** The deck that made it, card by card. */
function parade(view: EndView): HTMLElement {
  const kinds = new Map<string, { card: CardDefinition; n: number }>();
  for (const card of view.deck) kinds.set(card.id, { card, n: (kinds.get(card.id)?.n ?? 0) + 1 });
  const slips = [
    ...[...kinds.values()].map(({ card, n }) => h('li', { class: 'parade-card' }, cardPicture(card.id), h('span', { text: n > 1 ? `${card.name} ×${n}` : card.name }))),
    ...view.relics.map((relic) => h('li', { class: 'parade-card is-relic' }, relicPicture(relic.id), h('span', { text: relic.name }))),
  ];
  slips.forEach((slip, i) => slip.style.setProperty('--turn', String(i)));
  return h('section', { class: 'parade' }, h('h3', { text: t('end.parade', { n: view.deck.length }) }), h('ul', { class: 'parade-list' }, ...slips));
}

function endScreen(view: EndView, won: boolean, again: () => void): Screen {
  const mod = MODULES.find((m) => m.id === view.moduleId);
  const el = h('div', { class: `outcome-screen end-screen ${won ? 'victory-screen' : 'gameover-screen'}` },
    h('div', { class: 'end-stage' },
      figure(won ? 'prop-victory' : view.lastBlow?.cause.kind === 'enemy' ? view.lastBlow.cause.id : 'kernel-panic', 'end-back'),
      figure(view.moduleId, 'end-front')),
    h('div', { class: 'end-body' },
      h('div', { class: `outcome-tag${won ? '' : ' danger'}`, text: `${t(won ? 'end.winTag' : 'end.overTag')} · ${mod?.name ?? view.moduleId}` }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t(won ? 'end.winTitle' : 'end.overTitle') }),
      view.lastBlow && h('p', { class: 'last-blow' }, icon('damage'), h('span', { text: t('end.lastBlow', { source: sourceOf(view.lastBlow, view.relics), n: view.lastBlow.damage }) })),
      statsGrid(view),
      buildRunRewards(view),
      h('button', { class: 'action-button primary outcome-reboot', type: 'button', dataset: { autofocus: '1' }, on: { click: again } }, ...withKeys(t(won ? 'end.newRun' : 'end.reboot')))),
    won && parade(view),
  );
  return { el, keys: { r: again } };
}

export const buildGameOver = (view: EndView, again: () => void): Screen => endScreen(view, false, again);

export const buildVictory = (view: EndView, again: () => void): Screen => endScreen(view, true, again);
