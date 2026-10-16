import type { CombatSnapshot, ShopItem } from '../../game/combat/CombatSystem';
import { buildCard, buildRelicCard } from '../components/cards';
import { describe } from '../components/cards';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface ShopActions {
  buy: (index: number) => void;
  removeCard: (cardId: string) => void;
  cancelRemove: () => void;
  leave: () => void;
}

function serviceItem(item: Extract<ShopItem, { kind: 'remove' | 'heal' }>, index: number, affordable: boolean, buy: () => void): HTMLElement {
  const isRemove = item.kind === 'remove';
  const title = isRemove ? 'PURGE A CARD' : `PATCH +${item.kind === 'heal' ? item.amount : 0} HP`;
  const text = isRemove
    ? 'Permanently delete one card from your deck. Price rises with each purge.'
    : 'Restore integrity from the black market.';
  return h('button', {
    class: 'draft-card shop-service',
    type: 'button',
    aria: { label: `${title}. ${text} Costs ${item.price} cycles.${affordable ? '' : ' Not enough cycles.'}` },
    on: { click: buy },
  },
    h('div', { class: 'draft-shortcut-hint', text: `[${index + 1}]`, aria: { hidden: true } }),
    h('h3', { class: 'card-name', text: title }),
    h('div', { class: 'draft-desc' }, ...describe(text)));
}

export function buildShopScreen(snap: CombatSnapshot, removeIndex: number | null, actions: ShopActions): Screen {
  const picking = removeIndex !== null;

  const header = h('header', null,
    h('div', { class: 'outcome-tag', text: 'BLACK MARKET' }),
    h('h2', { class: 'outcome-title', id: 'screen-title', text: `CYCLES: ${snap.cycles}` }),
    h('p', { class: 'outcome-subtitle', text: picking ? 'Pick a card to purge from your deck. [Esc] cancel' : '[1]–[6] buy · [L] leave' }));

  if (picking) {
    const el = h('div', { class: 'outcome-screen shop-screen' },
      header,
      h('div', { class: 'shop-remove-list' },
        ...snap.deckContents.map((card) =>
          h('button', {
            class: 'action-button shop-remove-card',
            type: 'button',
            aria: { label: `Purge ${card.name}. ${card.description}` },
            dataset: { tipTitle: card.name, tip: card.description },
            on: { click: () => actions.removeCard(card.id) },
          }, `${card.id} ${card.name}`))),
      h('button', { class: 'action-button', type: 'button', text: 'Cancel [Esc]', on: { click: actions.cancelRemove } }));
    return { el, keys: { escape: actions.cancelRemove, l: actions.cancelRemove } };
  }

  const items = snap.shopStock.map((item, idx) => {
    const affordable = snap.cycles >= item.price;
    const onBuy = () => actions.buy(idx);
    let face: HTMLElement;
    if (item.kind === 'card') {
      face = buildCard({ card: item.card, shortcut: undefined, variant: 'draft', tag: item.card.rarity?.toUpperCase(), onClick: onBuy });
    } else if (item.kind === 'relic') {
      face = buildRelicCard(item.relic, { shortcut: idx + 1, onClick: onBuy });
    } else {
      face = serviceItem(item, idx, affordable, onBuy);
    }
    return h('div', { class: `shop-item${affordable ? '' : ' unaffordable'}` },
      face,
      h('div', { class: 'shop-price', text: `${item.price} ⚙`, aria: { label: `${item.price} cycles${affordable ? '' : ', not enough'}` } }));
  });

  const el = h('div', { class: 'outcome-screen shop-screen' },
    header,
    h('div', { class: 'shop-grid' }, ...items),
    h('button', { class: 'action-button draft-skip', type: 'button', text: 'LEAVE [L]', aria: { keyshortcuts: 'L' }, on: { click: actions.leave } }));

  const keys: KeyMap = { l: actions.leave, escape: actions.leave };
  snap.shopStock.forEach((_, idx) => { keys[String(idx + 1)] = () => actions.buy(idx); });
  return { el, keys };
}
