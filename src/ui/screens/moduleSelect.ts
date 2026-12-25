import type { ModuleDefinition } from '../../game/run/modules';
import { ABILITIES } from '../../game/modules/moduleKits';
import { MODULES } from '../../game/run/modules';
import type { RunSave } from '../../game/run/runSave';
import { ACHIEVEMENTS, isModuleUnlocked, type MetaState } from '../../game/meta/Meta';
import { moduleText } from '../../i18n/content';
import { t, type I18nKey } from '../../i18n';
import { figure, icon, withKeys } from '../art/pictures';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface ModuleSelectView {
  meta: MetaState;
  savedRun: RunSave | null;
  ascension: number;
  seedText: string;
  today: string;
  /** Seed from a shared challenge link, shown as a banner. */
  challengeSeed?: string;
  challengeOutdated?: boolean;
}

export interface ModuleSelectActions {
  pick: (mod: ModuleDefinition) => void;
  continueRun: () => void;
  changeAscension: (delta: number) => void;
  setSeed: (text: string) => void;
  useDailySeed: () => void;
  openSettings: () => void;
}

function moduleCard(mod: ModuleDefinition, index: number, view: ModuleSelectView, actions: ModuleSelectActions): HTMLElement {
  const unlocked = isModuleUnlocked(view.meta, mod.id);
  const cost = mod.unlockCost ?? 0;
  const canBuy = !unlocked && view.meta.bounty >= cost;
  const text = moduleText(mod);
  return h('button', {
    class: `module-card${unlocked ? '' : ' locked'}`,
    type: 'button',
    dataset: { module: mod.id, autofocus: index === 0 && !view.savedRun ? '1' : undefined },
    aria: {
      label: `${t('ms.moduleAria', { name: mod.name, archetype: text.archetype, hp: mod.hp, cpu: mod.cpu, passive: `${text.passive} ${ABILITIES[mod.id].name}: ${text.ability}` })} ${unlocked ? '' : t('ms.moduleLockedAria', { cost })}`.trim(),
      keyshortcuts: String(index + 1),
    },
    on: { click: () => actions.pick(mod) },
  },
    h('kbd', { class: 'card-shortcut', text: String(index + 1), aria: { hidden: true } }),
    figure(mod.id, 'module-figure'),
    h('h3', { class: 'module-name', text: mod.name }),
    h('div', { class: 'module-archetype', text: text.archetype }),
    h('div', { class: 'module-flavor', text: text.flavor }),
    h('div', { class: 'module-stats' },
      h('span', { class: 'module-stat' }, icon('hp'), h('strong', { text: String(mod.hp) }), t('ms.hp')),
      h('span', { class: 'module-stat' }, icon('cpu'), h('strong', { text: String(mod.cpu) }), t('ms.cpuPerRound'))),
    h('div', { class: 'module-complexity', dataset: { tipTitle: t('ms.complexityTipTitle'), tip: t('ms.complexityTip') } }, ...[...mod.complexity].map((star) => h('i', { class: star === '★' ? 'on' : '' }))),
    h('div', { class: 'module-passive', text: t('ms.passive', { text: text.passive }) }),
    h('div', { class: 'module-ability' }, h('b', {}, icon(mod.id as 'netfilter'), ` ${ABILITIES[mod.id].name}`), ` ${text.ability}`),
    !unlocked && h('div', { class: 'module-lock' }, icon('lock'), `${t('ms.unlock', { cost })}${canBuy ? t('ms.unlockBuy') : ''}`),
  );
}

function ascensionPicker(view: ModuleSelectView, actions: ModuleSelectActions): HTMLElement {
  const max = view.meta.maxAscension;
  const levels = view.ascension === 0 ? [0] : Array.from({ length: view.ascension }, (_, i) => i + 1);
  return h('div', { class: 'ascension-picker', dataset: { role: 'ascension' } },
    h('button', { class: 'action-button ascension-step', type: 'button', disabled: view.ascension <= 0, aria: { label: t('ms.ascLower') }, on: { click: () => actions.changeAscension(-1) } }, icon('left')),
    h('div', { class: 'ascension-label' },
      h('div', { class: 'ascension-title', text: t('ms.ascension', { n: view.ascension }), role: 'status', aria: { live: 'polite' } }),
      h('ul', { class: 'ascension-list' }, ...levels.map((level) => h('li', { text: t(`asc.${level}` as I18nKey) })))),
    h('button', { class: 'action-button ascension-step', type: 'button', disabled: view.ascension >= max, aria: { label: t('ms.ascRaise') }, on: { click: () => actions.changeAscension(1) } }, icon('right')),
  );
}

function seedRow(view: ModuleSelectView, actions: ModuleSelectActions): HTMLElement {
  const best = view.meta.daily[view.today];
  const input = h('input', {
    type: 'text',
    class: 'seed-input',
    placeholder: t('ms.seedPlaceholder'),
    maxLength: 40,
    value: view.seedText,
    aria: { label: t('ms.seedAria') },
    on: { input: (e) => actions.setSeed((e.target as HTMLInputElement).value) },
  });
  return h('div', { class: 'seed-row' },
    input,
    h('button', {
      class: 'action-button',
      type: 'button',
      dataset: { tipTitle: t('ms.dailyTipTitle'), tip: t('ms.dailyTip') },
      on: { click: actions.useDailySeed },
    }, icon('seed'), `${t('ms.daily', { date: view.today })}${best && !best.won ? t('ms.dailyBest', { n: best.floors }) : ''}`, best?.won && icon('check'), best?.won && h('span', { class: 'sr-only', text: ` ${t('ms.win')}` })));
}

function records(meta: MetaState): HTMLElement {
  const achievements = h('div', { class: 'records-col' },
    h('h4', { text: t('ms.achievements', { done: meta.achievements.length, total: ACHIEVEMENTS.length }) }),
    ...ACHIEVEMENTS.map((a) => {
      const done = meta.achievements.includes(a.id);
      return h('div', { class: `record-row${done ? ' done' : ''}` }, icon(done ? 'trophy' : 'lock'), h('b', { text: t(`ach.${a.id}.name` as I18nKey) }), h('span', { class: 'sr-only', text: `${t(done ? 'ms.done' : 'ms.open')}: ` }), h('span', { text: t(`ach.${a.id}.desc` as I18nKey) }));
    }));
  const history = h('div', { class: 'records-col' },
    h('h4', { text: t('ms.recentRuns') }),
    meta.history.length === 0 && h('div', { class: 'record-row', text: t('ms.noRuns') }),
    ...meta.history.slice(0, 6).map((r) => h('div', { class: `record-row${r.won ? ' done' : ''}`, text: t('ms.runRow', { result: r.won ? t('ms.win') : t('ms.loss'), module: r.moduleId, asc: r.ascension, floors: r.floors, max: r.of ?? 12, seed: r.seed }) })));
  return h('div', { class: 'records' }, achievements, history);
}

export function buildModuleSelect(view: ModuleSelectView, actions: ModuleSelectActions): Screen {
  const { meta, savedRun } = view;
  const savedModule = savedRun ? MODULES.find((m) => m.id === savedRun.moduleId) : undefined;

  const el = h('div', { class: 'module-select-screen' },
    h('div', { class: 'module-select-header' },
      h('h1', { class: 'brand', text: 'NULL_POINTER' }),
      h('h2', { class: 'module-select-title', id: 'module-select-title', text: t('ms.title') }),
      h('p', { class: 'module-select-subtitle', text: t('ms.subtitle') }),
      h('div', { class: 'bounty-line', dataset: { tipTitle: t('ms.bountyTipTitle'), tip: t('ms.bountyTip') }, tabIndex: 0, text: t('ms.bounty', { bounty: meta.bounty, runs: meta.totals.runs, wins: meta.totals.wins }) })),
    view.challengeSeed && h('div', { class: 'challenge-banner', role: 'status', text: t('ms.challenge', { seed: view.challengeSeed }) + (view.challengeOutdated ? ` ${t('ms.challengeOld')}` : '') }),
    savedRun && h('button', {
      class: 'action-button primary continue-run',
      type: 'button',
      aria: { keyshortcuts: 'C' },
      dataset: { autofocus: '1' },
      on: { click: actions.continueRun },
    }, ...withKeys(t('ms.continue', { module: savedModule?.name ?? savedRun.moduleId, floor: savedRun.path.length, asc: savedRun.ascension }))),
    h('div', { class: 'module-grid' }, ...MODULES.map((mod, i) => moduleCard(mod, i, view, actions))),
    h('div', { class: 'run-options' }, ascensionPicker(view, actions), seedRow(view, actions)),
    h('p', { class: 'module-select-hint' }, ...withKeys(t('ms.hint', { n: MODULES.length, max: meta.maxAscension }))),
    h('div', { class: 'module-select-footer' },
      h('button', { class: 'action-button', type: 'button', on: { click: actions.openSettings } }, icon('settings'), ...withKeys(t('ms.settings')))),
    records(meta),
  );

  const keys: KeyMap = {
    arrowleft: () => actions.changeAscension(-1),
    arrowright: () => actions.changeAscension(1),
  };
  if (savedRun) keys.c = actions.continueRun;
  MODULES.forEach((mod, i) => { keys[String(i + 1)] = () => actions.pick(mod); });
  return { el, keys };
}
