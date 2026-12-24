import { t, type I18nKey } from '../i18n';
import { withKeys } from './art/pictures';
import { h, setChildren } from './dom';

export type TutorialEvent = 'cardSelected' | 'cardPlayed' | 'stepped' | 'turnEnded';

export interface TutorialStep {
  /** Text lives in the i18n dictionaries under `tut.<id>.title` and `tut.<id>.body`. Styles place the note by `data-step`. */
  id: string;
  /** On touch screens `tut.<id>.touch` replaces the body. */
  touch?: boolean;
  /** CSS selector of the element to spotlight. */
  anchor?: string;
  /** The step also advances by itself when this happens. */
  advanceOn?: TutorialEvent;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { id: 'goal', anchor: '.board-shell' },
  { id: 'board', touch: true, anchor: '.board-shell' },
  { id: 'stats', anchor: '[data-role="hud"] .stat-card' },
  { id: 'cpu', anchor: '.cpu-chip' },
  { id: 'intent', anchor: '.overlay-top' },
  { id: 'step', touch: true, anchor: '.board-shell', advanceOn: 'stepped' },
  { id: 'hand', touch: true, anchor: '.hand-grid' },
  { id: 'target', touch: true, anchor: '.hand-grid', advanceOn: 'cardSelected' },
  { id: 'play', touch: true, anchor: '.board-shell', advanceOn: 'cardPlayed' },
  { id: 'end', touch: true, anchor: '.end-turn', advanceOn: 'turnEnded' },
  { id: 'run', touch: true },
];

const onTouch = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** Index of the step after `current` when `event` happens (unchanged if the step does not wait for it). */
export function stepAfterEvent(current: number, event: TutorialEvent, steps: readonly TutorialStep[] = TUTORIAL_STEPS): number {
  return steps[current]?.advanceOn === event ? current + 1 : current;
}

/**
 * Guided first-fight tour. A non-blocking panel with Next / Skip; it spotlights one element per
 * step and also advances when the player does the thing it just explained.
 */
export class Tutorial {
  readonly el: HTMLElement;
  private index = 0;
  private running = false;
  private highlighted: Element | null = null;

  constructor(private readonly onFinish: (completed: boolean) => void, private readonly steps: readonly TutorialStep[] = TUTORIAL_STEPS) {
    this.el = h('aside', { class: 'tutorial-panel hidden', role: 'region', aria: { label: 'Tutorial', live: 'polite' } });
  }

  get active(): boolean {
    return this.running;
  }

  get stepIndex(): number {
    return this.index;
  }

  start(): void {
    this.running = true;
    this.index = 0;
    this.render();
  }

  notify(event: TutorialEvent): void {
    if (!this.running) return;
    const next = stepAfterEvent(this.index, event, this.steps);
    if (next !== this.index) this.goTo(next);
  }

  next(): void {
    this.goTo(this.index + 1);
  }

  skip(): void {
    this.finish(false);
  }

  /** Re-applies the spotlight (the board re-renders and replaces elements). */
  refresh(): void {
    if (this.running) this.highlight();
  }

  /** Re-renders the current step, e.g. after a language change. */
  relocalize(): void {
    if (this.running) this.render();
  }

  private goTo(index: number): void {
    if (index >= this.steps.length) {
      this.finish(true);
      return;
    }
    this.index = index;
    this.render();
  }

  private finish(completed: boolean): void {
    this.running = false;
    this.clearHighlight();
    this.el.classList.add('hidden');
    setChildren(this.el);
    this.onFinish(completed);
  }

  private render(): void {
    const step = this.steps[this.index];
    const last = this.index === this.steps.length - 1;
    this.el.classList.remove('hidden');
    this.el.dataset.step = step.id;
    setChildren(
      this.el,
      h('div', { class: 'tutorial-count', text: t('tut.count', { n: this.index + 1, total: this.steps.length }) }),
      h('h3', { class: 'tutorial-title', text: t(`tut.${step.id}.title` as I18nKey) }),
      h('p', { class: 'tutorial-body' }, ...withKeys(t(`tut.${step.id}.${step.touch && onTouch() ? 'touch' : 'body'}` as I18nKey))),
      h('div', { class: 'tutorial-actions' },
        h('button', { class: 'action-button', type: 'button', text: t('tut.skip'), on: { click: () => this.skip() } }),
        h('button', { class: 'action-button primary', type: 'button', text: last ? t('tut.finish') : step.advanceOn ? t('tut.nextTry') : t('tut.next'), on: { click: () => this.next() } })),
    );
    this.highlight();
  }

  private highlight(): void {
    this.clearHighlight();
    const selector = this.steps[this.index]?.anchor;
    if (!selector) return;
    const target = document.querySelector(selector);
    if (target) {
      target.classList.add('tutorial-highlight');
      this.highlighted = target;
    }
  }

  private clearHighlight(): void {
    this.highlighted?.classList.remove('tutorial-highlight');
    this.highlighted = null;
    document.querySelectorAll('.tutorial-highlight').forEach((el) => el.classList.remove('tutorial-highlight'));
  }
}
