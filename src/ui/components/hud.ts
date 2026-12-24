import { MODULES } from '../../game/run/modules';
import { getEnemyInfo } from '../../game/combat/enemies';
import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import type { IntentKind } from '../../game/combat/enemyPlans';
import { enemyText, fieldDescription, moduleText, relicDescription } from '../../i18n/content';
import { t, type I18nKey } from '../../i18n';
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

/** Archetype of a fighter in the active language. */
export function fighterArchetype(fighter: Fighter): string {
  return enemyText(fighter.id, { archetype: fighter.archetype, intro: '' }).archetype;
}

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
      mod && h('div', { class: 'module-hud-badge', text: `${mod.emoji} ${moduleText(mod).archetype}` })),
    h('div', { class: 'encounter-tracker' },
      h('div', { class: 'encounter-nodes', aria: { hidden: true } }, ...nodes),
      h('div', { class: 'encounter-label', text: t('hud.act', { act: snap.act + 1, floor: snap.encounterNumber, total: snap.maxEncounters }) }),
      h('div', { class: 'encounter-label', dataset: { gloss: 'cycles' }, text: t('hud.cycles', { n: snap.cycles }) }),
      h('div', { class: 'bar encounter-bar', style: { 'margin-top': '4px' }, role: 'progressbar', aria: { label: t('hud.runProgress'), valuemin: 0, valuemax: 100, valuenow: pct } },
        h('div', { class: 'bar-fill player', style: { width: `${pct}%` } }))),
    h('button', { class: 'action-button icon-button', type: 'button', text: '⚙', aria: { label: t('hud.settingsAria') }, dataset: { tipTitle: t('hud.settingsTipTitle'), tip: t('hud.settingsTip') }, on: { click: onSettings } }),
  );
}

function statusChip(status: { kind: string; value: number; duration: number }): HTMLElement {
  return h('span', {
    class: 'chip status-chip',
    dataset: { gloss: STATUS_GLOSS[status.kind] },
    tabIndex: 0,
    text: `${status.kind} ${status.value}/${status.duration}`,
  });
}

export function buildFighterCard(label: string, fighter: Fighter, tone: 'player' | 'enemy', archetypeOverride?: string): HTMLElement {
  const hpPct = (fighter.hp / fighter.maxHp) * 100;
  const cpuPct = (fighter.cpu / fighter.cpuMax) * 100;
  const lowHp = tone === 'player' && hpPct < 25;
  const critHp = tone === 'player' && hpPct < 10;
  const className = ['stat-card', 'panel', tone === 'enemy' && 'enemy', fighter.phaseTwo && 'phase-two', critHp && 'hp-critical'].filter(Boolean).join(' ');
  const archetype = archetypeOverride ?? (tone === 'enemy' ? fighterArchetype(fighter) : fighter.archetype);
  const entries = fighter.stackCount === 1 ? t('hud.entry', { n: 1 }) : t('hud.entries', { n: fighter.stackCount });

  return h('article', { class: className, aria: { label: t('hud.fighterAria', { label, name: fighter.name, hp: fighter.hp, max: fighter.maxHp, armor: fighter.armor }) } },
    fighter.phaseTwo && h('div', { class: 'phase-two-badge', dataset: { gloss: 'phase2' }, text: t('hud.phase2') }),
    h('span', { class: 'label', text: label }),
    h('span', { class: 'value', style: { 'font-size': '1rem' }, text: fighter.name }),
    h('span', { class: 'label', style: { 'margin-top': '2px' }, text: archetype }),
    h('span', { class: 'label', style: { 'margin-top': '8px' }, dataset: { gloss: 'hp' }, text: t('hud.hp', { hp: fighter.hp, max: fighter.maxHp }) }),
    h('div', { class: 'bar', role: 'progressbar', aria: { label: 'HP', valuemin: 0, valuemax: fighter.maxHp, valuenow: fighter.hp } },
      h('div', { class: `bar-fill ${tone}${lowHp ? ' low-hp' : ''}`, style: { width: `${hpPct}%` } })),
    h('span', { class: 'label', dataset: { gloss: 'cpu' }, text: t('hud.cpu', { cpu: fighter.cpu, max: fighter.cpuMax }) }),
    h('div', { class: 'bar', role: 'progressbar', aria: { label: 'CPU', valuemin: 0, valuemax: fighter.cpuMax, valuenow: fighter.cpu } },
      h('div', { class: 'bar-fill cpu', style: { width: `${cpuPct}%` } })),
    fighter.armor > 0 && h('span', { class: 'label', dataset: { gloss: 'armor' }, text: t('hud.armor') }),
    fighter.armor > 0 && h('span', { class: 'value', style: { 'font-size': '1rem', color: 'var(--info)' }, text: String(fighter.armor) }),
    fighter.stackCount > 0 && h('span', { class: 'label', dataset: { gloss: 'stack' }, text: t('hud.stack') }),
    fighter.stackCount > 0 && h('span', { class: 'value stack-count', text: entries }),
    h('div', { class: 'card-tags', style: { 'margin-top': '8px' } },
      ...(fighter.statuses.length > 0 ? fighter.statuses.map(statusChip) : [h('span', { class: 'chip', text: t('hud.stable') })])),
  );
}

export function buildStats(snap: CombatSnapshot): HTMLElement {
  const mod = MODULES.find((m) => m.id === snap.selectedModuleId);
  return h('section', { class: 'stats-grid' },
    buildFighterCard(t('hud.player'), snap.player, 'player', mod ? moduleText(mod).archetype : undefined),
    ...snap.enemies.map((enemy, i) => buildFighterCard(i === 0 ? t('hud.enemy') : t('hud.minion'), enemy, 'enemy')),
  );
}

export function buildRelics(snap: CombatSnapshot): HTMLElement | null {
  if (snap.relics.length === 0) return null;
  return h('section', { class: 'relics-section' },
    h('span', { class: 'label', dataset: { gloss: 'relic' }, text: t('hud.relics') }),
    h('div', { class: 'relics-list' },
      ...snap.relics.map((relic) =>
        h('div', { class: 'relic-chip', tabIndex: 0, dataset: { tipTitle: relic.name, tip: relicDescription(relic) } },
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
    infoCard(t('hud.position'), `${snap.player.position.q},${snap.player.position.r}`),
    infoCard(t('hud.fieldZone'), snap.playerFieldAddress ?? t('hud.none'), 'field'),
    infoCard(t('hud.deckDiscard'), `${snap.drawPileCount} / ${snap.discardPileCount}`),
    infoCard(t('hud.enemyRange'), t('hud.hex', { n: nearest })),
    snap.playerStackCount > 0 && infoCard(t('hud.stack'), t('hud.stackPop', { n: snap.playerStackCount, burst: snap.playerStackCount * 4 }), 'stack'),
    fieldDef && infoCard(t('hud.zoneEffect'), fieldDescription(fieldDef.address, fieldDef.description)),
  );
}

export function buildLog(lines: string[]): HTMLElement {
  return h('section', { class: 'log' },
    h('span', { class: 'label', text: t('hud.log') }),
    h('div', { class: 'log-lines' },
      ...lines.map((line) => h('div', { class: `log-line ${classifyLog(line)}`, text: `> ${line}` }))),
  );
}

/** Round box, chain badge and one intent box per living enemy, shown over the board. */
export function buildBoardOverlay(snap: CombatSnapshot, acting: string | null = null): HTMLElement[] {
  const out: HTMLElement[] = [
    h('div', { class: 'round-box' }, h('span', { class: 'label', text: t('hud.round') }), h('strong', { text: String(snap.round) })),
  ];
  if (snap.cardsPlayedThisTurn >= 2) {
    out.push(h('div', { class: 'combo-badge', dataset: { gloss: 'chain' } }, h('span', { class: 'label', text: t('hud.chain') }), h('strong', { text: `×${snap.cardsPlayedThisTurn}` })));
  }
  for (const { uid, kind, text, aim, lands, total } of snap.intents) {
    const enemy = snap.enemies.find((e) => e.uid === uid);
    const name = enemy?.name ?? t('hud.enemy');
    const result = !aim ? '' : !lands ? t('hud.misses') : total > 0 ? t('hud.hits', { n: total }) : t('hud.lands');
    out.push(h('div', { class: `intent intent-${kind}${aim && !lands ? ' intent-missing' : ''}${enemy?.phaseTwo ? ' intent-p2' : ''}${uid === acting ? ' intent-acting' : ''}`, dataset: { gloss: 'intent' }, tabIndex: 0, aria: { label: t('hud.intentAria', { name, kind: t(`hud.kind.${kind}` as I18nKey), text: result ? `${text}. ${result}` : text }) } },
      h('span', { class: 'label', text: name }, result && h('span', { class: 'intent-result', text: result })),
      h('strong', null, h('span', { class: 'intent-icon', text: INTENT_ICON[kind], aria: { hidden: true } }), ` ${text}`)));
  }
  return out;
}

/** The announced action of one enemy. */
export function intentText(snap: CombatSnapshot, uid: string): string {
  return snap.intents.find((i) => i.uid === uid)?.text ?? '…';
}

/** Plain-language summary of the board for screen readers (the canvas has no text of its own). */
export function describeBoard(snap: CombatSnapshot): string {
  const enemies = snap.enemies
    .filter((e) => e.hp > 0)
    .map((e) => t('hud.boardEnemy', { name: e.name, x: e.position.q, y: e.position.r, hp: e.hp, max: e.maxHp, intent: intentText(snap, e.uid) }));
  return t('hud.boardIntro', { x: snap.player.position.q, y: snap.player.position.r, hp: snap.player.hp, max: snap.player.maxHp, armor: snap.player.armor })
    + (enemies.length > 0 ? t('hud.boardEnemies', { list: enemies.join('; ') }) : t('hud.boardNone'));
}

/** Enemy display info for tooltips on the board. */
export function enemyArchetypeById(id: string): string {
  const info = getEnemyInfo(id);
  return enemyText(id, { archetype: info.archetype, intro: '' }).archetype;
}
