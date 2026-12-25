import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Compares whole screens with the pictures in e2e/pictures/. They are drawn on the processor and without effects, so every
 * machine draws nearly the same; the tolerance is for the edges of letters. On phones they are a larger share of the
 * picture. The board of another act differs by 4 % there and by 8 % on the desktop. A change that is meant to be seen needs
 * new pictures: npm run pictures.
 */
test.use({ reducedMotion: 'reduce' } as object);

const measured: string[] = [];

interface Scene { appState: string; screenId: string; draftItems: unknown[]; render: () => void; combat: { getDraftItems: () => unknown[]; openShop: () => void } }

/** How far GitHub's machine is from the pictures, and in which part of a 4 x 8 grid most of it lies (read without a login). */
async function measure(page: Page, name: string): Promise<string> {
  const now = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  const stored = readFileSync(test.info().snapshotPath(`${name}.png`)).toString('base64');
  const { share, worst } = await page.evaluate(async (sources) => {
    const [a, b] = await Promise.all(sources.map(async (source) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const ctx = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    }));
    const cells = new Map<string, number>();
    let n = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      if (Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c]))) < 26) continue;
      n += 1;
      const cell = `${Math.floor(((i / 4) % a.width) / a.width * 4)}/${Math.floor(i / 4 / a.width / a.height * 8)}`;
      cells.set(cell, (cells.get(cell) ?? 0) + 1);
    }
    return { share: n / (a.data.length / 4), worst: [...cells].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([cell, count]) => `${cell}:${count}`) };
  }, [now, stored]);
  return `${name} ${(share * 100).toFixed(2)} % (${worst.join(' ')})`;
}

async function compare(page: Page, name: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.mouse.move(0, 0);
  if (process.env.CI) measured.push(await measure(page, name));
  const limit = test.info().project.name === 'mobile' ? 0.025 : 0.01;
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: limit, threshold: 0.1, animations: 'disabled', timeout: 40_000 });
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
  if (measured.length > 0) process.stdout.write(`\n::notice title=Pictures ${test.info().project.name}::${measured.join(', ')}\n`);
});
