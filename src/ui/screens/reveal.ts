import type { EventOutcome } from '../../game/combat/state';
import { relicDescription } from '../../i18n/content';
import { t } from '../../i18n';
import { icon, relicPicture, withKeys, type IconName } from '../art/pictures';
import { buildCard, describe } from '../components/cards';
import { h } from '../dom';
import type { Screen } from './types';

const SIGNS: Record<'hp' | 'maxHp' | 'cycles', IconName> = { hp: 'hp', maxHp: 'hp', cycles: 'cycles' };

function show(outcome: EventOutcome): HTMLElement {
  const face = (label: string, child: HTMLElement) => h('figure', { class: 'reveal-item' }, h('figcaption', { class: 'compare-label', text: label }), child);
  switch (outcome.kind) {
    case 'luck':
      return h('p', { class: `reveal-item reveal-luck${outcome.good ? ' is-good' : ' is-bad'}`, text: t(outcome.good ? 'reveal.luck' : 'reveal.noLuck') });
    case 'card':
      return face(t('reveal.card'), buildCard({ card: outcome.card, variant: 'draft', interactive: false }));
    case 'removed':
      return face(t('reveal.removed'), h('div', { class: 'reveal-removed' }, buildCard({ card: outcome.card, variant: 'draft', interactive: false })));
    case 'upgraded':
      return face(t('reveal.upgraded', { name: outcome.from.name }), buildCard({ card: outcome.to, variant: 'draft', interactive: false }));
    case 'relic':
      return face(t('reveal.relic'), h('div', { class: 'draft-card relic-card static' },
        h('div', { class: 'relic-stage' }, relicPicture(outcome.relic.id)),
        h('h3', { class: 'card-name relic-name', text: outcome.relic.name }),
        h('div', { class: 'draft-desc' }, ...describe(relicDescription(outcome.relic)))));
    default: {
      const { kind, value } = outcome;
      return h('div', { class: `reveal-item reveal-number is-${value < 0 ? 'bad' : 'good'}` }, icon(SIGNS[kind]), h('strong', { text: `${value < 0 ? '−' : '+'}${Math.abs(value)}` }), h('span', { text: t(`reveal.${kind}`) }));
    }
  }
}

/** The same in words, for screen readers. */
export function outcomeText(outcome: EventOutcome): string {
  switch (outcome.kind) {
    case 'luck': return t(outcome.good ? 'reveal.luck' : 'reveal.noLuck').replace(/\.$/, '');
    case 'card': return `${t('reveal.card')}: ${outcome.card.name}`;
    case 'removed': return `${t('reveal.removed')}: ${outcome.card.name}`;
    case 'upgraded': return t('reveal.upgraded', { name: outcome.from.name });
    case 'relic': return `${t('reveal.relic')}: ${outcome.relic.name}`;
    default: return `${outcome.value < 0 ? '−' : '+'}${Math.abs(outcome.value)} ${t(`reveal.${outcome.kind}`)}`;
  }
}

/** What came of a choice, one thing after the other. */
export function buildReveal(outcomes: readonly EventOutcome[], done: () => void): Screen {
  const el = h('div', { class: 'outcome-screen reveal-screen' },
    h('h2', { class: 'outcome-title', id: 'screen-title', text: t('reveal.title') }),
    h('div', { class: 'reveal-items' }, ...outcomes.map((outcome, i) => {
      const item = show(outcome);
      item.style.setProperty('--turn', String(i));
      return item;
    })),
    h('button', { class: 'action-button primary', type: 'button', dataset: { autofocus: '1' }, aria: { keyshortcuts: 'C' }, on: { click: done } }, ...withKeys(t('reveal.done'))));
  return { el, keys: { c: done } };
}
