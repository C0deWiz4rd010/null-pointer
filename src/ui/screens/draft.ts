import type { CombatSnapshot, DraftItem } from '../../game/combat/CombatSystem';
import { rarityLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { buildCard, buildRelicCard } from '../components/cards';
import { buildDeckProfile } from '../components/deck';
import { deckProfile, roleOfCard } from '../deckProfile';
import { withKeys } from '../art/pictures';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

/** Bosses leave several relics: those come first, on a screen of their own. */
export const relicFirst = (items: readonly DraftItem[]): boolean => items.filter((i) => i.kind === 'relic').length > 1;

export interface DraftActions {
  pick: (item: DraftItem) => void;
  skip: () => void;
  reroll: () => void;
  /** Null if there are no cards to draw again. */
  rerollCost: number | null;
}

export function buildDraftScreen(snap: CombatSnapshot, all: DraftItem[], actions: DraftActions): Screen {
  const ofBoss = relicFirst(all);
  const items = ofBoss ? all.filter((i) => i.kind === 'relic') : all;
  const hasRelic = items.some((i) => i.kind === 'relic');
  const hasCard = items.some((i) => i.kind === 'card');
  const canReroll = !ofBoss && actions.rerollCost !== null && snap.cycles >= actions.rerollCost;
  const keys: KeyMap = { s: actions.skip };
  if (canReroll) keys.r = actions.reroll;

  const profile = deckProfile(snap.deckContents);
  const choices = items.map((item, idx) => {
    const key = idx + 1;
    keys[String(key)] = () => actions.pick(item);
    if (item.kind === 'relic') return buildRelicCard(item.relic, { shortcut: key, onClick: () => actions.pick(item) });
    const copies = snap.deckContents.filter((c) => c.id.replace(/\+$/, '') === item.card.id).length;
    const role = roleOfCard(item.card);
    const known = [t(copies > 0 ? 'draft.owned' : 'draft.new', { n: copies }), t(`draft.${role}`, { n: profile[role] })].join(' · ');
    return h('div', { class: 'draft-option' },
      buildCard({ card: item.card, variant: 'draft', shortcut: key, tag: rarityLabel(item.card.rarity), spoken: known, onClick: () => actions.pick(item) }),
      h('p', { class: 'draft-known', text: known, aria: { hidden: true } }));
  });

  const el = h('div', { class: 'outcome-screen draft-screen' },
    h('header', null,
      h('div', { class: 'outcome-tag', text: t('draft.tag', { floor: snap.encounterNumber, total: snap.maxEncounters }) }),
      h('h2', { class: 'outcome-title', id: 'screen-title', text: t('draft.title') }),
      h('p', { class: 'outcome-subtitle', text: ofBoss ? t('draft.bossRelic') : `${t(!hasRelic ? 'draft.cardOnly' : hasCard ? 'draft.cardAndRelic' : 'draft.relicOnly')}${t('draft.routeFollows')}` }),
      h('p', { class: 'outcome-subtitle key-line' }, ...withKeys(t(ofBoss ? 'draft.keysRelic' : actions.rerollCost === null ? 'draft.keysTake' : 'draft.keys')))),
    h('div', { class: 'draft-grid' }, ...choices),
    hasCard && buildDeckProfile(snap.deckContents),
    h('div', { class: 'draft-actions' },
      !ofBoss && actions.rerollCost !== null && h('button', { class: 'action-button draft-reroll', type: 'button', disabled: !canReroll, aria: { keyshortcuts: 'R' }, on: { click: actions.reroll } }, ...withKeys(t('draft.reroll', { cost: actions.rerollCost }))),
      h('button', { class: 'action-button draft-skip', type: 'button', aria: { keyshortcuts: 'S' }, on: { click: actions.skip } }, ...withKeys(t('draft.skip')))),
  );
  return { el, keys };
}
