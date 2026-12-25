import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('the browser accepts the game as an app of its own', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cdp = await page.context().newCDPSession(page);
  const { errors, data } = await cdp.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect(JSON.parse(data ?? '{}').name).toBe('NULL_POINTER');
  const { appId } = await cdp.send('Page.getAppId');
  expect(new URL(appId ?? 'about:blank').pathname).toBe('/null-pointer/');
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Playwright's pages are private windows, where nothing can be installed.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
});

test('the start screen offers to install the game while the browser does', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await expect(page.locator('.install-app')).toHaveCount(0);
  await page.evaluate(() => {
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.title = 'asked'; } });
    window.dispatchEvent(offer);
  });
  await page.locator('.install-app').click();
  await expect(page).toHaveTitle('asked');
  await expect(page.locator('.install-app')).toHaveCount(0);
});

test('on an iPhone the start screen explains how to install the game', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1', viewport: { width: 393, height: 760 }, hasTouch: true, locale: 'en-US' });
  const page = await context.newPage();
  await page.goto('./');
  await page.locator('.install-app').click();
  await expect(page.locator('.confirm-panel')).toContainText('Add to Home Screen');
  await expect(page.locator('.confirm-panel button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.confirm-panel')).toHaveCount(0);
  await context.close();
});
