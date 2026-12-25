import { MODULES } from '../../game/run/modules';
import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import type { AudioSettings } from '../../audio/audioSettings';
import { FX_LEVELS, type FxLevel } from '../../core/fx';
import { LANGS, t, type I18nKey, type Lang } from '../../i18n';
import { buildCard } from '../components/cards';
import { icon, withKeys } from '../art/pictures';
import { h } from '../dom';
import type { PlaySpeed } from '../timeline';

// ── Deck viewer ───────────────────────────────────────────────────────────────

export function buildDeckViewer(snap: CombatSnapshot, close: () => void): HTMLElement {
  const counts = new Map<string, number>();
  for (const c of snap.deckContents) counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  const seen = new Set<string>();
  const cards: HTMLElement[] = [];
  for (const card of snap.deckContents) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    cards.push(buildCard({ card, interactive: false, variant: 'draft', count: counts.get(card.id) ?? 1 }));
  }
  return h('div', { class: 'deck-viewer-screen' },
    h('div', { class: 'deck-viewer-header' },
      h('div', null,
        h('div', { class: 'outcome-tag', text: t('deck.tag') }),
        h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: t('deck.title', { n: snap.deckContents.length }) })),
      h('button', { class: 'action-button', type: 'button', on: { click: close } }, ...withKeys(t('deck.close')))),
    h('div', { class: 'deck-viewer-grid' }, ...cards));
}

// ── Help ──────────────────────────────────────────────────────────────────────

const SHORTCUTS: ReadonlyArray<[string, I18nKey]> = [
  ['[1]–[9] [0]', 'help.k.cards'],
  ['[←] [↑] [↓] [→] [Enter]', 'help.k.cursor'],
  ['[U] / [Ctrl]+[Z]', 'help.k.undo'],
  ['[Q]', 'help.k.ability'],
  ['[E]', 'help.k.end'],
  ['[Esc]', 'help.k.esc'],
  ['[D]', 'help.k.deck'],
  ['[L]', 'help.k.log'],
  ['[1]–[5]', 'help.k.pick'],
  ['[A] [B] [C]', 'help.k.choice'],
  ['[S]', 'help.k.skip'],
  ['[L]', 'help.k.leave'],
  ['[C]', 'help.k.continue'],
  ['[←] [→]', 'help.k.asc'],
  ['[B]', 'help.k.bestiary'],
  ['[M]', 'help.k.mute'],
  ['[O]', 'help.k.settings'],
  ['[?]', 'help.k.help'],
];

export function buildHelp(close: () => void): HTMLElement {
  return h('div', { class: 'help-panel' },
    h('div', { class: 'outcome-tag', text: 'NULL_POINTER' }),
    h('h2', { class: 'help-title', id: 'modal-title', text: t('help.title') }),
    h('table', { class: 'help-table' },
      ...SHORTCUTS.map(([key, text]) => h('tr', null, h('td', null, ...withKeys(key)), h('td', { text: t(text) })))),
    h('p', { class: 'help-note', text: t('help.note') }),
    h('button', { class: 'action-button', type: 'button', on: { click: close } }, ...withKeys(t('help.close'))));
}

// ── Confirmation ──────────────────────────────────────────────────────────────

export interface ConfirmView {
  title: string;
  body: string;
  /** Without an action it is a note with nothing to decide. */
  action?: { label: string; run: () => void };
}

/** Asks before something irreversible. Cancel has the focus, so a stray Enter changes nothing. */
export function buildConfirm(view: ConfirmView, close: () => void): HTMLElement {
  return h('div', { class: 'confirm-panel' },
    h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: view.title }),
    h('p', { class: 'confirm-body', text: view.body }),
    h('div', { class: 'confirm-actions' },
      h('button', { class: 'action-button', type: 'button', dataset: { autofocus: '1' }, on: { click: close } }, ...withKeys(t(view.action ? 'common.cancel' : 'common.ok'))),
      view.action && h('button', { class: 'action-button danger', type: 'button', text: view.action.label, on: { click: () => { close(); view.action?.run(); } } })));
}

// ── Settings ──────────────────────────────────────────────────────────────────

export interface SettingsView {
  audio: AudioSettings;
  muted: boolean;
  fx: FxLevel;
  lang: Lang;
  textScale: number;
  autoTarget: boolean;
  speed: PlaySpeed;
  inRun: boolean;
  moduleId: string | null;
}

export interface SettingsActions {
  setVolume: (key: keyof AudioSettings, value: number) => void;
  toggleMute: () => void;
  setFx: (level: FxLevel) => void;
  setLang: (lang: Lang) => void;
  setTextScale: (scale: number) => void;
  setAutoTarget: (on: boolean) => void;
  setSpeed: (speed: PlaySpeed) => void;
  replayTutorial: () => void;
  abandonRun: () => void;
  close: () => void;
}

const FX_HELP: Record<FxLevel, I18nKey> = { full: 'set.fxHelpFull', low: 'set.fxHelpLow', off: 'set.fxHelpOff' };
const SPEEDS: ReadonlyArray<{ speed: PlaySpeed; label: I18nKey }> = [
  { speed: 1, label: 'set.speed1' },
  { speed: 2, label: 'set.speed2' },
  { speed: 0, label: 'set.speed0' },
];
const FX_LABEL: Record<FxLevel, I18nKey> = { full: 'set.fxFull', low: 'set.fxLow', off: 'set.fxOff' };

function slider(label: string, value: number, min: number, max: number, step: number, format: (v: number) => string, onChange: (v: number) => void): HTMLElement {
  const readout = h('output', { class: 'setting-readout', text: format(value) });
  const input = h('input', {
    type: 'range',
    min,
    max,
    step,
    value: String(value),
    aria: { label, valuetext: format(value) },
    on: {
      input: (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        readout.textContent = format(v);
        (e.target as HTMLInputElement).setAttribute('aria-valuetext', format(v));
        onChange(v);
      },
    },
  });
  return h('label', { class: 'setting-row' }, h('span', { class: 'setting-label', text: label }), input, readout);
}

export function buildSettings(view: SettingsView, actions: SettingsActions): HTMLElement {
  let confirming = false;
  const abandon = h('button', { class: 'action-button danger', type: 'button', text: t('set.abandon') });
  abandon.addEventListener('click', () => {
    if (!confirming) {
      confirming = true;
      abandon.textContent = t('set.abandonConfirm');
      return;
    }
    actions.abandonRun();
  });

  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const moduleName = MODULES.find((m) => m.id === view.moduleId)?.name;

  return h('div', { class: 'settings-panel' },
    h('div', { class: 'deck-viewer-header' },
      h('div', null,
        h('div', { class: 'outcome-tag', text: t('set.tag') }),
        h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: t('set.title') })),
      h('button', { class: 'action-button', type: 'button', on: { click: actions.close } }, ...withKeys(t('set.close')))),

    h('section', { class: 'setting-group' },
      h('h3', { text: t('set.audio') }),
      slider(t('set.master'), view.audio.master, 0, 1, 0.05, pct, (v) => actions.setVolume('master', v)),
      slider(t('set.sfx'), view.audio.sfx, 0, 1, 0.05, pct, (v) => actions.setVolume('sfx', v)),
      slider(t('set.music'), view.audio.music, 0, 1, 0.05, pct, (v) => actions.setVolume('music', v)),
      h('button', { class: 'action-button', type: 'button', aria: { pressed: view.muted }, on: { click: actions.toggleMute } }, icon('sound'), ...withKeys(view.muted ? t('set.muted') : t('set.soundOn')))),

    h('section', { class: 'setting-group' },
      h('h3', { text: t('set.display') }),
      h('div', { class: 'setting-row', role: 'radiogroup', aria: { label: t('set.language') } },
        h('span', { class: 'setting-label', text: t('set.language') }),
        h('div', { class: 'segmented' },
          ...LANGS.map((lang) => h('button', {
            class: `action-button${view.lang === lang ? ' primary' : ''}`,
            type: 'button',
            role: 'radio',
            lang,
            aria: { checked: view.lang === lang },
            text: t(`lang.${lang}` as I18nKey),
            on: { click: () => actions.setLang(lang) },
          })))),
      h('div', { class: 'setting-row', role: 'radiogroup', aria: { label: t('set.effects') } },
        h('span', { class: 'setting-label', text: t('set.effects') }),
        h('div', { class: 'segmented' },
          ...FX_LEVELS.map((level) => h('button', {
            class: `action-button${view.fx === level ? ' primary' : ''}`,
            type: 'button',
            role: 'radio',
            aria: { checked: view.fx === level },
            text: t(FX_LABEL[level]),
            on: { click: () => actions.setFx(level) },
          })))),
      h('p', { class: 'setting-help', text: t(FX_HELP[view.fx]) }),
      slider(t('set.textSize'), view.textScale, 0.85, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`, actions.setTextScale)),

    h('section', { class: 'setting-group' },
      h('h3', { text: t('set.gameplay') }),
      h('div', { class: 'setting-row', role: 'radiogroup', aria: { label: t('set.speed') } },
        h('span', { class: 'setting-label', text: t('set.speed') }),
        h('div', { class: 'segmented' },
          ...SPEEDS.map(({ speed, label }) => h('button', {
            class: `action-button${view.speed === speed ? ' primary' : ''}`,
            type: 'button',
            role: 'radio',
            aria: { checked: view.speed === speed },
            text: t(label),
            on: { click: () => actions.setSpeed(speed) },
          })))),
      h('p', { class: 'setting-help', text: t('set.speedHelp') }),
      h('label', { class: 'setting-row setting-row-check' },
        h('span', { class: 'setting-label', text: t('set.autoTarget') }),
        h('input', { type: 'checkbox', checked: view.autoTarget, aria: { label: t('set.autoTargetAria') }, on: { change: (e) => actions.setAutoTarget((e.target as HTMLInputElement).checked) } }),
        h('span', { class: 'setting-readout', text: t('set.autoTargetHelp') })),
      h('button', { class: 'action-button', type: 'button', text: t('set.replayTutorial'), on: { click: actions.replayTutorial } })),

    view.inRun && h('section', { class: 'setting-group' },
      h('h3', { text: t('set.run') }),
      h('p', { class: 'setting-help', text: t('set.runInfo', { module: moduleName ?? t('set.unknownModule') }) }),
      abandon),
  );
}
