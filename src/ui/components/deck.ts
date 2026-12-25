import type { CardDefinition } from '../../game/cards/types';
import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { t, getLang } from '../../i18n';
import { icon, type IconName } from '../art/pictures';
import { deckProfile, type CardRole, type DeckProfile } from '../deckProfile';
import { h } from '../dom';
import { buildRelics } from './hud';

const ROLES: ReadonlyArray<[CardRole, IconName]> = [['attack', 'attack'], ['guard', 'armor'], ['support', 'stack']];

const decimal = (n: number) => n.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The deck in numbers. With `next` every number that would change shows what it turns into. */
export function buildDeckProfile(deck: readonly CardDefinition[], next?: readonly CardDefinition[]): HTMLElement {
  const now = deckProfile(deck);
  const then = next ? deckProfile(next) : now;
  const value = (key: keyof DeckProfile) => {
    const [from, to] = [now[key], then[key]].map((n) => (key === 'cost' ? decimal(n) : String(n)));
    return from === to ? [h('b', { text: from })] : [h('s', { text: from }), h('span', { class: 'sr-only', text: ` ${t('deck.becomes')} ` }), h('b', { class: 'is-new', text: to })];
  };
  return h('ul', { class: 'deck-profile', aria: { label: t('deck.profile') } },
    h('li', null, icon('deck'), ...value('size'), ` ${t('deck.cards')}`),
    h('li', null, icon('cpu'), ...value('cost'), ` ${t('deck.average')}`),
    ...ROLES.map(([role, sign]) => h('li', null, icon(sign), ...value(role), ` ${t(`deck.${role}`)}`)));
}

/** HP, cycles, relics and deck: the same line above every screen between two fights. */
export function buildRunBar(snap: CombatSnapshot, onDeck: () => void): HTMLElement {
  const { hp, maxHp } = snap.player;
  const share = (hp / maxHp) * 100;
  return h('div', { class: `run-bar${share < 25 ? ' hp-critical' : ''}`, role: 'group', aria: { label: t('bar.label') } },
    h('div', { class: 'run-bar-hp', aria: { label: t('hud.hp', { hp, max: maxHp }) }, role: 'img' }, icon('hp'), h('strong', { text: String(hp) }), h('span', { text: `/ ${maxHp}` }),
      h('div', { class: 'bar' }, h('div', { class: `bar-fill player${share < 25 ? ' low-hp' : ''}`, style: { width: `${share}%` } }))),
    h('div', { class: 'run-bar-purse', role: 'img', aria: { label: t('hud.cycles', { n: snap.cycles }) } }, icon('cycles'), h('strong', { text: String(snap.cycles) })),
    buildRelics(snap),
    h('button', { class: 'action-button run-bar-deck', type: 'button', aria: { label: t('bar.deckAria', { n: snap.deckContents.length }), keyshortcuts: 'D' }, on: { click: onDeck } }, icon('deck'), String(snap.deckContents.length)));
}
