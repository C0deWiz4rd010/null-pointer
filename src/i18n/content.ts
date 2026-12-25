import { ABILITIES } from '../game/modules/moduleKits';
import { CARD_LIBRARY } from '../game/cards/CardLibrary';
import { UPGRADE_SUFFIX, numbersOf, upgradeDescription } from '../game/cards/upgrades';
import type { CardDefinition } from '../game/cards/types';
import type { GameEvent } from '../game/data/events';
import { contentDe } from './contentDe';
import { getLang, t } from './index';

export interface EventText {
  prompt: string;
  body: string;
  choices: Array<{ label: string; sub: string }>;
}

export interface ModuleText {
  archetype: string;
  flavor: string;
  passive: string;
  ability: string;
}

export interface EnemyText {
  archetype: string;
  intro: string;
}

/** Translated game content, keyed by stable ids. English lives in the game data itself. */
export interface ContentDict {
  cards: Record<string, string>;
  relics: Record<string, string>;
  modules: Record<string, ModuleText>;
  events: Record<string, EventText>;
  enemies: Record<string, EnemyText>;
  tags: Record<string, string>;
  fields: Record<string, string>;
}

const CONTENT: Partial<Record<string, ContentDict>> = { de: contentDe };

function dict(): ContentDict | undefined {
  return CONTENT[getLang()];
}

/** Description of a card (or its "+" upgrade) in the active language. */
export function cardDescription(card: CardDefinition): string {
  const d = dict();
  if (!d) return card.description;
  const upgraded = card.id.endsWith(UPGRADE_SUFFIX);
  const baseId = upgraded ? card.id.slice(0, -UPGRADE_SUFFIX.length) : card.id;
  const text = d.cards[baseId];
  if (!text) return card.description;
  if (!upgraded) return text;
  const base = CARD_LIBRARY.find((c) => c.id === baseId);
  if (!base) return card.description;
  return upgradeDescription(text, numbersOf(base), numbersOf(card), card.cost, {
    cost: (n) => t('card.costSuffix', { n }),
    card: [t('card.one'), t('card.many')],
    plus: t('card.plusSuffix'),
  });
}

export function relicDescription(relic: { id: string; description: string }): string {
  return dict()?.relics[relic.id] ?? relic.description;
}

export function moduleText(mod: { id: string; archetype: string; flavor: string; passive: string }): ModuleText {
  return dict()?.modules[mod.id] ?? { archetype: mod.archetype, flavor: mod.flavor, passive: mod.passive, ability: ABILITIES[mod.id]?.text ?? '' };
}

export function eventText(event: GameEvent): EventText {
  const translated = dict()?.events[event.id];
  if (translated) return translated;
  return { prompt: event.prompt, body: event.body, choices: event.choices.map((c) => ({ label: c.label, sub: c.sub })) };
}

export function enemyText(id: string, fallback: EnemyText): EnemyText {
  return dict()?.enemies[id] ?? fallback;
}

export function fieldDescription(address: string, fallback: string): string {
  return dict()?.fields[address] ?? fallback;
}

export function tagLabel(tag: string): string {
  return dict()?.tags[tag] ?? tag;
}

export function rarityLabel(rarity: 'common' | 'uncommon' | 'rare' | undefined): string {
  return t(`rarity.${rarity ?? 'common'}`);
}
