// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { BESTIARY, movesOf, usual } from '../src/game/combat/bestiary';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import { ENCOUNTERS } from '../src/game/data/encounters';
import { ENEMIES, MINIONS } from '../src/game/combat/enemies';
import { enemyDamage } from '../src/game/combat/enemyPlans';
import { ACT_SCALE, TIER_SCALE } from '../src/game/run/RunPlan';
import { t, type I18nKey } from '../src/i18n';
import { buildBestiary, firstPage } from '../src/ui/screens/bestiary';

describe('bestiary', () => {
  test('knows every enemy, with a page and at least one move in each phase', () => {
    expect(BESTIARY).toHaveLength(ENEMIES.length + MINIONS.length);
    for (const { id } of BESTIARY) {
      expect(t(`man.${id}` as I18nKey), id).not.toMatch(/^man\./);
      for (const phase of [false, true]) expect(movesOf(id, phase).length, id).toBeGreaterThan(0);
    }
  });

  test('lists every action of a pattern, and the moves of enemies with rules of their own', () => {
    for (const enemy of ENEMIES.filter((e) => e.pattern)) {
      expect(movesOf(enemy.id, false).map((m) => m.plan.label).sort()).toEqual([...new Set(enemy.pattern!.map((a) => a.label))].sort());
    }
    expect(movesOf('cron-d', false).map((m) => m.plan.label)).toEqual(expect.arrayContaining(['HOURLY', 'SCHEDULED_TASK']));
    expect(movesOf('fork-bomb', false).map((m) => m.plan.label)).toEqual(expect.arrayContaining(['DETONATE', 'FORK']));
  });

  test('names the HP and the damage of a real fight in the act where the enemy first appears', () => {
    for (const encounter of ENCOUNTERS) {
      const [leader] = encounter.members;
      const { act, hp } = usual(leader.id);
      if (encounter.acts[0] !== act || leader.hp !== undefined || leader.dmg !== undefined) continue;
      const c = new CombatSystem({ seed: 'man' });
      const state = c.capture();
      const floor = state.run.plan.findIndex((f) => f.act === act && f.actFloor > 0);
      state.run.floorIndex = floor - 1;
      state.run.plan[floor].nodes = [{ ...state.run.plan[floor].nodes[0], type: encounter.tier === 'normal' ? 'fight' : encounter.tier, enemyId: leader.id, encounterId: encounter.id }];
      state.run.plan[floor - 1].nodes.forEach((n) => { (n as { next?: number[] }).next = [0]; });
      c.load(state);
      c.enterNode(0);
      const snap = c.snapshot();
      expect(snap.enemies[0].id).toBe(leader.id);
      expect(hp, leader.id).toBe(snap.enemies[0].maxHp);
      const intent = snap.intents.find((i) => i.uid === snap.enemies[0].uid)!;
      const damage = (steps: readonly { type: string; damage?: number }[]) => steps.find((s) => s.type === 'attack')?.damage;
      const move = movesOf(leader.id, false).find((m) => m.plan.label === intent.label);
      if (move && damage(intent.steps) !== undefined) expect(damage(move.plan.steps), `${leader.id} ${intent.label}`).toBe(damage(intent.steps));
    }
    expect(usual('systemd').act).toBe(1);
    expect(usual('kernel-panic').act).toBe(2);
  });

  test('small enemies have a second phase as well', () => {
    const el = buildBestiary({ seen: ['proc-leak'], chosen: 'proc-leak' }, { choose: () => undefined, close: () => undefined });
    expect(el.querySelectorAll('.beast-moves')).toHaveLength(2);
    const [first, second] = [...el.querySelectorAll('.beast-moves')].map((list) => Number(/\d+/.exec(list.querySelector('span')!.textContent!)![0]));
    expect(second).toBeGreaterThan(first);
  });

  test('its close button names its own key', () => {
    const el = buildBestiary({ seen: [], chosen: 'cron-d' }, { choose: () => undefined, close: () => undefined });
    expect(el.querySelector('.deck-viewer-header kbd')?.textContent).toMatch(/^B/);
  });

  test('a growing blow is followed up to its limit', () => {
    const most = (phase: boolean) => movesOf('kernel-panic', phase).find((m) => m.plan.label === 'ESCALATE')!.most;
    expect(most(false)).toBe(enemyDamage(14, false, ACT_SCALE[2].dmg * TIER_SCALE.boss.dmg));
    expect(most(true)).toBe(enemyDamage(22, false, ACT_SCALE[2].dmg * TIER_SCALE.boss.dmg));
  });

  test('a blow that grows from round to round shows how far', () => {
    const escalate = movesOf('kernel-panic', false).find((m) => m.plan.label === 'ESCALATE')!;
    const first = escalate.plan.steps.find((s) => s.type === 'attack')!;
    expect(escalate.most).toBeGreaterThan(first.type === 'attack' ? first.damage : Infinity);
  });

  test('enemies the player has not met stay shadows', () => {
    const choose = vi.fn();
    const el = buildBestiary({ seen: ['cron-d'], chosen: 'cron-d' }, { choose, close: () => undefined });
    const entries = [...el.querySelectorAll<HTMLButtonElement>('.beast')];
    expect(entries.filter((e) => !e.classList.contains('is-unknown'))).toHaveLength(1);
    expect(el.textContent).not.toContain('systemd');
    expect(el.querySelector('.beast-page')?.textContent).toContain('SCHEDULED_TASK');
    const hidden = buildBestiary({ seen: ['cron-d'], chosen: 'systemd' }, { choose, close: () => undefined });
    expect(hidden.textContent).not.toContain('START_UNIT');
    entries.at(-1)!.click();
    expect(choose).toHaveBeenCalledWith(BESTIARY.at(-1)!.id);
  });

  test('opens on a page the player knows', () => {
    expect(firstPage(['dockerd'])).toBe('dockerd');
    expect(firstPage([])).toBe(BESTIARY[0].id);
  });
});
