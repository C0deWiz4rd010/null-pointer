import type { CardPreview, CombatSnapshot, TurnForecast } from '../../game/combat/CombatSystem';
import type { DeckCard } from '../../game/combat/state';
import { MAX_DROPS } from '../../game/modules/moduleKits';
import { MODULES } from '../../game/run/modules';
import { t } from '../../i18n';
import { moduleText } from '../../i18n/content';
import { buildCard } from './cards';
import { icon, withKeys } from '../art/pictures';
import { h } from '../dom';

export interface HandActions {
  onCard: (card: DeckCard, index: number) => void;
  onCancel: () => void;
  onDeck: () => void;
  onEndTurn: () => void;
  onUndo: () => void;
  onLog: () => void;
  onAbility: () => void;
}

export interface HandInfo {
  /** What ending the turn now would cost; null while something plays out. */
  forecast: TurnForecast | null;
  canUndo: boolean;
  /** The ability waits for a hex. */
  aiming?: boolean;
}

/** The number behind an ability, short enough for the button. */
function abilityValue({ moduleId, value }: CombatSnapshot['ability']): string {
  if (value === null) return '';
  if (moduleId === 'netfilter') return `${value}/${MAX_DROPS}`;
  if (moduleId === 'bpf') return `×${value}`;
  return value > 0 ? `+${value}` : '';
}

function abilityButton({ ability }: CombatSnapshot, aiming: boolean, onAbility: () => void): HTMLElement {
  const mod = MODULES.find((m) => m.id === ability.moduleId) ?? MODULES[0];
  const { ability: text } = moduleText(mod);
  const limit = t(ability.limit === 'round' ? 'hand.perRound' : 'hand.perFight');
  const value = abilityValue(ability);
  const tip = [text, limit, ability.reason].filter(Boolean).join(' · ');
  return h('button', {
    class: `action-button ability-button${ability.ready ? '' : ' is-spent'}${aiming ? ' is-aiming' : ''}`,
    type: 'button',
    dataset: { focusKey: 'ability', tipTitle: ability.name, tip },
    aria: { keyshortcuts: 'Q', pressed: aiming ? true : undefined, disabled: !ability.ready, label: `${ability.name}. ${t('hand.abilityCost', { n: ability.cost })}. ${tip}${value ? `. ${value}` : ''}` },
    on: { click: onAbility },
  },
    icon(mod.id as 'netfilter'),
    h('span', { class: 'button-text' }, ability.name, ' ', h('kbd', { text: 'Q' })),
    value && h('span', { class: 'ability-value', text: value }),
    h('span', { class: 'ability-cost', text: String(ability.cost) }));
}

function endTurnButton(snap: CombatSnapshot, forecast: TurnForecast | null, onEndTurn: () => void): HTMLElement {
  const cost = !forecast ? '' : forecast.lethal ? t('hand.lethal') : forecast.damage > 0 ? t('hand.cost', { n: forecast.damage }) : t('hand.safe');
  const danger = !forecast || forecast.damage === 0 ? '' : forecast.lethal ? ' is-lethal' : ' is-costly';
  return h('button', { class: `action-button primary end-turn${danger}`, type: 'button', disabled: !snap.canEndTurn, dataset: { focusKey: 'end-turn' }, aria: { keyshortcuts: 'E' }, on: { click: onEndTurn } },
    h('span', { class: 'end-turn-label' }, ...withKeys(t('hand.endTurn'))),
    h('span', { class: 'end-turn-cost', text: cost || '\u00a0' }));
}

/** Hand size shown in the header (nvidia draws one extra card). */
export function handLimit(snap: CombatSnapshot): number {
  return snap.selectedModuleId === 'nvidia' ? 6 : 5;
}

export function buildHand(snap: CombatSnapshot, previewFor: (card: DeckCard) => CardPreview | null, actions: HandActions, info: HandInfo = { forecast: null, canUndo: false }): HTMLElement {
  const limit = handLimit(snap);
  const aiming = info.aiming ?? false;
  const selected = snap.selectedUid !== null || aiming;

  const { cpu, cpuMax } = snap.player;
  const side = h('div', { class: 'hand-side' },
    h('div', { class: `cpu-chip${cpu === 0 ? ' is-empty' : ''}`, tabIndex: 0, dataset: { gloss: 'cpu' }, aria: { label: t('hud.cpu', { cpu, max: cpuMax }) } },
      h('strong', { text: String(cpu) }), h('span', { text: `/ ${cpuMax} CPU` })),
    abilityButton(snap, aiming, actions.onAbility),
    h('button', { class: 'action-button deck-button', type: 'button', dataset: { focusKey: 'deck', tipTitle: t('hand.deckTipTitle', { n: snap.deckSize }), tip: t('hand.deckTip', { draw: snap.drawPileCount, discard: snap.discardPileCount }) }, aria: { keyshortcuts: 'D' }, on: { click: actions.onDeck } },
      icon('deck'), h('span', { class: 'button-text' }, ...withKeys(t('hand.deck', { n: snap.deckSize })))),
    h('button', { class: 'action-button log-button', type: 'button', dataset: { focusKey: 'log' }, on: { click: actions.onLog } },
      icon('log'), h('span', { class: 'button-text', text: t('hud.log') })));

  const buttons = h('div', { class: 'hand-actions' },
    selected && h('button', { class: 'action-button cancel-button', type: 'button', on: { click: actions.onCancel } }, icon('close'), h('span', { class: 'button-text' }, ...withKeys(t('hand.cancel')))),
    h('button', { class: 'action-button undo-button', type: 'button', disabled: !info.canUndo, dataset: { focusKey: 'undo' }, aria: { keyshortcuts: 'U' }, on: { click: actions.onUndo } }, icon('undo'), h('span', { class: 'button-text' }, ...withKeys(t('hand.undo')))),
    endTurnButton(snap, info.forecast, actions.onEndTurn));

  const grid = h('div', { class: 'hand-grid', role: 'group', aria: { label: `${t('hand.group')} (${snap.hand.length}/${limit})` } });
  if (snap.hand.length === 0) {
    grid.appendChild(h('div', { class: 'empty-state', text: t('hand.empty') }));
  } else {
    snap.hand.forEach((card, idx) => {
      const play = snap.playability[card.id];
      const isSelected = snap.selectedUid === card.uid;
      const face = buildCard({
        card,
        cost: play?.cost,
        uid: card.uid,
        shortcut: idx + 1,
        disabled: !play?.canPlay,
        reason: play?.reason,
        selected: isSelected,
        targeting: isSelected && snap.validTargetHexes.length > 0,
        unaffordable: !play?.canPlay && (play?.cost ?? card.cost) > snap.player.cpu,
        preview: play?.canPlay ? previewFor(card) : null,
        onClick: () => actions.onCard(card, idx),
      });
      // Place in the fan, counted from the middle.
      face.style.setProperty('--fan', String(idx - (snap.hand.length - 1) / 2));
      grid.appendChild(face);
    });
  }

  return h('div', { class: 'hand-table' }, side, grid, buttons);
}
