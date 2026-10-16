import { MODULES, type CombatSnapshot } from '../../game/combat/CombatSystem';
import type { AudioSettings } from '../../audio/audioSettings';
import { FX_LEVELS, type FxLevel } from '../../core/fx';
import { buildCard } from '../components/cards';
import { h } from '../dom';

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
        h('div', { class: 'outcome-tag', text: 'DECK VIEWER' }),
        h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: `${snap.deckContents.length} cards in memory` })),
      h('button', { class: 'action-button', type: 'button', text: 'Close [D / Esc]', on: { click: close } })),
    h('div', { class: 'deck-viewer-grid' }, ...cards));
}

// ── Help ──────────────────────────────────────────────────────────────────────

const SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['[1]–[6]', 'Play or select a card (nvidia: 6 cards)'],
  ['[E]', 'End turn — the enemy phase begins'],
  ['[Esc]', 'Cancel card selection / close a window'],
  ['[D]', 'Open or close the deck viewer'],
  ['[1]–[5]', 'Pick a kernel module, draft reward or shop item'],
  ['[A] [B] [C]', 'Route nodes, event and rest options'],
  ['[S]', 'Skip a draft reward'],
  ['[L]', 'Leave the shop'],
  ['[C]', 'Continue a saved run'],
  ['[←] [→]', 'Change ascension on the module screen'],
  ['[M]', 'Mute / unmute'],
  ['[O]', 'Settings'],
  ['[?]', 'Show or hide this help'],
];

export function buildHelp(close: () => void): HTMLElement {
  return h('div', { class: 'help-panel' },
    h('div', { class: 'outcome-tag', text: 'NULL_POINTER' }),
    h('h2', { class: 'help-title', id: 'modal-title', text: 'KEYBOARD SHORTCUTS' }),
    h('table', { class: 'help-table' },
      ...SHORTCUTS.map(([key, text]) => h('tr', null, h('td', { text: key }), h('td', { text })))),
    h('p', { class: 'help-note', text: 'On touch screens everything works by tapping. Press and hold a highlighted word for its explanation.' }),
    h('button', { class: 'action-button', type: 'button', text: 'Close [?] / [Esc]', on: { click: close } }));
}

// ── Settings ──────────────────────────────────────────────────────────────────

export interface SettingsView {
  audio: AudioSettings;
  muted: boolean;
  fx: FxLevel;
  textScale: number;
  autoTarget: boolean;
  inRun: boolean;
  moduleId: string | null;
}

export interface SettingsActions {
  setVolume: (key: keyof AudioSettings, value: number) => void;
  toggleMute: () => void;
  setFx: (level: FxLevel) => void;
  setTextScale: (scale: number) => void;
  setAutoTarget: (on: boolean) => void;
  replayTutorial: () => void;
  abandonRun: () => void;
  close: () => void;
}

const FX_HELP: Record<FxLevel, string> = {
  full: 'CRT filter, glow, ambient code rain, particles and screen shake.',
  low: 'Animations and particles, but no shader effects.',
  off: 'No animation or shake. Also the default when your system asks for reduced motion.',
};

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
  const abandon = h('button', { class: 'action-button danger', type: 'button', text: 'Abandon run' });
  abandon.addEventListener('click', () => {
    if (!confirming) {
      confirming = true;
      abandon.textContent = 'Click again to confirm — the run ends now';
      return;
    }
    actions.abandonRun();
  });

  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const moduleName = MODULES.find((m) => m.id === view.moduleId)?.name;

  return h('div', { class: 'settings-panel' },
    h('div', { class: 'deck-viewer-header' },
      h('div', null,
        h('div', { class: 'outcome-tag', text: 'SETTINGS' }),
        h('h2', { class: 'deck-viewer-title', id: 'modal-title', text: 'SYSTEM CONFIGURATION' })),
      h('button', { class: 'action-button', type: 'button', text: 'Close [O / Esc]', on: { click: actions.close } })),

    h('section', { class: 'setting-group' },
      h('h3', { text: 'AUDIO' }),
      slider('Master volume', view.audio.master, 0, 1, 0.05, pct, (v) => actions.setVolume('master', v)),
      slider('Sound effects', view.audio.sfx, 0, 1, 0.05, pct, (v) => actions.setVolume('sfx', v)),
      slider('Music', view.audio.music, 0, 1, 0.05, pct, (v) => actions.setVolume('music', v)),
      h('button', { class: 'action-button', type: 'button', aria: { pressed: view.muted }, text: view.muted ? '🔇 Muted — click to unmute [M]' : '🔊 Sound on — click to mute [M]', on: { click: actions.toggleMute } })),

    h('section', { class: 'setting-group' },
      h('h3', { text: 'DISPLAY' }),
      h('div', { class: 'setting-row', role: 'radiogroup', aria: { label: 'Visual effects' } },
        h('span', { class: 'setting-label', text: 'Effects' }),
        h('div', { class: 'segmented' },
          ...FX_LEVELS.map((level) => h('button', {
            class: `action-button${view.fx === level ? ' primary' : ''}`,
            type: 'button',
            role: 'radio',
            aria: { checked: view.fx === level },
            text: level.toUpperCase(),
            on: { click: () => actions.setFx(level) },
          })))),
      h('p', { class: 'setting-help', text: FX_HELP[view.fx] }),
      slider('Text size', view.textScale, 0.85, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`, actions.setTextScale)),

    h('section', { class: 'setting-group' },
      h('h3', { text: 'GAMEPLAY' }),
      h('label', { class: 'setting-row setting-row-check' },
        h('span', { class: 'setting-label', text: 'Auto-target' }),
        h('input', { type: 'checkbox', checked: view.autoTarget, aria: { label: 'Auto-target when only one target is valid' }, on: { change: (e) => actions.setAutoTarget((e.target as HTMLInputElement).checked) } }),
        h('span', { class: 'setting-readout', text: 'Play instantly when exactly one target is valid' })),
      h('button', { class: 'action-button', type: 'button', text: 'Replay tutorial', on: { click: actions.replayTutorial } })),

    view.inRun && h('section', { class: 'setting-group' },
      h('h3', { text: 'RUN' }),
      h('p', { class: 'setting-help', text: `Current module: ${moduleName ?? 'unknown'}. Abandoning counts as a lost run.` }),
      abandon),
  );
}
