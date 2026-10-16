import { h, setChildren } from './dom';

export type TutorialEvent = 'cardSelected' | 'cardPlayed' | 'turnEnded';

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  /** CSS selector of the element to spotlight. */
  anchor?: string;
  /** The step also advances by itself when this happens. */
  advanceOn?: TutorialEvent;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'goal',
    title: 'Welcome, process',
    body: 'You are a rogue kernel module. Defeat every enemy on the hex board before your HP reaches zero. A run has 3 acts; each ends with a boss.',
    anchor: '.board-shell',
  },
  {
    id: 'board',
    title: 'The hex board',
    body: 'You are the green marker at the bottom. Enemies are magenta. Coloured hexes are field zones with special rules — hover them to read what they do.',
    anchor: '.board-shell',
  },
  {
    id: 'stats',
    title: 'HP, armor and CPU',
    body: 'HP is your life. Armor soaks damage first and resets every round. CPU is the energy you spend on cards; it refills each round.',
    anchor: '[data-role="hud"] .stat-card',
  },
  {
    id: 'intent',
    title: 'Read the enemy',
    body: 'Enemies announce their next move here. A red dashed line on the board means an attack is coming, yellow means a debuff. Plan around it.',
    anchor: '.overlay-top',
  },
  {
    id: 'hand',
    title: 'Your hand',
    body: 'Each card shows its CPU cost, what it does and a damage preview. Press [1]–[5] or click a card. Underlined words explain themselves on hover.',
    anchor: '.hand-grid',
  },
  {
    id: 'target',
    title: 'Select and aim',
    body: 'Pick a card that needs a target — highlighted hexes show where it can go. Click one to play it. [Esc] or Cancel backs out.',
    anchor: '.hand-grid',
    advanceOn: 'cardSelected',
  },
  {
    id: 'play',
    title: 'Play it',
    body: 'Click a highlighted hex (or play a card without a target) to resolve it. Chain several cards while you have CPU.',
    anchor: '.board-shell',
    advanceOn: 'cardPlayed',
  },
  {
    id: 'end',
    title: 'End your turn',
    body: 'When you are out of CPU or ideas, end the turn with [E]. The enemy acts, then everything refills.',
    anchor: '.hand-actions .primary',
    advanceOn: 'turnEnded',
  },
  {
    id: 'run',
    title: 'The run',
    body: 'After each fight: draft a card, then choose a route — fights, elites, events, rest stops and the Black Market. Spend cycles wisely. Press [?] any time for shortcuts and [O] for settings. Good luck!',
  },
];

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
    setChildren(
      this.el,
      h('div', { class: 'tutorial-count', text: `TUTORIAL ${this.index + 1}/${this.steps.length}` }),
      h('h3', { class: 'tutorial-title', text: step.title }),
      h('p', { class: 'tutorial-body', text: step.body }),
      h('div', { class: 'tutorial-actions' },
        h('button', { class: 'action-button', type: 'button', text: 'Skip tutorial', on: { click: () => this.skip() } }),
        h('button', { class: 'action-button primary', type: 'button', text: last ? 'Finish' : step.advanceOn ? 'Next (or just try it)' : 'Next', on: { click: () => this.next() } })),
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
