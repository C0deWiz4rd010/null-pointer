import type { CardDefinition } from '../../game/cards/types';
import { t } from '../../i18n';
import { figure, withKeys } from '../art/pictures';
import { h } from '../dom';
import { describe } from '../components/cards';
import type { KeyMap, Screen } from './types';

export interface RestView {
  hp: number;
  maxHp: number;
  healAmount: number;
  upgradeable: CardDefinition[];
}

export interface RestActions {
  heal: () => void;
  beginUpgrade: () => void;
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
    h('h2', { class: 'event-title', id: 'screen-title', text: 'defrag --interactive' }),
  ];

  const el = h('div', { class: 'outcome-screen event-screen' },
    figure('prop-rest', 'place'),
    h('div', { class: 'printout' },
    ...header,
    h('div', { class: 'event-body' }, ...describe(t('rest.body'))),
    h('div', { class: 'event-choices' },
      option('A', t('rest.healLabel'), t('rest.healSub', { n: view.healAmount }), view.hp < view.maxHp, actions.heal),
      option('B', t('rest.upgradeLabel'), t('rest.upgradeSub'), view.upgradeable.length > 0, actions.beginUpgrade),
      option('C', t('rest.skipLabel'), t('rest.skipSub'), true, actions.skip))),
    h('p', { class: 'outcome-subtitle' }, ...withKeys(t('rest.footer'))),
  );
  const keys: KeyMap = { c: actions.skip };
  if (view.hp < view.maxHp) keys.a = actions.heal;
  if (view.upgradeable.length > 0) keys.b = actions.beginUpgrade;
  return { el, keys };
}
