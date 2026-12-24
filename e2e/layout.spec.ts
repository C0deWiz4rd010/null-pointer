import { expect, test, type Page } from '@playwright/test';

/** Starts a run without the tutorial, at the given text size and language. */
async function startFight(page: Page, settings: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((s) => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0, ...s } })), settings);
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
}

const CONTROLS = '.end-turn, .undo-button, .deck-button, .log-button, .ability-button, .cpu-chip, .stat-body, .intent, .boot .icon-button';

/** Fight controls that leave the window or that something else covers. */
const hidden = (page: Page) => page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].flatMap((el) => {
  const box = el.getBoundingClientRect();
  if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) return [`${el.className} leaves the window`];
  if (!el.matches('button')) return [];
  const over = [0.15, 0.5, 0.85].map((x) => document.elementFromPoint(box.left + box.width * x, box.top + box.height / 2));
  return over.every((o) => o && el.contains(o)) ? [] : [`${el.className} is covered`];
}), CONTROLS);

const DESKTOP = [[1440, 900], [1366, 768], [1280, 720], [1024, 768]];
const PHONE = [[393, 852], [360, 640], [320, 640], [740, 360]];

test('every fight control is visible in all common window sizes', async ({ page, isMobile }) => {
  await startFight(page, { lang: 'de' });
  for (const [width, height] of isMobile ? PHONE : DESKTOP) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => hidden(page), `${width}x${height}`).toEqual([]);
  }
});

test('the text and the note at the foot of a card are never cut off', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'on a desktop a card rises when it is pointed at');
  for (const textScale of [1, 1.5]) {
    await startFight(page, { lang: 'de', textScale });
    const cut = await page.$$eval('.hand-grid .card', (cards) => cards.flatMap((card) => {
      const foot = card.querySelector<HTMLElement>('.card-foot')!;
      return foot.offsetTop + foot.offsetHeight > (card as HTMLElement).offsetHeight ? [card.textContent] : [];
    }));
    expect(cut, `text size ${textScale}`).toEqual([]);
  }
});

test('tabbing through the fight does not move the screen', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await startFight(page);
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab');
    expect(await page.$eval('.shell', (el) => el.scrollTop)).toBe(0);
  }
});

test('the log opens with a key, says so, and closes with Escape', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await startFight(page);
  const button = page.locator('.log-button');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('l');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('a dialog opens at its top, and a setting keeps the focus where it was', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await page.setViewportSize({ width: 1280, height: 720 });
  await startFight(page);
  await page.keyboard.press('d');
  await page.locator('.modal-overlay').evaluate((el) => { el.scrollTop = 400; });
  await page.keyboard.press('Escape');
  await page.keyboard.press('o');
  expect(await page.$eval('.modal-overlay', (el) => el.scrollTop)).toBe(0);
  const low = page.locator('.modal-overlay').getByRole('radio', { name: 'Low' });
  await low.focus();
  await page.keyboard.press('Enter');
  await expect(low).toBeFocused();
});

test('by touch, the first tap on a hex shows what the card does and the second plays it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await startFight(page);
  const spot = await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { snapshot: () => { ability: { targets: unknown[] } } }; renderer: { hexToClient: (h: unknown) => { x: number; y: number } } } }).__np;
    return np.renderer.hexToClient(np.combat.snapshot().ability.targets[0]);
  });
  const uses = () => page.evaluate(() => (window as unknown as { __np: { combat: { snapshot: () => { drops: unknown[] } } } }).__np.combat.snapshot().drops.length);
  await page.locator('.ability-button').tap();
  await page.touchscreen.tap(spot.x, spot.y);
  await expect(page.locator('#np-tooltip')).toBeVisible();
  expect(await uses()).toBe(0);
  await page.touchscreen.tap(spot.x, spot.y);
  await expect.poll(uses).toBe(1);
});

interface Np {
  combat: { snapshot: () => { player: { position: { q: number; r: number } }; stepTargets: unknown[]; selectedModuleId: string; hand: { name: string }[] } };
  renderer: { hexToClient: (h: unknown) => { x: number; y: number } };
}

test('by touch, a step also shows its price first', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await startFight(page);
  const spot = await page.evaluate(() => { const np = (window as unknown as { __np: Np }).__np; return np.renderer.hexToClient(np.combat.snapshot().stepTargets[0]); });
  const place = () => page.evaluate(() => { const { q, r } = (window as unknown as { __np: Np }).__np.combat.snapshot().player.position; return `${q},${r}`; });
  await page.touchscreen.tap(spot.x, spot.y);
  await expect(page.locator('#np-tooltip')).toBeVisible();
  expect(await place()).toBe('0,2');
  await page.touchscreen.tap(spot.x, spot.y);
  await expect.poll(place).not.toBe('0,2');
});

test('only the first of several impatient module picks starts a run', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0 } })));
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.evaluate(() => {
    const [first, second] = document.querySelectorAll<HTMLElement>('.module-card');
    for (const card of [first, first, second]) card.click();
  });
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  const { module, engine } = await page.evaluate(() => {
    const snap = (window as unknown as { __np: Np }).__np.combat.snapshot();
    return { module: snap.selectedModuleId, engine: snap.hand.map((c) => c.name) };
  });
  expect(module).toBe('netfilter');
  expect(await page.locator('.hand-grid .card-name').allTextContents()).toEqual(engine);
});

test('a raised card shows its whole text on a phone held sideways', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await page.setViewportSize({ width: 667, height: 375 });
  for (const textScale of [1, 1.5]) {
    await startFight(page, { lang: 'de', textScale });
    const cards = page.locator('.hand-grid .card');
    for (let i = 0; i < 5; i += 1) {
      const cut = await cards.nth(i).evaluate((el) => {
        el.classList.add('selected');
        const foot = el.querySelector<HTMLElement>('.card-foot')!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        el.classList.remove('selected');
        return foot.bottom > innerHeight || foot.bottom > box.bottom + 1 || box.top < 0;
      });
      expect(cut, `card ${i}, text ${textScale}`).toBe(false);
    }
  }
});
