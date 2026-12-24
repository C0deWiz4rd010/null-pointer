import { blastRadius } from '../../game/combat/CombatSystem';
import type { CardPreview } from '../../game/combat/CombatSystem';
import type { Relic } from '../../game/data/relics';
import type { CardDefinition } from '../../game/cards/types';
import { cardDescription, relicDescription, tagLabel } from '../../i18n/content';
import { t } from '../../i18n';
import { h, type Child } from '../dom';
import { keywordize } from '../glossary';

/** Text with glossary keywords wrapped in hoverable, focusable spans. */
export function describe(text: string): Child[] {
  return keywordize(text).map((part) =>
    part.term
      ? h('span', { class: 'kw', dataset: { gloss: part.term }, tabIndex: 0, text: part.text })
      : part.text,
  );
}

export function targetLine(card: CardDefinition): string {
  if (card.target === 'enemy') return t('card.targetEnemy', { min: card.range?.min ?? 1, max: card.range?.max ?? 1 });
  if (card.target === 'aoe') return t('card.targetArea', { r: blastRadius(card) });
  if (card.target === 'self') return card.effects.some((e) => e.type === 'moveSelf') ? t('card.targetMove') : t('card.targetSelf');
  return t('card.targetNone');
}

export interface CardFaceOptions {
  card: CardDefinition;
  /** Which copy of the card this is (hand only). */
  uid?: string;
  /** 1-based keyboard shortcut shown in the corner. */
  shortcut?: number;
  /** Interactive cards render as buttons; static ones (deck viewer) as plain blocks. */
  interactive?: boolean;
  disabled?: boolean;
  /** Why the card cannot be played right now (engine text). */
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
  onClick?: () => void;
}

function previewChips(preview: CardPreview | null | undefined): Child[] {
  if (!preview) return [];
  const chips: Child[] = [];
  const chip = (cls: string, label: string, tip: string) =>
    chips.push(h('span', { class: `preview-chip ${cls}`, dataset: { tipTitle: t('card.previewTitle'), tip }, text: label }));
  if (preview.fizzles) chip('self', t('card.pvFizzle'), t('card.pvFizzleTip'));
  if (preview.hits.some((hit) => hit.kills)) chip('dmg', t('card.pvKill'), t('card.pvKillTip'));
  if (preview.damage > 0) chip('dmg', `${t('card.pvDmg')} ${preview.damage}`, t('card.pvDmgTip'));
  if (preview.armor > 0) chip('arm', `${t('card.pvArm')} +${preview.armor}`, t('card.pvArmTip'));
  if (preview.heal > 0) chip('heal', `${t('card.pvHp')} +${preview.heal}`, t('card.pvHpTip'));
  if (preview.selfDamage > 0) chip('self', `${t('card.pvSelf')} -${preview.selfDamage}`, t('card.pvSelfTip'));
  return chips;
}

export function buildCard(opts: CardFaceOptions): HTMLElement {
  const { card } = opts;
  const variant = opts.variant ?? 'hand';
  const interactive = opts.interactive ?? true;
  const descClass = variant === 'draft' ? 'draft-desc' : 'card-desc';
  const description = cardDescription(card);
  const classes = [
    variant === 'draft' ? 'draft-card' : 'card',
    `rarity-${card.rarity ?? 'common'}`,
    opts.selected && 'selected',
    card.exhaust && 'is-exhaust',
    card.id.endsWith('+') && 'is-upgraded',
    opts.unaffordable && 'unaffordable',
    !interactive && 'static',
  ].filter(Boolean).join(' ');

  const spoken = [
    t('card.spoken', { name: card.name, cost: card.cost }),
    description,
    card.exhaust ? t('card.spokenExhaust') : '',
    opts.reason ? t('card.spokenLocked', { reason: opts.reason }) : '',
  ].filter(Boolean).join(' ');

  const preview = previewChips(opts.preview);
  const children: Child[] = [
    opts.shortcut !== undefined && h('div', { class: 'card-shortcut', text: String(opts.shortcut), aria: { hidden: true } }),
    opts.tag && h('div', { class: 'draft-item-tag', text: opts.tag }),
    opts.count !== undefined && opts.count > 1 && h('div', { class: 'deck-card-count', text: `×${opts.count}` }),
    card.exhaust && h('div', { class: 'exhaust-badge', dataset: { gloss: 'exhaust' }, text: t('card.exhaust') }),
    h('div', { class: 'card-header' },
      h('div', null,
        h('div', { class: 'card-id', text: card.id }),
        h('h3', { class: 'card-name', text: card.name })),
      h('div', { class: 'card-cost', dataset: { gloss: 'cpu' }, text: t('card.cost', { n: card.cost }) })),
    h('div', { class: 'card-ascii', text: card.ascii }),
    h('div', { class: descClass }, ...describe(description)),
    preview.length > 0 && h('div', { class: 'preview-row' }, ...preview),
    variant === 'hand' && h('div', { class: 'label', text: targetLine(card) }),
    opts.targeting && h('div', { class: 'targeting-hint label', text: t('card.targeting') }),
    opts.reason && h('div', { class: 'label locked-hint', text: t('card.locked', { reason: opts.reason }) }),
    h('div', { class: 'card-tags' }, ...card.tags.slice(0, 4).map((tag) => h('span', { class: 'chip', text: tagLabel(tag) }))),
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

export function buildRelicCard(relic: Relic, opts: { shortcut?: number; onClick?: () => void } = {}): HTMLElement {
  const description = relicDescription(relic);
  return h('button', {
    class: 'draft-card relic-card',
    type: 'button',
    aria: { label: t('card.relicAria', { name: relic.name, desc: description }) },
    on: opts.onClick ? { click: () => opts.onClick?.() } : undefined,
  },
    h('div', { class: 'draft-item-tag relic-tag', text: t('card.relic') }),
    opts.shortcut !== undefined && h('div', { class: 'draft-shortcut-hint', text: `[${opts.shortcut}]`, aria: { hidden: true } }),
    h('div', { class: 'relic-ascii', text: relic.ascii }),
    h('h3', { class: 'card-name relic-name', text: relic.name }),
    h('div', { class: 'draft-desc' }, ...describe(description)),
  );
}
