import { MODULES, type CombatSnapshot } from '../../game/combat/CombatSystem';
import type { IntentKind } from '../../game/combat/intents';
import { h, type Child } from '../dom';

type Fighter = CombatSnapshot['player'];

const STATUS_GLOSS: Record<string, string> = {
  burn: 'burn',
  root: 'root',
  vulnerable: 'vulnerable',
  regen: 'regen',
  shieldBreak: 'shieldbreak',
};

const INTENT_ICON: Record<IntentKind, string> = {
  attack: '>>',
  debuff: '~!',
  defend: '[]',
  move: '->',
  idle: '..',
};

const INTENT_WORD: Record<IntentKind, string> = {
  attack: 'Attack',
  debuff: 'Debuff',
  defend: 'Defend',
  move: 'Move',
  idle: 'Idle',
};

export function classifyLog(line: string): string {
  const l = line.toLowerCase();
  if (l.includes('kernel panic') || l.includes('terminated') || l.includes('process killed')) return 'log-crit';
  if (l.includes(' takes ') || l.includes('damage') || l.includes('burn tick') || l.includes('overflow')
    || l.includes('leak') || l.includes('self-inflicted') || l.includes('exhausted')
    || l.includes('event hazard')) return 'log-dmg';
  if (l.includes('integrity') || l.includes('heal') || l.includes('regen tick') || l.includes('patch applied')
    || l.includes('restored') || l.includes('armor') || l.includes('event ::')) return 'log-heal';
  if (l.includes('relic') || l.includes('acquired') || l.includes('boot ok') || l.includes('detected')
    || l.includes('engaged') || l.includes('triggered') || l.includes('phase 2')
    || l.includes('module') || l.includes('netfilter')) return 'log-ev';
  if (l.includes('cpu') || l.includes('stack') || l.includes('round ')
    || l.includes('draw') || l.includes('play ') || l.includes('interrupt')) return 'log-sys';
  return '';
}

export function buildBoot(snap: CombatSnapshot, onSettings: () => void): HTMLElement {
  const pct = Math.round(((snap.encounterNumber - 1) / snap.maxEncounters) * 100);
  const mod = MODULES.find((m) => m.id === snap.selectedModuleId);
  const nodes: Child[] = [];
  for (let i = 0; i < snap.maxEncounters; i += 1) {
    if (i > 0) nodes.push(h('span', { class: 'node-line', text: '─', aria: { hidden: true } }));
    const state = i < snap.encounterNumber - 1 ? 'node done' : i === snap.encounterNumber - 1 ? 'node current' : 'node';
    nodes.push(h('span', { class: state, text: i + 1 === snap.maxEncounters ? '★' : '●' }));
  }

  return h('header', { class: 'boot' },
    h('div', null,
      h('h1', { text: 'NULL_POINTER' }),
      h('span', { text: `Segment_0x00 :: ${mod?.name ?? 'kernel module'}` }),
      mod && h('div', { class: 'module-hud-badge', text: `${mod.emoji} ${mod.archetype}` })),
    h('div', { class: 'encounter-tracker' },
      h('div', { class: 'encounter-nodes', aria: { hidden: true } }, ...nodes),
      h('div', { class: 'encounter-label', text: `ACT ${snap.act + 1} · FLOOR ${snap.encounterNumber}/${snap.maxEncounters}` }),
      h('div', { class: 'encounter-label', dataset: { gloss: 'cycles' }, text: `⚙ ${snap.cycles} CYCLES` }),
      h('div', { class: 'bar encounter-bar', style: { 'margin-top': '4px' }, role: 'progressbar', aria: { label: 'Run progress', valuemin: 0, valuemax: 100, valuenow: pct } },
        h('div', { class: 'bar-fill player', style: { width: `${pct}%` } }))),
    h('button', { class: 'action-button icon-button', type: 'button', text: '⚙', aria: { label: 'Settings (O)' }, dataset: { tipTitle: 'Settings', tip: 'Audio, effects, text size and more. Shortcut: O' }, on: { click: onSettings } }),
  );
}

function statusChip(status: { kind: string; value: number; duration: number }): HTMLElement {
  const key = STATUS_GLOSS[status.kind];
  return h('span', {
    class: 'chip status-chip',
    dataset: { gloss: key },
    tabIndex: 0,
    text: `${status.kind} ${status.value}/${status.duration}`,
  });
}

export function buildFighterCard(label: string, fighter: Fighter, tone: 'player' | 'enemy'): HTMLElement {
  const hpPct = (fighter.hp / fighter.maxHp) * 100;
  const cpuPct = (fighter.cpu / fighter.cpuMax) * 100;
  const lowHp = tone === 'player' && hpPct < 25;
  const critHp = tone === 'player' && hpPct < 10;
  const className = ['stat-card', 'panel', tone === 'enemy' && 'enemy', fighter.phaseTwo && 'phase-two', critHp && 'hp-critical'].filter(Boolean).join(' ');

  return h('article', { class: className, aria: { label: `${label} ${fighter.name}: ${fighter.hp} of ${fighter.maxHp} HP, ${fighter.armor} armor` } },
    fighter.phaseTwo && h('div', { class: 'phase-two-badge', dataset: { gloss: 'phase2' }, text: '⚠ PHASE 2' }),
    h('span', { class: 'label', text: label }),
    h('span', { class: 'value', style: { 'font-size': '1rem' }, text: fighter.name }),
    h('span', { class: 'label', style: { 'margin-top': '2px' }, text: fighter.archetype }),
    h('span', { class: 'label', style: { 'margin-top': '8px' }, dataset: { gloss: 'hp' }, text: `HP ${fighter.hp}/${fighter.maxHp}` }),
    h('div', { class: 'bar', role: 'progressbar', aria: { label: 'HP', valuemin: 0, valuemax: fighter.maxHp, valuenow: fighter.hp } },
      h('div', { class: `bar-fill ${tone}${lowHp ? ' low-hp' : ''}`, style: { width: `${hpPct}%` } })),
    h('span', { class: 'label', dataset: { gloss: 'cpu' }, text: `CPU ${fighter.cpu}/${fighter.cpuMax}` }),
    h('div', { class: 'bar', role: 'progressbar', aria: { label: 'CPU', valuemin: 0, valuemax: fighter.cpuMax, valuenow: fighter.cpu } },
      h('div', { class: 'bar-fill cpu', style: { width: `${cpuPct}%` } })),
    fighter.armor > 0 && h('span', { class: 'label', dataset: { gloss: 'armor' }, text: 'Armor' }),
    fighter.armor > 0 && h('span', { class: 'value', style: { 'font-size': '1rem', color: 'var(--info)' }, text: String(fighter.armor) }),
    fighter.stackCount > 0 && h('span', { class: 'label', dataset: { gloss: 'stack' }, text: 'Stack' }),
    fighter.stackCount > 0 && h('span', { class: 'value stack-count', text: `${fighter.stackCount} entr${fighter.stackCount === 1 ? 'y' : 'ies'}` }),
    h('div', { class: 'card-tags', style: { 'margin-top': '8px' } },
      ...(fighter.statuses.length > 0 ? fighter.statuses.map(statusChip) : [h('span', { class: 'chip', text: 'stable' })])),
  );
}

export function buildStats(snap: CombatSnapshot): HTMLElement {
  return h('section', { class: 'stats-grid' },
    buildFighterCard('PLAYER', snap.player, 'player'),
    ...snap.enemies.map((enemy, i) => buildFighterCard(i === 0 ? 'ENEMY' : 'MINION', enemy, 'enemy')),
  );
}

export function buildRelics(snap: CombatSnapshot): HTMLElement | null {
  if (snap.relics.length === 0) return null;
  return h('section', { class: 'relics-section' },
    h('span', { class: 'label', dataset: { gloss: 'relic' }, text: 'Installed Relics' }),
    h('div', { class: 'relics-list' },
      ...snap.relics.map((relic) =>
        h('div', { class: 'relic-chip', tabIndex: 0, dataset: { tipTitle: relic.name, tip: relic.description } },
          h('span', { class: 'relic-ascii', text: relic.ascii }),
          h('span', { text: relic.name })))),
  );
}

function infoCard(title: string, value: string, gloss?: string): HTMLElement {
  return h('div', { class: 'panel telemetry-card', dataset: { gloss } },
    h('span', { class: 'label', text: title }),
    h('span', { class: 'telemetry-value', text: value }));
}

export function buildTelemetry(snap: CombatSnapshot): HTMLElement {
  const fieldDef = snap.playerFieldAddress ? snap.fieldCells.find((fc) => fc.address === snap.playerFieldAddress) : null;
  const living = snap.enemies.filter((e) => e.hp > 0);
  const nearest = living.length > 0 ? Math.min(...living.map((e) => snap.grid.distance(snap.player.position, e.position))) : 0;
  return h('section', { class: 'telemetry' },
    infoCard('Position', `${snap.player.position.q},${snap.player.position.r}`),
    infoCard('Field Zone', snap.playerFieldAddress ?? 'none', 'field'),
    infoCard('Deck / Discard', `${snap.drawPileCount} / ${snap.discardPileCount}`),
    infoCard('Enemy Range', `${nearest} hex`),
    snap.playerStackCount > 0 && infoCard('Stack', `${snap.playerStackCount} → POP for ${snap.playerStackCount * 4} burst`, 'stack'),
    fieldDef && infoCard('Zone Effect', fieldDef.description),
  );
}

export function buildLog(lines: string[]): HTMLElement {
  return h('section', { class: 'log' },
    h('span', { class: 'label', text: 'System Log' }),
    h('div', { class: 'log-lines' },
      ...lines.map((line) => h('div', { class: `log-line ${classifyLog(line)}`, text: `> ${line}` }))),
  );
}

/** Round box, chain badge and one intent box per living enemy, shown over the board. */
export function buildBoardOverlay(snap: CombatSnapshot): HTMLElement[] {
  const living = snap.enemies.filter((e) => e.hp > 0);
  const out: HTMLElement[] = [
    h('div', { class: 'round-box' }, h('span', { class: 'label', text: 'Round' }), h('strong', { text: String(snap.round) })),
  ];
  if (snap.cardsPlayedThisTurn >= 2) {
    out.push(h('div', { class: 'combo-badge', dataset: { gloss: 'chain' } }, h('span', { class: 'label', text: 'CHAIN' }), h('strong', { text: `×${snap.cardsPlayedThisTurn}` })));
  }
  snap.enemyIntents.forEach((intent, i) => {
    const enemy = living[i];
    const kind = snap.enemyIntentKinds[i] ?? 'idle';
    out.push(h('div', { class: `intent intent-${kind}${enemy?.phaseTwo ? ' intent-p2' : ''}`, dataset: { gloss: 'intent' }, tabIndex: 0, aria: { label: `${enemy?.name ?? 'Enemy'} intends: ${INTENT_WORD[kind]}. ${intent}` } },
      h('span', { class: 'label', text: enemy?.name ?? 'Enemy' }),
      h('strong', null, h('span', { class: 'intent-icon', text: INTENT_ICON[kind], aria: { hidden: true } }), ` ${intent}`)));
  });
  return out;
}

/** Plain-language summary of the board for screen readers (the canvas has no text of its own). */
export function describeBoard(snap: CombatSnapshot): string {
  const enemies = snap.enemies
    .filter((e) => e.hp > 0)
    .map((e, i) => `${e.name} at ${e.position.q},${e.position.r} with ${e.hp} of ${e.maxHp} HP (${snap.enemyIntents[i] ?? 'idle'})`);
  return `Hex board. You are at ${snap.player.position.q},${snap.player.position.r} with ${snap.player.hp} of ${snap.player.maxHp} HP and ${snap.player.armor} armor. `
    + (enemies.length > 0 ? `Enemies: ${enemies.join('; ')}.` : 'No enemies left.');
}
