import type { CardPreview, CombatSnapshot } from '../../game/combat/CombatSystem';
import type { CardDefinition } from '../../game/cards/types';
import { buildCard } from './cards';
import { h } from '../dom';

export interface HandActions {
  onCard: (card: CardDefinition, index: number) => void;
  onCancel: () => void;
  onDeck: () => void;
  onEndTurn: () => void;
}

/** Hand size shown in the header (nvidia draws one extra card). */
export function handLimit(snap: CombatSnapshot): number {
  return snap.selectedModuleId === 'nvidia' ? 6 : 5;
}

export function buildHand(snap: CombatSnapshot, previewFor: (card: CardDefinition) => CardPreview | null, actions: HandActions): HTMLElement {
  const limit = handLimit(snap);
  const selected = snap.selectedCardId !== null;

  const header = h('div', { class: 'hand-header' },
    h('div', null,
      h('span', { class: 'label', text: 'Opcode Hand' }),
      h('div', { class: 'value', style: { 'font-size': '0.95rem' } },
        `${snap.hand.length}/${limit} cards · `,
        h('span', { dataset: { gloss: 'cpu' }, tabIndex: 0, text: `${snap.player.cpu} CPU` }),
        h('span', { class: 'kbd-hint', text: ` · [1–${limit}] select · [E] end · [D] deck · [?] help · [O] settings` }))),
    h('div', { class: 'hand-actions' },
      selected && h('button', { class: 'action-button', type: 'button', text: 'Cancel [Esc]', on: { click: actions.onCancel } }),
      h('button', { class: 'action-button', type: 'button', text: `Deck [${snap.deckSize}]`, aria: { keyshortcuts: 'D' }, on: { click: actions.onDeck } }),
      h('button', { class: 'action-button primary', type: 'button', text: 'End Turn [E]', disabled: !snap.canEndTurn, aria: { keyshortcuts: 'E' }, on: { click: actions.onEndTurn } })),
  );

  const grid = h('div', { class: 'hand-grid', role: 'group', aria: { label: 'Your hand' } });
  if (snap.hand.length === 0) {
    grid.appendChild(h('div', { class: 'empty-state', text: 'Hand empty. End turn to draw new cards.' }));
  } else {
    snap.hand.forEach((card, idx) => {
      const play = snap.playability[card.id];
      const isSelected = snap.selectedCardId === card.id;
      grid.appendChild(buildCard({
        card,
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
