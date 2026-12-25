import { expect, test, type Page } from '@playwright/test';

/** The parts of the app these tests reach for through the dev hook. */
interface Np {
  appState: string;
  screenId: string;
  cardPick: { scroll: number } | null;
  draftItems: Array<{ kind: string }>;
  currentEvent: unknown;
  setSpeed: (speed: number) => void;
  setLanguage: (lang: string) => void;
  render: () => void;
  pickEventChoice: (index: number) => void;
  combat: {
    enemies: Array<{ hp: number }>;
    endTurn: () => void;
    addCycles: (n: number) => void;
    openShop: () => void;
    getDraftItems: () => Array<{ kind: string }>;
    addCardToDeck: (card: unknown) => void;
    snapshot: () => { cycles: number; deckContents: Array<{ id: string }>; player: { hp: number }; relics: unknown[] };
  };
}
declare global {
  interface Window { __np: Np; __npData: { RELIC_LIBRARY: Window['relics']; GAME_EVENTS: Window['events']; CARD_LIBRARY: Window['library'] }; show: (state: string) => void; relics: Array<{ tier: string }>; events: Array<{ id: string }>; library: Array<{ id: string; module?: string }> }
}

/** Starts a run and opens screens between two fights without playing up to them. */
async function begin(page: Page, lang = 'en'): Promise<void> {
  await page.addInitScript((l) => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, fx: 'low', speed: 0, lang: l } })), lang);
  await page.goto('./?seed=rewards');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await page.evaluate(() => {
    window.relics = window.__npData.RELIC_LIBRARY;
    window.events = window.__npData.GAME_EVENTS;
    window.library = window.__npData.CARD_LIBRARY;
    window.show = (state) => { window.__np.appState = state; window.__np.screenId = ''; window.__np.render(); };
  });
}

const showEvent = (page: Page, id: string) => page.evaluate((e) => { window.__np.currentEvent = window.events.find((x) => x.id === e); window.show('event'); }, id);

async function winFight(page: Page): Promise<void> {
  await page.evaluate(() => { const np = window.__np; np.combat.enemies.forEach((e) => { e.hp = 0; }); np.combat.endTurn(); np.render(); });
}

const showBossReward = (page: Page) => page.evaluate(() => {
  const relics = window.relics.filter((r) => r.tier === 'boss').slice(0, 3).map((relic) => ({ kind: 'relic', relic }));
  window.__np.draftItems = [...window.__np.combat.getDraftItems().filter((i) => i.kind === 'card').slice(0, 2), ...relics];
  window.show('draft');
});

test('a rest upgrades one card and then goes on', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => window.show('rest'));
  await page.keyboard.press('b');
  await page.locator('.pick-screen .draft-card').first().click();
  await page.keyboard.press('c');
  await expect(page.locator('.map-screen')).toBeVisible();
  expect(await page.evaluate(() => window.__np.combat.snapshot().deckContents.filter((c) => c.id.endsWith('+')).length)).toBe(1);
});

test('what was open in an abandoned run does not come back in the next one', async ({ page }) => {
  await begin(page);
  await showEvent(page, 'rootkit');
  await page.keyboard.press('a');
  await expect(page.locator('.reveal-screen')).toBeVisible();
  await page.keyboard.press('o');
  const abandon = page.locator('.settings-panel .danger');
  await abandon.click();
  await abandon.click();
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await winFight(page);
  await expect(page.locator('.draft-screen')).toBeVisible();
});

test('the result of an event is saved before it is shown', async ({ page }) => {
  await begin(page);
  await showEvent(page, 'rootkit');
  await page.keyboard.press('a');
  await expect(page.locator('.reveal-screen')).toBeVisible();
  const { hp, relics } = await page.evaluate(() => { const s = window.__np.combat.snapshot(); return { hp: s.player.hp, relics: s.relics.length }; });
  await page.reload();
  await page.keyboard.press('c');
  await expect(page.locator('.map-screen')).toBeVisible();
  expect(await page.evaluate(() => { const s = window.__np.combat.snapshot(); return { hp: s.player.hp, relics: s.relics.length }; })).toEqual({ hp, relics });
});

test('the results of an event are read out', async ({ page }) => {
  await begin(page);
  await showEvent(page, 'rootkit');
  await page.keyboard.press('a');
  await expect(page.locator('.sr-only[role="status"]')).toContainText(/Installed: .+HP/);
});

test('a double click takes one part of a boss reward, not a card nobody has seen', async ({ page }) => {
  await begin(page);
  await showBossReward(page);
  const relic = await page.locator('.relic-card').nth(1).boundingBox();
  await page.mouse.dblclick(relic!.x + relic!.width * 0.25, relic!.y + relic!.height / 2, { delay: 20 });
  await expect(page.locator('.draft-screen .draft-option')).toHaveCount(2);
  expect(await page.evaluate(() => window.__np.combat.snapshot().deckContents.length)).toBe(10);
});

test('a double click is one even if its second half comes late', async ({ page }) => {
  await begin(page);
  await showBossReward(page);
  await page.locator('.relic-card').nth(1).click();
  await expect(page.locator('.draft-screen .draft-option')).toHaveCount(2);
  await page.waitForTimeout(500);
  const click = (detail: number) => page.locator('.draft-screen .draft-card').first().evaluate((el, n) => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: n })); }, detail);
  await click(2);
  await expect(page.locator('.draft-screen .draft-option')).toHaveCount(2);
  await click(1);
  await expect(page.locator('.draft-screen')).toHaveCount(0);
});

test('a double click on a button never reaches the next screen', async ({ page }) => {
  await begin(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await showBossReward(page);
  await page.keyboard.press('s'); // the relics
  await expect(page.locator('.draft-option')).not.toHaveCount(0);
  await page.waitForTimeout(400);
  await page.locator('.draft-skip').dblclick({ delay: 20 });
  await page.waitForTimeout(400);
  await expect(page.locator('.map-screen')).toBeVisible();
});

test('the cards of a boss can be drawn again once the relics are settled', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => window.__np.combat.addCycles(100));
  await showBossReward(page);
  await expect(page.locator('.draft-reroll')).toHaveCount(0);
  await page.keyboard.press('s');
  await expect(page.locator('.draft-option')).not.toHaveCount(0);
  const { cycles } = await page.evaluate(() => window.__np.combat.snapshot());
  await page.keyboard.press('r');
  await expect(page.locator('.draft-screen .relic-card')).toHaveCount(0);
  expect((await page.evaluate(() => window.__np.combat.snapshot())).cycles).toBeLessThan(cycles);
});

test('coming back from a comparison finds the list where it was', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => { window.library.filter((c) => !c.module).slice(0, 24).forEach((c) => window.__np.combat.addCardToDeck(c)); window.show('rest'); });
  await page.keyboard.press('b');
  const card = page.locator('.pick-screen .draft-card').nth(18);
  const top = () => page.locator('.outcome-overlay').evaluate((el) => el.scrollTop);
  await card.evaluate((el) => { el.scrollIntoView({ block: 'center' }); (el as HTMLElement).click(); });
  const before = await page.evaluate(() => window.__np.cardPick!.scroll);
  expect(before).toBeGreaterThan(100);
  await expect(page.locator('.compare')).toBeVisible();
  expect(await top()).toBeLessThan(before);
  await page.keyboard.press('Escape');
  await expect(card).toBeFocused();
  expect(Math.abs((await top()) - before)).toBeLessThan(3);
});

test('buying a relic by keyboard moves on to the next offer', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => { window.__np.combat.addCycles(900); window.__np.combat.openShop(); window.show('shop'); });
  const relic = page.locator('.shop-item.relic-card, .shop-item .relic-stage').first();
  await relic.evaluate((el) => (el.closest('button') as HTMLButtonElement).focus());
  const offers = await page.locator('.shop-item').count();
  await page.keyboard.press('Enter');
  await expect(page.locator('.run-bar .relic-chip')).toHaveCount(1);
  await expect(page.locator('.shop-item')).toHaveCount(offers - 1);
  const at = await page.evaluate(() => [...document.querySelectorAll('.shop-item')].findIndex((el) => el === document.activeElement || el.contains(document.activeElement)));
  expect(at).toBe(3); // three cards came before the relic
});

test('a reward with its buttons fits a laptop window', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop only');
  await begin(page, 'de');
  for (const [width, height] of [[1280, 720], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    const over = await page.evaluate(() => {
      const np = window.__np;
      let most = -Infinity;
      for (let i = 0; i < 40; i += 1) {
        np.draftItems = np.combat.getDraftItems();
        if (i % 4 === 3) np.draftItems = [...np.draftItems.slice(0, 2), { kind: 'relic', relic: window.relics[i % window.relics.length] } as { kind: string }];
        window.show('draft');
        most = Math.max(most, document.querySelector('.draft-skip')!.getBoundingClientRect().bottom - innerHeight);
      }
      return most;
    });
    expect(over, `${width}x${height}`).toBeLessThanOrEqual(0);
  }
});
