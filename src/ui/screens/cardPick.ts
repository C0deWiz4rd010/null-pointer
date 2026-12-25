import { upgradeCard } from '../../game/cards/upgrades';
import type { CardDefinition } from '../../game/cards/types';
import type { CardPick } from '../../game/data/events';
import { cardDescription } from '../../i18n/content';
import { t } from '../../i18n';
import { icon, withKeys } from '../art/pictures';
import { buildCard, pickCard } from '../components/cards';
import { buildDeckProfile } from '../components/deck';
import { h } from '../dom';
import type { Screen } from './types';

export interface CardPickActions {
  /** Null goes back to the list. */
  choose: (cardId: string | null) => void;
  confirm: (cardId: string) => void;
  cancel: () => void;
}

/** Picking a card of the deck to upgrade, remove or copy: first the list, then before and after side by side. */
export function buildCardPick(pick: CardPick, deck: readonly CardDefinition[], cards: readonly CardDefinition[], { chosen, last }: { chosen: string | null; /** Looked at before: the list goes on there. */ last: string | null }, actions: CardPickActions): Screen {
  const card = cards.find((c) => c.id === chosen);
  const title = h('h2', { class: 'outcome-title', id: 'screen-title', text: t(`pick.${pick}.title`) });
  if (!card) {
    const el = h('div', { class: 'outcome-screen pick-screen' },
      h('header', null, title, h('p', { class: 'outcome-subtitle', text: t(`pick.${pick}.text`) })),
      h('div', { class: 'shop-remove-list' },
        ...cards.map((c) => {
          const item = pickCard(c, t('pick.aria', { name: c.name, desc: cardDescription(c) }), () => actions.choose(c.id));
          if (c.id === last) item.dataset.autofocus = '1';
          return item;
        })),
      h('button', { class: 'action-button', type: 'button', on: { click: actions.cancel } }, ...withKeys(t('common.back'))));
    return { el, keys: { escape: actions.cancel } };
  }

  const back = () => actions.choose(null);
  const confirm = () => actions.confirm(card.id);
  const face = (c: CardDefinition) => buildCard({ card: c, variant: 'draft', interactive: false });
  const side = (label: string, ...content: HTMLElement[]) => h('section', { class: 'compare-side' }, h('h3', { class: 'compare-label', text: label }), ...content);
  const at = deck.findIndex((c) => c.id === card.id);
  const next = pick === 'copyCard' ? [...deck, card] : deck.flatMap((c, i) => (i !== at ? [c] : pick === 'upgradeCard' ? [upgradeCard(c)] : []));
  const after = pick === 'upgradeCard' ? face(upgradeCard(card))
    : pick === 'copyCard' ? h('div', { class: 'compare-pair' }, face(card), face(card))
      : h('div', { class: 'compare-gone' }, icon('close'), h('span', { text: t('pick.gone') }));
  const el = h('div', { class: 'outcome-screen pick-screen' },
    title,
    h('div', { class: 'compare' }, side(t('pick.before'), face(card)), h('div', { class: 'compare-arrow', aria: { hidden: true } }, icon('right')), side(t('pick.after'), after)),
    buildDeckProfile(deck, next),
    h('div', { class: 'draft-actions' },
      h('button', { class: 'action-button primary', type: 'button', dataset: { autofocus: '1' }, aria: { keyshortcuts: 'C' }, on: { click: confirm } }, ...withKeys(t(`pick.${pick}.confirm`))),
      h('button', { class: 'action-button', type: 'button', on: { click: back } }, ...withKeys(t('common.back')))));
  return { el, keys: { c: confirm, escape: back } };
}
