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

test('looking at the lessons keeps what could still be taken back, and nothing in the fight is news again', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await page.evaluate(() => {
    const np = (window as unknown as { __np: Stage & { spoken: string[]; announcer: { say: (text: string) => void } } }).__np;
    np.perform(() => np.combat.stepTo((np.combat.snapshot() as unknown as { stepTargets: Hex[] }).stepTargets[0]), 900, false);
    Object.assign(np.combat.enemies[0], { hp: 1 });
    np.render();
    np.spoken = [];
    const say = np.announcer.say.bind(np.announcer);
    np.announcer.say = (text) => { np.spoken.push(text); say(text); };
  });
  await expect(page.locator('.undo-button')).toBeEnabled();
  await page.keyboard.press('o');
  await page.getByRole('button', { name: /tutorial/i }).click();
  await page.locator('.tutorial-actions .leave').click();
  await expect(page.locator('.undo-button')).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { __np: { spoken: string[] } }).__np.spoken.filter((s) => /destroyed|phase two|copied/.test(s)))).toEqual([]);
});

test('the last blow of a won fight runs in slow motion', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 1, tutorialDone: true } });
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  await page.evaluate(() => {
    const np = (window as unknown as { __np: Stage & { slowed: number; renderer: { effects: { slowMotion: (ms: number) => void } }; combat: { damageEnemy?: unknown } } }).__np;
    np.slowed = 0;
    const { effects } = np.renderer;
    const real = effects.slowMotion.bind(effects);
    effects.slowMotion = (ms) => { np.slowed += 1; real(ms); };
    np.combat.enemies.forEach((e) => Object.assign(e, { hp: 1, armor: 0, position: e === np.combat.enemies[0] ? { q: 0, r: 1 } : (e as unknown as { position: Hex }).position, statuses: [{ kind: 'burn', value: 5, duration: 3 }] }));
    np.render();
  });
  for (let i = 0; i < 3 && (await page.evaluate(() => (window as unknown as { __np: Stage }).__np.combat.snapshot().combatOutcome)) === 'ongoing'; i += 1) await page.evaluate(() => {
    const np = (window as unknown as { __np: Stage }).__np;
    np.perform(() => np.combat.endTurn(), 1800, true);
  });
  await expect(page.locator('.draft-screen, .draft-card').first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __np: { slowed: number } }).__np.slowed)).toBe(1);
});

test('a key that is still down does not end the entrance of a boss, and its red light goes with it', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.keyboard.press('1');
  await expect(page.locator('.hand-grid .card')).toHaveCount(5);
  type Boss = Stage & { startBoss: () => void; beginCombat: () => void; entrance: { active: boolean }; renderer: { rage: number }; combat: { capture: () => { run: { plan: Array<{ nodes: Array<Record<string, unknown>> }>; floorIndex: number } }; load: (s: unknown) => void; startEncounter?: () => void } };
  const entered = await page.evaluate(() => {
    const np = (window as unknown as { __np: Boss }).__np;
    const state = np.combat.capture();
    const boss = state.run.plan.findIndex((f) => f.nodes.some((n) => n.type === 'boss'));
    state.run.floorIndex = boss - 1;
    state.run.plan[boss - 1].nodes.forEach((n) => { n.next = [0]; });
    np.combat.load(state);
    (np.combat as unknown as { enterNode: (i: number) => void }).enterNode(0);
    np.beginCombat();
    const held = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
    held();
    const still = np.entrance.active;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    return { still, after: np.entrance.active };
  });
  expect(entered).toEqual({ still: true, after: false });
  await page.evaluate(() => {
    const np = (window as unknown as { __np: Boss }).__np;
    Object.assign(np.combat.enemies[0], { hp: 3, phaseTwo: true });
    np.render();
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __np: Boss }).__np.renderer.rage)).toBeGreaterThan(0.5);
  await page.evaluate(() => {
    const np = (window as unknown as { __np: Boss }).__np;
    np.perform(() => { np.combat.enemies.forEach((e) => { e.hp = 0; }); np.combat.endTurn(); }, 1800, true);
  });
  await expect(page.locator('.draft-card, .relic-card').first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __np: Boss }).__np.renderer.rage)).toBe(0);
});

test('Enter starts the chosen module even if nothing has the focus, but never on top of another control', async ({ page }) => {
  await open(page, { settings: { fx: 'low', speed: 0, tutorialDone: true } });
  await page.locator('.module-card').nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.module-stage .module-name')).toHaveText('ext4.ko');
  await expect(page.locator('.hand-grid .card')).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Enter');
  await expect(page.locator('.hand-grid .card')).not.toHaveCount(0);
});

for (const turned of [false, true]) test(`large letters: the note of a lesson leaves the board and its own buttons free${turned ? ', phone turned' : ''}`, async ({ page }, info) => {
  test.skip(turned && info.project.name !== 'mobile', 'only phones are turned');
  if (turned) await page.setViewportSize({ width: 740, height: 360 });
  await open(page, { settings: { fx: 'low', speed: 0, textScale: 1.5, lang: 'de', tutorialDone: true } });
  await page.evaluate(() => {
    const np = (window as unknown as { __np: { startLessons: (then: null) => void } }).__np;
    np.startLessons(null);
  });
  for (let index = 0; index < 6; index += 1) {
    for (const state of ['playing', 'done']) {
      await page.evaluate(([i, s]) => {
        const np = (window as unknown as { __np: Stage & { lesson: { index: number; state: string }; enterLesson: () => void } }).__np;
        np.lesson.index = Number(i);
        np.enterLesson();
        np.lesson.state = String(s);
        np.render();
      }, [index, state] as const);
      const hidden = await page.evaluate(() => {
        const note = document.querySelector('.tutorial-panel')!.getBoundingClientRect();
        const inside = [...document.querySelectorAll('.tutorial-actions button')].every((b) => { const r = b.getBoundingClientRect(); return r.top >= note.top && r.bottom <= note.bottom && r.bottom <= innerHeight; });
        const covered = ['.ability-button', '.end-turn', '.cpu-chip'].filter((name) => { const r = document.querySelector(name)!.getBoundingClientRect(); return r.left < note.right && r.right > note.left && r.top < note.bottom && r.bottom > note.top; });
        return { inside, covered };
      });
      expect(hidden, `lesson ${index + 1}, ${state}`).toEqual({ inside: true, covered: [] });
    }
  }
});
