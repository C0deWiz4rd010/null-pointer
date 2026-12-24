import type { CardPreview, CombatSnapshot } from '../../game/combat/CombatSystem';
import type { DeckCard } from '../../game/combat/state';
import { t } from '../../i18n';
import { buildCard } from './cards';
import { h } from '../dom';

export interface HandActions {
  onCard: (card: DeckCard, index: number) => void;
  onCancel: () => void;
  onDeck: () => void;
  onEndTurn: () => void;
}

/** Hand size shown in the header (nvidia draws one extra card). */
export function handLimit(snap: CombatSnapshot): number {
  return snap.selectedModuleId === 'nvidia' ? 6 : 5;
}

export function buildHand(snap: CombatSnapshot, previewFor: (card: DeckCard) => CardPreview | null, actions: HandActions): HTMLElement {
  const limit = handLimit(snap);
  const selected = snap.selectedUid !== null;

  const header = h('div', { class: 'hand-header' },
    h('div', null,
      h('span', { class: 'label', text: t('hand.title') }),
      h('div', { class: 'value', style: { 'font-size': '0.95rem' } },
        t('hand.count', { n: snap.hand.length, limit }),
        h('span', { dataset: { gloss: 'cpu' }, tabIndex: 0, text: `${snap.player.cpu} CPU` }),
        h('span', { class: 'kbd-hint', text: t('hand.hint', { limit }) }))),
    h('div', { class: 'hand-actions' },
      selected && h('button', { class: 'action-button', type: 'button', text: t('hand.cancel'), on: { click: actions.onCancel } }),
      h('button', { class: 'action-button', type: 'button', text: t('hand.deck', { n: snap.deckSize }), dataset: { focusKey: 'deck' }, aria: { keyshortcuts: 'D' }, on: { click: actions.onDeck } }),
      h('button', { class: 'action-button primary', type: 'button', text: t('hand.endTurn'), disabled: !snap.canEndTurn, dataset: { focusKey: 'end-turn' }, aria: { keyshortcuts: 'E' }, on: { click: actions.onEndTurn } })),
  );

  const grid = h('div', { class: 'hand-grid', role: 'group', aria: { label: t('hand.group') } });
  if (snap.hand.length === 0) {
    grid.appendChild(h('div', { class: 'empty-state', text: t('hand.empty') }));
  } else {
    snap.hand.forEach((card, idx) => {
      const play = snap.playability[card.id];
      const isSelected = snap.selectedUid === card.uid;
      grid.appendChild(buildCard({
        card,
        uid: card.uid,
        shortcut: idx + 1,
        disabled: !play?.canPlay,
        reason: play?.reason,
        selected: isSelected,
        targeting: isSelected && snap.validTargetHexes.length > 0,
        unaffordable: !play?.canPlay && card.cost > snap.player.cpu,
        preview: play?.canPlay ? previewFor(card) : null,
        onClick: () => actions.onCard(card, idx),
      }));
    });
  }

  return h('div', null, header, grid);
}
