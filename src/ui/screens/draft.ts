import type { CombatSnapshot, DraftItem } from '../../game/combat/CombatSystem';
import { buildCard, buildRelicCard } from '../components/cards';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface DraftActions {
  pick: (item: DraftItem) => void;
  skip: () => void;
}

export function buildDraftScreen(snap: CombatSnapshot, items: DraftItem[], actions: DraftActions): Screen {
  const hasRelic = items.some((i) => i.kind === 'relic');
  const keys: KeyMap = { s: actions.skip };

  const choices = items.map((item, idx) => {
    const key = idx + 1;
    keys[String(key)] = () => actions.pick(item);
    const shortcut = h('div', { class: 'draft-shortcut-hint', text: `[${key}]`, aria: { hidden: true } });
    if (item.kind === 'relic') return buildRelicCard(item.relic, { shortcut: key, onClick: () => actions.pick(item) });
    const card = buildCard({ card: item.card, variant: 'draft', tag: item.card.rarity?.toUpperCase() ?? 'COMMON', onClick: () => actions.pick(item) });
    card.appendChild(shortcut);
    return card;
  });

  const el = h('div', { class: 'outcome-screen draft-screen' },
    h('header', null,
      h('div', { class: 'outcome-tag', text: `MODULE PURGED · FLOOR ${snap.encounterNumber}/${snap.maxEncounters}` }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: 'SELECT REWARD' }),
      h('p', { class: 'outcome-subtitle', text: `${hasRelic ? 'Choose a card or install a relic. ' : 'Install a new opcode. '}Route selection follows.` }),
      h('p', { class: 'outcome-subtitle', style: { 'margin-top': '2px', 'font-size': '0.8rem', color: 'var(--muted)' }, text: '[1] [2] [3] pick  ·  [S] skip' })),
    h('div', { class: 'draft-grid' }, ...choices),
    h('button', { class: 'action-button draft-skip', type: 'button', text: 'SKIP [S] — forfeit reward', aria: { keyshortcuts: 'S' }, on: { click: actions.skip } }),
  );
  return { el, keys };
}
