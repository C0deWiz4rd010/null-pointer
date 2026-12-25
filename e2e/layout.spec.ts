import { expect, test, type Page } from '@playwright/test';

/** Starts a run without the tutorial, at the given text size and language. */
async function startFight(page: Page, settings: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((s) => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, fx: 'low', speed: 0, ...s } })), settings);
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
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, fx: 'low', speed: 0 } })));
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

/** Fights a group of the given size: four different enemies and copies of the first ones. */
async function crowd(page: Page, size: number): Promise<void> {
  await page.evaluate((count) => {
    interface Enemy { uid: string; position: { q: number; r: number } }
    interface Hook { combat: { startCombatNode: (node: unknown, floor: number) => void; capture: () => { combat: { enemies: Enemy[] } }; load: (state: unknown) => void }; render: () => void }
    const np = (window as unknown as { __np: Hook }).__np;
    np.combat.startCombatNode({ type: 'fight', enemyId: 'zombie-proc', encounterId: 'process-tree', boardId: 'page-zero' }, 0);
    const state = np.combat.capture();
    const { enemies } = state.combat;
    const free = [{ q: -2, r: 0 }, { q: 2, r: -1 }];
    for (let i = enemies.length; i < count; i += 1) enemies.push({ ...enemies[i - 4], uid: `e${i + 1}`, position: free[i - 4] });
    np.combat.load(state);
    np.render();
  }, size);
  await expect(page.locator('.intent')).toHaveCount(size);
}

test('six enemies leave room for the board and the buttons', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[393, 727], [375, 667], [360, 640], [667, 375]] : [[1440, 900], [1280, 720], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await startFight(page, { lang: 'de' });
    for (const size of [4, 6]) {
      await crowd(page, size);
      const at = `${size} enemies, ${width}x${height}`;
      expect(await hidden(page), at).toEqual([]);
      // Every hex can be reached.
      const covered = () => page.evaluate(() => {
        interface Layout { centerX: number; centerY: number; radius: number }
        const { layout } = (window as unknown as { __np: { renderer: { layout: Layout } } }).__np.renderer;
        const box = document.querySelector('canvas')!.getBoundingClientRect();
        const cells = [[0, 2], [-1, 2], [-2, 2], [0, -2], [1, -2], [2, -2], [-2, 0], [2, 0], [0, 0]];
        return cells.filter(([q, r]) => {
          const x = box.left + layout.centerX + layout.radius * Math.sqrt(3) * (q + r / 2);
          const y = box.top + layout.centerY + layout.radius * 1.5 * r * 0.75;
          return document.elementFromPoint(x, y)?.tagName !== 'CANVAS';
        });
      });
      await expect.poll(covered, at).toEqual([]);
    }
  }
});

test('by touch, an attack shows its damage first where a guard makes it differ', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await startFight(page);
  await crowd(page, 4);
  const spot = await page.evaluate(() => {
    interface Enemy { id: string; position: { q: number; r: number }; hp: number }
    interface Hook {
      combat: { capture: () => { combat: { enemies: Enemy[]; player: { position: { q: number; r: number } }; hand: Array<{ id: string; uid: string }>; zones: unknown[]; walls: unknown[] } }; load: (s: unknown) => void };
      render: () => void; renderer: { layout: { centerX: number; centerY: number; radius: number } };
    }
    const np = (window as unknown as { __np: Hook }).__np;
    const s = np.combat.capture();
    s.combat.zones = [];
    s.combat.walls = [];
    s.combat.player.position = { q: 0, r: 0 };
    const places: Record<string, { q: number; r: number }> = { 'zombie-proc': { q: -1, r: 0 }, 'proc-leak': { q: 1, r: 0 }, 'watchdog-d': { q: 2, r: 0 }, 'fork-bomb': { q: 0, r: -2 } };
    for (const e of s.combat.enemies) e.position = places[e.id];
    s.combat.hand[0] = { ...s.combat.hand[0], ...{ id: 'OP-001', name: 'MOV', cost: 1, target: 'enemy', range: { min: 1, max: 1 }, effects: [{ type: 'damage', value: 4 }] } };
    np.combat.load(s);
    np.render();
    const { layout } = np.renderer;
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: box.left + layout.centerX + layout.radius * Math.sqrt(3), y: box.top + layout.centerY };
  });
  const leak = () => page.evaluate(() => {
    const { enemies } = (window as unknown as { __np: { combat: { snapshot: () => { enemies: Array<{ id: string; hp: number; maxHp: number }> } } } }).__np.combat.snapshot();
    const e = enemies.find((x) => x.id === 'proc-leak')!;
    return e.maxHp - e.hp;
  });
  await page.locator('.hand-grid .card').first().tap();
  await page.touchscreen.tap(spot.x, spot.y);
  expect(await leak()).toBe(0);
  await page.touchscreen.tap(spot.x, spot.y);
  await expect.poll(leak).toBe(2);
});
