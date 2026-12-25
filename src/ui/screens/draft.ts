import type { CombatSnapshot, DraftItem } from '../../game/combat/CombatSystem';
import { rarityLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { buildCard, buildRelicCard } from '../components/cards';
import { withKeys } from '../art/pictures';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface DraftActions {
  pick: (item: DraftItem) => void;
  skip: () => void;
  reroll: () => void;
  /** Null once something was taken. */
  rerollCost: number | null;
}

export function buildDraftScreen(snap: CombatSnapshot, items: DraftItem[], actions: DraftActions): Screen {
  const hasRelic = items.some((i) => i.kind === 'relic');
  const hasCard = items.some((i) => i.kind === 'card');
  const canReroll = actions.rerollCost !== null && snap.cycles >= actions.rerollCost;
  const keys: KeyMap = { s: actions.skip };
  if (canReroll) keys.r = actions.reroll;

  const choices = items.map((item, idx) => {
    const key = idx + 1;
    keys[String(key)] = () => actions.pick(item);
    if (item.kind === 'relic') return buildRelicCard(item.relic, { shortcut: key, onClick: () => actions.pick(item) });
    return buildCard({ card: item.card, variant: 'draft', shortcut: key, tag: rarityLabel(item.card.rarity), onClick: () => actions.pick(item) });
  });

  const el = h('div', { class: 'outcome-screen draft-screen' },
    h('header', null,
      h('div', { class: 'outcome-tag', text: t('draft.tag', { floor: snap.encounterNumber, total: snap.maxEncounters }) }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t('draft.title') }),
      h('p', { class: 'outcome-subtitle', text: `${t(!hasRelic ? 'draft.cardOnly' : hasCard ? 'draft.cardAndRelic' : 'draft.relicOnly')}${t('draft.routeFollows')}` }),
      h('p', { class: 'outcome-subtitle key-line' }, ...withKeys(t('draft.keys')))),
    h('div', { class: 'draft-grid' }, ...choices),
    h('div', { class: 'draft-actions' },
      actions.rerollCost !== null && h('button', { class: 'action-button draft-reroll', type: 'button', disabled: !canReroll, aria: { keyshortcuts: 'R' }, on: { click: actions.reroll } }, ...withKeys(t('draft.reroll', { cost: actions.rerollCost }))),
      h('button', { class: 'action-button draft-skip', type: 'button', aria: { keyshortcuts: 'S' }, on: { click: actions.skip } }, ...withKeys(t('draft.skip')))),
  );
  return { el, keys };
}
