import type { GameEvent } from '../../game/data/events';
import { h } from '../dom';
import { CHOICE_KEYS, type KeyMap, type Screen } from './types';

export function buildEventScreen(event: GameEvent, cycles: number, choose: (index: number) => void): Screen {
  const choices = event.choices.map((choice, idx) => {
    const affordable = choice.requiresCycles === undefined || cycles >= choice.requiresCycles;
    return h('button', {
      class: `event-choice${affordable ? '' : ' unaffordable'}`,
      type: 'button',
      disabled: !affordable,
      aria: { label: `${choice.key}: ${choice.label}. ${choice.sub}${affordable ? '' : ' Not enough cycles.'}`, keyshortcuts: choice.key },
      on: { click: () => choose(idx) },
    },
      h('div', { class: 'event-choice-key', text: choice.key, aria: { hidden: true } }),
      h('div', null,
        h('div', { class: 'event-choice-label', text: choice.label }),
        h('div', { class: 'event-choice-sub', text: choice.sub })));
  });

  const el = h('div', { class: 'outcome-screen event-screen' },
    h('div', null,
      h('div', { class: 'event-prompt', text: event.prompt }),
      h('div', { class: 'event-title', id: 'screen-title', text: event.title })),
    h('div', { class: 'event-body', text: event.body }),
    h('div', { class: 'event-choices' }, ...choices),
    h('p', { class: 'outcome-subtitle', text: `⚙ ${cycles} cycles · Press [A] [B] [C] to choose.` }),
  );

  const keys: KeyMap = {};
  event.choices.forEach((_, idx) => { keys[CHOICE_KEYS[idx]] = () => choose(idx); });
  return { el, keys };
}
