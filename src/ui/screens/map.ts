import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { getEnemyInfo } from '../../game/combat/CombatSystem';
import { ACTS, type NodeType } from '../../game/run/RunPlan';
import { h } from '../dom';
import { CHOICE_KEYS, type KeyMap, type Screen } from './types';

export const MAP_NODE_META: Record<NodeType, { icon: string; title: string; sub: string; reward: string }> = {
  fight: { icon: '⚔️', title: 'FIGHT', sub: 'Standard encounter.', reward: 'Reward: cycles + card draft' },
  elite: { icon: '💀', title: 'ELITE', sub: 'Dangerous process.', reward: 'Reward: relic + card + more cycles' },
  boss: { icon: '👁', title: 'BOSS', sub: 'Act guardian.', reward: 'Reward: relic + card + many cycles' },
  event: { icon: '📋', title: 'EVENT', sub: 'A random system event.', reward: 'Reward: varies — card, relic, or HP' },
  rest: { icon: '🔧', title: 'DEFRAG', sub: 'Rest and defragment memory sectors.', reward: 'Reward: heal or upgrade a card' },
  shop: { icon: '⚙', title: 'BLACK MARKET', sub: 'Spend cycles on cards, relics and repairs.', reward: 'Buy · purge · patch' },
};

export function buildMapScreen(snap: CombatSnapshot, choose: (index: number) => void): Screen {
  const floorsPerAct = snap.maxEncounters / ACTS;
  const nextFloor = snap.encounterNumber + 1;
  const actFloor = ((nextFloor - 1) % floorsPerAct) + 1;
  const nextAct = Math.floor((nextFloor - 1) / floorsPerAct) + 1;

  const nodes = snap.nextChoices.map((node, idx) => {
    const info = node.enemyId ? getEnemyInfo(node.enemyId) : null;
    const meta = MAP_NODE_META[node.type];
    const detail = info ? `${info.name} — ${info.archetype}` : meta.sub;
    return h('button', {
      class: `map-node ${node.type}`,
      type: 'button',
      aria: { label: `${meta.title}: ${detail}. ${meta.reward}`, keyshortcuts: CHOICE_KEYS[idx].toUpperCase() },
      on: { click: () => choose(idx) },
    },
      h('div', { class: 'map-node-key', text: `[${CHOICE_KEYS[idx].toUpperCase()}]`, aria: { hidden: true } }),
      h('div', { class: 'map-node-icon', text: meta.icon, aria: { hidden: true } }),
      h('h3', { class: 'map-node-title', text: meta.title }),
      h('div', { class: 'map-node-sub', text: detail }),
      h('div', { class: 'map-node-reward', text: meta.reward }));
  });

  const el = h('div', { class: 'outcome-screen map-screen' },
    h('div', { class: 'outcome-tag', text: `ACT ${nextAct} · FLOOR ${actFloor}/${floorsPerAct} · ${snap.cycles} CYCLES` }),
    h('h2', { class: 'outcome-title', id: 'screen-title', style: { 'font-size': '2.2rem' }, text: 'CHOOSE YOUR ROUTE' }),
    h('p', { class: 'outcome-subtitle', text: 'Pick one node. [A] [B] [C] to select.' }),
    h('div', { class: 'map-nodes', style: { 'grid-template-columns': `repeat(${Math.max(1, nodes.length)}, minmax(0, 1fr))` } }, ...nodes),
  );

  const keys: KeyMap = {};
  snap.nextChoices.forEach((_, idx) => { keys[CHOICE_KEYS[idx]] = () => choose(idx); });
  return { el, keys };
}
