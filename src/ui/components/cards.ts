import type { CardPreview, Relic } from '../../game/combat/CombatSystem';
import type { CardDefinition } from '../../game/cards/types';
import { h, type Child } from '../dom';
import { GLOSSARY, keywordize } from '../glossary';

/** Description text with glossary keywords wrapped in hoverable, focusable spans. */
export function describe(text: string): Child[] {
  return keywordize(text).map((part) =>
    part.term
      ? h('span', { class: 'kw', dataset: { gloss: part.term }, tabIndex: 0, text: part.text })
      : part.text,
  );
}

export function targetLine(card: CardDefinition): string {
  if (card.target === 'enemy') return `TARGET ENEMY · RANGE ${card.range?.min ?? 1}–${card.range?.max ?? 1}`;
  if (card.target === 'aoe') return `TARGET AREA · BLAST R${card.range?.max ?? 2}`;
  if (card.target === 'self') return card.effects.some((e) => e.type === 'moveSelf') ? 'TARGET HEX · MOVE' : 'TARGET SELF';
  return 'NO TARGET';
}

export interface CardFaceOptions {
  card: CardDefinition;
  /** 1-based keyboard shortcut shown in the corner. */
  shortcut?: number;
  /** Interactive cards render as buttons; static ones (deck viewer) as plain blocks. */
  interactive?: boolean;
  disabled?: boolean;
  /** Why the card cannot be played right now. */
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
    chips.push(h('span', { class: `preview-chip ${cls}`, dataset: { tipTitle: 'Preview', tip }, text: label }));
  if (preview.damage > 0) chip('dmg', `DMG ${preview.damage}`, 'Estimated damage against the nearest target before armor, including multipliers and Vulnerable.');
  if (preview.armor > 0) chip('arm', `ARM +${preview.armor}`, 'Armor you gain.');
  if (preview.heal > 0) chip('heal', `HP +${preview.heal}`, 'Integrity you restore.');
  if (preview.selfDamage > 0) chip('self', `SELF -${preview.selfDamage}`, 'Damage you take.');
  return chips;
}

export function buildCard(opts: CardFaceOptions): HTMLElement {
  const { card } = opts;
  const variant = opts.variant ?? 'hand';
  const interactive = opts.interactive ?? true;
  const descClass = variant === 'draft' ? 'draft-desc' : 'card-desc';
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
    `${card.name}, costs ${card.cost} CPU.`,
    card.description,
    card.exhaust ? 'Exhausts: removed from the deck after use.' : '',
    opts.reason ? `Locked: ${opts.reason}.` : '',
  ].filter(Boolean).join(' ');

  const children: Child[] = [
    opts.shortcut !== undefined && h('div', { class: 'card-shortcut', text: String(opts.shortcut), aria: { hidden: true } }),
    opts.tag && h('div', { class: 'draft-item-tag', text: opts.tag }),
    opts.count !== undefined && opts.count > 1 && h('div', { class: 'deck-card-count', text: `×${opts.count}` }),
    card.exhaust && h('div', { class: 'exhaust-badge', dataset: { gloss: 'exhaust' }, text: 'EXHAUST' }),
    h('div', { class: 'card-header' },
      h('div', null,
        h('div', { class: 'card-id', text: card.id }),
        h('h3', { class: 'card-name', text: card.name })),
      h('div', { class: 'card-cost', dataset: { gloss: 'cpu' }, text: `CPU ${card.cost}` })),
    h('div', { class: 'card-ascii', text: card.ascii }),
    h('div', { class: descClass }, ...describe(card.description)),
    ...(previewChips(opts.preview).length > 0 ? [h('div', { class: 'preview-row' }, ...previewChips(opts.preview))] : []),
    variant === 'hand' && h('div', { class: 'label', text: targetLine(card) }),
    opts.targeting && h('div', { class: 'targeting-hint label', text: 'TARGETING — click a hex' }),
    opts.reason && h('div', { class: 'label locked-hint', text: `LOCKED :: ${opts.reason}` }),
    h('div', { class: 'card-tags' }, ...card.tags.slice(0, 4).map((t) => h('span', { class: 'chip', text: t }))),
  ];

  if (!interactive) return h('div', { class: classes }, ...children);

  return h('button', {
    class: classes,
    type: 'button',
    disabled: opts.disabled,
    dataset: { cardId: card.id },
    aria: { label: spoken, pressed: opts.selected ? true : undefined, keyshortcuts: opts.shortcut !== undefined ? String(opts.shortcut) : undefined },
    on: opts.onClick ? { click: () => opts.onClick?.() } : undefined,
  }, ...children);
}

export function buildRelicCard(relic: Relic, opts: { shortcut?: number; onClick?: () => void } = {}): HTMLElement {
  return h('button', {
    class: 'draft-card relic-card',
    type: 'button',
    aria: { label: `Relic ${relic.name}. ${relic.description}` },
    on: opts.onClick ? { click: () => opts.onClick?.() } : undefined,
  },
    h('div', { class: 'draft-item-tag relic-tag', text: 'RELIC' }),
    opts.shortcut !== undefined && h('div', { class: 'draft-shortcut-hint', text: `[${opts.shortcut}]`, aria: { hidden: true } }),
    h('div', { class: 'relic-ascii', text: relic.ascii }),
    h('h3', { class: 'card-name relic-name', text: relic.name }),
    h('div', { class: 'draft-desc' }, ...describe(relic.description)),
  );
}

/** Looks up a glossary title (used for chips). */
export function glossTitle(key: string): string {
  return GLOSSARY[key]?.title ?? key;
}
