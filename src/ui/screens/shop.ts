import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import type { ShopItem } from '../../game/combat/state';
import { cardDescription, rarityLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { buildCard, buildRelicCard, describe, pickCard } from '../components/cards';
import { figure, icon, withKeys } from '../art/pictures';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface ShopActions {
  buy: (index: number) => void;
  removeCard: (cardId: string) => void;
  cancelRemove: () => void;
  leave: () => void;
}

function serviceItem(item: Extract<ShopItem, { kind: 'remove' | 'heal' }>, index: number, costs: string, buy: () => void): HTMLElement {
  const isRemove = item.kind === 'remove';
  const title = isRemove ? t('shop.purge') : t('shop.patch', { n: item.kind === 'heal' ? item.amount : 0 });
  const text = isRemove ? t('shop.purgeText') : t('shop.patchText');
  return h('button', {
    class: 'draft-card shop-service',
    type: 'button',
    aria: { label: `${t('shop.serviceAria', { title, text })} ${costs}` },
    on: { click: buy },
  },
    h('kbd', { class: 'card-shortcut', text: String(index + 1), aria: { hidden: true } }),
    h('div', { class: 'relic-stage' }, icon(isRemove ? 'close' : 'hp')),
    h('h3', { class: 'card-name', text: title }),
    h('div', { class: 'draft-desc' }, ...describe(text)));
}

export function buildShopScreen(snap: CombatSnapshot, removeIndex: number | null, actions: ShopActions): Screen {
  const picking = removeIndex !== null;

  const header = h('header', { class: 'shop-header' },
    figure('prop-shop', 'place'),
    h('div', null,
      h('div', { class: 'outcome-tag', text: t('shop.tag') }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t('shop.cycles', { n: snap.cycles }) }),
      h('p', { class: `outcome-subtitle${picking ? '' : ' key-line'}` }, ...withKeys(picking ? t('shop.pickPurge') : t('shop.hint')))));

  if (picking) {
    const el = h('div', { class: 'outcome-screen shop-screen' },
      header,
      h('div', { class: 'shop-remove-list' },
        ...snap.deckContents.map((card) => pickCard(card, t('shop.purgeAria', { name: card.name, desc: cardDescription(card) }), () => actions.removeCard(card.id)))),
      h('button', { class: 'action-button', type: 'button', on: { click: actions.cancelRemove } }, ...withKeys(t('common.cancel'))));
    return { el, keys: { escape: actions.cancelRemove, l: actions.cancelRemove } };
  }

  const items = snap.shopStock.map((item, idx) => {
    const affordable = snap.cycles >= item.price;
    const costs = `${t('shop.costsAria', { price: item.price })}${affordable ? '' : ` ${t('shop.notEnough')}`}`;
    const onBuy = () => actions.buy(idx);
    let face: HTMLElement;
    if (item.kind === 'card') {
      face = buildCard({ card: item.card, variant: 'draft', shortcut: idx + 1, tag: rarityLabel(item.card.rarity), spoken: costs, onClick: onBuy });
    } else if (item.kind === 'relic') {
      face = buildRelicCard(item.relic, { shortcut: idx + 1, spoken: costs, onClick: onBuy });
    } else {
      face = serviceItem(item, idx, costs, onBuy);
    }
    return h('div', { class: `shop-item${affordable ? '' : ' unaffordable'}` },
      face,
      h('div', { class: 'shop-price', aria: { hidden: true } }, icon('cycles'), String(item.price)));
  });

  const el = h('div', { class: 'outcome-screen shop-screen' },
    header,
    h('div', { class: 'shop-grid' }, ...items),
    h('button', { class: 'action-button draft-skip', type: 'button', aria: { keyshortcuts: 'L' }, on: { click: actions.leave } }, ...withKeys(t('shop.leave'))));

  const keys: KeyMap = { l: actions.leave, escape: actions.leave };
  snap.shopStock.forEach((_, idx) => { keys[String(idx + 1)] = () => actions.buy(idx); });
  return { el, keys };
}
