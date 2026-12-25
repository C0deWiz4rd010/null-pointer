import { artUrl } from '../../core/art';
import { h } from '../dom';
import { CARDS_1 } from './cards1';
import { CARDS_2 } from './cards2';
import { CARDS_3 } from './cards3';
import { CARDS_4 } from './cards4';
import { draw, type Picture } from './draw';
import { ICONS } from './icons';
import { PUNCH_VIEW, punchPath } from './punch';
import { RELIC_PICTURES } from './relics';

export type IconName = keyof typeof ICONS;

export const CARD_PICTURES: Readonly<Record<string, Picture>> = { ...CARDS_1, ...CARDS_2, ...CARDS_3, ...CARDS_4 };

export const icon = (name: IconName, className = ''): SVGSVGElement => draw(ICONS[name], '0 0 24 24', `icon ${className}`.trim());

/** Upgraded cards keep the picture of the original. */
export const cardPicture = (id: string): SVGSVGElement => draw(CARD_PICTURES[id.replace(/\+$/, '')] ?? [], '0 0 120 72', 'card-picture');

export const relicPicture = (id: string): SVGSVGElement => draw(RELIC_PICTURES[id] ?? [], '0 0 64 64', 'relic-picture');

/** The name and number of a card as punched holes. */
export const punchedName = (name: string): SVGSVGElement => draw([`i:${punchPath(name)}`], PUNCH_VIEW, 'punches');

/** A rendered figure or place. Decorative: what it shows is always written next to it. */
export function figure(name: string, className: string): HTMLElement {
  const url = artUrl(name);
  return h('span', { class: `figure ${className}`, aria: { hidden: true } }, url && h('img', { src: url, alt: '', draggable: 'false' }));
}

/** Text in which `[X]` becomes a key cap. */
export function withKeys(text: string): Array<Node | string> {
  return text.split(/(\[[^\]]{1,12}\])/).filter(Boolean).map((part) => (/^\[.+\]$/.test(part) ? h('kbd', { text: part.slice(1, -1) }) : part));
}
