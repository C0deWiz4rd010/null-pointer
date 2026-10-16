import type { CardDefinition } from '../../game/cards/types';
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
    h('div', { class: 'event-prompt', text: '★ DEFRAG STATION ★' }),
    h('div', { class: 'event-title', id: 'screen-title', text: '$ defrag --interactive' }),
  ];

  if (view.picking) {
    const el = h('div', { class: 'outcome-screen event-screen' },
      ...header,
      h('div', { class: 'event-body', text: 'Pick a card to recompile. Numbers grow by about 25%; utility cards get cheaper. [Esc] back' }),
      h('div', { class: 'shop-remove-list' },
        ...view.upgradeable.map((card) =>
          h('button', {
            class: 'action-button shop-remove-card',
            type: 'button',
            aria: { label: `Upgrade ${card.name}. ${card.description}` },
            dataset: { tipTitle: card.name, tip: card.description },
            on: { click: () => actions.upgrade(card.id) },
          }, `${card.id} ${card.name}`))),
      h('button', { class: 'action-button', type: 'button', text: 'Back [Esc]', on: { click: actions.cancelPick } }),
    );
    return { el, keys: { escape: actions.cancelPick } };
  }

  const el = h('div', { class: 'outcome-screen event-screen' },
    ...header,
    h('div', { class: 'event-body' }, ...describe('A quiet sector. Spend the pause on repairs or on sharpening one opcode.')),
    h('div', { class: 'event-choices' },
      option('A', 'Defragment — Heal', `Restore ${view.healAmount} HP.`, view.hp < view.maxHp, actions.heal),
      option('B', 'Recompile — Upgrade a card', 'Choose one card from your deck to upgrade (+).', view.upgradeable.length > 0, actions.beginUpgrade),
      option('C', 'Move on', 'Leave the station without changes.', true, actions.skip)),
    h('p', { class: 'outcome-subtitle', text: `HP ${view.hp}/${view.maxHp} · Press [A], [B] or [C].` }),
  );
  const keys: KeyMap = { c: actions.skip };
  if (view.hp < view.maxHp) keys.a = actions.heal;
  if (view.upgradeable.length > 0) keys.b = actions.beginUpgrade;
  return { el, keys };
}
