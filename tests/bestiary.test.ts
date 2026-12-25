// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { BESTIARY, movesOf } from '../src/game/combat/bestiary';
import { ENEMIES, MINIONS } from '../src/game/combat/enemies';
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
