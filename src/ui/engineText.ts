import type { LockReason } from '../game/combat/CombatSystem';
import type { EnemyPlan, PlanStep } from '../game/combat/enemyPlans';
import type { StatusKind } from '../game/cards/types';
import { t, type I18nKey } from '../i18n';
import type { GlossaryKey } from './glossary';

/** Puts what the engine reports as data into words of the active language. */

export const STATUS_GLOSS: Record<StatusKind, GlossaryKey> = {
  burn: 'burn',
  root: 'root',
  vulnerable: 'vulnerable',
  regen: 'regen',
  shieldBreak: 'shieldbreak',
};

/** The name the cards and the glossary use for a status. */
export function statusName(kind: StatusKind): string {
  return t(`gl.${STATUS_GLOSS[kind]}.title` as I18nKey);
}

/** "2", or "1–3" for a real range. */
export const rangeText = (min: number, max: number): string => (min === max ? String(min) : `${min}–${max}`);

/** Why a card or ability is locked; empty if it is not. */
export function reasonText(reason: LockReason | null | undefined): string {
  if (!reason) return '';
  if (reason.code === 'range') return t('why.range', { range: rangeText(reason.min, reason.max) });
  return t(`why.${reason.code}`, 'need' in reason ? { need: reason.need } : undefined);
}

function stepText(step: PlanStep): string {
  switch (step.type) {
    case 'attack': return step.hits > 1 ? t('plan.attacks', { hits: step.hits, n: step.damage }) : t('plan.attack', { n: step.damage });
    case 'status': return `${statusName(step.status)} ${step.value}`;
    case 'armor': return step.denied ? t('plan.armorDenied', { status: statusName('shieldBreak') }) : t('plan.armor', { n: step.amount });
    case 'heal': return t('plan.heal', { n: step.amount });
    default: return t(`plan.${step.type}`);
  }
}

/** Plans without steps that still need a word. */
const EMPTY: Partial<Record<string, I18nKey>> = { ROOTED: 'plan.rooted', HALTED: 'plan.halted' };

/** What an enemy announces, e.g. "EXEC: 8 damage · follows you, reach 2". The name of the action stays English. */
export function describePlan({ label, steps, aim, starved }: EnemyPlan): string {
  const empty = EMPTY[label] ?? (starved ? 'plan.fizzles' : null);
  if (steps.length === 0) return empty ? `${label}: ${t(empty)}` : label;
  return [
    `${label}: ${steps.map((s) => (label === 'HEEL' && s.type === 'advance' ? t('plan.heel') : stepText(s))).join(' + ')}`,
    aim && (aim.mode === 'chase' ? t('plan.chase', { n: aim.range + 1 }) : t(`plan.aim.${aim.shape}`)),
    starved && t('plan.starved'),
  ].filter(Boolean).join(' · ');
}
