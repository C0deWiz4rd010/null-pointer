import { expect, test, type Page } from '@playwright/test';

interface Hex { q: number; r: number }
interface Np {
  perform: (command: () => void, limit: number, skipOnly: boolean) => void;
  render: () => void;
  renderer: { hexToClient: (hex: Hex) => { x: number; y: number } };
  combat: {
    capture: () => { combat: { hand: unknown[]; enemies: Array<{ position: Hex }> } };
    load: (state: unknown) => void;
    snapshot: () => { hand: Array<{ uid: string; name: string; target: string }>; selectedUid: string | null; validTargetHexes: Hex[]; player: { position: Hex; armor: number }; enemy: { hp: number; maxHp: number; position: Hex } };
  };
}
declare global { interface Window { np: Np } }

async function begin(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('null_pointer.meta', JSON.stringify({ settings: { tutorialDone: true, fx: 'low', speed: 0 } })));
  await page.goto('./?seed=drag');
  await expect(page.locator('.module-card')).toHaveCount(5);
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  // An enemy next to the player, and one card of each kind at hand.
  await page.evaluate(() => {
    window.np = (window as unknown as { __np: Np }).__np;
    const cards = (window as unknown as { __npData: { CARD_LIBRARY: Array<{ id: string }> } }).__npData.CARD_LIBRARY;
    const pick = (id: string, uid: string) => ({ ...cards.find((c) => c.id === id)!, uid });
    const now = window.np.combat.capture();
    now.combat.hand = [pick('OP-001', 'mov'), pick('OP-033', 'clc'), pick('OP-036', 'xchg')];
    now.combat.enemies[0].position = { q: 0, r: 1 };
    window.np.combat.load(now);
    window.np.render();
  });
  await expect(page.locator('.hand-grid .card')).toHaveCount(3);
  await page.waitForTimeout(400);
}

const state = (page: Page) => page.evaluate(() => { const s = window.np.combat.snapshot(); return { hand: s.hand.map((c) => c.uid), hp: s.enemy.hp, armor: s.player.armor, selected: s.selectedUid }; });
const hexAt = (page: Page, hex: Hex) => page.evaluate((h) => window.np.renderer.hexToClient(h), hex);
async function grip(page: Page, uid: string): Promise<{ x: number; y: number }> {
  const box = (await page.locator(`.hand-grid [data-card-uid="${uid}"]`).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + 40 };
}

/** One finger that goes down at the first point and visits the others. */
async function swipe(page: Page, points: Array<{ x: number; y: number }>, end = true): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const at = (p: { x: number; y: number }) => [{ x: p.x, y: p.y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(points[0]) });
  for (let i = 1; i < points.length; i += 1) for (let s = 1; s <= 6; s += 1) {
    const [a, b] = [points[i - 1], points[i]];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at({ x: a.x + ((b.x - a.x) * s) / 6, y: a.y + ((b.y - a.y) * s) / 6 }) });
  }
  if (end) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('a card can be pulled onto the board: with a target onto the enemy, without one anywhere', async ({ page }) => {
  await begin(page);
  const enemy = await hexAt(page, { q: 0, r: 1 });
  const before = await state(page);
  let from = await grip(page, 'mov');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(enemy.x, enemy.y, { steps: 8 });
  await expect(page.locator('.held-card .card')).toHaveCount(1);
  await expect(page.locator('.tooltip')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.held-card')).toHaveCount(0);
  await expect.poll(async () => (await state(page)).hand).toEqual(['clc', 'xchg']);
  expect((await state(page)).hp).toBeLessThan(before.hp);

  from = await grip(page, 'clc');
  const empty = await hexAt(page, { q: -1, r: -1 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(empty.x, empty.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).hand).toEqual(['xchg']);
  expect((await state(page)).armor).toBeGreaterThan(0);
});

test('a card goes back into the hand over the hand and with Escape, and the next click works', async ({ page }) => {
  await begin(page);
  const from = await grip(page, 'mov');
  const enemy = await hexAt(page, { q: 0, r: 1 });
  const start = await state(page);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(enemy.x, enemy.y, { steps: 6 });
  await page.mouse.move(from.x, from.y + 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.held-card')).toHaveCount(0);
  expect(await state(page)).toEqual(start);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(enemy.x, enemy.y, { steps: 6 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.held-card')).toHaveCount(0);
  await page.mouse.up();
  expect(await state(page)).toEqual(start);

  await page.locator('.hand-grid [data-card-uid="clc"]').click();
  await expect.poll(async () => (await state(page)).hand).toEqual(['mov', 'xchg']);
});

test('let go where it was taken, outside the window or on an enemy out of reach, a card stays in the hand', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => {
    const now = window.np.combat.capture();
    now.combat.enemies.push({ ...now.combat.enemies[0], uid: 'far', position: { q: -1, r: -1 } } as never);
    window.np.combat.load(now);
    window.np.render();
  });
  const start = await state(page);
  const card = page.locator('.hand-grid [data-card-uid="clc"]');
  const pull = async (from: { x: number; y: number }, ...way: Array<{ x: number; y: number }>) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const p of way) await page.mouse.move(p.x, p.y, { steps: 6 });
    await expect(page.locator('.held-card')).toHaveCount(1);
    await page.mouse.up();
    await expect(page.locator('.held-card')).toHaveCount(0);
    await page.mouse.move(5, 300);
    await page.waitForTimeout(250);
    expect(await state(page)).toEqual(start);
    await expect(page.locator('.is-away')).toHaveCount(0);
  };
  await card.hover();
  await page.waitForTimeout(300);
  const box = (await card.boundingBox())!;
  const top = { x: box.x + box.width / 2, y: box.y + 22 };
  await pull(top, { x: top.x, y: top.y - 90 }, top);
  await pull(await grip(page, 'clc'), { x: 200, y: 200 }, { x: -40, y: 200 });
  await pull(await grip(page, 'mov'), await hexAt(page, { q: -1, r: -1 }));
});

test('a held card without a target does not offer a step, and the right button puts it back', async ({ page }, info) => {
  await begin(page);
  const start = await state(page);
  const from = await grip(page, 'clc');
  const free = await hexAt(page, { q: 1, r: 1 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(free.x, free.y, { steps: 8 });
  await expect(page.locator('.held-card')).toHaveCount(1);
  await page.waitForTimeout(200);
  await expect(page.locator('.tooltip')).toBeHidden();
  if (info.project.name === 'desktop') {
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
  } else await page.keyboard.press('Escape');
  await expect(page.locator('.held-card')).toHaveCount(0);
  await expect(page.locator('.is-away')).toHaveCount(0);
  await page.mouse.up();
  expect(await state(page)).toEqual(start);
});

test('a finger that moves up pulls the card, one that moves sideways scrolls the hand', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'fingers only');
  await begin(page);
  const start = await state(page);
  const from = await grip(page, 'mov');
  await swipe(page, [from, { x: from.x - 90, y: from.y - 6 }]);
  await expect(page.locator('.held-card')).toHaveCount(0);
  expect(await state(page)).toEqual(start);
  await page.waitForTimeout(500);

  const now = await grip(page, 'mov');
  const enemy = await hexAt(page, { q: 0, r: 1 });
  await swipe(page, [{ x: Math.max(20, now.x), y: now.y }, { x: Math.max(20, now.x), y: now.y - 80 }, enemy]);
  await expect.poll(async () => (await state(page)).hand).toEqual(['clc', 'xchg']);
  expect((await state(page)).hp).toBeLessThan(start.hp);
});

test('every act is played on a board of its own', async ({ page }) => {
  const shown = () => page.evaluate(() => {
    const { shownAct, board } = window.np.renderer as unknown as { shownAct: number; board: { texture: { baseTexture: { textureCacheIds: string[] } } } };
    return { act: shownAct, picture: /board-[a-z0-9]+/.exec(board.texture.baseTexture.textureCacheIds.join(' '))?.[0] };
  });
  await begin(page);
  await expect.poll(shown).toEqual({ act: 0, picture: 'board-userland' });
  for (const [act, name] of [[1, 'board-heap'], [2, 'board-ring0'], [0, 'board-userland']] as const) {
    await page.evaluate((wanted) => {
      const combat = window.np.combat as unknown as { capture: () => { run: { plan: Array<{ act: number }>; floorIndex: number } }; load: (s: unknown) => void };
      const now = combat.capture();
      now.run.floorIndex = now.run.plan.findIndex((floor) => floor.act === wanted);
      combat.load(now);
      window.np.render();
    }, act);
    await expect.poll(shown).toEqual({ act, picture: name });
  }
});

test('a board that could not be loaded is asked for again', async ({ page }) => {
  let broken = true;
  let asked = 0;
  await page.route(/board-userland/, (route) => { asked += 1; return broken ? route.abort() : route.continue(); });
  await begin(page);
  await expect.poll(() => asked).toBeGreaterThan(0);
  broken = false;
  const before = asked;
  await expect.poll(async () => { await page.evaluate(() => window.np.render()); return asked; }).toBeGreaterThan(before);
});
