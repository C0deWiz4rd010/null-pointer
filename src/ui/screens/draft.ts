import type { CombatSnapshot, DraftItem } from '../../game/combat/CombatSystem';
import { rarityLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { buildCard, buildRelicCard } from '../components/cards';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface DraftActions {
  pick: (item: DraftItem) => void;
  skip: () => void;
  reroll: () => void;
  rerollCost: number;
}

export function buildDraftScreen(snap: CombatSnapshot, items: DraftItem[], actions: DraftActions): Screen {
  const hasRelic = items.some((i) => i.kind === 'relic');
  const canReroll = snap.cycles >= actions.rerollCost;
  const keys: KeyMap = { s: actions.skip };
  if (canReroll) keys.r = actions.reroll;

  const choices = items.map((item, idx) => {
    const key = idx + 1;
    keys[String(key)] = () => actions.pick(item);
    const shortcut = h('div', { class: 'draft-shortcut-hint', text: `[${key}]`, aria: { hidden: true } });
    if (item.kind === 'relic') return buildRelicCard(item.relic, { shortcut: key, onClick: () => actions.pick(item) });
    const card = buildCard({ card: item.card, variant: 'draft', tag: rarityLabel(item.card.rarity), onClick: () => actions.pick(item) });
    card.appendChild(shortcut);
    return card;
  });

  const el = h('div', { class: 'outcome-screen draft-screen' },
    h('header', null,
      h('div', { class: 'outcome-tag', text: t('draft.tag', { floor: snap.encounterNumber, total: snap.maxEncounters }) }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t('draft.title') }),
      h('p', { class: 'outcome-subtitle', text: `${hasRelic ? t('draft.cardOrRelic') : t('draft.cardOnly')}${t('draft.routeFollows')}` }),
      h('p', { class: 'outcome-subtitle', style: { 'margin-top': '2px', 'font-size': '0.8rem', color: 'var(--muted)' }, text: t('draft.keys') })),
    h('div', { class: 'draft-grid' }, ...choices),
    h('button', { class: 'action-button draft-reroll', type: 'button', disabled: !canReroll, text: t('draft.reroll', { cost: actions.rerollCost }), aria: { keyshortcuts: 'R' }, on: { click: actions.reroll } }),
    h('button', { class: 'action-button draft-skip', type: 'button', text: t('draft.skip'), aria: { keyshortcuts: 'S' }, on: { click: actions.skip } }),
  );
  return { el, keys };
}
