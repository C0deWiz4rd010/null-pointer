// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { setLang, t as tr, type I18nKey } from '../src/i18n';
import { Announcer, trapTab } from '../src/ui/a11y';
import { APP_STATES, canTransition, isInRun, type AppState } from '../src/ui/appState';
import { buildCard } from '../src/ui/components/cards';
import { buildBoardOverlay, buildStats, describeBoard } from '../src/ui/components/hud';
import { h } from '../src/ui/dom';
import { GLOSSARY_KEYS, glossaryEntry, keywordize } from '../src/ui/glossary';
import { resolveKey, type KeyContext } from '../src/ui/keyboard';
import { buildDraftScreen } from '../src/ui/screens/draft';
import { buildCardPick } from '../src/ui/screens/cardPick';
import { buildGameOver } from '../src/ui/screens/endScreens';
import { buildEventScreen } from '../src/ui/screens/event';
import { buildMapScreen } from '../src/ui/screens/map';
import { buildDeckViewer, buildSettings } from '../src/ui/screens/modals';
import { buildModuleSelect } from '../src/ui/screens/moduleSelect';
import { buildRestScreen } from '../src/ui/screens/rest';
import { buildShopScreen } from '../src/ui/screens/shop';
import { startingDeckForModule } from '../src/game/cards/CardLibrary';
import { MODULES } from '../src/game/run/modules';
import { LessonPanel } from '../src/ui/tutorial';
import { LESSONS } from '../src/game/tutorial/lessons';
import { TooltipManager, placeTooltip } from '../src/ui/tooltip';
import { CombatSystem } from '../src/game/combat/CombatSystem';
import type { EngineState } from '../src/game/combat/state';
import { cardById } from '../src/game/cards/cardById';
import { getEnemyInfo } from '../src/game/combat/enemies';
import { CACHE_EVENT, GAME_EVENTS } from '../src/game/data/events';
import { RELIC_LIBRARY } from '../src/game/data/relics';
import { defaultMeta } from '../src/game/meta/Meta';
import { DEFAULT_AUDIO } from '../src/audio/audioSettings';

beforeEach(() => {
  document.body.replaceChildren();
});

// ── DOM helper ────────────────────────────────────────────────────────────────

describe('h()', () => {
  test('never interprets text as HTML', () => {
    const evil = '<img src=x onerror="window.pwned=1"><b>bold</b>';
    const el = h('div', { text: evil }, h('span', null, evil));
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toBe(evil + evil);
  });

  test('applies class, dataset, aria, style, listeners and properties', () => {
    const onClick = vi.fn();
    const el = h('button', {
      class: 'a b',
      dataset: { cardId: 'X1', skip: undefined },
      aria: { label: 'Hi', pressed: true, checked: false, hidden: undefined },
      style: { 'font-size': '2rem' },
      on: { click: onClick },
      disabled: true,
      title: 'tip',
    }, 'Go');
    expect(el.className).toBe('a b');
    expect(el.dataset.cardId).toBe('X1');
    expect('skip' in el.dataset).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Hi');
    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.getAttribute('aria-checked')).toBe('false');
    expect(el.hasAttribute('aria-hidden')).toBe(false);
    expect(el.style.fontSize).toBe('2rem');
    expect(el.disabled).toBe(true);
    expect(el.title).toBe('tip');
    el.disabled = false;
    el.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  test('skips falsy children and flattens numbers', () => {
    const el = h('div', null, false, null, undefined, 'a', 5, h('i'));
    expect(el.childNodes).toHaveLength(3);
    expect(el.textContent).toBe('a5');
  });
});

// ── State machine ─────────────────────────────────────────────────────────────

describe('app state transitions', () => {
  const allowed: Array<[AppState, AppState]> = [
    ['module-select', 'combat'], ['module-select', 'map'],
    ['combat', 'draft'], ['combat', 'gameover'], ['combat', 'victory'],
    ['draft', 'map'], ['map', 'combat'], ['map', 'event'], ['map', 'rest'], ['map', 'shop'],
    ['event', 'map'], ['rest', 'map'], ['shop', 'map'],
    ['gameover', 'module-select'], ['victory', 'module-select'],
  ];

  test.each(allowed)('%s -> %s is allowed', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  test('everything else is blocked, including staying in place', () => {
    const ok = new Set(allowed.map(([a, b]) => `${a}>${b}`));
    for (const from of APP_STATES) {
      for (const to of APP_STATES) {
        const key = `${from}>${to}`;
        if (ok.has(key)) continue;
        // Abandoning a run is the one extra rule.
        const abandon = to === 'module-select' && isInRun(from);
        expect(canTransition(from, to), key).toBe(abandon);
      }
    }
  });

  test('a run can be abandoned from every in-run screen', () => {
    for (const s of ['combat', 'draft', 'map', 'event', 'rest', 'shop'] as AppState[]) expect(canTransition(s, 'module-select')).toBe(true);
    expect(canTransition('gameover', 'combat')).toBe(false);
  });
});

// ── Keyboard routing ──────────────────────────────────────────────────────────

describe('keyboard routing', () => {
  const ctx = (over: Partial<KeyContext> = {}): KeyContext => ({
    state: 'combat', modal: null, screenKeys: new Set<string>(), hasSelection: false, ...over,
  });

  test('ignores modifier combinations and text entry', () => {
    expect(resolveKey({ key: 'e', ctrl: true }, ctx()).type).toBe('none');
    expect(resolveKey({ key: 'e', meta: true }, ctx()).type).toBe('none');
    expect(resolveKey({ key: '1', typing: true }, ctx({ state: 'module-select', screenKeys: new Set(['1']) })).type).toBe('none');
  });

  test('ignores held keys on every screen', () => {
    expect(resolveKey({ key: 'e', repeat: true }, ctx()).type).toBe('none');
    expect(resolveKey({ key: '1', repeat: true }, ctx()).type).toBe('none');
    expect(resolveKey({ key: 'a', repeat: true }, ctx({ state: 'map', screenKeys: new Set(['a']) })).type).toBe('none');
  });

  test('combat: cards, end turn, deck and cancel', () => {
    expect(resolveKey({ key: '3' }, ctx())).toEqual({ type: 'card', index: 2 });
    expect(resolveKey({ key: '7' }, ctx())).toEqual({ type: 'card', index: 6 });
    expect(resolveKey({ key: '0' }, ctx())).toEqual({ type: 'card', index: 9 });
    expect(resolveKey({ key: 'E' }, ctx())).toEqual({ type: 'endTurn' });
    expect(resolveKey({ key: 'd' }, ctx())).toEqual({ type: 'deck' });
    expect(resolveKey({ key: 'Escape' }, ctx()).type).toBe('none');
    expect(resolveKey({ key: 'Escape' }, ctx({ hasSelection: true }))).toEqual({ type: 'cancel' });
  });

  test('regression: D and Esc can no longer corrupt the screen state', () => {
    // Previously `D` flipped the app into a pseudo-state from the draft screen.
    const draft = ctx({ state: 'draft', screenKeys: new Set(['1', '2', '3', 's']) });
    expect(resolveKey({ key: 'd' }, draft)).toEqual({ type: 'deck' }); // opens a modal; state is untouched
    expect(resolveKey({ key: 'd' }, ctx({ state: 'module-select' })).type).toBe('none');
    expect(resolveKey({ key: 'd' }, ctx({ state: 'gameover' })).type).toBe('none');
    expect(resolveKey({ key: 'Escape' }, draft).type).toBe('none');
  });

  test('screen keys route to the active screen', () => {
    const map = ctx({ state: 'map', screenKeys: new Set(['a', 'b']) });
    expect(resolveKey({ key: 'A' }, map)).toEqual({ type: 'screen', key: 'a' });
    expect(resolveKey({ key: 'c' }, map).type).toBe('none');
    const shop = ctx({ state: 'shop', screenKeys: new Set(['1', 'l', 'escape']) });
    expect(resolveKey({ key: 'Escape' }, shop)).toEqual({ type: 'screen', key: 'escape' });
  });

  test('modals swallow screen keys and close on Escape', () => {
    const modal = ctx({ state: 'map', modal: 'settings', screenKeys: new Set(['a']) });
    expect(resolveKey({ key: 'a' }, modal).type).toBe('none');
    expect(resolveKey({ key: 'Escape' }, modal)).toEqual({ type: 'closeModal' });
    expect(resolveKey({ key: 'o' }, modal)).toEqual({ type: 'closeModal' });
    expect(resolveKey({ key: 'd' }, ctx({ modal: 'deck' }))).toEqual({ type: 'closeModal' });
    expect(resolveKey({ key: 'm' }, modal)).toEqual({ type: 'mute' });
    expect(resolveKey({ key: '?' }, modal)).toEqual({ type: 'help' });
  });

  test('global shortcuts work on every screen', () => {
    for (const state of APP_STATES) {
      expect(resolveKey({ key: '?' }, ctx({ state })).type).toBe('help');
      expect(resolveKey({ key: 'm' }, ctx({ state })).type).toBe('mute');
      expect(resolveKey({ key: 'o' }, ctx({ state })).type).toBe('settings');
    }
  });
});

// ── Glossary ──────────────────────────────────────────────────────────────────

describe('keywordize', () => {
  test('is lossless', () => {
    for (const text of [
      'Deal 3 damage and apply Burn 2. Drain 2 enemy CPU.',
      'Gain 4 armor and draw 1 card; Shield Break for 2 turns.',
      'plain text without keywords',
      '',
      'Vulnerable stacks, Root ROOT root, exhaust.',
    ]) {
      expect(keywordize(text).map((p) => p.text).join('')).toBe(text);
    }
  });

  test('finds keywords case-insensitively and by whole word', () => {
    const terms = (s: string) => keywordize(s).filter((p) => p.term).map((p) => p.term);
    expect(terms('Apply BURN and Vulnerable')).toEqual(['burn', 'vulnerable']);
    expect(terms('an armory of armor')).toEqual(['armor']);
    expect(terms('Shield Break')).toEqual(['shieldbreak']);
    expect(terms('Drain 2 enemy CPU')).toEqual(['drain', 'cpu']);
    expect(terms('nothing here')).toEqual([]);
  });

  test('every matched term has a glossary entry', () => {
    const sample = 'burn shield break vulnerable regen root armor stack exhaust drain CPU draw push pull';
    for (const part of keywordize(sample)) if (part.term) expect(glossaryEntry(part.term), part.term).toBeDefined();
    for (const key of GLOSSARY_KEYS) expect(glossaryEntry(key)?.text.length, key).toBeGreaterThan(10);
  });
});

// ── Components ────────────────────────────────────────────────────────────────

describe('card face', () => {
  test('is an accessible button with cost, text and lock reason', () => {
    const card = cardById('OP-002');
    const el = buildCard({ card, shortcut: 2, disabled: true, tag: 'Common', spoken: 'Costs 35 cycles.', reason: 'needs 3 CPU', unaffordable: true });
    expect(el.tagName).toBe('BUTTON');
    expect((el as HTMLButtonElement).disabled).toBe(true);
    expect(el.dataset.cardId).toBe('OP-002');
    const label = el.getAttribute('aria-label') ?? '';
    expect(label).toContain(card.name);
    expect(label).toContain(`costs ${card.cost} CPU`);
    expect(label).toContain('Locked: needs 3 CPU');
    expect(label).toContain('Common. Enemy · range 1–3.');
    expect(label).toContain('Costs 35 cycles.');
    expect(el.classList.contains('unaffordable')).toBe(true);
    expect(el.querySelector('.card-shortcut')?.textContent).toBe('2');
  });

  test('wraps keywords for tooltips and shows previews', () => {
    const el = buildCard({ card: cardById('OP-002'), preview: { damage: 6, armor: 0, heal: 0, selfDamage: 2, fizzles: false, hits: [], push: null } });
    expect(el.querySelectorAll('.kw[data-gloss="burn"]').length).toBeGreaterThan(0);
    expect([...el.querySelectorAll('.preview-chip')].map((c) => c.textContent)).toEqual(['DMG 6', 'SELF -2']);
    expect(el.getAttribute('aria-label')).toContain('Now: 6 damage, You lose 2 HP.');
  });

  test('static cards (deck viewer) are not buttons and show counts', () => {
    const el = buildCard({ card: cardById('OP-001'), interactive: false, count: 3, variant: 'draft' });
    expect(el.tagName).toBe('DIV');
    expect(el.querySelector('.deck-card-count')?.textContent).toBe('×3');
  });

  test('exhaust and upgraded cards are marked', () => {
    const up = buildCard({ card: cardById('OP-001+') });
    expect(up.classList.contains('is-upgraded')).toBe(true);
    const ex = buildCard({ card: cardById('SC-030') });
    expect(ex.querySelector('.fate-badge.is-exhaust')).not.toBeNull();
  });
});

describe('board overlay', () => {
  test('intents stay aligned with living enemies after the boss dies (regression)', () => {
    const c = new CombatSystem({ seed: 'overlay', encounterId: 'cron-d', playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    const before = c.snapshot();
    expect(before.enemies).toHaveLength(2);
    // Kill the boss, keep the minion.
    (c as unknown as { enemies: Array<{ hp: number }> }).enemies[0].hp = 0;
    const snap = c.snapshot();
    const boxes = buildBoardOverlay(snap).filter((e) => e.classList.contains('intent'));
    expect(boxes).toHaveLength(1);
    expect(boxes[0].textContent).toContain('proc.leak');
    expect(boxes[0].textContent).not.toContain(snap.enemies[0].name);
  });

  const panels = (edit: (s: EngineState) => void) => {
    const c = new CombatSystem({ seed: 'panel', encounterId: 'cron-d', playerStart: { q: 0, r: 1 }, enemyStart: { q: 0, r: 0 } });
    const state = c.capture();
    edit(state);
    c.load(state);
    return { snap: c.snapshot(), boxes: buildBoardOverlay(c.snapshot()).filter((e) => e.classList.contains('intent')) };
  };

  test('the announced HP loss counts armor, like the end turn button', () => {
    const open = panels((s) => { s.combat.player.armor = 0; });
    const hit = open.snap.intents.findIndex((i) => i.net > 0);
    expect(open.boxes[hit].querySelector('.intent-result')?.textContent).toBe(`−${open.snap.intents[hit].net} HP`);
    const safe = panels((s) => { s.combat.player.armor = 99; });
    expect(safe.snap.intents[hit].total).toBeGreaterThan(0);
    expect(safe.boxes[hit].querySelector('.intent-result')?.textContent).toBe('blocked');
    // A status gets through although the damage does not.
    const burning = { ...safe.snap, intents: safe.snap.intents.map((i) => ({ ...i, steps: [...i.steps, { type: 'status' as const, status: 'burn' as const, value: 2, duration: 2 }] })) };
    expect(buildBoardOverlay(burning).filter((e) => e.classList.contains('intent'))[hit].querySelector('.intent-result')?.textContent).toBe('hits you');
  });

  test('the CPU chip says how much weakens an action, but not while it is being carried out', () => {
    const c = new CombatSystem({ seed: 'drain', encounterId: 'dockerd', deck: Array.from({ length: 5 }, () => cardById('OP-037')), playerStart: { q: 0, r: 2 }, enemyStart: { q: 0, r: 1 } });
    c.endTurn(); // CONTAIN, EXEC comes next
    const snap = c.snapshot();
    const chip = (acting: string | null) => buildBoardOverlay(snap, acting)[0].querySelector('.status-cpu')?.textContent;
    expect(snap.intents[0].cpu).toBe(2);
    expect(chip(null)).toBe('CPU 5/5 · −4 weakens');
    expect(chip(snap.enemy.uid)).toBe('CPU 5/5');
  });

  test('the CPU of an enemy shows up when it was drained or a card in hand drains it', () => {
    const chip = (edit: (s: EngineState) => void) => panels(edit).boxes[0].querySelector('.status-cpu')?.textContent;
    expect(chip((s) => { s.combat.hand = []; })).toBeUndefined();
    expect(chip((s) => { s.combat.hand = []; s.combat.enemies[0].cpu = 1; })).toMatch(/^CPU 1\//);
    expect(chip((s) => { s.combat.hand = [{ ...cardById('OP-013'), uid: 'x' }]; })).toMatch(/^CPU /);
  });

  test('status chips use the names of the glossary', () => {
    setLang('de');
    const { snap } = panels((s) => { s.combat.player.statuses = [{ kind: 'shieldBreak', value: 1, duration: 2 }]; });
    expect(buildStats(snap).querySelector('.status-chip')?.textContent).toBe('Schildbruch 1/2');
    setLang('en');
  });

  test('the board description mentions both sides', () => {
    const c = new CombatSystem({ seed: 'desc' });
    const text = describeBoard(c.snapshot());
    expect(text).toContain('You are at');
    expect(text).toContain('Enemies:');
  });
});

// ── Screens ───────────────────────────────────────────────────────────────────

describe('screens', () => {
  const run = (module = 'netfilter') => {
    const c = new CombatSystem({ seed: 'screens' });
    c.selectModule(module);
    return c;
  };
  const noop = () => undefined;

  test('module select lists every module, locks the paid ones and binds number keys', () => {
    const actions = { pick: vi.fn(), continueRun: vi.fn(), changeAscension: vi.fn(), setSeed: vi.fn(), useDailySeed: vi.fn(), openSettings: noop, choose: vi.fn(), openBestiary: vi.fn(), playLessons: noop, install: noop, update: noop };
    const view = { meta: defaultMeta(), savedRun: null, ascension: 0, seedText: '', today: '2026-10-16', chosen: 'netfilter' };
    const screen = buildModuleSelect(view, actions);
    expect(screen.el.querySelectorAll('.module-card')).toHaveLength(5);
    expect(screen.el.querySelectorAll('.module-card.locked')).toHaveLength(2);
    expect(Object.keys(screen.keys)).toEqual(expect.arrayContaining(['1', '2', '3', '4', '5', 'arrowleft', 'arrowright']));
    expect('c' in screen.keys).toBe(false);
    screen.keys['2']();
    expect(actions.choose).toHaveBeenCalledWith(MODULES[1]);
    expect(actions.pick).not.toHaveBeenCalled();
    screen.keys['1'](); // already on the stage
    expect(actions.pick).toHaveBeenCalledWith(MODULES[0]);
    screen.keys.b();
    expect(actions.openBestiary).toHaveBeenCalledOnce();
    (screen.el.querySelector('.seed-input') as HTMLInputElement).value = 'abc';
    screen.el.querySelector('.seed-input')?.dispatchEvent(new Event('input'));
    expect(actions.setSeed).toHaveBeenCalledWith('abc');
  });

  test('the stage shows the chosen module with its whole starting deck, and never sells what the player cannot pay', () => {
    for (const mod of MODULES) {
      const { el } = buildModuleSelect({ meta: defaultMeta(), savedRun: null, ascension: 0, seedText: '', today: '2026-10-16', chosen: mod.id }, { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop });
      expect(el.querySelector('.module-name')?.textContent).toBe(mod.name);
      const copies = [...el.querySelectorAll('.deck-slip')].map((slip) => Number(/×(\d+)$/.exec(slip.textContent ?? '')?.[1] ?? 1));
      expect(copies.reduce((a, b) => a + b, 0), mod.id).toBe(startingDeckForModule(mod.id).length);
      expect(el.querySelector<HTMLButtonElement>('.module-start')?.disabled, mod.id).toBe(Boolean(mod.unlockCost));
      expect(el.querySelector('.module-role')?.textContent, mod.id).not.toMatch(/^ms\./);
    }
  });

  test('achievements say in words whether they are done', () => {
    const view = { meta: { ...defaultMeta(), achievements: ['first_boot'] }, savedRun: null, ascension: 0, seedText: '', today: '2026-10-16', chosen: 'netfilter' };
    const { el } = buildModuleSelect(view, { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop });
    const rows = [...el.querySelectorAll('.records-col:first-child .record-row')].map((r) => r.textContent);
    expect(rows[0]).toContain('done: ');
    expect(rows[1]).toContain('open: ');
  });

  test('recent runs count the floors their version had', () => {
    const record = { at: 0, moduleId: 'ext4', ascension: 0, seed: 's', cycles: 0 };
    const history = [{ ...record, won: true, floors: 15, of: 15 }, { ...record, won: true, floors: 12 }];
    const { el } = buildModuleSelect({ meta: { ...defaultMeta(), history }, savedRun: null, ascension: 0, seedText: '', today: '2026-10-16', chosen: 'netfilter' }, { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop });
    const rows = [...el.querySelectorAll('.records-col:last-child .record-row')].map((r) => r.textContent);
    expect(rows[0]).toContain('floor 15/15');
    expect(rows[1]).toContain('floor 12/12');
  });

  test('module select offers continue only with a saved run', () => {
    const c = run();
    const saved = c.serializeRun();
    const screen = buildModuleSelect(
      { meta: defaultMeta(), savedRun: saved, ascension: 0, seedText: '', today: '2026-10-16', chosen: 'netfilter' },
      { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop },
    );
    expect(screen.el.querySelector('.continue-run')).not.toBeNull();
    expect('c' in screen.keys).toBe(true);
  });

  test('seed text typed by the player is never rendered as markup', () => {
    const evil = '<script>window.hacked=1</script>';
    const screen = buildModuleSelect(
      { meta: defaultMeta(), savedRun: null, ascension: 0, seedText: evil, today: '2026-10-16', chosen: 'netfilter' },
      { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop },
    );
    expect(screen.el.querySelector('script')).toBeNull();
    expect((screen.el.querySelector('.seed-input') as HTMLInputElement).value).toBe(evil);
  });

  test('map shows one button per node with letter shortcuts', () => {
    const c = run();
    const choose = vi.fn();
    const screen = buildMapScreen(c.snapshot(), choose);
    const nodes = screen.el.querySelectorAll('.map-node');
    expect(nodes.length).toBe(c.snapshot().nextChoices.length);
    expect(Object.keys(screen.keys).sort()).toEqual(['a', 'b', 'c'].slice(0, nodes.length));
    screen.keys.a();
    expect(choose).toHaveBeenCalledWith(0);
  });

  describe('the map of the act', () => {
    const at = (seed: string, steps: number[]) => {
      const c = new CombatSystem({ seed });
      c.selectModule('ext4');
      for (const step of steps) c.enterNode(Math.min(step, c.snapshot().nextChoices.length - 1));
      return c;
    };
    const pads = (el: HTMLElement, state: string) => [...el.querySelectorAll<HTMLElement>(`.route-pad.${state}`)].map((p) => p.dataset.node);

    test('shows the way behind, the choices, what they still reach, and the boss by name', () => {
      for (let i = 0; i < 12; i += 1) {
        const c = at(`map-${i}`, [1]);
        const snap = c.snapshot();
        const { plan, path } = snap.route;
        const { el } = buildMapScreen(snap, noop);
        expect(pads(el, 'done')).toEqual(['0/0']);
        expect(pads(el, 'here')).toEqual([`1/${path[1]}`]);
        expect(pads(el, 'choice')).toEqual(plan[1].nodes[path[1]].next!.map((n) => `2/${n}`));
        expect(el.querySelectorAll('.route-pad')).toHaveLength(plan.slice(0, 5).flatMap((f) => f.nodes).length);
        expect(el.querySelector('.route-boss-name')?.textContent).toBe(getEnemyInfo(plan[4].nodes[0].enemyId!).name);
        const reached = new Set(plan[1].nodes[path[1]].next!.flatMap((n) => plan[2].nodes[n].next!.map((to) => `3/${to}`)));
        expect(new Set(pads(el, 'open'))).toEqual(new Set([...reached, '4/0']));
      }
    });

    test('looking at a choice lights up exactly what lies behind it', () => {
      const c = at('light', []);
      const snap = c.snapshot();
      const { el } = buildMapScreen(snap, noop);
      const cards = el.querySelectorAll('.map-node');
      cards[0].dispatchEvent(new Event('pointerenter'));
      const lit = pads(el, 'lit');
      const [first] = snap.route.plan[0].nodes[0].next!;
      expect(lit).toContain(`1/${first}`);
      expect(lit).toContain('4/0');
      expect(lit.filter((id) => id!.startsWith('2/'))).toEqual(snap.route.plan[1].nodes[first].next!.map((n) => `2/${n}`));
      expect(el.querySelectorAll(`.trace.lit[data-way="0/0/1/${first}"]`)).toHaveLength(1);
      cards[0].dispatchEvent(new Event('pointerleave'));
      expect(pads(el, 'lit')).toEqual([]);
      expect(el.querySelectorAll('.trace.lit')).toHaveLength(0);
    });

    test('a pad can be clicked like its card', () => {
      const choose = vi.fn();
      const { el } = buildMapScreen(at('click', []).snapshot(), choose);
      el.querySelectorAll<HTMLElement>('.route-pad.choice')[1].click();
      expect(choose).toHaveBeenCalledWith(1);
    });

    test('after a boss the next act opens, and a signal never tells what it hides', () => {
      const c = at('next', [0, 0, 0, 0]);
      const { el } = buildMapScreen(c.snapshot(), noop);
      expect(pads(el, 'choice')).toEqual(['5/0', '5/1']);
      expect(pads(el, 'here')).toEqual([]);
      for (let i = 0; i < 30; i += 1) {
        const snap = at(`secret-${i}`, []).snapshot();
        const n = snap.nextChoices.findIndex((node) => node.type === 'signal');
        if (n === -1) continue;
        const card = buildMapScreen(snap, noop).el.querySelectorAll('.map-node')[n];
        expect(card.getAttribute('aria-label')).toMatch(/^Signal: Something is sending/);
        expect(card.querySelector('.map-minion')).toBeNull();
        return;
      }
      throw new Error('no seed with a signal');
    });
  });

  test('a store has its own picture and three gifts', () => {
    const { el, keys } = buildEventScreen(CACHE_EVENT, [true, true, true], noop);
    expect(el.querySelector<HTMLImageElement>('.place img')?.src).toContain('prop-cache');
    expect(Object.keys(keys)).toEqual(['a', 'b', 'c']);
    expect(el.querySelectorAll('.unaffordable')).toHaveLength(0);
  });

  test('events disable options the player cannot afford', () => {
    const ev = GAME_EVENTS.find((e) => e.choices[0].requiresCycles);
    if (!ev) throw new Error('missing event');
    const first = (open: boolean[]) => buildEventScreen(ev, open, noop).el.querySelectorAll<HTMLButtonElement>('.event-choice')[0];
    const poor = first(ev.choices.map((_, i) => i > 0));
    expect(poor.disabled).toBe(true);
    expect(poor.textContent).toContain('Not enough cycles');
    expect(first(ev.choices.map(() => true)).disabled).toBe(false);
  });

  test('rest always offers a way out, even at full HP with nothing to upgrade', () => {
    const skip = vi.fn();
    const screen = buildRestScreen(
      { hp: 90, maxHp: 90, healAmount: 27, upgradeable: [] },
      { heal: noop, beginUpgrade: noop, skip },
    );
    const buttons = [...screen.el.querySelectorAll<HTMLButtonElement>('.event-choice')];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, false]);
    expect(Object.keys(screen.keys)).toEqual(['c']);
    screen.keys.c();
    expect(skip).toHaveBeenCalledOnce();
  });

  test('shop: number keys buy, L/Esc leave, a card to remove is picked from the deck and compared first', () => {
    const c = run('ext4');
    c.addCycles(300);
    c.openShop();
    const buy = vi.fn();
    const leave = vi.fn();
    const screen = buildShopScreen(c.snapshot(), { buy, leave });
    expect(screen.el.querySelectorAll('.shop-item').length).toBe(c.snapshot().shopStock.length);
    screen.keys['1']();
    expect(buy).toHaveBeenCalledWith(0);
    screen.keys.l();
    expect(leave).toHaveBeenCalled();

    const [choose, confirm, cancel] = [vi.fn(), vi.fn(), vi.fn()];
    const deck = c.snapshot().deckContents;
    const cards = c.cardsFor('removeCard');
    const list = buildCardPick('removeCard', deck, cards, { chosen: null, last: null }, { choose, confirm, cancel });
    const rows = list.el.querySelectorAll<HTMLButtonElement>('.shop-remove-card');
    expect(rows).toHaveLength(new Set(deck.map((d) => d.id)).size);
    rows[1].click();
    expect(choose).toHaveBeenCalledWith(cards[1].id);
    const compare = buildCardPick('removeCard', deck, cards, { chosen: cards[1].id, last: null }, { choose, confirm, cancel });
    expect(compare.el.querySelector('.deck-profile li')?.textContent).toContain(`${deck.length} becomes ${deck.length - 1}`);
    compare.keys.escape();
    expect(choose).toHaveBeenLastCalledWith(null);
    compare.keys.c();
    expect(confirm).toHaveBeenCalledWith(cards[1].id);
    expect(cancel).not.toHaveBeenCalled();
  });

  test('unaffordable shop items are flagged', () => {
    const c = run();
    c.openShop();
    const screen = buildShopScreen(c.snapshot(), { buy: noop, leave: noop });
    expect(screen.el.querySelectorAll('.shop-item.unaffordable').length).toBe(c.snapshot().shopStock.length);
    // Cards, relics and services all say what they cost.
    const labels = [...screen.el.querySelectorAll('.shop-item > button')].map((b) => b.getAttribute('aria-label'));
    c.snapshot().shopStock.forEach((item, i) => expect(labels[i]).toContain(`Costs ${item.price} cycles. Not enough cycles.`));
  });

  test('draft binds 1-3 and S', () => {
    const c = run();
    const items = c.getDraftItems();
    const pick = vi.fn();
    const skip = vi.fn();
    const reroll = vi.fn();
    const screen = buildDraftScreen(c.snapshot(), items, { pick, skip, reroll, rerollCost: 25 });
    expect(Object.keys(screen.keys).sort()).toEqual(['1', '2', '3', 's']); // too poor to reroll
    const rich = buildDraftScreen({ ...c.snapshot(), cycles: 99 }, items, { pick, skip, reroll, rerollCost: 25 });
    rich.keys.r();
    expect(reroll).toHaveBeenCalled();
    screen.keys['2']();
    expect(pick).toHaveBeenCalledWith(items[1]);
    screen.keys.s();
    expect(skip).toHaveBeenCalled();
  });

  test('a relic and a card can both be taken: what is left says so and cannot be rerolled', () => {
    const c = run();
    const actions = { pick: vi.fn(), skip: vi.fn(), reroll: vi.fn(), rerollCost: null };
    const relic = { kind: 'relic', relic: RELIC_LIBRARY[0] } as const;
    const left = buildDraftScreen({ ...c.snapshot(), cycles: 99 }, [relic], actions);
    expect(left.el.textContent).toContain('The relic is yours as well.');
    expect(left.el.querySelector('.draft-reroll')).toBeNull();
    expect(Object.keys(left.keys).sort()).toEqual(['1', 's']);
    const both = buildDraftScreen(c.snapshot(), [...c.getDraftItems(), relic], { ...actions, rerollCost: 25 });
    expect(both.el.textContent).toContain('Take the relic and one of the cards.');
  });

  test('a boss leaves three relics first, and the cards only show once those are done', () => {
    const c = run();
    const relics = RELIC_LIBRARY.filter((r) => r.tier === 'boss').slice(0, 3).map((relic) => ({ kind: 'relic', relic }) as const);
    const { el, keys } = buildDraftScreen({ ...c.snapshot(), cycles: 99 }, [...c.getDraftItems(), ...relics], { pick: noop, skip: noop, reroll: noop, rerollCost: 25 });
    expect(el.querySelectorAll('.relic-card')).toHaveLength(3);
    expect(el.querySelectorAll('.draft-option')).toHaveLength(0);
    expect(Object.keys(keys).sort()).toEqual(['1', '2', '3', 's']);
  });

  test('game over screen shows the seed, a copy button and a focus target', () => {
    const c = run();
    const again = vi.fn();
    const screen = buildGameOver({
      stats: c.snapshot().runStats, cleared: 3, maxFloors: 12, moduleId: 'netfilter', seed: 'my-seed', shareUrl: 'http://x/?seed=my-seed', bounty: 12, outcome: null, newAscension: null, deck: [], relics: [], lastBlow: { cause: { kind: 'enemy', id: 'cron-d' }, action: 'HOURLY', damage: 9 },
    }, again);
    expect(screen.el.querySelector('.last-blow')?.textContent).toMatch(/cron\.d.*9|9.*cron\.d/);
    expect(screen.el.textContent).toContain('Seed my-seed');
    expect(screen.el.querySelector('[data-autofocus]')).not.toBeNull();
    screen.keys.r();
    expect(again).toHaveBeenCalled();
  });

  test('deck viewer groups duplicate cards with counts', () => {
    const c = run();
    const el = buildDeckViewer(c.snapshot(), noop);
    const counts = [...el.querySelectorAll('.deck-card-count')].map((e) => e.textContent);
    expect(counts).toContain('×2'); // netfilter starts with two copies of several cards
    expect(el.querySelector('.deck-viewer-title')?.textContent).toContain(`${c.snapshot().deckContents.length} cards`);
  });
});

describe('settings dialog', () => {
  const baseView = { audio: { ...DEFAULT_AUDIO }, muted: false, fx: 'full' as const, lang: 'en' as const, textScale: 1, autoTarget: true, speed: 1 as const, inRun: true, moduleId: 'netfilter' };
  const actions = () => ({
    setVolume: vi.fn(), toggleMute: vi.fn(), setFx: vi.fn(), setLang: vi.fn(), setTextScale: vi.fn(), setAutoTarget: vi.fn(), setSpeed: vi.fn(),
    replayTutorial: vi.fn(), abandonRun: vi.fn(), close: vi.fn(),
  });

  test('sliders report values and update their readout and aria text', () => {
    const a = actions();
    const el = buildSettings(baseView, a);
    const [master] = el.querySelectorAll<HTMLInputElement>('input[type=range]');
    master.value = '0.35';
    master.dispatchEvent(new Event('input'));
    expect(a.setVolume).toHaveBeenCalledWith('master', 0.35);
    expect(master.getAttribute('aria-valuetext')).toBe('35%');
    expect(master.parentElement?.querySelector('output')?.textContent).toBe('35%');
  });

  test('effects can be chosen and the current level is marked', () => {
    const a = actions();
    const el = buildSettings(baseView, a);
    const radios = [...el.querySelectorAll<HTMLButtonElement>('[role=radio]')];
    // The first two radios are the languages; the next three are the effect levels.
    expect(radios.slice(2, 5).map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    radios[4].click();
    expect(a.setFx).toHaveBeenCalledWith('off');
    // Then the pace: 1x, 2x, instant.
    radios[7].click();
    expect(a.setSpeed).toHaveBeenCalledWith(0);
  });

  test('abandoning a run needs a second confirming click', () => {
    const a = actions();
    const el = buildSettings(baseView, a);
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Abandon run') as HTMLButtonElement;
    button.click();
    expect(a.abandonRun).not.toHaveBeenCalled();
    expect(button.textContent).toContain('confirm');
    button.click();
    expect(a.abandonRun).toHaveBeenCalledOnce();
  });

  test('the run section only appears during a run', () => {
    expect(buildSettings({ ...baseView, inRun: false, moduleId: null }, actions()).textContent).not.toContain('Abandon run');
  });
});

// ── Lessons ───────────────────────────────────────────────────────────────────

describe('lesson panel', () => {
  const lesson = LESSONS[0];
  const make = () => {
    const actions = { next: vi.fn(), retry: vi.fn(), leave: vi.fn() };
    const panel = new LessonPanel(actions);
    document.body.appendChild(panel.el);
    const show = (state: 'playing' | 'done' | 'failed', index = 0) => panel.show({ lesson: LESSONS[index], index, total: LESSONS.length, state, anchor: 'board' });
    return { actions, panel, show };
  };

  test('says what to do, praises, and starts over after a failure', () => {
    const { actions, panel, show } = make();
    show('playing');
    expect(panel.el.textContent).toContain(tr(`les.${lesson.id}.title` as I18nKey));
    panel.el.querySelector<HTMLButtonElement>('.retry')!.click();
    show('failed');
    panel.el.querySelector<HTMLButtonElement>('.primary')!.click();
    expect(actions.retry).toHaveBeenCalledTimes(2);
    show('done');
    expect(document.activeElement).toBe(panel.el.querySelector('.primary'));
    panel.el.querySelector<HTMLButtonElement>('.primary')!.click();
    expect(actions.next).toHaveBeenCalledOnce();
    panel.el.querySelector<HTMLButtonElement>('.leave')!.click();
    expect(actions.leave).toHaveBeenCalledOnce();
  });

  test('nothing is left to skip at the end', () => {
    const { panel, show } = make();
    show('done', LESSONS.length - 1);
    expect(panel.el.querySelector('.leave')).toBeNull();
  });

  test('spotlights the anchor again after the board was rebuilt, and clears it', () => {
    const { panel, show } = make();
    const board = () => document.body.appendChild(h('div', { class: 'board-shell' }));
    const old = board();
    show('playing');
    expect(old.classList.contains('tutorial-highlight')).toBe(true);
    old.remove();
    const fresh = board();
    show('playing');
    expect(fresh.classList.contains('tutorial-highlight')).toBe(true);
    panel.hide();
    expect(fresh.classList.contains('tutorial-highlight')).toBe(false);
    expect(panel.el.classList.contains('hidden')).toBe(true);
  });

  test('touch screens get their own wording, others see key caps', () => {
    const at = (index: number) => { const { panel, show } = make(); show('playing', index); return panel.el.querySelector('.tutorial-body') as HTMLElement; };
    const rule = LESSONS.findIndex((l) => l.id === 'rule');
    expect(at(rule).querySelector('kbd')?.textContent).toBe('Q');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(at(rule).querySelector('kbd')).toBeNull();
    vi.unstubAllGlobals();
  });
});

// ── Tooltips and accessibility helpers ────────────────────────────────────────

describe('tooltip placement', () => {
  test('a result label stays off the hexes it is about', () => {
    const area = { left: 300, top: 200, width: 150, height: 120 };
    expect(placeTooltip(area, { w: 120, h: 30 }, { w: 800, h: 600 }, 8, 10, true).y).toBe(160);
    expect(placeTooltip({ ...area, top: 20 }, { w: 120, h: 30 }, { w: 800, h: 600 }, 8, 10, true).y).toBe(150);
  });

  const viewport = { w: 800, h: 600 };
  const tip = { w: 200, h: 80 };

  test('sits below and centered when there is room', () => {
    const p = placeTooltip({ left: 300, top: 100, width: 100, height: 20 }, tip, viewport);
    expect(p.x).toBe(300 + 50 - 100);
    expect(p.y).toBe(100 + 20 + 10);
  });

  test('flips above near the bottom edge and clamps horizontally', () => {
    const below = placeTooltip({ left: 10, top: 560, width: 40, height: 20 }, tip, viewport);
    expect(below.y).toBeLessThan(560);
    expect(below.x).toBeGreaterThanOrEqual(8);
    const right = placeTooltip({ left: 790, top: 100, width: 0, height: 0 }, tip, viewport);
    expect(right.x + tip.w).toBeLessThanOrEqual(viewport.w - 8);
  });

  test('always stays inside the viewport', () => {
    for (const left of [-50, 0, 400, 900]) {
      for (const top of [-20, 0, 300, 700]) {
        const p = placeTooltip({ left, top, width: 20, height: 20 }, tip, viewport);
        expect(p.x).toBeGreaterThanOrEqual(8);
        expect(p.y).toBeGreaterThanOrEqual(8);
        expect(p.x + tip.w).toBeLessThanOrEqual(viewport.w);
        expect(p.y + tip.h).toBeLessThanOrEqual(viewport.h);
      }
    }
  });
});

describe('TooltipManager', () => {
  test('shows glossary text for data-gloss and custom text for data-tip', () => {
    const root = h('div', null, h('span', { id: 'a', dataset: { gloss: 'burn' } }), h('span', { id: 'b', dataset: { tipTitle: 'Relic', tip: 'Does things' } }));
    document.body.appendChild(root);
    const tm = new TooltipManager(root);
    document.body.appendChild(tm.el);
    tm.showFor(root.querySelector('#a') as HTMLElement);
    expect(tm.isShowing()).toBe(true);
    expect(tm.el.textContent).toContain('Burn');
    tm.showFor(root.querySelector('#b') as HTMLElement);
    expect(tm.el.textContent).toContain('Does things');
    tm.hide();
    expect(tm.isShowing()).toBe(false);
  });

  test('stays hidden for elements without tooltip data', () => {
    const root = h('div', null, h('span', { id: 'x' }));
    const tm = new TooltipManager(root);
    tm.showFor(root.querySelector('#x') as HTMLElement);
    expect(tm.isShowing()).toBe(false);
  });

  test('hover and keyboard focus open it through delegation', () => {
    const target = h('button', { dataset: { gloss: 'cpu' }, text: 'CPU' });
    const root = h('div', null, target);
    document.body.appendChild(root);
    const tm = new TooltipManager(root);
    tm.attach();
    target.dispatchEvent(new Event('focusin', { bubbles: true }));
    expect(tm.isShowing()).toBe(true);
    target.dispatchEvent(new Event('focusout', { bubbles: true }));
    expect(tm.isShowing()).toBe(false);
  });
});

describe('focus helpers', () => {
  test('trapTab cycles focus inside a container', () => {
    const a = h('button', { text: 'a' });
    const b = h('button', { text: 'b' });
    const box = h('div', null, a, b);
    document.body.appendChild(box);
    b.focus();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    expect(trapTab(box, forward)).toBe(true);
    expect(document.activeElement).toBe(a);
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
    expect(trapTab(box, back)).toBe(true);
    expect(document.activeElement).toBe(b);
    expect(trapTab(box, new KeyboardEvent('keydown', { key: 'x' }))).toBe(false);
  });

  test('the announcer re-announces identical messages', () => {
    const a = new Announcer();
    a.say('Round 2');
    const first = a.el.textContent;
    a.say('Round 2');
    expect(a.el.textContent).not.toBe(first);
    expect(a.el.textContent?.trim()).toBe('Round 2');
    expect(a.el.getAttribute('aria-live')).toBe('polite');
  });
});
