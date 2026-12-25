import type { Lesson, LessonAnchor, LessonState } from '../game/tutorial/lessons';
import { t, type I18nKey } from '../i18n';
import { icon, withKeys } from './art/pictures';
import { h, setChildren } from './dom';

export interface LessonView {
  lesson: Lesson;
  index: number;
  total: number;
  state: LessonState;
  anchor: LessonAnchor;
}

export interface LessonActions {
  next: () => void;
  retry: () => void;
  leave: () => void;
}

const ANCHORS: Record<LessonAnchor, string> = {
  board: '.board-shell',
  hand: '.hand-grid',
  endTurn: '.end-turn',
  ability: '.ability-button',
};

const onTouch = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** The note beside a lesson: what to do, and once it is done what it was good for. */
export class LessonPanel {
  readonly el = h('aside', { class: 'tutorial-panel hidden', role: 'region', aria: { label: 'Tutorial', live: 'polite' } });
  private shown = '';

  constructor(private readonly actions: LessonActions) {}

  /** Call it after every render: the board replaces its elements, and the spotlight goes with them. */
  show(view: LessonView): void {
    const key = `${view.index}:${view.state}`;
    if (key !== this.shown) {
      this.shown = key;
      this.fill(view);
    }
    this.highlight(view.state === 'playing' ? ANCHORS[view.anchor] : null);
  }

  hide(): void {
    this.shown = '';
    this.highlight(null);
    this.el.classList.add('hidden');
    setChildren(this.el);
  }

  /** The next `show` writes the texts anew, e.g. in another language. */
  relocalize(): void {
    this.shown = '';
  }

  private fill({ lesson, index, total, state }: LessonView): void {
    const last = index === total - 1;
    const text = (part: string) => t(`les.${lesson.id}.${part}` as I18nKey);
    const [label, act] = state === 'done' ? [t(last ? 'les.finish' : 'les.next'), this.actions.next] : [t('les.retry'), this.actions.retry];
    const main = h('button', { class: `action-button${state === 'playing' ? ' retry' : ' primary'}`, type: 'button', text: label, on: { click: act } });
    this.el.dataset.step = lesson.id;
    this.el.dataset.state = state;
    this.el.classList.remove('hidden');
    const body = h('p', { class: 'tutorial-body' }, ...withKeys(text(state === 'playing' ? (onTouch() ? 'touch' : 'body') : state)));
    // Fades out at the foot as long as there is more to read.
    const fade = () => { body.classList.toggle('has-more', body.scrollTop + body.clientHeight < body.scrollHeight - 4); };
    body.addEventListener('scroll', fade, { passive: true });
    setChildren(
      this.el,
      h('div', { class: 'tutorial-count' }, t('les.count', { n: index + 1, total }), state === 'done' && icon('check')),
      h('h3', { class: 'tutorial-title', text: text('title') }),
      body,
      h('div', { class: 'tutorial-actions' },
        !(last && state === 'done') && h('button', { class: 'action-button leave', type: 'button', text: t('les.skip'), on: { click: this.actions.leave } }),
        main),
    );
    fade();
    if (state !== 'playing') main.focus({ preventScroll: true });
  }

  private highlight(selector: string | null): void {
    document.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
    if (selector) document.querySelector(selector)?.classList.add('tutorial-highlight');
  }
}
