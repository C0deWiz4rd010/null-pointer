import type { CardDefinition } from '../../game/cards/types';
import { cardDescription } from '../../i18n/content';
import { t } from '../../i18n';
import { h } from '../dom';
import { describe } from '../components/cards';
import type { KeyMap, Screen } from './types';

export interface RestView {
  hp: number;
  maxHp: number;
  healAmount: number;
  upgradeable: CardDefinition[];
  picking: boolean;
}

export interface RestActions {
  heal: () => void;
  beginUpgrade: () => void;
  upgrade: (cardId: string) => void;
  cancelPick: () => void;
  /** Leave without doing anything (always possible, so a full-HP player with no upgradable card is never stuck). */
  skip: () => void;
}

function option(key: string, label: string, sub: string, enabled: boolean, onClick: () => void): HTMLElement {
  return h('button', {
    class: `event-choice${enabled ? '' : ' unaffordable'}`,
    type: 'button',
    disabled: !enabled,
    aria: { label: `${key}: ${label}. ${sub}`, keyshortcuts: key },
    on: { click: onClick },
  },
    h('div', { class: 'event-choice-key', text: key, aria: { hidden: true } }),
    h('div', null,
      h('div', { class: 'event-choice-label', text: label }),
      h('div', { class: 'event-choice-sub', text: sub })));
}

export function buildRestScreen(view: RestView, actions: RestActions): Screen {
  const header = [
    h('div', { class: 'event-prompt', text: t('rest.prompt') }),
    h('div', { class: 'event-title', id: 'screen-title', text: '$ defrag --interactive' }),
  ];

  if (view.picking) {
    const el = h('div', { class: 'outcome-screen event-screen' },
      ...header,
      h('div', { class: 'event-body', text: t('rest.pickBody') }),
      h('div', { class: 'shop-remove-list' },
        ...view.upgradeable.map((card) => {
          const desc = cardDescription(card);
          return h('button', {
            class: 'action-button shop-remove-card',
            type: 'button',
            aria: { label: t('rest.upgradeAria', { name: card.name, desc }) },
            dataset: { tipTitle: card.name, tip: desc },
            on: { click: () => actions.upgrade(card.id) },
          }, `${card.id} ${card.name}`);
        })),
      h('button', { class: 'action-button', type: 'button', text: t('common.back'), on: { click: actions.cancelPick } }),
    );
    return { el, keys: { escape: actions.cancelPick } };
  }

  const el = h('div', { class: 'outcome-screen event-screen' },
    ...header,
    h('div', { class: 'event-body' }, ...describe(t('rest.body'))),
    h('div', { class: 'event-choices' },
      option('A', t('rest.healLabel'), t('rest.healSub', { n: view.healAmount }), view.hp < view.maxHp, actions.heal),
      option('B', t('rest.upgradeLabel'), t('rest.upgradeSub'), view.upgradeable.length > 0, actions.beginUpgrade),
      option('C', t('rest.skipLabel'), t('rest.skipSub'), true, actions.skip)),
    h('p', { class: 'outcome-subtitle', text: t('rest.footer', { hp: view.hp, max: view.maxHp }) }),
  );
  const keys: KeyMap = { c: actions.skip };
  if (view.hp < view.maxHp) keys.a = actions.heal;
  if (view.upgradeable.length > 0) keys.b = actions.beginUpgrade;
  return { el, keys };
}
