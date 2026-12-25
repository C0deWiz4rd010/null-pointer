import { expect, test, type Page } from '@playwright/test';

/** Collects page errors and console errors so every test can assert the game never logged one. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

/** Starts a run with the first module. */
async function startRun(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
}

test.beforeEach(async ({ page }) => {
  // Start every test from a clean slate, but only once per tab: reloads inside a test must keep their data.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-clean')) {
      localStorage.clear();
      sessionStorage.setItem('e2e-clean', '1');
    }
  });
});

test('boots to the module screen without errors', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await expect(page).toHaveTitle('NULL_POINTER');
  await expect(page.locator('.module-select-title')).toHaveText('Choose your module');
  await expect(page.locator('.module-card.locked')).toHaveCount(2);
  await expect(page.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the page never scrolls sideways', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('a run flows from combat through draft and map, and can be continued after a reload', async ({ page }) => {
  const errors = trackErrors(page);
  await startRun(page);

  // Skip the tutorial and win the fight through the dev hook, then use the real UI for everything after.
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { enemies: Array<{ hp: number }>; endTurn: () => void }; render: () => void } }).__np;
    np.combat.enemies.forEach((e) => { e.hp = 0; });
    np.combat.endTurn(); // resolves the victory (rewards), then let the UI react to it
    np.render();
  });

  await expect(page.locator('.draft-screen')).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.locator('.map-screen')).toBeVisible();
  await expect(page.locator('.map-node').first()).toBeVisible();

  // Autosave happened on the route map: reload and continue.
  await page.reload();
  const resume = page.locator('.continue-run');
  await expect(resume).toBeVisible();
  await expect(resume).toContainText('floor 1');
  await page.keyboard.press('c');
  await expect(page.locator('.map-screen')).toBeVisible();

  // Choosing a combat node starts a new fight with a full hand.
  await page.locator('.map-node.fight, .map-node.elite').first().click();
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('playing a card changes the game state', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  // Pass turns until some card is playable (the boss has to walk into range first).
  for (let i = 0; i < 6; i += 1) {
    if (await page.locator('.hand-grid .card:not([disabled])').count()) break;
    await page.keyboard.press('e');
    await page.keyboard.press('x'); // any key skips the enemy turn
  }
  const playable = page.locator('.hand-grid .card:not([disabled])').first();
  await expect(playable).toBeVisible();

  const state = () => page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { snapshot: () => { hand: unknown[]; player: { cpu: number }; selectedUid: string | null } } } }).__np;
    const s = np.combat.snapshot();
    return { hand: s.hand.length, cpu: s.player.cpu, selected: s.selectedUid };
  });
  const before = await state();
  await playable.click();
  const after = await state();

  // Either the card resolved at once (spent CPU, left the hand) or it is waiting for a target hex.
  const resolved = after.hand < before.hand && after.cpu <= before.cpu;
  const waiting = after.selected !== null;
  expect(resolved || waiting).toBe(true);
  if (waiting) {
    await page.keyboard.press('Escape');
    expect((await state()).selected).toBeNull();
  }
});

test('touch devices get comfortable tap targets', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only meaningful on the touch project');
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  const heights = await page.$$eval('.hand-actions .action-button', (els) => els.map((e) => e.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(0);
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(43.5);
});

test('settings: language switch is instant, persistent and keeps focus inside the dialog', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);

  await page.keyboard.press('o');
  const dialog = page.locator('.modal-overlay');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.deck-viewer-title')).toHaveText('System');

  // Tab many times: focus must never leave the dialog.
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => document.querySelector('.modal-overlay')?.contains(document.activeElement));
    expect(inside).toBe(true);
  }

  await dialog.getByRole('radio', { name: 'Deutsch' }).click();
  await expect(dialog.locator('.setting-group h3').first()).toHaveText('Ton');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.module-select-title')).toHaveText('Wähle dein Modul');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('de');

  await page.reload();
  await expect(page.locator('.module-select-title')).toHaveText('Wähle dein Modul');
  expect(errors).toEqual([]);
});

/** Compares stacking levels: background content is inert, so clicks and visibility checks miss a hidden dialog. */
const isOnTop = (page: Page, selector: string) => page.evaluate((sel) => {
  const layer = (el: Element | null) => Number(el ? getComputedStyle(el).zIndex : 0) || 0;
  const el = document.querySelector(sel);
  return layer(el) > Math.max(layer(document.querySelector('.module-select-overlay')), layer(document.querySelector('.outcome-overlay')));
}, selector);

test('dialogs open above the start screen', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  for (const key of ['o', '?']) {
    await page.keyboard.press(key);
    await expect(page.locator('.modal-overlay')).toBeVisible();
    expect(await isOnTop(page, '.modal-overlay')).toBe(true);
    expect(await isOnTop(page, '.tooltip')).toBe(true);
    const sideways = await page.$eval('.modal-overlay > *', (el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
  }
});

test('nothing scrolls sideways on phones, even with large German text', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only meaningful on the touch project');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { lang: 'de', textScale: 1.5, tutorialDone: true } })));
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
  const sideways = (selector: string) => page.$eval(selector, (el) => el.scrollWidth - el.clientWidth);
  expect(await sideways('.module-select-screen')).toBeLessThanOrEqual(0);
  for (const key of ['o', '?']) {
    await page.keyboard.press(key);
    expect(await sideways('.modal-overlay > *'), key).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
  }
});

test('a held Enter does not click through the next screens', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { enemies: Array<{ hp: number }>; endTurn: () => void }; render: () => void } }).__np;
    np.combat.enemies.forEach((e) => { e.hp = 0; });
    np.combat.endTurn();
    np.render();
  });
  await page.locator('.draft-card').first().focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.down('Enter'); // repeats after the first
  await page.keyboard.up('Enter');
  await expect(page.locator('.map-screen')).toBeVisible();
});

test('a new run over a saved one asks first', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { enemies: Array<{ hp: number }>; endTurn: () => void }; render: () => void } }).__np;
    np.combat.enemies.forEach((e) => { e.hp = 0; });
    np.combat.endTurn();
    np.render();
  });
  await page.keyboard.press('1');
  await expect(page.locator('.map-screen')).toBeVisible();
  await page.reload();

  await page.locator('.module-card').first().click();
  const dialog = page.locator('.confirm-panel');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter'); // focus is on Cancel
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.continue-run')).toBeVisible();

  await page.locator('.module-card').first().click();
  await dialog.locator('.danger').click();
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
});

test('route nodes stay readable on small screens', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only meaningful on the touch project');
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { enemies: Array<{ hp: number }>; endTurn: () => void }; render: () => void } }).__np;
    np.combat.enemies.forEach((e) => { e.hp = 0; });
    np.combat.endTurn();
    np.render();
  });
  await page.keyboard.press('1');
  const widths = await page.$$eval('.map-node', (els) => els.map((e) => e.getBoundingClientRect().width / window.innerWidth));
  expect(widths.length).toBeGreaterThan(1);
  for (const w of widths) expect(w).toBeGreaterThan(0.7);
});

test('figures grow to full size on their own after they appear', async ({ page }) => {
  await startRun(page);
  const scales = () => page.evaluate(() => {
    const np = (window as unknown as { __np: { renderer: { entities: Map<string, { container: { scale: { x: number } } }> } } }).__np;
    return [...np.renderer.entities.values()].map((v) => v.container.scale.x);
  });
  await expect.poll(async () => (await scales()).length > 1 && (await scales()).every((s) => s === 1)).toBe(true);
});

test('challenge links pre-fill the seed and clean the address bar', async ({ page }) => {
  await page.goto('./?seed=friend-seed-42');
  await expect(page.locator('.challenge-banner')).toContainText('friend-seed-42');
  await expect(page.locator('.seed-input')).toHaveValue('friend-seed-42');
  expect(new URL(page.url()).search).toBe('');
});

test('after playing a focused card, focus moves to the next copy of it', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    interface Card { id: string; uid: string; effects: unknown[]; target: string; cost: number }
    const np = (window as unknown as { __np: { combat: { combat: { hand: Card[] } }; render: () => void } }).__np;
    const { combat } = np.combat;
    combat.hand = combat.hand.map((c, i) => (i % 2 ? c : { ...c, id: 'TWIN', target: 'self', cost: 0, effects: [{ type: 'armor', value: 1 }] }));
    np.render();
  });
  const twins = page.locator('.hand-grid [data-card-id="TWIN"]');
  await expect(twins).toHaveCount(3);
  await twins.first().focus();
  await page.keyboard.press('Enter');
  await expect(twins).toHaveCount(2);
  await expect(twins.first()).toBeFocused();
});

interface Hook {
  combat: { snapshot: () => { round: number; hand: unknown[]; player: { position: { q: number; r: number } }; enemies: Array<{ hp: number; position: { q: number; r: number } }>; combatOutcome: string } };
  playback: { active: boolean };
  appState: string;
}
const hook = <T>(page: Page, read: (np: Hook) => T) => page.evaluate(`(${read.toString()})(window.__np)`) as Promise<T>;

test('an enemy turn plays out step by step within two seconds', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  // The page itself takes notes: on a slow machine the turn would be over before a look from outside.
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { snapshot: () => { round: number } } } }).__np;
    const seen: Array<{ at: number; round: string; engine: number; acting: number }> = [];
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const note = () => seen.push({ at: performance.now(), round: document.querySelector('.round-box strong')?.textContent ?? '', engine: np.combat.snapshot().round, acting: document.querySelectorAll('.intent-acting').length });
    note();
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await page.keyboard.press('e');
  await expect(page.locator('.round-box strong')).toHaveText('2');
  const seen = await page.evaluate(() => (window as unknown as { __seen: Array<{ at: number; round: string; engine: number; acting: number }> }).__seen);
  // The engine is done at once, the screen still shows round 1 while the enemies act one by one.
  const playing = seen.filter((s) => s.engine === 2 && s.round === '1');
  expect(playing.some((s) => s.acting === 1)).toBe(true);
  expect(seen.every((s) => s.acting <= 1)).toBe(true);
  const took = seen.find((s) => s.round === '2')!.at - playing[0].at;
  expect(took).toBeGreaterThan(200);
  expect(took).toBeLessThan(process.env.CI ? 15_000 : 5000); // 1.8 s of playback plus slack for slow machines
  await expect.poll(() => hook(page, (np) => np.playback.active)).toBe(false);
});

test('any input skips the enemy turn and does nothing else', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  for (const skip of ['e', 'click'] as const) {
    const round = await hook(page, (np) => np.combat.snapshot().round);
    await page.keyboard.press('e');
    if (skip === 'click') await page.locator('.end-turn').click({ force: true });
    else await page.keyboard.press(skip);
    expect(await hook(page, (np) => np.playback.active)).toBe(false);
    expect(await hook(page, (np) => np.combat.snapshot().round)).toBe(round + 1);
    await expect(page.locator('.round-box strong')).toHaveText(String(round + 1));
  }
});

test('a slow click right after playing a card is not lost', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  for (let i = 0; i < 4; i += 1) {
    // A harmless card for every hand, so that an animation is running when the button goes down.
    await page.evaluate(() => {
      interface Card { target: string; cost: number; effects: unknown[] }
      const np = (window as unknown as { __np: { combat: { combat: { hand: Card[] } }; render: () => void } }).__np;
      const { combat } = np.combat;
      combat.hand = combat.hand.map((c) => ({ ...c, target: 'self', cost: 0, effects: [{ type: 'armor', value: 1 }, { type: 'applyStatus', status: 'regen', value: 1, duration: 2, target: 'self' }] }));
      np.render();
    });
    const round = await hook(page, (np) => np.combat.snapshot().round);
    const box = await page.locator('[data-focus-key="end-turn"]').boundingBox();
    await page.keyboard.press('1');
    await page.mouse.move(box!.x + 20, box!.y + 15);
    await page.waitForTimeout(i * 40);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect.poll(() => hook(page, (np) => np.combat.snapshot().round)).toBe(round + 1);
    await page.keyboard.press('x');
  }
});

test('browser shortcuts still work during the enemy turn, a held key does not skip it', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.keyboard.press('e');
  const [shortcut, repeat] = await page.evaluate(() => [{ key: 'r', ctrlKey: true }, { key: 'e', repeat: true }].map((init) => {
    const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  }));
  expect([shortcut, repeat]).toEqual([false, true]);
  expect(await hook(page, (np) => np.playback.active)).toBe(true);
});

test('the reward screen waits for the last blow', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { enemies: Array<{ hp: number; statuses: unknown[] }> }; render: () => void } }).__np;
    np.combat.enemies.forEach((e) => { e.hp = 1; e.statuses = [{ kind: 'burn', value: 5, duration: 2 }]; });
    np.render();
  });
  // Noted in the same moment as the key press: a slow machine would show the reward before a look from outside.
  const after = await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { snapshot: () => { combatOutcome: string } }; appState: string } }).__np;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true })); // the burn kills both
    return [np.combat.snapshot().combatOutcome, np.appState, document.querySelector('.draft-screen') !== null];
  });
  expect(after).toEqual(['victory', 'combat', false]);
  await expect(page.locator('.draft-screen')).toBeVisible();
});

test('an elite leaves a relic and a card, and both can be taken', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  await page.evaluate(() => {
    interface Fight { currentEnemyTemplate: { tier: string }; enemies: Array<{ hp: number }>; endTurn: () => void }
    const np = (window as unknown as { __np: { combat: Fight; render: () => void } }).__np;
    const template = np.combat.currentEnemyTemplate;
    Object.defineProperty(np.combat, 'currentEnemyTemplate', { get: () => ({ ...template, tier: 'elite' }) });
    np.combat.enemies.forEach((e) => { e.hp = 0; });
    np.combat.endTurn();
    np.render();
  });
  await expect(page.locator('.draft-grid > *')).toHaveCount(3);
  await page.keyboard.press('1'); // a card
  await expect(page.locator('.draft-grid > *')).toHaveCount(1);
  await expect(page.locator('.draft-reroll')).toHaveCount(0);
  await page.keyboard.press('1'); // the relic
  await expect(page.locator('.map-screen')).toBeVisible();
});

test('hostile challenge links are ignored', async ({ page }) => {
  await page.goto(`./?seed=${encodeURIComponent('<img src=x onerror=window.pwned=1>')}`);
  await expect(page.locator('.module-card')).toHaveCount(5);
  await expect(page.locator('.challenge-banner')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
});

test('the web app manifest is served and valid', async ({ page, request, baseURL }) => {
  await page.goto('./');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const response = await request.get(new URL(href as string, baseURL).toString());
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.name).toBe('NULL_POINTER');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
});

test('step with the mouse or arrow keys, take it back, step again', async ({ page }) => {
  await startRun(page);
  await page.locator('.tutorial-actions .action-button:not(.primary)').click();
  const pos = () => hook(page, (np) => JSON.stringify(np.combat.snapshot().player.position));
  const start = await pos();
  const undo = page.locator('[data-focus-key="undo"]');
  await expect(undo).toBeDisabled();

  await page.keyboard.press('ArrowUp'); // the cursor appears on the player ...
  await page.keyboard.press('ArrowUp'); // ... and moves on
  await expect(page.locator('#np-tooltip')).toContainText('Step here for free');
  await page.keyboard.press('Enter');
  await expect.poll(pos).not.toBe(start);
  await undo.click();
  await expect.poll(pos).toBe(start);

  const target = await page.evaluate(() => {
    const np = (window as unknown as { __np: { combat: { snapshot: () => { stepTargets: Array<{ q: number; r: number }> } }; renderer: { hexToClient: (h: unknown) => { x: number; y: number } } } }).__np;
    return np.renderer.hexToClient(np.combat.snapshot().stepTargets[0]);
  });
  await page.mouse.click(target.x, target.y);
  await expect.poll(pos).not.toBe(start);
  await expect(page.locator('.end-turn-cost')).toHaveText(/lose \d+ HP|No damage|Lethal/);
});
