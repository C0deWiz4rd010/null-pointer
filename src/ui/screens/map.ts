import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { getEnemyInfo } from '../../game/combat/enemies';
import { ACTS, type NodeType } from '../../game/run/RunPlan';
import { enemyText } from '../../i18n/content';
import { t, type I18nKey } from '../../i18n';
import { figure, icon, withKeys, type IconName } from '../art/pictures';
import { h } from '../dom';
import { CHOICE_KEYS, type KeyMap, type Screen } from './types';

const PLACES: Partial<Record<NodeType, string>> = { event: 'prop-event', rest: 'prop-rest', shop: 'prop-shop' };

export function buildMapScreen(snap: CombatSnapshot, choose: (index: number) => void): Screen {
  const floorsPerAct = snap.maxEncounters / ACTS;
  const nextFloor = snap.encounterNumber + 1;
  const actFloor = ((nextFloor - 1) % floorsPerAct) + 1;
  const nextAct = Math.floor((nextFloor - 1) / floorsPerAct) + 1;

  const nodes = snap.nextChoices.map((node, idx) => {
    const info = node.enemyId ? getEnemyInfo(node.enemyId) : null;
    const title = t(`map.${node.type}` as I18nKey);
    const reward = t(`map.${node.type}Reward` as I18nKey);
    const detail = info
      ? `${info.name}, ${enemyText(info.id, { archetype: info.archetype, intro: '' }).archetype}`
      : t(`map.${node.type}Sub` as I18nKey);
    return h('button', {
      class: `map-node ${node.type}`,
      type: 'button',
      aria: { label: t('map.nodeAria', { title, detail, reward }), keyshortcuts: CHOICE_KEYS[idx].toUpperCase() },
      on: { click: () => choose(idx) },
    },
      h('kbd', { class: 'card-shortcut', text: CHOICE_KEYS[idx].toUpperCase(), aria: { hidden: true } }),
      h('div', { class: 'map-stage' },
        node.minionId && figure(node.minionId, 'map-minion'),
        figure(node.enemyId ?? PLACES[node.type] ?? '', 'map-figure')),
      h('div', { class: 'map-node-icon' }, icon(node.type satisfies IconName)),
      h('h3', { class: 'map-node-title', text: title }),
      h('div', { class: 'map-node-sub', text: detail }),
      h('div', { class: 'map-node-reward', text: reward }));
  });

  const el = h('div', { class: 'outcome-screen map-screen' },
    h('div', { class: 'outcome-tag', text: t('map.header', { act: nextAct, floor: actFloor, total: floorsPerAct, cycles: snap.cycles }) }),
    h('h2', { class: 'outcome-title', id: 'screen-title', text: t('map.title') }),
    h('p', { class: 'outcome-subtitle key-line' }, ...withKeys(t('map.subtitle'))),
    h('div', { class: 'map-nodes', style: { '--map-cols': String(Math.max(1, nodes.length)) } }, ...nodes),
  );

  const keys: KeyMap = {};
  snap.nextChoices.forEach((_, idx) => { keys[CHOICE_KEYS[idx]] = () => choose(idx); });
  return { el, keys };
}
