import { getEnemyInfo } from '../../game/combat/enemies';
import { findEncounter } from '../../game/data/encounters';
import type { FloorPlan, MapNode } from '../../game/run/RunPlan';
import { FLOORS_PER_ACT, reachable } from '../../game/run/route';
import { enemyText } from '../../i18n/content';
import { t, type I18nKey } from '../../i18n';
import { figure, icon } from '../art/pictures';
import { h } from '../dom';
import { CHOICE_KEYS } from '../screens/types';

/** "2× fork.bomb, proc.leak" */
function tally(names: readonly string[]): string {
  return [...new Set(names)].map((name) => {
    const n = names.filter((other) => other === name).length;
    return n > 1 ? `${n}× ${name}` : name;
  }).join(', ');
}

/** What the map tells about a node. The inside of a signal stays a secret. */
export function describeNode(node: MapNode): { title: string; detail: string; reward: string } {
  const key = (part = '') => t(`map.${node.type}${part}` as I18nKey);
  const info = node.enemyId ? getEnemyInfo(node.enemyId) : null;
  const others = findEncounter(node.encounterId)?.members.slice(1).map((m) => getEnemyInfo(m.id).name) ?? [];
  const detail = !info ? key('Sub')
    : others.length === 0 ? `${info.name}, ${enemyText(info.id, { archetype: info.archetype, intro: '' }).archetype}`
      : t('map.group', { leader: info.name, others: tally(others) });
  return { title: key(), detail, reward: key('Reward') };
}

/** Everything that can still be reached from a node, itself included, as `floor/node`. */
export function onward(plan: readonly FloorPlan[], floor: number, node: number, lastFloor: number): Set<string> {
  const seen = new Set<string>();
  const walk = (f: number, n: number) => {
    if (f > lastFloor || seen.has(`${f}/${n}`)) return;
    seen.add(`${f}/${n}`);
    for (const next of reachable(plan, f, n)) walk(f + 1, next);
  };
  walk(floor, node);
  return seen;
}

const SVG = 'http://www.w3.org/2000/svg';

function trace(from: readonly [number, number], to: readonly [number, number], state: string, id: string): SVGPathElement {
  const path = document.createElementNS(SVG, 'path');
  const bend = (to[0] - from[0]) * 0.36;
  path.setAttribute('d', `M${from[0]} ${from[1]}H${from[0] + bend}L${to[0] - bend} ${to[1]}H${to[0]}`);
  path.setAttribute('class', `trace ${state}`);
  path.setAttribute('data-way', id);
  return path;
}

export interface RouteView {
  el: HTMLElement;
  /** Lights up everything behind a choice; nothing without one. */
  light(choice: number | null): void;
}

/**
 * The act as a circuit: copper traces lead from pad to pad, the boss waits at the end.
 * It is a picture for the eye; the choices below it say the same in words.
 */
export function buildRoute(plan: readonly FloorPlan[], path: readonly number[], choose: (choice: number) => void): RouteView {
  const at = path.length - 1;
  const first = Math.floor((at + 1) / FLOORS_PER_ACT) * FLOORS_PER_ACT;
  const last = first + FLOORS_PER_ACT - 1;
  const choices = reachable(plan, at, path[at]);
  const behind = choices.map((n) => onward(plan, at + 1, n, last));
  const open = new Set(behind.flatMap((set) => [...set]));
  const place = (floor: number, n: number): [number, number] => [((floor - first + 0.5) / FLOORS_PER_ACT) * 100, ((n + 0.5) / plan[floor].nodes.length) * 100];

  const wires = document.createElementNS(SVG, 'svg');
  wires.setAttribute('viewBox', '0 0 100 100');
  wires.setAttribute('preserveAspectRatio', 'none');
  wires.setAttribute('class', 'route-wires');
  const pads: HTMLElement[] = [];

  for (let floor = first; floor <= last; floor += 1) {
    plan[floor].nodes.forEach((node, n) => {
      const id = `${floor}/${n}`;
      const [x, y] = place(floor, n);
      const choice = floor === at + 1 ? choices.indexOf(n) : -1;
      const walked = floor <= at && path[floor] === n;
      const state = walked ? (floor === at ? 'here' : 'done') : choice >= 0 ? 'choice' : open.has(id) ? 'open' : 'closed';
      if (floor === first) wires.append(trace([0, 50], [x, y], floor > at || walked ? (walked ? 'done' : 'open') : 'closed', `/${id}`));
      for (const next of node.next ?? []) {
        const taken = walked && path[floor + 1] === next;
        wires.append(trace([x, y], place(floor + 1, next), taken ? 'done' : (floor === at && walked) || (floor > at && open.has(id)) ? 'open' : 'closed', `${id}/${floor + 1}/${next}`));
      }
      const { title, detail } = describeNode(node);
      pads.push(h('span', {
        class: `route-pad ${node.type} ${state}`,
        style: { left: `${x}%`, top: `${y}%` },
        dataset: { node: id, tipTitle: title, tip: detail },
        on: choice >= 0 ? { click: () => choose(choice) } : undefined,
      },
      node.type === 'boss' ? figure(node.enemyId ?? '', 'route-boss') : icon(node.type),
      node.type === 'boss' && h('span', { class: 'route-boss-name', text: getEnemyInfo(node.enemyId ?? '').name }),
      choice >= 0 && h('kbd', { class: 'route-key', text: CHOICE_KEYS[choice].toUpperCase() })));
    });
  }

  const el = h('div', { class: 'route', aria: { hidden: true } }, wires, ...pads);
  const light = (choice: number | null) => {
    el.classList.toggle('is-lit', choice !== null);
    const lit = choice === null ? new Set<string>() : behind[choice];
    for (const pad of pads) pad.classList.toggle('lit', lit.has(pad.dataset.node ?? ''));
    for (const wire of [...wires.children]) {
      const [, from, to] = /^(.*?)\/?(\d+\/\d+)$/.exec(wire.getAttribute('data-way') ?? '') ?? [];
      wire.classList.toggle('lit', lit.has(to) && (lit.has(from) || (choice !== null && to === `${at + 1}/${choices[choice]}` && (from === '' || from === `${at}/${path[at]}`))));
      // What is lit lies on top of the other traces.
      if (wire.classList.contains('lit')) wires.append(wire);
    }
  };
  pads.forEach((pad) => {
    const choice = pad.classList.contains('choice') ? choices.findIndex((n) => pad.dataset.node === `${at + 1}/${n}`) : -1;
    if (choice < 0) return;
    pad.addEventListener('pointerenter', () => light(choice));
    pad.addEventListener('pointerleave', () => light(null));
  });
  return { el, light };
}
