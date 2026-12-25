import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('after the first visit the game starts without a network', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => { navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }); });
  });
  await context.setOffline(true);
  await page.goto('./?seed=offline-seed');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await expect(page.locator('.seed-input')).toHaveValue('offline-seed');
  // The pictures and the font come from the cache as well.
  await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length)).toBe(0);
  expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 20px "Barlow Condensed"'); })).toBe(true);
});
