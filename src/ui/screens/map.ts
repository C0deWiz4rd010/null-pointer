import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { getEnemyInfo } from '../../game/combat/enemies';
import { findEncounter } from '../../game/data/encounters';
import type { MapNode, NodeType } from '../../game/run/RunPlan';
import { FLOORS_PER_ACT } from '../../game/run/route';
import { t, type I18nKey } from '../../i18n';
import { figure, icon, withKeys } from '../art/pictures';
import { buildRoute, describeNode } from '../components/route';
import { h } from '../dom';
import { CHOICE_KEYS, type KeyMap, type Screen } from './types';

const PLACES: Partial<Record<NodeType, string>> = { event: 'prop-event', rest: 'prop-rest', shop: 'prop-shop', cache: 'prop-cache', signal: 'prop-signal' };

const nameOf = (type: NodeType) => t(`map.${type}` as I18nKey);

export function buildMapScreen(snap: CombatSnapshot, choose: (index: number) => void): Screen {
  const nextFloor = snap.encounterNumber;
  const { plan, path } = snap.route;
  const { act, actFloor } = plan[nextFloor];
  const boss = plan[(act + 1) * FLOORS_PER_ACT - 1].nodes[0];
  const route = buildRoute(plan, path, choose);

  /** What a way leads to afterwards, without repeating a kind. */
  const after = (node: MapNode): NodeType[] => [...new Set((node.next ?? []).map((n) => plan[nextFloor + 1].nodes[n].type))];

  const nodes = snap.nextChoices.map((node, idx) => {
    const { title, detail, reward } = describeNode(node);
    const others = findEncounter(node.encounterId)?.members.slice(1).map((m) => m.id) ?? [];
    const next = after(node);
    const then = next.length > 0 ? t('map.then', { list: next.map(nameOf).join(', ') }) : '';
    const light = () => route.light(idx);
    const dark = () => route.light(null);
    return h('button', {
      class: `map-node ${node.type}`,
      type: 'button',
      aria: { label: `${t('map.nodeAria', { title, detail, reward })}. ${then}`.trim(), keyshortcuts: CHOICE_KEYS[idx].toUpperCase() },
      on: { click: () => choose(idx), pointerenter: light, pointerleave: dark, focus: (e) => { if ((e.target as Element).matches(':focus-visible')) light(); }, blur: dark },
    },
      h('kbd', { class: 'card-shortcut', text: CHOICE_KEYS[idx].toUpperCase(), aria: { hidden: true } }),
      h('div', { class: 'map-stage' },
        ...others.slice(0, 3).map((id, i) => figure(id, `map-minion map-minion-${i + 1}`)),
        figure(node.enemyId ?? PLACES[node.type] ?? '', 'map-figure')),
      h('div', { class: 'map-node-icon' }, icon(node.type)),
      h('h3', { class: 'map-node-title', text: title }),
      h('div', { class: 'map-node-sub', text: detail }),
      h('div', { class: 'map-node-reward', text: reward }),
      next.length > 0 && h('div', { class: 'map-node-then' }, h('span', { text: t('map.thenShort') }), ...next.map((type) => h('span', { class: `then ${type}`, dataset: { tipTitle: nameOf(type), tip: t(`map.${type}Sub` as I18nKey) } }, icon(type)))));
  });

  const el = h('div', { class: 'outcome-screen map-screen' },
    h('div', { class: 'outcome-tag', text: t('map.header', { act: act + 1, floor: actFloor + 1, total: FLOORS_PER_ACT, cycles: snap.cycles }) }),
    h('h2', { class: 'outcome-title', id: 'screen-title', text: t('map.title') }),
    h('p', { class: 'outcome-subtitle key-line' }, ...withKeys(t('map.subtitle'))),
    h('p', { class: 'sr-only', text: `${t('map.boss')}: ${getEnemyInfo(boss.enemyId ?? '').name}.` }),
    route.el,
    h('div', { class: 'map-nodes', style: { '--map-cols': String(Math.max(1, nodes.length)) } }, ...nodes),
  );

  const keys: KeyMap = {};
  snap.nextChoices.forEach((_, idx) => { keys[CHOICE_KEYS[idx]] = () => choose(idx); });
  return { el, keys };
}
