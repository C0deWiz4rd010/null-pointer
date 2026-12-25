import type { CombatSnapshot } from '../../game/combat/CombatSystem';
import { enemyText } from '../../i18n/content';
import { t } from '../../i18n';
import { h } from '../dom';

function fadeOut(el: HTMLElement, afterMs: number, removeMs = 600): void {
  setTimeout(() => {
    el.classList.add('fading');
    setTimeout(() => el.remove(), removeMs);
  }, afterMs);
}

/** Banner announcing the enemy at the start of a fight. */
export function showCombatIntro(host: HTMLElement, snap: CombatSnapshot, source = ''): void {
  const boss = snap.enemies[0];
  const intro = boss ? enemyText(boss.id, { archetype: boss.archetype, intro: snap.enemyIntroText }).intro || snap.enemyIntroText : snap.enemyIntroText;
  const tier = snap.enemyTier === 'normal' ? '' : ` · ${snap.enemyTier.toUpperCase()}`;
  const toast = h('div', { class: 'combat-toast', role: 'status' },
    h('div', { class: 'combat-toast-inner' },
      h('span', { class: 'toast-enc-label', text: t('toast.floor', { act: snap.act + 1, floor: snap.encounterNumber, total: snap.maxEncounters, tier }) }),
      source && h('span', { class: 'toast-enc-label', text: source }),
      h('span', { class: 'toast-enemy-name', text: boss?.name ?? '???' }),
      intro && h('span', { class: 'toast-intro-text', text: intro })));
  host.appendChild(toast);
  fadeOut(toast, 2800);
}

export function showRoundBanner(host: HTMLElement, round: number): void {
  const banner = h('div', { class: 'round-banner', aria: { hidden: true } },
    h('span', { class: 'round-banner-num', text: String(round) }),
    h('span', { class: 'round-banner-label', text: t('toast.round') }));
  host.appendChild(banner);
  fadeOut(banner, 900, 500);
}

/** Short message in the same style as the combat intro. */
export function flashNotice(host: HTMLElement, title: string, body: string): void {
  const toast = h('div', { class: 'combat-toast', role: 'status' },
    h('div', { class: 'combat-toast-inner' },
      h('span', { class: 'toast-enemy-name', text: title }),
      h('span', { class: 'toast-intro-text', text: body })));
  host.appendChild(toast);
  fadeOut(toast, 1800);
}
