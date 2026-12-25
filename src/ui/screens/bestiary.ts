import { BESTIARY, movesOf, type EnemyMove } from '../../game/combat/bestiary';
import type { EnemyTemplate } from '../../game/combat/enemies';
import { t, type I18nKey } from '../../i18n';
import { enemyText } from '../../i18n/content';
import { figure, icon, withKeys } from '../art/pictures';
import { h } from '../dom';
import { describePlan } from '../engineText';

export interface BestiaryView {
  /** Ids of the enemies the player has met. */
  seen: readonly string[];
  /** The open page. */
  chosen: string;
}

export interface BestiaryActions {
  choose: (id: string) => void;
  close: () => void;
}

/** The page to open first: the first enemy the player knows. */
export function firstPage(seen: readonly string[]): string {
  return (BESTIARY.find((e) => seen.includes(e.id)) ?? BESTIARY[0]).id;
}

function moveRow({ plan, most }: EnemyMove): HTMLElement {
  const [label, ...rest] = describePlan(plan).split(': ');
  const grows = plan.steps.some((s) => s.type === 'attack' && s.damage < most);
  const drain = plan.cpu > 0 ? t('best.cpu', { n: plan.cpu }) : '';
  return h('li', { class: `beast-move is-${plan.kind}` },
    icon(plan.kind),
    h('b', { text: label }),
    h('span', { text: [rest.join(': '), grows && t('best.grows', { n: most }), drain].filter(Boolean).join(' · ') }));
}

function page(enemy: EnemyTemplate): HTMLElement {
  const second = enemy.behavior === 'minion' ? null : movesOf(enemy.id, true);
  const phase = (title: I18nKey, moves: EnemyMove[]) => [h('h4', { text: t(title) }), h('ul', { class: 'beast-moves' }, ...moves.map(moveRow))];
  return h('article', { class: 'beast-page printout', aria: { live: 'polite' } },
    h('div', { class: 'event-prompt', text: `$ man ${enemy.name}` }),
    h('h3', { class: 'event-title', text: enemy.name }),
    h('div', { class: 'beast-facts' },
      h('span', { text: enemyText(enemy.id, { archetype: enemy.archetype, intro: '' }).archetype }),
      h('span', { text: t(`best.${enemy.tier}` as I18nKey) }),
      h('span', null, icon('hp'), String(enemy.hp)),
      h('span', null, icon('cpu'), String(enemy.cpu))),
    h('p', { class: 'event-body', text: t(`man.${enemy.id}` as I18nKey) }),
    ...phase(second ? 'best.phase1' : 'best.moves', movesOf(enemy.id, false)),
    ...(second ? phase('best.phase2', second) : []),
    h('p', { class: 'beast-note', text: t('best.note') }));
}

/** Every enemy with its moves. Those the player has not met are only shadows. */
export function buildBestiary(view: BestiaryView, actions: BestiaryActions): HTMLElement {
  const known = (id: string) => view.seen.includes(id);
  const open = BESTIARY.find((e) => e.id === view.chosen) ?? BESTIARY[0];
  return h('div', { class: 'bestiary' },
    h('div', { class: 'deck-viewer-header' },
      h('div', null,
        h('div', { class: 'outcome-tag', text: t('best.met', { n: BESTIARY.filter((e) => known(e.id)).length, total: BESTIARY.length }) }),
        h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: t('best.title') })),
      h('button', { class: 'action-button', type: 'button', on: { click: actions.close } }, ...withKeys(t('deck.close')))),
    h('div', { class: 'beast-list' }, ...BESTIARY.map((e) => h('button', {
      class: `beast${known(e.id) ? '' : ' is-unknown'}`,
      type: 'button',
      aria: { pressed: e.id === open.id, label: known(e.id) ? e.name : t('best.unknown') },
      dataset: { autofocus: e.id === open.id ? '1' : undefined },
      on: { click: () => actions.choose(e.id) },
    }, figure(e.id, 'beast-thumb'), h('span', { text: known(e.id) ? e.name : '???' })))),
    known(open.id)
      ? h('div', { class: 'beast-open' }, figure(open.id, 'beast-figure'), page(open))
      : h('div', { class: 'beast-open is-unknown' }, figure(open.id, 'beast-figure'), h('p', { class: 'beast-page printout', text: t('best.unknownBody') })));
}
