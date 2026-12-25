import { aroundPlayer, blastRadius } from '../../game/combat/CombatSystem';
import type { CardPreview } from '../../game/combat/CombatSystem';
import type { Relic } from '../../game/data/relics';
import type { CardDefinition } from '../../game/cards/types';
import { MODULES } from '../../game/run/modules';
import { cardDescription, relicDescription, tagLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { h, type Child } from '../dom';
import { rangeText } from '../engineText';
import { keywordize } from '../glossary';
import { cardPicture, icon, punchedName, relicPicture, type IconName } from '../art/pictures';

/** Text with glossary keywords wrapped in hoverable, focusable spans. */
export function describe(text: string): Child[] {
  return keywordize(text).map((part) =>
    part.term
      ? h('span', { class: 'kw', dataset: { gloss: part.term }, tabIndex: 0, text: part.text })
      : part.text,
  );
}

export function targetLine(card: CardDefinition): string {
  if (card.target === 'enemy') return t('card.targetEnemy', { range: rangeText(card.range?.min ?? 1, card.range?.max ?? 1) });
  if (aroundPlayer(card)) return t('card.targetAround', { r: blastRadius(card) });
  if (card.target === 'aoe') return t('card.targetArea', { r: blastRadius(card) });
  if (card.target === 'hex') return t('card.targetHex', { max: card.range?.max ?? 2 });
  if (card.target === 'self') return card.effects.some((e) => e.type === 'moveSelf') ? t('card.targetMove') : t('card.targetSelf');
  return t('card.targetNone');
}

/** What becomes of the card once it is played, if it does not simply go to the discard pile. */
function fateOf(card: CardDefinition): 'heap' | 'exhaust' | 'ephemeral' | null {
  if (card.service) return 'heap';
  if (card.exhaust) return 'exhaust';
  return card.ephemeral ? 'ephemeral' : null;
}

const SPOKEN_FATE = { heap: 'card.spokenHeap', exhaust: 'card.spokenExhaust', ephemeral: 'card.spokenEphemeral' } as const;

export interface CardFaceOptions {
  card: CardDefinition;
  /** What it costs right now, if that differs from the printed cost. */
  cost?: number;
  /** Which copy of the card this is (hand only). */
  uid?: string;
  /** 1-based keyboard shortcut shown in the corner. */
  shortcut?: number;
  /** Interactive cards render as buttons; static ones (deck viewer) as plain blocks. */
  interactive?: boolean;
  disabled?: boolean;
  /** Why the card cannot be played right now, already in words (`reasonText`). */
  reason?: string | null;
  selected?: boolean;
  targeting?: boolean;
  /** CPU is too low for this card (cost badge turns red). */
  unaffordable?: boolean;
  preview?: CardPreview | null;
  /** Number of copies, for the deck viewer. */
  count?: number;
  /** Draft / shop styling. */
  variant?: 'hand' | 'draft';
  /** Small tag in the top-left (e.g. rarity). */
  tag?: string;
  /** More for screen readers, e.g. the price. */
  spoken?: string;
  onClick?: () => void;
}

/** What the card would do right now, as chips and in words for screen readers. */
function previewOf(preview: CardPreview | null | undefined): { chips: Child[]; spoken: string } {
  const chips: Child[] = [];
  const words: string[] = [];
  if (!preview) return { chips, spoken: '' };
  const chip = (cls: string, label: string, tip: string, spoken = label) => {
    words.push(spoken);
    chips.push(h('span', { class: `preview-chip ${cls}`, dataset: { tipTitle: t('card.previewTitle'), tip }, text: label }));
  };
  if (preview.fizzles) chip('self', t('card.pvFizzle'), t('card.pvFizzleTip'));
  if (preview.hits.some((hit) => hit.kills)) chip('dmg', t('card.pvKill'), t('card.pvKillTip'), t('card.spokenKill'));
  if (preview.damage > 0) chip('dmg', `${t('card.pvDmg')} ${preview.damage}`, t('card.pvDmgTip'), t('plan.attack', { n: preview.damage }));
  if (preview.armor > 0) chip('arm', `${t('card.pvArm')} +${preview.armor}`, t('card.pvArmTip'), t('plan.armor', { n: preview.armor }));
  if (preview.heal > 0) chip('heal', `${t('card.pvHp')} +${preview.heal}`, t('card.pvHpTip'));
  if (preview.selfDamage > 0) chip('self', `${t('card.pvSelf')} -${preview.selfDamage}`, t('card.pvSelfTip'), t('hand.cost', { n: preview.selfDamage }));
  return { chips, spoken: words.length > 0 ? t('card.spokenPreview', { list: words.join(', ') }) : '' };
}

export function buildCard(opts: CardFaceOptions): HTMLElement {
  const { card } = opts;
  const cost = opts.cost ?? card.cost;
  const variant = opts.variant ?? 'hand';
  const interactive = opts.interactive ?? true;
  const descClass = variant === 'draft' ? 'draft-desc' : 'card-desc';
  const description = cardDescription(card);
  const classes = [
    'paper-card',
    variant === 'draft' ? 'draft-card' : 'card',
    `rarity-${card.rarity ?? 'common'}`,
    opts.selected && 'selected',
    card.exhaust && 'is-exhaust',
    card.id.endsWith('+') && 'is-upgraded',
    opts.unaffordable && 'unaffordable',
    !interactive && 'static',
  ].filter(Boolean).join(' ');

  const fate = fateOf(card);
  // In drafts and shops it matters that nobody else can get this card.
  const owner = opts.tag ? MODULES.find((m) => m.id === card.module)?.name : undefined;
  const preview = previewOf(opts.preview);
  const spoken = [
    t('card.spoken', { name: card.name, cost }),
    opts.tag && `${opts.tag}.`,
    owner && t('card.spokenModule', { name: owner }),
    `${targetLine(card)}.`,
    description,
    fate ? t(SPOKEN_FATE[fate]) : '',
    opts.reason ? t('card.spokenLocked', { reason: opts.reason }) : '',
    preview.spoken,
    opts.spoken,
  ].filter(Boolean).join(' ');

  const children: Child[] = [
    h('div', { class: 'card-sheet', aria: { hidden: true } }),
    opts.shortcut !== undefined && h('kbd', { class: 'card-shortcut', text: String(opts.shortcut), aria: { hidden: true } }),
    opts.count !== undefined && opts.count > 1 && h('div', { class: 'deck-card-count', text: `×${opts.count}` }),
    h('div', { class: 'card-header' },
      h('div', { class: `card-cost${cost < card.cost ? ' is-cheaper' : cost > card.cost ? ' is-dearer' : ''}`, dataset: { gloss: 'cpu' }, text: String(cost) }),
      h('div', { class: 'card-heading' },
        h('h3', { class: 'card-name' }, ...breakable(card.name)),
        h('div', { class: 'card-id', text: [card.id, opts.tag].filter(Boolean).join(' · ') }))),
    h('div', { class: 'card-window' },
      cardPicture(card.id),
      fate && h('div', { class: `fate-badge is-${fate}`, dataset: { gloss: fate }, text: t(`card.${fate}`) }),
      preview.chips.length > 0 && h('div', { class: 'preview-row' }, ...preview.chips)),
    h('div', { class: descClass }, ...describe(description)),
    variant === 'draft' && h('div', { class: 'card-tags' }, owner && h('span', { class: 'chip is-module' }, icon(card.module as IconName), owner), ...card.tags.filter((tag) => tag !== card.module).slice(0, owner ? 3 : 4).map((tag) => h('span', { class: 'chip', text: tagLabel(tag) }))),
    h('div', { class: 'card-foot' },
      opts.reason ? h('span', { class: 'locked-hint' }, icon('lock'), opts.reason)
        : opts.targeting ? h('span', { class: 'targeting-hint', text: t('card.targeting') })
          : h('span', { class: 'card-target', text: targetLine(card) }),
      punchedName(`${card.name} ${card.id}`)),
  ];

  if (!interactive) return h('div', { class: classes }, ...children);

  return h('button', {
    class: classes,
    type: 'button',
    disabled: opts.disabled,
    dataset: { cardId: card.id, cardUid: opts.uid },
    aria: { label: spoken, pressed: opts.selected ? true : undefined, keyshortcuts: opts.shortcut !== undefined ? String(opts.shortcut) : undefined },
    on: opts.onClick ? { click: () => opts.onClick?.() } : undefined,
  }, ...children);
}

export function buildRelicCard(relic: Relic, opts: { shortcut?: number; spoken?: string; onClick?: () => void } = {}): HTMLElement {
  const description = relicDescription(relic);
  return h('button', {
    class: 'draft-card relic-card',
    type: 'button',
    aria: { label: [t('card.relicAria', { name: relic.name, desc: description }), opts.spoken].filter(Boolean).join(' ') },
    on: opts.onClick ? { click: () => opts.onClick?.() } : undefined,
  },
    opts.shortcut !== undefined && h('kbd', { class: 'card-shortcut', text: String(opts.shortcut), aria: { hidden: true } }),
    h('div', { class: 'relic-stage' }, relicPicture(relic.id)),
    h('div', { class: 'draft-item-tag relic-tag', text: t('card.relic') }),
    h('h3', { class: 'card-name relic-name' }, ...breakable(relic.name)),
    h('div', { class: 'draft-desc' }, ...describe(description)),
  );
}

/** A card of the deck as a button (to purge or upgrade it). */
export function pickCard(card: CardDefinition, label: string, onClick: () => void): HTMLElement {
  const face = buildCard({ card, variant: 'draft', onClick });
  face.classList.add('shop-remove-card');
  face.setAttribute('aria-label', label);
  return face;
}

/** Long names may wrap after an underscore. */
function breakable(name: string): Array<Node | string> {
  return name.split(/(?<=_)/).flatMap((part, i) => (i ? [document.createElement('wbr'), part] : [part]));
}
