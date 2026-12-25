import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { t } from '../../i18n';
import { enemyText } from '../../i18n/content';
import { figure } from '../art/pictures';
import { h } from '../dom';

const ENTRANCE_MS = 2400;

/** A boss steps out in front of the board before the fight begins. Any key or press ends it. */
export class BossEntrance {
  private el: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly host: HTMLElement) {}

  get active(): boolean {
    return this.el !== null;
  }

  show(snap: CombatSnapshot): void {
    this.end();
    const boss = snap.enemies[0];
    if (!boss) return;
    this.el = h('div', { class: 'boss-entrance', role: 'status' },
      figure(boss.id, 'boss-figure'),
      h('div', { class: 'boss-lines' },
        h('span', { class: 'toast-enc-label', text: t('toast.floor', { act: snap.act + 1, floor: snap.encounterNumber, total: snap.maxEncounters, tier: ' · BOSS' }) }),
        h('span', { class: 'boss-name', text: boss.name }),
        h('span', { class: 'toast-intro-text', text: enemyText(boss.id, { archetype: boss.archetype, intro: snap.enemyIntroText }).intro })));
    this.host.appendChild(this.el);
    this.timer = setTimeout(() => this.end(), ENTRANCE_MS);
  }

  end(): void {
    clearTimeout(this.timer);
    const { el } = this;
    this.el = null;
    if (!el) return;
    el.classList.add('fading');
    setTimeout(() => el.remove(), 300);
  }
}
