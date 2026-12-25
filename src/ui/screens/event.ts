import { CACHE_EVENT, type GameEvent } from '../../game/data/events';
import { eventText } from '../../i18n/content';
import { t } from '../../i18n';
import { figure, withKeys } from '../art/pictures';
import { h } from '../dom';
import { CHOICE_KEYS, type KeyMap, type Screen } from './types';

export function buildEventScreen(event: GameEvent, cycles: number, choose: (index: number) => void): Screen {
  const text = eventText(event);
  const choices = event.choices.map((choice, idx) => {
    const affordable = choice.requiresCycles === undefined || cycles >= choice.requiresCycles;
    const label = text.choices[idx]?.label ?? choice.label;
    const sub = text.choices[idx]?.sub ?? choice.sub;
    return h('button', {
      class: `event-choice${affordable ? '' : ' unaffordable'}`,
      type: 'button',
      disabled: !affordable,
      aria: { label: `${choice.key}: ${label}. ${sub}${affordable ? '' : ` ${t('event.notEnough')}`}`, keyshortcuts: choice.key },
      on: { click: () => choose(idx) },
    },
      h('div', { class: 'event-choice-key', text: choice.key, aria: { hidden: true } }),
      h('div', null,
        h('div', { class: 'event-choice-label', text: label }),
        h('div', { class: 'event-choice-sub', text: sub })));
  });

  const el = h('div', { class: 'outcome-screen event-screen' },
    figure(event.id === CACHE_EVENT.id ? 'prop-cache' : 'prop-event', 'place'),
    h('div', { class: 'printout' },
      h('div', { class: 'event-prompt', text: text.prompt }),
      h('h2', { class: 'event-title', id: 'screen-title', text: event.title }),
      h('div', { class: 'event-body', text: text.body }),
      h('div', { class: 'event-choices' }, ...choices)),
    h('p', { class: 'outcome-subtitle' }, ...withKeys(t('event.footer', { cycles }))),
  );

  const keys: KeyMap = {};
  event.choices.forEach((_, idx) => { keys[CHOICE_KEYS[idx]] = () => choose(idx); });
  return { el, keys };
}
