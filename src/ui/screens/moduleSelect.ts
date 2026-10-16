import type { ModuleDefinition } from '../../game/combat/CombatSystem';
import { MODULES } from '../../game/combat/CombatSystem';
import type { RunSave } from '../../game/combat/CombatSystem';
import { ACHIEVEMENTS, isModuleUnlocked, type MetaState } from '../../game/meta/Meta';
import { ASCENSION_DESCRIPTIONS } from '../../game/run/RunPlan';
import { h } from '../dom';
import type { KeyMap, Screen } from './types';

export interface ModuleSelectView {
  meta: MetaState;
  savedRun: RunSave | null;
  ascension: number;
  seedText: string;
  today: string;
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
  return h('button', {
    class: `module-card${unlocked ? '' : ' locked'}`,
    type: 'button',
    dataset: { module: mod.id, autofocus: index === 0 && !view.savedRun ? '1' : undefined },
    aria: { label: `${mod.name}. ${mod.archetype}. ${mod.hp} HP, ${mod.cpu} CPU per round. ${mod.passive} ${unlocked ? '' : `Locked: costs ${cost} Bug Bounty.`}`, keyshortcuts: String(index + 1) },
    on: { click: () => actions.pick(mod) },
  },
    h('div', { class: 'module-shortcut-hint', text: `[${index + 1}]`, aria: { hidden: true } }),
    h('div', { class: 'module-emoji', text: mod.emoji, aria: { hidden: true } }),
    h('h3', { class: 'module-name', text: mod.name }),
    h('div', { class: 'module-archetype', text: mod.archetype }),
    h('div', { class: 'module-flavor', text: mod.flavor }),
    h('div', { class: 'module-stats' },
      h('div', { class: 'module-stat' }, h('span', { class: 'module-stat-label', text: 'HP' }), h('span', { class: 'module-stat-value', text: String(mod.hp) })),
      h('div', { class: 'module-stat' }, h('span', { class: 'module-stat-label', text: 'CPU/rnd' }), h('span', { class: 'module-stat-value', text: String(mod.cpu) }))),
    h('div', { class: 'module-complexity', text: mod.complexity, dataset: { tipTitle: 'Complexity', tip: 'How demanding this module is to play well.' } }),
    h('div', { class: 'module-passive', text: `PASSIVE: ${mod.passive}` }),
    !unlocked && h('div', { class: 'module-lock', text: `🔒 UNLOCK · ${cost} BOUNTY${canBuy ? ' — click to buy' : ''}` }),
  );
}

function ascensionPicker(view: ModuleSelectView, actions: ModuleSelectActions): HTMLElement {
  const max = view.meta.maxAscension;
  const lines = view.ascension === 0
    ? [ASCENSION_DESCRIPTIONS[0]]
    : ASCENSION_DESCRIPTIONS.slice(1, view.ascension + 1);
  return h('div', { class: 'ascension-picker', dataset: { role: 'ascension' } },
    h('button', { class: 'action-button ascension-step', type: 'button', text: '◀', disabled: view.ascension <= 0, aria: { label: 'Lower ascension' }, on: { click: () => actions.changeAscension(-1) } }),
    h('div', { class: 'ascension-label' },
      h('div', { class: 'ascension-title', text: `ASCENSION ${view.ascension}`, role: 'status', aria: { live: 'polite' } }),
      h('ul', { class: 'ascension-list' }, ...lines.map((l) => h('li', { text: l })))),
    h('button', { class: 'action-button ascension-step', type: 'button', text: '▶', disabled: view.ascension >= max, aria: { label: 'Raise ascension' }, on: { click: () => actions.changeAscension(1) } }),
  );
}

function seedRow(view: ModuleSelectView, actions: ModuleSelectActions): HTMLElement {
  const best = view.meta.daily[view.today];
  const input = h('input', {
    type: 'text',
    class: 'seed-input',
    placeholder: 'seed (leave empty for a random run)',
    maxLength: 40,
    value: view.seedText,
    aria: { label: 'Run seed' },
    on: { input: (e) => actions.setSeed((e.target as HTMLInputElement).value) },
  });
  return h('div', { class: 'seed-row' },
    input,
    h('button', {
      class: 'action-button',
      type: 'button',
      text: `DAILY ${view.today}${best ? (best.won ? ' ✔' : ` · best floor ${best.floors}`) : ''}`,
      dataset: { tipTitle: 'Daily run', tip: 'Everyone gets the same seed today. Ascension is fixed to 0.' },
      on: { click: actions.useDailySeed },
    }));
}

function records(meta: MetaState): HTMLElement {
  const achievements = h('div', { class: 'records-col' },
    h('h4', { text: `ACHIEVEMENTS ${meta.achievements.length}/${ACHIEVEMENTS.length}` }),
    ...ACHIEVEMENTS.map((a) => {
      const done = meta.achievements.includes(a.id);
      return h('div', { class: `record-row${done ? ' done' : ''}`, text: `${done ? '✔' : '○'} ${a.name} — ${a.description}` });
    }));
  const history = h('div', { class: 'records-col' },
    h('h4', { text: 'RECENT RUNS' }),
    meta.history.length === 0 && h('div', { class: 'record-row', text: 'No runs yet.' }),
    ...meta.history.slice(0, 6).map((r) => h('div', { class: `record-row${r.won ? ' done' : ''}`, text: `${r.won ? 'WIN ' : 'LOSS'} · ${r.moduleId} · A${r.ascension} · floor ${r.floors}/12 · ${r.seed}` })));
  return h('div', { class: 'records' }, achievements, history);
}

export function buildModuleSelect(view: ModuleSelectView, actions: ModuleSelectActions): Screen {
  const { meta, savedRun } = view;
  const savedModule = savedRun ? MODULES.find((m) => m.id === savedRun.moduleId) : undefined;

  const el = h('div', { class: 'module-select-screen' },
    h('div', { class: 'module-select-header' },
      h('div', { class: 'outcome-tag', text: 'NULL_POINTER' }),
      h('h2', { class: 'module-select-title', id: 'module-select-title', text: 'SELECT KERNEL MODULE' }),
      h('p', { class: 'module-select-subtitle', text: 'Choose your starting configuration for this run.' }),
      h('div', { class: 'bounty-line', dataset: { tipTitle: 'Bug Bounty', tip: 'Earned at the end of every run. Spend it to unlock new kernel modules.' }, tabIndex: 0, text: `BUG BOUNTY: ${meta.bounty} · RUNS ${meta.totals.runs} · WINS ${meta.totals.wins}` })),
    savedRun && h('button', {
      class: 'action-button primary continue-run',
      type: 'button',
      text: `CONTINUE RUN :: ${savedModule?.name ?? savedRun.moduleId} · floor ${savedRun.floorIndex + 1} · ascension ${savedRun.ascension} [C]`,
      aria: { keyshortcuts: 'C' },
      dataset: { autofocus: '1' },
      on: { click: actions.continueRun },
    }),
    h('div', { class: 'module-grid' }, ...MODULES.map((mod, i) => moduleCard(mod, i, view, actions))),
    ascensionPicker(view, actions),
    seedRow(view, actions),
    h('p', { class: 'module-select-hint', text: `Press [1]–[${MODULES.length}] to select · [←] [→] ascension (max ${meta.maxAscension}) · [?] help · [O] settings` }),
    h('div', { class: 'module-select-footer' },
      h('button', { class: 'action-button', type: 'button', text: '⚙ Settings [O]', on: { click: actions.openSettings } })),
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
