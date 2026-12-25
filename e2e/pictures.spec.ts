import { expect, test, type Page } from '@playwright/test';

/**
 * Compares whole screens with the pictures in e2e/pictures/. They are drawn on the processor and without effects, so every
 * machine draws nearly the same; the tolerance is for the edges of letters. A change that is meant to be seen needs new
 * pictures: npm run pictures.
 */
test.use({ reducedMotion: 'reduce' } as object);

interface Scene { appState: string; screenId: string; draftItems: unknown[]; render: () => void; combat: { getDraftItems: () => unknown[]; openShop: () => void } }

async function compare(page: Page, name: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.03, threshold: 0.25, animations: 'disabled', timeout: 40_000 });
}

test('the screens look like their pictures', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0, fx: 'off' }, seen: ['cron-d', 'kernel-panic', 'systemd'] })));
  await page.clock.setFixedTime(new Date('2026-12-25T12:00:00Z'));
  await page.goto('./?seed=pictures');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await compare(page, 'start');
  await page.keyboard.press('b');
  await expect(page.locator('.bestiary')).toBeVisible();
  await compare(page, 'bestiary');
  await page.keyboard.press('Escape');
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await expect(page.locator('.combat-toast')).toHaveCount(0);
  await compare(page, 'fight');
  for (const state of ['draft', 'map', 'shop']) {
    await page.evaluate((next) => {
      const np = (window as unknown as { __np: Scene }).__np;
      if (next === 'draft') np.draftItems = np.combat.getDraftItems();
      if (next === 'shop') np.combat.openShop();
      np.appState = next;
      np.screenId = '';
      np.render();
    }, state);
    await compare(page, state);
  }
});
