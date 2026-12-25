import { expect, test, type Page } from '@playwright/test';

interface Scene {
  appState: string;
  screenId: string;
  draftItems: unknown[];
  currentEvent: unknown;
  setSpeed: (n: number) => void;
  render: () => void;
  openModal: (kind: string) => void;
  closeModal: () => void;
  beginCombat: () => void;
  renderer: { app: { stage: { children: unknown[] }; ticker: { update: (now: number) => void } } };
  combat: { getDraftItems: () => unknown[]; openShop: () => void; reset: () => void };
}
interface Data { GAME_EVENTS: unknown[] }

async function begin(page: Page, settings: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((s) => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, speed: 0, ...s }, seen: ['cron-d', 'dockerd'] })), settings);
  await page.goto('./?seed=quality');
  await expect(page.locator('.module-card')).toHaveCount(5);
}

async function fight(page: Page): Promise<void> {
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
}

const show = (page: Page, state: string) => page.evaluate((next) => {
  const { __np: np, __npData: data } = window as unknown as { __np: Scene; __npData: Data };
  if (next === 'draft') np.draftItems = np.combat.getDraftItems();
  if (next === 'event') [np.currentEvent] = data.GAME_EVENTS;
  if (next === 'shop') np.combat.openShop();
  np.appState = next;
  np.screenId = '';
  np.render();
}, state);

/** Controls a screen reader would call just "button", and pictures without a word about them. */
const nameless = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, input, select, a[href], [role="button"], [tabindex="0"], img, canvas')]
  .filter((el) => el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"], [inert]') && !(el instanceof HTMLImageElement && el.alt === ''))
  .filter((el) => {
    const label = el.getAttribute('aria-label') ?? (el.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join('');
    const words = label || el.textContent || (el as HTMLImageElement).alt || (el as HTMLInputElement).labels?.[0]?.textContent || el.getAttribute('title');
    return !words?.trim();
  }).map((el) => el.outerHTML.slice(0, 120)));

test('every control and picture has a name, on every screen', async ({ page }) => {
  await begin(page, { fx: 'low' });
  expect(await nameless(page), 'start').toEqual([]);
  for (const kind of ['bestiary', 'settings', 'help']) {
    await page.evaluate((k) => (window as unknown as { __np: Scene }).__np.openModal(k), kind);
    expect(await nameless(page), kind).toEqual([]);
    await page.keyboard.press('Escape');
  }
  await fight(page);
  expect(await nameless(page), 'combat').toEqual([]);
  for (const state of ['draft', 'map', 'event', 'rest', 'shop', 'gameover', 'victory']) {
    await show(page, state);
    expect(await nameless(page), state).toEqual([]);
    const dialog = page.locator('.outcome-overlay');
    await expect(dialog).toHaveAttribute('role', 'dialog');
    expect(await dialog.evaluate((el) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent?.trim()), state).toBeTruthy();
    expect(await page.evaluate(() => document.querySelector('.outcome-overlay')?.contains(document.activeElement)), state).toBe(true);
  }
});

test('nothing moves by itself for players who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await begin(page, { speed: 1 });
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 50).map((a) => (a as CSSAnimation).animationName ?? 'transition'));
  expect(await moving(), 'start').toEqual([]);
  await fight(page);
  expect(await moving(), 'combat').toEqual([]);
  for (const state of ['draft', 'map', 'shop', 'victory']) {
    await show(page, state);
    expect(await moving(), state).toEqual([]);
  }
});

test('a scene stays small, however many fights came before', async ({ page }) => {
  await begin(page, { fx: 'low' });
  await fight(page);
  const count = () => page.evaluate(() => {
    const np = (window as unknown as { __np: Scene }).__np;
    const all = (node: { children?: unknown[] }): number => 1 + (node.children ?? []).reduce<number>((n, c) => n + all(c as { children?: unknown[] }), 0);
    return { scene: all(np.renderer.app.stage), dom: document.querySelectorAll('*').length };
  });
  const again = () => page.evaluate(() => { const np = (window as unknown as { __np: Scene }).__np; np.combat.reset(); np.beginCombat(); });
  await again();
  await page.waitForTimeout(1500);
  const before = await count();
  for (let i = 0; i < 12; i += 1) await again();
  // Announcements of the new fights take a few seconds to go.
  await expect.poll(async () => (await count()).dom).toBeLessThanOrEqual(before.dom * 1.1);
  const after = await count();
  expect(before.scene).toBeLessThan(900);
  expect(before.dom).toBeLessThan(1500);
  expect(after.scene).toBeLessThanOrEqual(before.scene * 1.3);
});
