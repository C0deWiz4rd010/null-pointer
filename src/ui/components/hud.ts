import { MODULES } from '../../game/run/modules';
import { getEnemyInfo, templateOf, type EnemyRole } from '../../game/combat/enemies';
import { sameHex } from '../../game/grid/HexGrid';
import { drainNeeded, isHostile } from '../../game/combat/enemyPlans';
import { HEAP_SLOTS, type CombatSnapshot } from '../../game/combat/CombatSystem';
import type { StatusKind } from '../../game/cards/types';
import { FLOORS_PER_ACT } from '../../game/run/route';
import { cardDescription, enemyText, fieldDescription, moduleText, relicDescription } from '../../i18n/content';
import { t, type I18nKey } from '../../i18n';
import { figure, icon, relicPicture, type IconName } from '../art/pictures';
import { h } from '../dom';
import { STATUS_GLOSS, describePlan, statusName } from '../engineText';

type Fighter = CombatSnapshot['player'];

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

/** Title, way through the run, purse and settings. */
export function buildBoot(snap: CombatSnapshot, onSettings: () => void): HTMLElement {
  const pads = Array.from({ length: snap.maxEncounters }, (_, i) => {
    const boss = (i + 1) % FLOORS_PER_ACT === 0;
    const state = i < snap.encounterNumber - 1 ? ' done' : i === snap.encounterNumber - 1 ? ' current' : '';
    return h('li', { class: `pad${state}${boss ? ' boss' : ''}` }, boss && icon('boss'));
  });
  return h('header', { class: 'boot' },
    h('h1', { class: 'brand', text: 'NULL_POINTER' }),
    h('div', { class: 'encounter-tracker' },
      h('div', { class: 'encounter-label', text: t('hud.act', { act: snap.act + 1, floor: snap.encounterNumber, total: snap.maxEncounters }) }),
      h('ol', { class: 'track', aria: { hidden: true } }, ...pads)),
    buildRelics(snap),
    h('div', { class: 'round-row' },
      snap.cardsPlayedThisTurn >= 2 && h('div', { class: 'combo-badge', tabIndex: 0, dataset: { gloss: 'chain' } }, h('span', { text: t('hud.chain') }), h('strong', { text: `×${snap.cardsPlayedThisTurn}` })),
      h('div', { class: 'round-box' }, h('span', { text: t('hud.round') }), h('strong', { text: String(snap.round) }))),
    h('div', { class: 'purse', tabIndex: 0, aria: { label: t('hud.cycles', { n: snap.cycles }) }, dataset: { gloss: 'cycles' } }, icon('cycles'), h('span', { class: 'purse-long', text: t('hud.cycles', { n: snap.cycles }) }), h('span', { class: 'purse-short', text: String(snap.cycles) })),
    h('button', { class: 'action-button icon-button', type: 'button', aria: { label: t('hud.settingsAria') }, dataset: { tipTitle: t('hud.settingsTipTitle'), tip: t('hud.settingsTip') }, on: { click: onSettings } }, icon('settings')),
  );
}

function statusChip(status: { kind: StatusKind; value: number; duration: number }): HTMLElement {
  return h('span', { class: `status-chip status-${status.kind}`, dataset: { gloss: STATUS_GLOSS[status.kind] }, tabIndex: 0 },
    icon(status.kind), `${statusName(status.kind)} ${status.value}${status.kind === 'burn' ? '' : `/${status.duration}`}`);
}

function healthBar(fighter: Fighter, tone: 'player' | 'enemy'): HTMLElement {
  const percent = (fighter.hp / fighter.maxHp) * 100;
  return h('div', { class: 'bar', role: 'progressbar', aria: { label: t('hud.hp', { hp: fighter.hp, max: fighter.maxHp }), valuemin: 0, valuemax: fighter.maxHp, valuenow: fighter.hp } },
    h('div', { class: `bar-fill ${tone}${percent < 25 ? ' low-hp' : ''}`, style: { width: `${percent}%` } }));
}

const ROLE_ICON: Record<EnemyRole, IconName> = { leak: 'floor', revive: 'undo', fork: 'summon', guard: 'defend', service: 'settings' };

/** What a small enemy does besides its attack, and whether a guard protects this one. */
function roleChips(enemy: Fighter, guarded: number, forks: boolean): HTMLElement[] {
  const { role } = templateOf(enemy.id);
  const fork = forks ? t('role.forkNow') : enemy.timer ? t('role.fork', { n: enemy.timer }) : t('role.forkWaits');
  // Phones show the short form.
  const chip = (gloss: EnemyRole, text: string, short = '', tone = 'role') => h('span', { class: `status-chip status-${tone}`, tabIndex: 0, dataset: { gloss }, aria: { label: text } },
    icon(ROLE_ICON[gloss]), h('span', { class: 'chip-long', text }), h('span', { class: 'chip-short', text: short }));
  return [
    ...(guarded ? [chip(enemy.id === 'systemd' ? 'service' : 'guard', t('role.guarded', { n: guarded }), `-${guarded} %`, 'guarded')] : []),
    ...(role ? [chip(role, role === 'fork' ? fork : t(`role.${role}`), role === 'fork' ? (forks ? '!' : String(enemy.timer || '')) : '')] : []),
  ];
}

/** CPU of an enemy and how much of it has to go before its action gets weak. */
function cpuText(enemy: Fighter, intent: CombatSnapshot['intents'][number] | undefined, acting: boolean): string {
  // Whoever is acting has paid already.
  const n = intent && !acting ? drainNeeded(intent, enemy) : 0;
  return t('hud.cpu', { cpu: enemy.cpu, max: enemy.cpuMax }) + (n > 0 ? ` · ${t('hud.cpuDrain', { n })}` : '');
}

/** Everything that is attached to a fighter: armor, stack, statuses, and the CPU of an enemy if it matters. */
function attachments(fighter: Fighter, cpu: string | null = null, first: HTMLElement[] = []): HTMLElement | null {
  const chips = [
    ...first,
    cpu !== null && h('span', { class: 'status-chip status-cpu', tabIndex: 0, dataset: { gloss: 'drain' } }, icon('cpu'), cpu),
    fighter.armor > 0 && h('span', { class: 'status-chip status-armor', tabIndex: 0, dataset: { gloss: 'armor' } }, icon('armor'), `${t('hud.armor')} ${fighter.armor}`),
    fighter.stackCount > 0 && h('span', { class: 'status-chip status-stack', tabIndex: 0, dataset: { gloss: 'stack' } }, icon('stack'), `${t('hud.stack')} ${fighter.stackCount}`),
    ...fighter.statuses.map(statusChip),
  ].filter(Boolean) as HTMLElement[];
  return chips.length > 0 ? h('div', { class: 'chips' }, ...chips) : null;
}

/** Services at work for the player, oldest first: the first one leaves when the heap runs over. */
function buildHeap({ heap }: CombatSnapshot): HTMLElement | null {
  if (heap.length === 0) return null;
  return h('ul', { class: 'heap', aria: { label: t('hud.heap', { n: heap.length, max: HEAP_SLOTS }) } },
    ...heap.map((card) => h('li', { class: 'heap-slip', tabIndex: 0, dataset: { tipTitle: `${card.name} · ${t('card.heap')} ${heap.length}/${HEAP_SLOTS}`, tip: cardDescription(card) } },
      icon('settings'), h('span', { text: card.name }))));
}

/** The player: portrait, health, what is attached, and the field underfoot. */
export function buildStats(snap: CombatSnapshot): HTMLElement {
  const { player } = snap;
  const mod = MODULES.find((m) => m.id === snap.selectedModuleId);
  const percent = (player.hp / player.maxHp) * 100;
  const field = snap.fieldCells.find((fc) => fc.address === snap.playerFieldAddress);
  return h('article', { class: `stat-card player${percent < 25 ? ' hp-critical' : ''}`, aria: { label: t('hud.fighterAria', { label: t('hud.player'), name: player.name, hp: player.hp, max: player.maxHp, armor: player.armor }) } },
    figure(snap.selectedModuleId, 'portrait'),
    h('div', { class: 'stat-body' },
      h('h2', { class: 'fighter-name', text: mod?.name ?? player.name }),
      h('div', { class: 'fighter-kind', text: mod ? moduleText(mod).archetype : player.archetype }),
      h('div', { class: 'hp-line', tabIndex: 0, dataset: { gloss: 'hp' } }, icon('hp'), h('strong', { text: String(player.hp) }), h('span', { text: `/ ${player.maxHp}` })),
      healthBar(player, 'player')),
    attachments(player),
    buildHeap(snap),
    field && h('div', { class: 'field-note', tabIndex: 0, dataset: { gloss: 'field' } }, h('b', { text: field.address }), ` ${fieldDescription(field.address, field.description)}`),
  );
}

export function buildRelics(snap: CombatSnapshot): HTMLElement | null {
  if (snap.relics.length === 0) return null;
  return h('ul', { class: 'relics-list', aria: { label: t('hud.relics') } },
    ...snap.relics.map((relic) =>
      h('li', { class: 'relic-chip', tabIndex: 0, aria: { label: relic.name }, dataset: { tipTitle: relic.name, tip: relicDescription(relic) } }, relicPicture(relic.id))));
}

export function buildLog(lines: string[]): HTMLElement {
  return h('section', { class: 'log', aria: { label: t('hud.log') } },
    h('div', { class: 'log-lines' },
      ...lines.map((line) => h('div', { class: `log-line ${classifyLog(line)}`, text: line }))),
  );
}

/** One enemy with what it announces. `draining`: a card in hand takes CPU away, so the player needs to see it. */
function enemyPanel(enemy: Fighter, intent: CombatSnapshot['intents'][number] | undefined, acting: boolean, draining: boolean, guarded: number): HTMLElement {
  const { kind = 'idle', aim = null, lands = false, total = 0, net = 0 } = intent ?? {};
  const text = intent ? describePlan(intent) : '…';
  // Phones leave out the name of the action where its effect follows.
  const named = text.includes(': ') ? intent?.label : undefined;
  const misses = aim !== null && !lands;
  // Burn and the like get through armor.
  const effects = intent?.steps.some((step) => step.type !== 'attack' && isHostile(step));
  const result = !aim ? '' : !lands ? t('hud.misses') : net > 0 ? t('hud.hits', { n: net }) : total > 0 && !effects ? t('hud.blocked') : t('hud.lands');
  const classes = ['intent', `intent-${kind}`, misses && 'intent-missing', enemy.phaseTwo && 'intent-p2', acting && 'intent-acting'].filter(Boolean).join(' ');
  return h('article', { class: classes, tabIndex: 0, dataset: { gloss: 'intent' }, aria: { label: `${t('hud.fighterAria', { label: t('hud.enemy'), name: enemy.name, hp: enemy.hp, max: enemy.maxHp, armor: enemy.armor })}${enemy.phaseTwo ? `, ${t('hud.phase2')}` : ''}. ${t('hud.intentAria', { name: enemy.name, kind: t(`hud.kind.${kind}` as I18nKey), text: result ? `${text}. ${result}` : text })}` } },
    figure(enemy.id, 'portrait'),
    h('div', { class: 'intent-body' },
      h('div', { class: 'intent-head' }, h('h3', { class: 'fighter-name', text: enemy.name }), enemy.phaseTwo && h('span', { class: 'phase-two-badge', dataset: { gloss: 'phase2' }, text: t('hud.phase2') }), h('span', { class: 'intent-hp', text: `${enemy.hp}/${enemy.maxHp}` })),
      healthBar(enemy, 'enemy'),
      h('div', { class: 'intent-plan' }, icon(kind, 'intent-icon'), h('span', { class: 'intent-text' }, named && h('span', { class: 'intent-label', text: `${named}: ` }), named ? text.slice(named.length + 2) : text), result && h('strong', { class: 'intent-result', text: result }))),
    attachments(enemy, draining || enemy.cpu < enemy.cpuMax ? cpuText(enemy, intent, acting) : null, roleChips(enemy, guarded, Boolean(intent?.steps.some((s) => s.type === 'fork')))));
}

/** Enemies on the ground that will stand up again. */
export const returning = (snap: CombatSnapshot): Fighter[] => (snap.combatOutcome === 'ongoing' ? snap.enemies.filter((e) => e.hp <= 0 && e.timer !== null) : []);

function returningPanel(enemy: Fighter): HTMLElement {
  return h('article', { class: 'intent intent-idle intent-down', tabIndex: 0, dataset: { gloss: templateOf(enemy.id).role ?? 'revive' }, aria: { label: t('hud.returnsAria', { name: enemy.name, n: enemy.timer ?? 0 }) } },
    figure(enemy.id, 'portrait'),
    h('div', { class: 'intent-head' }, h('h3', { class: 'fighter-name', text: enemy.name }), h('span', { class: 'intent-hp', text: t('hud.returns', { n: enemy.timer ?? 0 }) })));
}

/** One panel per enemy that lives or will stand up again. */
export function buildBoardOverlay(snap: CombatSnapshot, acting: string | null = null): HTMLElement[] {
  const draining = snap.hand.some((card) => card.effects.some((e) => e.type === 'enemyCpuLoss'));
  return [
    ...snap.enemies.filter((e) => e.hp > 0).map((e) => enemyPanel(e, snap.intents.find((i) => i.uid === e.uid), e.uid === acting, draining, snap.guarded[e.uid] ?? 0)),
    ...returning(snap).map(returningPanel),
  ];
}

/** The announced action of one enemy. */
export function intentText(snap: CombatSnapshot, uid: string): string {
  const intent = snap.intents.find((i) => i.uid === uid);
  return intent ? describePlan(intent) : '…';
}

/** Which hex breaks away, and whether the player stands on it; empty if none does. */
export function fallingText({ falling, player }: CombatSnapshot): string {
  if (!falling) return '';
  const text = t('say.falling', { x: falling.q, y: falling.r });
  return sameHex(falling, player.position) ? `${text} ${t('say.fallingHere')}` : text;
}

/** Plain-language summary of the board for screen readers (the canvas has no text of its own). */
export function describeBoard(snap: CombatSnapshot): string {
  const enemies = snap.enemies
    .filter((e) => e.hp > 0)
    .map((e) => t('hud.boardEnemy', { name: e.phaseTwo ? `${e.name} (${t('hud.phase2')})` : e.name, x: e.position.q, y: e.position.r, hp: e.hp, max: e.maxHp, intent: intentText(snap, e.uid) }));
  return t('hud.boardIntro', { x: snap.player.position.q, y: snap.player.position.r, hp: snap.player.hp, max: snap.player.maxHp, armor: snap.player.armor })
    + (enemies.length > 0 ? t('hud.boardEnemies', { list: enemies.join('; ') }) : t('hud.boardNone'))
    + returning(snap).map((e) => ` ${t('hud.boardReturns', { name: e.name, x: e.position.q, y: e.position.r, n: e.timer ?? 0 })}`).join('')
    + (snap.holes.length > 0 ? ` ${t('hud.boardHoles', { list: snap.holes.map((hole) => `${hole.q},${hole.r}`).join('; ') })}` : '')
    + (snap.falling ? ` ${fallingText(snap)}` : '');
}

/** Enemy display info for tooltips on the board. */
export function enemyArchetypeById(id: string): string {
  const info = getEnemyInfo(id);
  return enemyText(id, { archetype: info.archetype, intro: '' }).archetype;
}
