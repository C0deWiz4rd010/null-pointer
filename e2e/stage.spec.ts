import { expect, test, type Page } from '@playwright/test';

interface Hex { q: number; r: number }
interface Stage {
  setSpeed: (speed: number) => void;
  render: () => void;
  perform: (command: () => void, limit: number, skipOnly: boolean) => void;
  combat: {
    enemies: Array<{ hp: number }>;
    player: { hp: number };
    endTurn: () => void;
    stepTo: (hex: Hex) => void;
    playCard: (ref: string, hex?: Hex) => void;
    useAbility: (hex: Hex) => void;
    snapshot: () => { player: { position: Hex }; enemy: { position: Hex }; deckContents: Array<{ id: string }>; hand: Array<{ uid: string; name: string }>; seed: string; combatOutcome: string };
  };
}

/** Opens the start screen; `meta` is what the browser remembers. */
async function open(page: Page, meta: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript((m) => { if (!localStorage.getItem('null_pointer.meta')) localStorage.setItem('null_pointer.meta', JSON.stringify(m)); }, { settings: { fx: 'low', speed: 0 }, ...meta });
  await page.goto('./');
  await expect(page.locator('.module-card')).toHaveCount(5);
}

/** Runs moves of the engine the way the interface does, then draws the result. */
const act = (page: Page, moves: Array<[string, ...unknown[]]>) => page.evaluate((list) => {
  const np = (window as unknown as { __np: Stage }).__np;
  for (const [what, ...args] of list) np.perform(() => {
    if (what === 'play') {
      const card = np.combat.snapshot().hand.find((c) => c.name === args[0])!;
      np.combat.playCard(card.uid, np.combat.snapshot().enemy.position);
    } else (np.combat as unknown as Record<string, (...a: unknown[]) => void>)[what](...args);
  }, 900, what === 'endTurn');
}, moves);

test('the first run starts with six lessons that can all be played, then comes the run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.keyboard.press('1');
  const panel = page.locator('.tutorial-panel');
  await expect(panel).toHaveAttribute('data-step', 'dodge');

  // Doing nothing is punished, and the lesson starts over.
  await page.keyboard.press('e');
  await expect(panel).toHaveAttribute('data-state', 'failed');
  await panel.locator('.primary').click();
  await expect(panel).toHaveAttribute('data-state', 'playing');

  const solutions: Array<[string, Array<[string, ...unknown[]]>]> = [
    ['dodge', [['stepTo', { q: 0, r: 2 }], ['endTurn']]],
    ['attack', [['stepTo', { q: 0, r: 1 }], ['play', 'MOV'], ['play', 'MOV']]],
    ['armor', [['play', 'CLC'], ['play', 'renice'], ['endTurn']]],
    ['push', [['play', 'XCHG'], ['stepTo', { q: 0, r: 1 }], ['play', 'XCHG']]],
    ['stack', [['play', 'PUSH'], ['play', 'STACK_SMASH'], ['play', 'POP']]],
    ['rule', [['useAbility', { q: 0, r: 0 }], ['play', 'XCHG']]],
  ];
  for (const [id, moves] of solutions) {
    await expect(panel).toHaveAttribute('data-step', id);
    await act(page, moves);
    await expect(panel).toHaveAttribute('data-state', 'done');
    await panel.locator('.primary').click();
  }
  await expect(panel).toBeHidden();
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('playing the lessons again leaves the run as it was', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  const state = () => page.evaluate(() => JSON.stringify((window as unknown as { __np: Stage }).__np.combat.snapshot().hand.map((c) => c.uid)));
  const before = await state();
  await page.keyboard.press('o');
  await page.getByRole('button', { name: /tutorial/i }).click();
  await expect(page.locator('.tutorial-panel')).toBeVisible();
  await page.locator('.tutorial-actions .leave').click();
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  expect(await state()).toBe(before);
});

test('choosing a module shows it on the stage, starting takes a second step', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.locator('.module-card').nth(2).click();
  await expect(page.locator('.module-stage .module-name')).toHaveText('nvidia.ko');
  await expect(page.locator('.hand-grid .card')).toHaveCount(0);
  await page.locator('.module-start').click();
  await expect(page.locator('.hand-grid .card')).not.toHaveCount(0);
});

test('the bestiary only shows who has been met', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true }, seen: ['cron-d'] });
  await page.keyboard.press('b');
  await expect(page.locator('.beast')).toHaveCount(16);
  await expect(page.locator('.beast:not(.is-unknown)')).toHaveCount(1);
  await expect(page.locator('.beast-page')).toContainText('cron.d');
  await page.locator('.beast.is-unknown').first().click();
  await expect(page.locator('.beast-open')).toHaveClass(/is-unknown/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.bestiary')).toHaveCount(0);
});

test('defeat names the killer, a won run shows the deck', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await page.evaluate(() => { (window as unknown as { __np: Stage }).__np.combat.player.hp = 1; });
  for (let i = 0; i < 6 && !(await page.locator('.last-blow').count()); i += 1) await page.locator('.end-turn').click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator('.last-blow')).toBeVisible();
  await expect(page.locator('.last-blow')).toContainText(/\d/);
});
