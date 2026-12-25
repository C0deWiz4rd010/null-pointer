import { nextFxLevel, type FxLevel } from '../core/fx';
import { soundSystem } from '../audio/SoundSystem';
import type { AudioSettings } from '../audio/audioSettings';
import { DEFAULT_AUDIO } from '../audio/audioSettings';
import type { Mood } from '../audio/musicTheory';
import { CombatSystem, blastRadius, type CardPreview, type CombatSnapshot, type DraftItem, type EnemyIntent } from '../game/combat/CombatSystem';
import type { DeckCard, EngineState, EventOutcome } from '../game/combat/state';
import { MODULES, type ModuleDefinition } from '../game/run/modules';
import { RULES_VERSION } from '../game/run/rules';
import type { CardDefinition } from '../game/cards/types';
import type { GameEvent as CombatEvent } from '../game/combat/events';
import { CACHE_EVENT, GAME_EVENTS, cardPickOf, type CardPick, type EventChoice, type GameEvent } from '../game/data/events';
import {
  applyRunResult,
  dailyDateOfSeed,
  dailySeed,
  isModuleUnlocked,
  todayKey,
  unlockModule,
  type MetaState,
  type RunOutcome,
  type RunRecord,
} from '../game/meta/Meta';
import { LESSONS, createLesson, type LessonState } from '../game/tutorial/lessons';
import { SaveService, browserStorage } from '../game/meta/SaveService';
import { templateOf } from '../game/combat/enemies';
import { DROP_DAMAGE } from '../game/modules/moduleKits';
import { sameHex, type HexPos } from '../game/grid/HexGrid';
import { detectLang, getLang, setLang, t, type Lang, type I18nKey } from '../i18n';
import { fieldDescription } from '../i18n/content';
import { PixiRenderer } from '../renderer/PixiRenderer';
import { Announcer, captureFocusIndex, focusFirst, makeDialog, restoreFocusIndex, trapTab, rememberFocus, restoreFocus, type FocusMemory } from './a11y';
import { canTransition, isInRun, type AppState } from './appState';
import { buildHand, fitCards } from './components/hand';
import { buildBoardOverlay, buildBoot, buildLog, buildStats, describeBoard, fallingText, fighterArchetype, intentText, returning } from './components/hud';
import { CardDrag } from './cardDrag';
import { reasonText, statusName } from './engineText';
import { BossEntrance } from './components/bossEntrance';
import { flashNotice, showCombatIntro, showRoundBanner } from './components/toasts';
import { h, setChildren } from './dom';
import { moveCursor, type CursorDirection } from '../renderer/boardAim';
import { resolveKey, type KeyContext, type ModalKind } from './keyboard';
import { buildRunBar } from './components/deck';
import { buildCardPick } from './screens/cardPick';
import { buildDraftScreen, relicFirst } from './screens/draft';
import { buildReveal, outcomeText } from './screens/reveal';
import { buildEventScreen } from './screens/event';
import { buildBestiary, firstPage } from './screens/bestiary';
import { buildGameOver, buildVictory, type EndView, type LastBlow } from './screens/endScreens';
import { buildMapScreen } from './screens/map';
import { buildConfirm, buildDeckViewer, buildHelp, buildSettings, type ConfirmView } from './screens/modals';
import { buildModuleSelect } from './screens/moduleSelect';
import { buildRestScreen } from './screens/rest';
import { buildShopScreen } from './screens/shop';
import type { KeyMap, Screen } from './screens/types';
import { Installer, registerServiceWorker } from '../pwa';
import { buildShareUrl, parseShareParams } from './share';
import { CARD_MS, ENEMY_PHASE_MS, Playback, buildTimeline, revealsAnything, type PlaySpeed } from './timeline';
import { TooltipManager } from './tooltip';
import { LessonPanel } from './tutorial';

/** Screens between two fights: they carry the line with HP, cycles and deck. */
const BETWEEN_FIGHTS: ReadonlySet<AppState> = new Set<AppState>(['draft', 'map', 'event', 'rest', 'shop']);
const OVERLAY_STATES: ReadonlySet<AppState> = new Set<AppState>(['draft', 'map', 'event', 'rest', 'shop', 'gameover', 'victory']);

/** The upright phone layout, same query as in styles.css: panels above the board instead of beside it. */
const UPRIGHT = '(max-width: 860px) and (min-height: 521px), (max-width: 559px)';
const matches = (query: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/** The tutorial in progress. */
interface LessonRun {
  index: number;
  state: LessonState;
  /** The screen it was started from. */
  back: AppState;
  /** What the player wanted to do before it. */
  then: (() => void) | null;
  /** What could still be taken back in the run. */
  undo: EngineState[];
}

export class NullPointerApp {
  /** The run. It waits here untouched while a lesson is on. */
  private readonly run = new CombatSystem({ seed: `NP-${Date.now().toString(36)}` });
  /** The fight on screen: that of the run, or a lesson. */
  private combat = this.run;
  private readonly renderer = new PixiRenderer();
  private readonly save = new SaveService(browserStorage());
  private meta: MetaState = this.save.loadMeta();

  // DOM
  private readonly shell = h('div', { class: 'shell' });
  private readonly boardHost = h('div', { class: 'board-shell' });
  private readonly layoutEl = h('div', { class: 'layout' });
  private readonly screenOverlay = h('div', { class: 'outcome-overlay hidden' });
  private readonly moduleSelectOverlay = h('div', { class: 'module-select-overlay' });
  private readonly modalOverlay = h('div', { class: 'modal-overlay hidden' });
  private readonly tooltip = new TooltipManager(this.shell);
  private readonly announcer = new Announcer();
  private readonly entrance = new BossEntrance(this.shell);
  private readonly lessonPanel = new LessonPanel({ next: () => this.nextLesson(), retry: () => this.enterLesson(), leave: () => this.leaveLessons(false) });

  // Navigation
  private appState: AppState = 'module-select';
  private lesson: LessonRun | null = null;
  private modal: ModalKind | null = null;
  private modalReturnFocus: HTMLElement | null = null;
  private confirmView: ConfirmView | null = null;
  private screenKeys: KeyMap = {};
  private screenId = '';

  // Screen state
  private draftItems: DraftItem[] = [];
  /** Something of the reward was taken, so the rest can no longer be rerolled. */
  private draftOpened = false;
  private currentEvent: GameEvent = GAME_EVENTS[0];
  /** What came of the last choice in an event, until the player goes on. */
  private revealed: EventOutcome[] | null = null;
  /** A card of the deck is being picked for a rest, a shop or an event. */
  private cardPick: { pick: CardPick; chosen: string | null; /** Looked at last, and where the list stood then. */ last: string | null; scroll: number; apply: (cardId: string) => void } | null = null;
  /**
   * Set when a screen gives way to another. The second half of a double click was meant for the one before: the browser
   * counts it, or it lands on the same spot at once (browsers on phones do not count taps).
   */
  private screenChange: { at: number } | null = null;
  private lastClick = { x: -99, y: -99 };
  /** Module on the stage of the first screen, and the open page of the bestiary. */
  private chosenModule = '';
  private beast: string | null = null;
  private ascensionLevel = 0;
  private seedText = '';
  /** Seed from a shared challenge link, shown as a banner on the module screen. */
  private challengeSeed: string | undefined;
  /** The link was made with other rules, so the run will not play out like the sender's. */
  private challengeOutdated = false;

  // Run state
  private runDaily: string | undefined;
  private runRecorded = false;
  private lastOutcome: RunOutcome | null = null;
  private lastBlow: LastBlow | null = null;
  private newAscensionUnlocked: number | null = null;

  // Combat observation (for sounds and effects)
  private prevOutcome: 'ongoing' | 'victory' | 'defeat' = 'ongoing';
  private prevPlayerHp = 0;
  private prevRound = 1;
  private prevEnemyHps = new Map<string, number>();
  private prevEnemyPhaseTwo = new Set<string>();

  // Playback: the engine is already ahead, the screen catches up on a copy of the fight.
  private readonly playback = new Playback();
  private shown: CombatSystem | null = null;
  private acting: string | null = null;
  /** Announcements shown during a playback: those from before the enemy phase until the round begins. */
  private shownIntents: EnemyIntent[] = [];
  /** Where the keyboard was when the playback began. */
  private playFocus: FocusMemory | null = null;
  /** The enemy phase swallows input that skips it; the player's own cards do not. */
  private skipOnly = false;
  private swallowNext = false;
  /** States before the actions of this turn that can still be taken back. */
  private undoStack: EngineState[] = [];
  /** Hex under the pointer or the keyboard cursor. */
  private aimedHex: HexPos | null = null;
  /** The module ability waits for a click on the board. */
  private aimingAbility = false;
  private hasCursor = false;
  /** Touch: the hex whose effect was shown by the first tap; the second one goes ahead. */
  private tappedHex: HexPos | null = null;
  /** The hexes an aimed area card covers. */
  private aimedCells: HexPos[] = [];
  private logOpen = false;
  private touch = false;
  private drag: CardDrag | null = null;
  /** The card the pointer has pulled out of the hand. */
  private heldUid: string | null = null;
  private readonly installer = new Installer(() => this.renderModuleSelect());
  /** A newer version is installed and starts with the next load. */
  private updated = false;
  private booted: Promise<void> = Promise.resolve();
  /** Space the panels of this fight take at the top of an upright phone; it only grows, so the board stays put. */
  private topInset = 0;
  private panelCount = 0;
  /** What the hand was built from; most steps of an enemy phase do not change it. */
  private handKey = '';

  constructor(private readonly root: HTMLElement) {}

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  async mount(): Promise<void> {
    setLang(detectLang(this.meta.settings.lang));
    document.documentElement.lang = getLang();
    this.readChallengeLink();
    soundSystem.init();
    soundSystem.configure(this.meta.settings.audio, this.meta.settings.muted);
    this.applyTextScale(this.meta.settings.textScale ?? 1);
    document.documentElement.dataset.fx = this.currentFxLevel();

    const overlayTop = h('div', { class: 'overlay-top' });
    this.boardHost.appendChild(overlayTop);
    const hud = h('aside', { class: 'hud', dataset: { role: 'hud' }, aria: { label: 'Status' } });
    const hand = h('div', { class: 'hand-panel', dataset: { role: 'hand' }, aria: { label: 'Hand' } });
    setChildren(this.layoutEl, this.boardHost, hud, hand);

    setChildren(
      this.shell,
      this.layoutEl,
      this.screenOverlay,
      this.moduleSelectOverlay,
      this.modalOverlay,
      this.tooltip.el,
      this.lessonPanel.el,
      this.announcer.el,
    );
    this.root.replaceChildren(this.shell);
    this.tooltip.attach();
    this.attachUiSounds();
    this.shell.addEventListener('click', (e) => {
      if (e.detail === 0) return; // from the keyboard
      const { screenChange, lastClick } = this;
      const sameSpot = Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < 24;
      if (screenChange && (e.detail > 1 || (sameSpot && e.timeStamp - screenChange.at < 350))) { e.stopPropagation(); return; }
      this.screenChange = null;
      this.lastClick = { x: e.clientX, y: e.clientY };
    }, { capture: true });
    this.modalOverlay.addEventListener('click', (e) => { if (e.target === this.modalOverlay) this.closeModal(); });

    // The menu is there at once; the board loads behind it. A click that comes earlier waits for it.
    let ready = () => {};
    this.booted = new Promise((resolve) => { ready = resolve; });
    this.renderModuleSelect();
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.attachSkip();
    await this.renderer.attach(this.boardHost);
    this.renderer.setFxLevel(this.currentFxLevel());
    this.renderer.setTextScale(this.meta.settings.textScale ?? 1);
    const canvas = this.boardHost.querySelector('canvas');
    canvas?.setAttribute('role', 'img');
    canvas?.addEventListener('contextmenu', (e) => { e.preventDefault(); this.cancelSelection(); });

    window.addEventListener('resize', () => { this.topInset = 0; this.fitBoard(); });
    this.renderer.onHexClick((hex) => this.onHexClick(hex));
    this.renderer.onHexHover((hex, x, y) => this.onHexHover(hex, x, y));
    this.renderer.onHexHold((hex, x, y) => this.onHexHover(hex, x, y));
    this.drag = new CardDrag(this.rebuiltParts()[2], this.shell, {
      lift: (uid) => this.liftCard(uid),
      move: (x, y, overHand) => this.moveCard(x, y, overHand),
      aims: (x, y) => { const hex = this.renderer.hexAtClient(x, y); return hex !== null && this.combat.snapshot().validTargetHexes.some((h2) => sameHex(h2, hex)); },
      drop: (x, y) => this.dropCard(x, y),
      cancel: () => this.putCardBack(),
    });

    registerServiceWorker({
      onUpdateReady: () => {
        this.updated = true;
        flashNotice(this.shell, t('toast.update'), t('toast.updateBody'));
        this.renderModuleSelect();
      },
    });
    this.render();
    ready();
  }

  /** `?seed=...&module=...&asc=...` pre-fills the module screen; the address bar is cleaned afterwards. */
  private readChallengeLink(): void {
    const challenge = parseShareParams(window.location.search);
    if (!challenge) return;
    this.seedText = challenge.seed;
    if (challenge.module) this.chosenModule = challenge.module;
    this.challengeSeed = challenge.seed;
    this.challengeOutdated = (challenge.rules ?? 1) !== RULES_VERSION;
    if (challenge.ascension !== undefined) this.ascensionLevel = Math.min(challenge.ascension, this.meta.maxAscension);
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      // Some embedded contexts forbid history changes; the banner still works.
    }
  }

  /** Hover and click feedback for buttons. Cards and shop items have their own, more specific sounds. */
  private attachUiSounds(): void {
    const own = '.card, .draft-card, .shop-item, .shop-remove-card';
    this.shell.addEventListener('pointerover', (e) => {
      // Rebuilt buttons under a resting mouse fire again while a turn plays out.
      if ((e as PointerEvent).pointerType === 'touch' || this.playback.active) return;
      const button = (e.target as Element).closest('button');
      if (!button || (button as HTMLButtonElement).disabled) return;
      if (button.contains(e.relatedTarget as Node | null)) return;
      soundSystem.play('uiHover');
    });
    this.shell.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button || (button as HTMLButtonElement).disabled || button.matches(own)) return;
      soundSystem.play('uiClick');
    });
  }

  // ── State machine ──────────────────────────────────────────────────────────

  private setState(next: AppState): boolean {
    if (!canTransition(this.appState, next)) {
      console.warn(`Blocked illegal screen transition ${this.appState} -> ${next}`);
      return false;
    }
    this.appState = next;
    this.screenChange = { at: performance.now() };
    this.closeChoice();
    this.tooltip.hide();
    return true;
  }

  /** What was open on a screen never outlives it. */
  private closeChoice(): void {
    this.cardPick = null;
    this.revealed = null;
  }

  // ── Run lifecycle ──────────────────────────────────────────────────────────

  private resolveSeed(): string {
    const typed = this.seedText.trim();
    return typed || `NP-${Date.now().toString(36)}-${Math.floor(Math.random() * 36 ** 3).toString(36)}`;
  }

  private resetCombatTracking(): void {
    this.playback.cancel();
    this.shown = null;
    this.acting = null;
    this.combat.takeEvents(); // the opening hand is simply there
    this.prevOutcome = 'ongoing';
    this.prevRound = 1;
    this.prevEnemyHps.clear();
    this.prevEnemyPhaseTwo.clear();
    this.prevPlayerHp = this.combat.snapshot().player.hp;
  }

  /** Takes the enemies as they are: nothing about them is news. */
  private knowEnemies({ enemies }: Pick<CombatSnapshot, 'enemies'>): void {
    this.prevEnemyHps = new Map(enemies.map((e) => [e.uid, e.hp]));
    this.prevEnemyPhaseTwo = new Set(enemies.filter((e) => e.phaseTwo).map((e) => e.uid));
  }

  /** A click on a module: unlock it, or start a run. Both ask first if something would be lost. */
  private pickModule(mod: ModuleDefinition): void {
    // Clicks during loading queue up; the first one counts.
    if (this.appState !== 'module-select') return;
    if (!isModuleUnlocked(this.meta, mod.id)) {
      const cost = mod.unlockCost ?? 0;
      if (this.meta.bounty < cost) { this.tryUnlockModule(mod); return; }
      this.askConfirm({
        title: t('confirm.unlockTitle', { name: mod.name }),
        body: t('confirm.unlockBody', { cost, bounty: this.meta.bounty }),
        action: { label: t('confirm.unlockYes'), run: () => this.tryUnlockModule(mod) },
      });
      return;
    }
    const saved = this.save.loadRun();
    if (!saved) { this.setOff(mod); return; }
    this.askConfirm({
      title: t('confirm.newRunTitle'),
      body: t('confirm.newRunBody', { floor: saved.path.length }),
      action: { label: t('confirm.newRunYes'), run: () => this.setOff(mod) },
    });
  }

  /** Starts a run; whoever plays for the first time is shown the ropes before it. */
  private setOff(mod: ModuleDefinition): void {
    if (this.meta.settings.tutorialDone) this.startRun(mod);
    else this.startLessons(() => this.startRun(mod));
  }

  private startRun(mod: ModuleDefinition): void {
    const seed = this.resolveSeed();
    this.runDaily = dailyDateOfSeed(seed);
    this.runRecorded = false;
    this.lastOutcome = null;
    this.lastBlow = null;
    this.newAscensionUnlocked = null;
    this.save.clearRun();
    this.combat.setSeed(seed);
    this.combat.setAscension(this.runDaily ? 0 : this.ascensionLevel);
    this.combat.selectModule(mod.id);
    this.draftItems = [];
    if (!this.setState('combat')) return;
    this.beginCombat();
  }

  private tryUnlockModule(mod: ModuleDefinition): void {
    const next = unlockModule(this.meta, mod.id, mod.unlockCost ?? 0);
    if (!next) { soundSystem.play('uiError'); this.announcer.say(t('say.locked', { name: mod.name, cost: mod.unlockCost ?? 0 })); return; }
    this.updateMeta(() => next);
    soundSystem.play('unlock');
    this.announcer.say(t('say.unlocked', { name: mod.name }));
    this.renderModuleSelect();
  }

  private continueRun(): void {
    if (this.appState !== 'module-select') return;
    const run = this.save.loadRun();
    if (!run || !this.combat.restoreRun(run)) {
      this.save.clearRun();
      soundSystem.play('uiError');
      this.renderModuleSelect();
      return;
    }
    this.runDaily = dailyDateOfSeed(run.seed);
    this.runRecorded = false;
    this.lastOutcome = null;
    this.ascensionLevel = Math.min(run.ascension, this.meta.maxAscension);
    this.resetCombatTracking();
    if (!this.setState('map')) return;
    this.renderModuleSelect();
    this.render();
  }

  /** Folds the finished run into the persistent meta state (once per run). */
  private finishRun(snap: CombatSnapshot, won: boolean): void {
    if (this.runRecorded) return;
    this.runRecorded = true;
    const record: RunRecord = {
      at: Date.now(),
      moduleId: snap.selectedModuleId,
      ascension: snap.ascension,
      seed: this.combat.getSeed(),
      won,
      floors: won ? snap.maxEncounters : Math.max(0, snap.encounterNumber - 1),
      of: snap.maxEncounters,
      cycles: snap.cycles,
      daily: this.runDaily,
    };
    const outcome = applyRunResult(this.meta, { record, stats: snap.runStats, deckSize: snap.deckSize, relicCount: snap.relics.length });
    this.lastOutcome = outcome;
    this.newAscensionUnlocked = outcome.meta.maxAscension > this.meta.maxAscension ? outcome.meta.maxAscension : null;
    this.updateMeta(() => outcome.meta);
    this.save.clearRun();
    if (outcome.newAchievements.length > 0) soundSystem.play('achievement');
  }

  private abandonRun(): void {
    this.playback.finish();
    if (!isInRun(this.appState)) return;
    const snap = this.combat.snapshot();
    this.finishRun(snap, false);
    this.closeModal();
    this.backToModuleSelect(true);
  }

  private backToModuleSelect(force = false): void {
    if (force) {
      this.appState = 'module-select';
      this.closeChoice();
    } else if (!this.setState('module-select')) return;
    this.tooltip.hide();
    this.resetCombatTracking();
    this.render();
    this.renderModuleSelect();
  }

  // ── Navigation actions ─────────────────────────────────────────────────────

  private chooseNode(index: number): void {
    const unknown = this.combat.snapshot().nextChoices[index]?.type === 'signal';
    const node = this.combat.enterNode(index);
    if (!node) return;
    soundSystem.play('enterNode');
    const source = unknown ? t('map.signalWas', { what: node.enemyId ? '' : t(`map.${node.type}` as I18nKey) }).trim() : '';
    // A fight has a banner of its own: there the name of the enemy follows.
    if (source && !node.enemyId) flashNotice(this.shell, t('map.signal'), source);
    if (node.enemyId) {
      if (this.setState('combat')) this.beginCombat(source);
    } else if (node.type === 'rest') {
      if (this.setState('rest')) this.render();
    } else if (node.type === 'cache') {
      this.currentEvent = CACHE_EVENT;
      if (this.setState('event')) this.render();
    } else if (node.type === 'event') {
      this.currentEvent = this.combat.drawEvent();
      if (this.setState('event')) this.render();
    } else if (node.type === 'shop') {
      this.combat.openShop();
      if (this.setState('shop')) this.render();
    }
  }

  /** Back to the route map after a non-combat node was resolved (also autosaves). */
  private afterNode(): void {
    if (!this.setState('map')) return;
    this.save.saveRun(this.combat.serializeRun());
    this.render();
  }

  private beginCombat(source = ''): void {
    this.draftItems = [];
    this.undoStack = [];
    this.clearAim();
    this.resetCombatTracking();
    this.topInset = 0;
    this.setLogOpen(false);
    this.renderer.resetFight();
    this.render();
    const snap = this.combat.snapshot();
    if (snap.enemyTier === 'boss') this.entrance.show(snap);
    else showCombatIntro(this.shell, snap, source);
    this.remember(snap.enemies.map((e) => e.id));
    this.announcer.say(t('say.engaged', { enemy: snap.enemies[0]?.name ?? t('hud.enemy'), floor: snap.encounterNumber, total: snap.maxEncounters }));
  }

  /** Enemies the player has met have a page in the bestiary. */
  private remember(ids: string[]): void {
    const fresh = ids.filter((id) => !this.meta.seen.includes(id));
    if (fresh.length > 0) this.updateMeta((m) => ({ ...m, seen: [...new Set([...m.seen, ...fresh])] }));
  }

  // ── Tutorial ───────────────────────────────────────────────────────────────

  /** Plays the lessons, then goes on with `then` or back to where the player was. */
  private startLessons(then: (() => void) | null): void {
    this.lesson = { index: 0, state: 'playing', back: this.lesson?.back ?? this.appState, then: then ?? this.lesson?.then ?? null, undo: this.lesson?.undo ?? this.undoStack };
    this.enterLesson();
  }

  private enterLesson(): void {
    if (!this.lesson) return;
    this.lesson.state = 'playing';
    this.appState = 'combat';
    this.swapFight(createLesson(LESSONS[this.lesson.index]));
    this.lessonPanel.relocalize();
    this.render();
  }

  private nextLesson(): void {
    if (!this.lesson) return;
    if (this.lesson.index + 1 >= LESSONS.length) { this.leaveLessons(true); return; }
    this.lesson.index += 1;
    this.enterLesson();
  }

  private leaveLessons(completed: boolean): void {
    const { lesson } = this;
    if (!lesson) return;
    this.lesson = null;
    this.lessonPanel.hide();
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, tutorialDone: true } }));
    if (completed) this.announcer.say(t('say.tutorialDone'));
    this.appState = lesson.back;
    this.swapFight(this.run);
    this.undoStack = lesson.undo;
    if (lesson.then) lesson.then();
    else this.render();
  }

  /** Puts another fight on the board, as if it had been there all along. */
  private swapFight(combat: CombatSystem): void {
    this.drag?.stop();
    this.playback.cancel();
    this.layoutEl.classList.remove('is-playing');
    this.combat = combat;
    this.undoStack = [];
    this.aimingAbility = false;
    this.clearAim();
    this.resetCombatTracking();
    const snap = combat.snapshot();
    this.prevRound = snap.round;
    this.knowEnemies(snap);
    this.topInset = 0;
    this.setLogOpen(false);
    this.renderer.resetFight();
  }

  /** Shows the note of the lesson, once the screen has caught up with the fight. */
  private syncLesson(snap: CombatSnapshot): void {
    this.layoutEl.classList.toggle('is-lesson', this.lesson !== null);
    if (!this.lesson || this.shown) return;
    const { index, state } = this.lesson;
    this.syncInert();
    this.lessonPanel.show({ lesson: LESSONS[index], index, total: LESSONS.length, state, anchor: LESSONS[index].anchor(snap) });
  }

  // ── Combat actions ─────────────────────────────────────────────────────────

  private needsTarget(card: CardDefinition): boolean {
    return this.combat.needsTarget(card);
  }

  private onCardClicked(card: DeckCard): void {
    this.playback.finish();
    if (this.appState !== 'combat') return;
    const snap = this.combat.snapshot();
    const play = snap.playability[card.id];
    if (!play?.canPlay) {
      soundSystem.play('uiError');
      this.announcer.say(t('say.cantPlay', { card: card.name, reason: reasonText(play?.reason) }));
      return;
    }
    if (!this.needsTarget(card)) {
      this.playCard(card);
      return;
    }
    if (this.touch) this.clearAim();
    this.aimingAbility = false;
    const wasSelected = snap.selectedUid === card.uid;
    this.combat.selectCard(card.uid);
    if (wasSelected) { soundSystem.play('uiBack'); this.render(); return; }
    soundSystem.play('cardSelect');
    const after = this.combat.snapshot();
    const auto = this.meta.settings.autoTarget !== false && card.target === 'enemy' && after.validTargetHexes.length === 1;
    if (auto) {
      this.playCard(card, after.validTargetHexes[0]);
      return;
    }
    this.announcer.say(t('say.selected', { card: card.name, n: after.validTargetHexes.length }));
    this.render();
  }

  /** Picks a card up with the pointer. */
  private liftCard(uid: string): boolean {
    this.playback.finish();
    const snap = this.combat.snapshot();
    const card = snap.hand.find((c) => c.uid === uid);
    if (this.appState !== 'combat' || this.modal || !card || !snap.playability[card.id]?.canPlay) return false;
    this.clearAim();
    this.aimingAbility = false;
    this.heldUid = uid;
    const wanted = this.needsTarget(card) ? uid : null;
    if (snap.selectedUid !== wanted) this.combat.selectCard(wanted ?? snap.selectedUid ?? uid);
    soundSystem.play('cardSelect');
    this.render();
    return true;
  }

  /** A held card shows what it would do, just like a chosen one under a hovering mouse. */
  private moveCard(x: number, y: number, overHand: boolean): void {
    const hex = overHand ? null : this.renderer.hexAtClient(x, y);
    if (hex ? this.aimedHex && sameHex(this.aimedHex, hex) : !this.aimedHex) return;
    this.onHexHover(hex, x, y);
    this.renderer.setHover(hex);
  }

  private dropCard(x: number, y: number): void {
    const snap = this.combat.snapshot();
    const card = snap.hand.find((c) => c.uid === this.heldUid);
    this.heldUid = null;
    if (!card || this.appState !== 'combat') { this.render(); return; }
    if (!this.needsTarget(card)) { this.playCard(card); return; }
    const hex = this.renderer.hexAtClient(x, y);
    const targets = snap.validTargetHexes;
    // Dropped on an enemy out of reach means that one, not the other.
    const other = hex && snap.enemies.some((e) => e.hp > 0 && sameHex(e.position, hex));
    const only = this.meta.settings.autoTarget !== false && card.target === 'enemy' && targets.length === 1 && !other ? targets[0] : undefined;
    const target = targets.find((h2) => hex && sameHex(h2, hex)) ?? only;
    if (target) { this.playCard(card, target); return; }
    soundSystem.play('uiError');
    this.announcer.say(t('say.badTarget'));
    this.putCardBack();
  }

  /** The card in the hand of the player is played anywhere, so the hexes offer nothing of their own. */
  private holdsFreeCard(): boolean {
    const card = this.heldUid ? this.combat.snapshot().hand.find((c) => c.uid === this.heldUid) : undefined;
    return card !== undefined && !this.needsTarget(card);
  }

  private putCardBack(): void {
    this.heldUid = null;
    this.cancelSelection();
    this.render();
  }

  private playCard(card: DeckCard, hex?: HexPos): void {
    soundSystem.playCard(card);
    this.renderer.aimCard(hex ?? null);
    this.perform(() => this.combat.playCard(card.uid, hex), CARD_MS, false);
  }

  /** Uses the ability of the module; if it needs a hex, the next click on the board chooses it. */
  private onAbility(): void {
    this.playback.finish();
    if (this.appState !== 'combat' || this.modal) return;
    const { ability, selectedUid } = this.combat.snapshot();
    if (!ability.ready) {
      soundSystem.play('uiError');
      this.announcer.say(t('say.cantPlay', { card: ability.name, reason: reasonText(ability.reason) }));
      return;
    }
    if (!ability.aim) { this.runAbility(); return; }
    if (this.aimingAbility) { this.cancelSelection(); return; }
    if (this.touch) this.clearAim();
    if (selectedUid) this.combat.selectCard(selectedUid);
    this.aimingAbility = true;
    soundSystem.play('cardSelect');
    this.announcer.say(t('say.selected', { card: ability.name, n: ability.targets.length }));
    this.render();
  }

  private runAbility(hex?: HexPos): void {
    if (this.combat.snapshot().ability.moduleId !== 'wireguard') soundSystem.play('cpu');
    this.perform(() => this.combat.useAbility(hex), CARD_MS, false);
  }

  /** Runs an engine command at once and then shows its events one after the other. */
  private perform(command: () => void, limit: number, skipOnly: boolean): void {
    this.playback.finish();
    this.aimingAbility = false;
    this.combat.takeEvents();
    const { selectedUid, intents } = this.combat.snapshot();
    if (selectedUid) this.combat.selectCard(selectedUid);
    const before = this.combat.capture();
    const shown = this.combat.fork();
    command();
    const events = this.combat.takeEvents();
    if (skipOnly || revealsAnything(events, before, this.combat.capture())) this.undoStack = [];
    else this.undoStack.push(before);
    this.clearAim();
    this.takeStock(events);
    this.shownIntents = skipOnly ? intents : this.combat.snapshot().intents;
    this.playFocus = rememberFocus(this.rebuiltParts());
    const speed = this.meta.settings.speed ?? 1;
    const beats = buildTimeline(events, limit, speed, this.currentFxLevel() !== 'off');
    this.renderer.beginEvents(events, speed);
    this.shown = shown;
    this.skipOnly = skipOnly;
    this.layoutEl.classList.toggle('is-playing', skipOnly);
    let taken = 0;
    const sayDamage = () => {
      if (taken > 0) this.announcer.say(t('say.damage', { n: taken }));
      taken = 0;
    };
    this.playback.start(beats, {
      onBeat: (events, rushed) => {
        shown.replay(events);
        taken += this.showEvents(events, rushed);
        if (events.some((e) => e.type === 'round')) {
          this.shownIntents = this.combat.snapshot().intents;
          sayDamage();
        }
        this.render();
      },
      onDone: () => {
        this.shown = null;
        this.acting = null;
        this.layoutEl.classList.remove('is-playing');
        sayDamage();
        if (this.lesson && this.lesson.state !== 'playing') soundSystem.play(this.lesson.state === 'done' ? 'achievement' : 'uiError');
        this.render();
        this.playFocus = null;
        if (this.aimedHex && this.appState === 'combat') this.showHexInfo(this.aimedHex);
      },
    });
  }

  /**
   * Any key or press during the enemy phase shows the rest of it at once and does nothing else,
   * so an impatient tap never plays a card by accident.
   */
  private attachSkip(): void {
    const skip = (e: Event) => {
      if (this.entrance.active) {
        // The key that chose the boss is often still down.
        if (!(e instanceof KeyboardEvent && e.repeat)) this.entrance.end();
        e.preventDefault();
        e.stopImmediatePropagation();
        return true;
      }
      if (!this.playback.active || !this.skipOnly) return false;
      e.preventDefault();
      e.stopImmediatePropagation();
      // The key that ended the turn is often still down: its repeats do not count as impatience.
      if (!(e instanceof KeyboardEvent && e.repeat)) this.playback.finish();
      return true;
    };
    const release = () => { setTimeout(() => this.playback.release(), 0); };
    document.addEventListener('keydown', (e) => {
      this.swallowNext = false;
      this.touch = false;
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key) || /^F\d+$/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!skip(e) && e.key === ' ') this.playback.hold(); // Space clicks a button when it is released
    }, { capture: true });
    document.addEventListener('keyup', release, { capture: true });
    document.addEventListener('pointerdown', (e) => {
      this.touch = e.pointerType === 'touch';
      if (this.touch) this.tooltip.hide();
      this.swallowNext = skip(e);
      if (!this.swallowNext) this.playback.hold();
    }, { capture: true });
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, release, { capture: true });
    window.addEventListener('blur', release);
    for (const type of ['click', 'contextmenu']) {
      document.addEventListener(type, (e) => {
        if (!this.swallowNext) return;
        this.swallowNext = false;
        e.preventDefault();
        e.stopPropagation();
      }, { capture: true });
    }
  }

  private onHexClick(hex: HexPos): void {
    this.playback.finish();
    if (this.appState !== 'combat' || this.modal) return;
    const snap = this.combat.snapshot();
    if (this.previewsFirst(snap, hex)) return;
    if (this.aimingAbility) {
      if (snap.ability.targets.some((h2) => sameHex(h2, hex))) { this.runAbility(hex); return; }
      soundSystem.play('uiError');
      this.announcer.say(t('say.badTarget'));
      return;
    }
    const card = snap.hand.find((c) => c.uid === snap.selectedUid);
    if (!card) {
      if (snap.stepTargets.some((h2) => sameHex(h2, hex))) this.step(hex);
      else if (this.touch) this.showHexInfo(hex);
      return;
    }
    if (!snap.validTargetHexes.some((h2) => sameHex(h2, hex))) {
      soundSystem.play('uiError');
      this.announcer.say(t('say.badTarget'));
      return;
    }
    this.playCard(card, hex);
  }

  /** Touch has no hovering: the first tap shows what a card or a step would do on a hex, the second does it. Attacks show it on the card already. */
  private previewsFirst(snap: CombatSnapshot, hex: HexPos): boolean {
    const card = snap.hand.find((c) => c.uid === snap.selectedUid);
    const targets = this.aimingAbility ? snap.ability.targets : card ? snap.validTargetHexes : snap.stepTargets;
    // The damage is on the card, unless guards and the like make it differ from enemy to enemy.
    if (!this.touch || (card?.target === 'enemy' && new Set(targets.map((h2) => this.combat.previewCard(card.uid, h2)?.damage)).size <= 1)) return false;
    if (!targets.some((h2) => sameHex(h2, hex)) || (this.tappedHex && sameHex(this.tappedHex, hex))) return false;
    this.tappedHex = hex;
    this.aimedHex = hex;
    this.renderer.setHover(hex);
    const { lines } = this.showHexInfo(hex);
    this.announcer.say(lines.join('. '));
    return true;
  }

  private setLogOpen(open: boolean): void {
    this.logOpen = open;
    this.layoutEl.classList.toggle('log-open', open);
    this.layoutEl.querySelector('.log-button')?.setAttribute('aria-expanded', String(open));
  }

  private step(hex: HexPos): void {
    this.perform(() => this.combat.stepTo(hex), CARD_MS, false);
  }

  /** Takes the last card or step back, as long as it told the player nothing new. */
  private undo(): void {
    if (this.appState !== 'combat' || (this.skipOnly && this.playback.active)) return;
    this.playback.finish();
    const state = this.undoStack.pop();
    if (!state) { soundSystem.play('uiError'); this.announcer.say(t('say.noUndo')); return; }
    this.aimingAbility = false;
    this.combat.load(state);
    const { player, enemies } = this.combat.snapshot();
    this.prevPlayerHp = player.hp;
    this.knowEnemies({ enemies });
    this.clearAim();
    soundSystem.play('uiBack');
    this.announcer.say(t('say.undone'));
    this.render();
  }

  private clearAim(): void {
    this.aimedHex = null;
    this.tappedHex = null;
    this.hasCursor = false;
    this.renderer.setHover(null);
    this.renderer.showAim(null);
    this.tooltip.hide();
  }

  /** Arrow keys walk over the board like a pointer; Enter plays the card or steps there. */
  private moveBoardCursor(direction: CursorDirection): void {
    const { grid, player } = this.combat.snapshot();
    this.aimedHex = this.aimedHex ? moveCursor(grid, this.aimedHex, direction) : { ...player.position };
    this.hasCursor = true;
    // From here on Enter belongs to the board, until the focus moves to a control again.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.renderer.setHover(this.aimedHex);
    const { title, lines } = this.showHexInfo(this.aimedHex);
    this.announcer.say([title, ...lines].join('. '));
  }

  private cancelSelection(): void {
    this.clearAim();
    const snap = this.combat.snapshot();
    if (this.appState !== 'combat' || (!snap.selectedUid && !this.aimingAbility)) return;
    this.aimingAbility = false;
    if (snap.selectedUid) this.combat.selectCard(snap.selectedUid);
    soundSystem.play('uiBack');
    this.render();
  }

  private endTurn(): void {
    if (this.skipOnly && this.playback.active) return;
    this.playback.finish();
    if (this.appState !== 'combat' || !this.combat.snapshot().canEndTurn) return;
    soundSystem.play('endTurn');
    this.perform(() => this.combat.endTurn(), ENEMY_PHASE_MS, true);
  }

  /** Numbers, sounds and highlights for one beat. Returns the damage the player took. */
  private showEvents(events: readonly CombatEvent[], rushed: boolean): number {
    const player = this.combat.snapshot().player.uid;
    let taken = 0;
    for (const ev of events) {
      if (ev.type === 'action') {
        // Once the next enemy acts, the marks of the last one are history.
        if (this.skipOnly) this.shownIntents = this.shownIntents.filter((i) => i.uid !== this.acting || i.uid === ev.target);
        this.acting = ev.target;
      }
      if (ev.type === 'round' || ev.type === 'end') this.acting = null;
      if (ev.type === 'hit' && ev.target === player) taken += ev.net;
      const died = () => { if (ev.type === 'death' && ev.target !== player) soundSystem.play(this.isLeader(ev.target) ? 'bossDeath' : 'enemyDeath'); };
      // Even whoever skips ahead hears that somebody fell.
      if (rushed) { died(); continue; }
      // A sound belongs to the moment the blow arrives, not to the one it leaves.
      this.renderer.showEvent(ev, player, () => {
        soundSystem.playEvent(ev, player);
        died();
      });
    }
    return taken;
  }

  /** Is this the enemy an elite or boss fight is about? */
  private isLeader(uid: string): boolean {
    const snap = this.combat.snapshot();
    return uid === snap.enemy.uid && snap.enemyTier !== 'normal';
  }

  private onHexHover(hex: HexPos | null, clientX: number, clientY: number): void {
    this.hasCursor = false;
    this.aimedHex = hex;
    if (!hex || this.appState !== 'combat' || this.holdsFreeCard()) { this.clearAim(); return; }
    this.showHexInfo(hex, { x: clientX, y: clientY });
  }

  private showHexInfo(hex: HexPos, at = this.renderer.hexToClient(hex)): { title: string; lines: string[] } {
    const action = this.describeAction(hex);
    const again = this.tappedHex && sameHex(this.tappedHex, hex) ? [t('confirm.tapAgain')] : [];
    if ((this.aimingAbility || this.combat.snapshot().selectedUid) && action.length > 0) {
      // Only the result, and beside what is hit: the target itself has to stay visible.
      this.tooltip.showResult(this.boundsOf(this.aimedCells.length > 0 ? this.aimedCells : [hex]), [...action, ...again].join('\n'));
      return { title: '', lines: [...action, ...again] };
    }
    const info = this.describeHex(hex, action);
    info.lines.push(...again);
    if (info.lines.length === 0) this.tooltip.hide();
    else this.tooltip.showAtPoint(at.x, at.y + 6, info.title, info.lines.join('\n'));
    return info;
  }

  /** The window area of some hexes, figures on them included. */
  private boundsOf(cells: HexPos[]): { left: number; top: number; width: number; height: number } {
    const points = cells.map((cell) => this.renderer.hexToClient(cell));
    const side = this.renderer.hexToClient({ q: cells[0].q + 1, r: cells[0].r }).x - points[0].x;
    const left = Math.min(...points.map((p) => p.x)) - side / 2;
    const top = Math.min(...points.map((p) => p.y)) - side * 1.1;
    return { left, top, width: Math.max(...points.map((p) => p.x)) + side / 2 - left, height: Math.max(...points.map((p) => p.y)) + side * 0.6 - top };
  }

  /** What the selected card or a step would do on `hex`. Also draws it on the board. */
  private describeAction(hex: HexPos): string[] {
    this.aimedCells = [];
    this.renderer.showAim(null);
    if (this.shown) return [];
    const snap = this.combat.snapshot();
    if (this.aimingAbility) {
      if (!snap.ability.targets.some((h2) => sameHex(h2, hex))) return [];
      if (snap.ability.moduleId !== 'wireguard') return [t('tip.dropHere', { n: DROP_DAMAGE })];
      const trial = this.combat.fork();
      trial.useAbility(hex);
      const { damage, lethal } = trial.forecastTurn();
      return [t('tip.swap'), lethal ? t('tip.stepLethal') : damage > 0 ? t('tip.stepDamage', { n: damage }) : t('tip.stepSafe')];
    }
    const card = snap.hand.find((c) => c.uid === snap.selectedUid);
    if (card) {
      if (!snap.validTargetHexes.some((h2) => sameHex(h2, hex))) return [];
      const preview = this.combat.previewCard(card.uid, hex);
      if (!preview) return [];
      const cells = card.target === 'aoe' ? snap.grid.cells.filter((c) => snap.grid.distance(c, hex) <= blastRadius(card)) : [];
      const { push } = preview;
      this.aimedCells = cells;
      this.renderer.showAim({ cells, push });
      if (preview.fizzles) return [t('tip.fizzles', { card: card.name })];
      return preview.hits.map(({ uid, net, kills }) => t(kills ? 'tip.kills' : 'tip.hits', { name: snap.enemies.find((e) => e.uid === uid)?.name ?? '', n: net }));
    }
    if (!snap.stepTargets.some((h2) => sameHex(h2, hex))) return [];
    const trial = this.combat.fork();
    trial.stepTo(hex);
    const stepLoss = snap.player.hp - trial.peek().player.hp;
    const forecast = trial.forecastTurn();
    const damage = stepLoss + forecast.damage;
    const lethal = forecast.lethal || trial.peek().player.hp <= 0;
    return [
      snap.stepCost > 0 ? t('tip.stepCost', { n: snap.stepCost }) : t('tip.stepFree'),
      lethal ? t('tip.stepLethal') : damage > 0 ? t('tip.stepDamage', { n: damage }) : t('tip.stepSafe'),
    ];
  }

  private describeHex(hex: HexPos, action: string[]): { title: string; lines: string[] } {
    const snap = this.view();
    const lines = [...action];
    let title = t('tip.hex', { q: hex.q, r: hex.r });
    if (sameHex(hex, snap.player.position)) {
      title = snap.player.name;
      lines.push(t('tip.stats', { hp: snap.player.hp, max: snap.player.maxHp, armor: snap.player.armor, cpu: snap.player.cpu, cpuMax: snap.player.cpuMax }));
    }
    const e = snap.enemies.find((en) => en.hp > 0 && sameHex(en.position, hex));
    if (e) {
      title = e.name;
      lines.push(`${fighterArchetype(e)}. ${t('tip.stats', { hp: e.hp, max: e.maxHp, armor: e.armor, cpu: e.cpu, cpuMax: e.cpuMax })}`);
      lines.push(t('tip.next', { intent: intentText(snap, e.uid) }));
      const { role } = templateOf(e.id);
      if (snap.guarded[e.uid]) lines.push(t('role.guarded', { n: snap.guarded[e.uid] }));
      if (role) lines.push(t(`gl.${role}.text`));
      for (const s of e.statuses) lines.push(s.kind === 'burn' ? `${statusName(s.kind)} ${s.value}` : t('tip.status', { kind: statusName(s.kind), value: s.value, turns: s.duration }));
    }
    for (const down of returning(snap).filter((en) => sameHex(en.position, hex))) lines.push(t('tip.returns', { name: down.name, n: down.timer ?? 0 }));
    const field = snap.fieldCells.find((fc) => sameHex(fc.pos, hex));
    if (snap.drops.some((drop) => sameHex(drop, hex))) lines.push(t('tip.drop', { n: DROP_DAMAGE }));
    if (snap.falling && sameHex(snap.falling, hex)) lines.push(t('tip.falling', { n: snap.fallDamage }));
    if (snap.grid.isWall(hex)) {
      const hole = snap.holes.some((h2) => sameHex(h2, hex));
      title = t(hole ? 'tip.holeTitle' : 'tip.wallTitle');
      lines.push(t(hole ? 'tip.hole' : 'tip.wall'));
    }
    if (field) {
      if (lines.length === action.length) title = t('tip.field', { address: field.address });
      lines.push(`${field.address}: ${fieldDescription(field.address, field.description)}`);
    }
    return { title, lines };
  }

  // ── Node resolution ────────────────────────────────────────────────────────

  private pickEventChoice(index: number): void {
    const choice = this.currentEvent.choices[index];
    if (!choice) return;
    if (!this.combat.canChoose(choice)) { soundSystem.play('uiError'); return; }
    const pick = cardPickOf(choice);
    if (pick) this.pickCardFor(pick, (cardId) => this.resolveChoice(choice, cardId));
    else this.resolveChoice(choice);
  }

  private resolveChoice(choice: EventChoice, cardId?: string): void {
    const outcomes = this.combat.applyEventEffects(choice.effects, cardId);
    this.cardPick = null;
    this.revealed = outcomes;
    // Seen is seen: loading the page again brings no other roll.
    this.save.saveRun(this.combat.serializeRun());
    const has = (test: (o: EventOutcome) => boolean) => outcomes.some(test);
    soundSystem.play(has((o) => o.kind === 'hp' && o.value < 0) ? 'hitPlayer' : has((o) => o.kind === 'relic') ? 'relic' : has((o) => o.kind === 'upgraded') ? 'upgrade' : 'uiConfirm');
    this.render();
    this.announcer.say(outcomes.map(outcomeText).join('. '));
  }

  /** Lets the player pick a card of the deck, shows before and after, and runs `apply` with it. */
  private pickCardFor(pick: CardPick, apply: (cardId: string) => void): void {
    if (this.combat.cardsFor(pick).length === 0) { soundSystem.play('uiError'); return; }
    this.cardPick = { pick, chosen: null, last: null, scroll: 0, apply };
    soundSystem.play('uiClick');
    this.render();
  }

  private chooseCard(cardId: string | null): void {
    if (!this.cardPick) return;
    if (cardId) Object.assign(this.cardPick, { last: cardId, scroll: this.screenOverlay.scrollTop });
    this.cardPick.chosen = cardId;
    soundSystem.play(cardId ? 'cardSelect' : 'uiBack');
    this.render();
  }

  private restHeal(): void {
    const snap = this.combat.snapshot();
    if (snap.player.hp >= snap.player.maxHp) { soundSystem.play('uiError'); return; }
    const amount = this.combat.restHealAmount();
    this.combat.healPlayer(amount);
    soundSystem.play('rest');
    flashNotice(this.shell, t('toast.defrag'), t('toast.healed', { n: amount }));
    this.afterNode();
  }

  private restBeginUpgrade(): void {
    this.pickCardFor('upgradeCard', (cardId) => this.restUpgrade(cardId));
  }

  private restUpgrade(cardId: string): void {
    const upgraded = this.combat.upgradeCardInDeck(cardId);
    if (!upgraded) { soundSystem.play('uiError'); return; }
    soundSystem.play('upgrade');
    flashNotice(this.shell, t('toast.compiled'), t('toast.upgraded', { name: upgraded.name }));
    this.afterNode();
  }

  private shopBuy(index: number): void {
    const snap = this.combat.snapshot();
    const item = snap.shopStock[index];
    if (!item) return;
    if (snap.cycles < item.price) { soundSystem.play('uiError'); this.announcer.say(t('shop.notEnough')); return; }
    if (item.kind === 'remove') {
      this.pickCardFor('removeCard', (cardId) => this.shopRemove(index, cardId));
      return;
    }
    const result = this.combat.buyShopItem(index);
    soundSystem.play(result.ok ? 'buy' : 'uiError');
    this.render();
  }

  private shopRemove(index: number, cardId: string): void {
    const result = this.combat.buyShopItem(index, cardId);
    this.cardPick = null;
    soundSystem.play(result.ok ? 'buy' : 'uiError');
    this.render();
  }

  private pickDraft(item: DraftItem): void {
    if (item.kind === 'card') { this.combat.addCardToDeck(item.card); soundSystem.play('cardPlay'); }
    else { this.combat.addRelic(item.relic); soundSystem.play('relic'); }
    // Elites and bosses leave a relic and a card: whoever takes one still gets the other.
    this.leaveDraft(item.kind);
  }

  /** Done with the relics or the cards of a reward: the rest stays, and without a rest the way goes on. */
  private leaveDraft(kind: DraftItem['kind']): void {
    this.draftItems = this.draftItems.filter((other) => other.kind !== kind);
    this.draftOpened = true;
    this.screenId = '';
    if (this.draftItems.length === 0) this.afterNode();
    else this.render();
  }

  private canReroll(): boolean {
    return this.draftItems.some((item) => item.kind === 'card') && !relicFirst(this.draftItems);
  }

  private rerollDraft(): void {
    if (!this.canReroll()) return;
    const items = this.combat.rerollDraft();
    if (!items) { soundSystem.play('uiError'); return; }
    // The relic was taken or left: that is settled.
    this.draftItems = this.draftOpened ? items.filter((item) => item.kind === 'card') : items;
    soundSystem.play('shuffle');
    this.render();
  }

  // ── Settings ───────────────────────────────────────────────────────────────

  private updateMeta(update: (meta: MetaState) => MetaState): void {
    this.meta = update(this.meta);
    this.save.saveMeta(this.meta);
  }

  private currentFxLevel(): FxLevel {
    if (this.meta.settings.fx) return this.meta.settings.fx;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduce ? 'off' : 'full';
  }

  private applyTextScale(scale: number): void {
    document.documentElement.style.setProperty('--text-scale', String(scale));
    document.documentElement.dataset.text = scale > 1.2 ? 'large' : 'normal';
  }

  private currentAudio(): AudioSettings {
    return { ...DEFAULT_AUDIO, ...(this.meta.settings.audio ?? {}) };
  }

  private setVolume(key: keyof AudioSettings, value: number): void {
    const audio = { ...this.currentAudio(), [key]: value };
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, audio } }));
    soundSystem.configure(audio, this.meta.settings.muted);
    if (key === 'sfx' || key === 'master') soundSystem.play('uiClick');
  }

  private toggleMute(): void {
    const muted = soundSystem.toggleMute();
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, muted } }));
    this.announcer.say(muted ? t('say.muted') : t('say.soundOn'));
    if (this.modal === 'settings') this.openModal('settings');
    if (!muted) soundSystem.play('uiConfirm');
  }

  private setFx(level: FxLevel): void {
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, fx: level } }));
    this.renderer.setFxLevel(level);
    document.documentElement.dataset.fx = level;
    if (this.modal === 'settings') this.openModal('settings');
  }

  /** Switches the UI language and rebuilds everything that shows text. */
  private setLanguage(lang: Lang): void {
    if (lang === getLang()) return;
    setLang(lang);
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, lang } }));
    this.tooltip.hide();
    this.lessonPanel.relocalize();
    this.screenId = '';
    this.render();
    if (this.modal) this.openModal(this.modal);
    this.announcer.say(t('say.language', { lang: t(`lang.${lang}`) }));
  }

  private setTextScale(scale: number): void {
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, textScale: scale } }));
    this.applyTextScale(scale);
    this.renderer.setTextScale(scale);
    this.topInset = 0;
    this.fitBoard();
  }

  private setAutoTarget(on: boolean): void {
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, autoTarget: on } }));
  }

  private setSpeed(speed: PlaySpeed): void {
    this.updateMeta((m) => ({ ...m, settings: { ...m.settings, speed } }));
    if (this.modal === 'settings') this.openModal('settings');
  }

  private replayTutorial(): void {
    this.closeModal();
    this.startLessons(null);
  }

  // ── Modals ─────────────────────────────────────────────────────────────────

  private openModal(kind: ModalKind): void {
    if (kind === 'deck' && this.appState === 'module-select') return;
    this.drag?.stop();
    this.playback.finish();
    const alreadyOpen = this.modal !== null;
    if (!alreadyOpen) this.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.modal = kind;
    this.tooltip.hide();

    let panel: HTMLElement;
    if (kind === 'confirm' && this.confirmView) {
      panel = buildConfirm(this.confirmView, () => this.closeModal());
    } else if (kind === 'help') {
      panel = buildHelp(() => this.closeModal());
    } else if (kind === 'bestiary') {
      panel = buildBestiary({ seen: this.meta.seen, chosen: this.beast ?? firstPage(this.meta.seen) }, {
        choose: (id) => { this.showBeast(id); },
        close: () => this.closeModal(),
      });
    } else if (kind === 'deck') {
      panel = buildDeckViewer(this.combat.snapshot(), () => this.closeModal());
    } else {
      panel = buildSettings({
        audio: this.currentAudio(),
        muted: soundSystem.isMuted,
        fx: this.currentFxLevel(),
        lang: getLang(),
        textScale: this.meta.settings.textScale ?? 1,
        autoTarget: this.meta.settings.autoTarget !== false,
        speed: this.meta.settings.speed ?? 1,
        inRun: isInRun(this.appState) && !this.lesson,
        moduleId: isInRun(this.appState) ? this.combat.snapshot().selectedModuleId : null,
      }, {
        setVolume: (key, value) => this.setVolume(key, value),
        toggleMute: () => this.toggleMute(),
        setFx: (level) => this.setFx(level),
        setLang: (lang) => this.setLanguage(lang),
        setTextScale: (scale) => this.setTextScale(scale),
        setAutoTarget: (on) => this.setAutoTarget(on),
        setSpeed: (speed) => this.setSpeed(speed),
        replayTutorial: () => this.replayTutorial(),
        abandonRun: () => this.abandonRun(),
        close: () => this.closeModal(),
      });
    }
    // A setting rebuilds its own dialog: stay where the player is.
    const same = this.modalOverlay.dataset.kind === kind;
    const focusAt = same ? captureFocusIndex(this.modalOverlay) : -1;
    this.modalOverlay.dataset.kind = kind;
    setChildren(this.modalOverlay, panel);
    this.modalOverlay.classList.remove('hidden');
    makeDialog(this.modalOverlay, 'modal-title');
    this.syncInert();
    if (!alreadyOpen) soundSystem.play('uiClick');
    if (!same) this.modalOverlay.scrollTop = 0;
    if (focusAt >= 0) restoreFocusIndex(this.modalOverlay, focusAt);
    else focusFirst(this.modalOverlay);
  }

  private showBeast(id: string): void {
    this.beast = id;
    this.openModal('bestiary');
    // On a phone the page lies below the list; elsewhere the list has to stay in view.
    const page = this.modalOverlay.querySelector('.beast-open');
    if (page && page.getBoundingClientRect().top > window.innerHeight * 0.55) page.scrollIntoView({ block: 'nearest' });
  }

  private askConfirm(view: ConfirmView): void {
    this.confirmView = view;
    this.openModal('confirm');
  }

  private closeModal(): void {
    if (!this.modal) return;
    this.modal = null;
    this.confirmView = null;
    this.modalOverlay.classList.add('hidden');
    delete this.modalOverlay.dataset.kind;
    setChildren(this.modalOverlay);
    this.syncInert();
    soundSystem.play('uiBack');
    const target = this.modalReturnFocus;
    this.modalReturnFocus = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  }

  private toggleModal(kind: ModalKind): void {
    if (this.modal === kind) this.closeModal();
    else this.openModal(kind);
  }

  /** Background content is inert while a dialog or full-screen overlay is on top. */
  private syncInert(): void {
    const overlayOpen = OVERLAY_STATES.has(this.appState) || this.appState === 'module-select';
    this.layoutEl.inert = overlayOpen || this.modal !== null || this.lessonOver();
    this.screenOverlay.inert = this.modal !== null;
    this.moduleSelectOverlay.inert = this.modal !== null;
  }

  /** The lesson has been decided: the fight waits until the player goes on. */
  private lessonOver(): boolean {
    return this.lesson !== null && this.lesson.state !== 'playing' && !this.shown;
  }

  // ── Keyboard ───────────────────────────────────────────────────────────────

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target;
    const typing = (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'button')
      || target instanceof HTMLTextAreaElement
      || target instanceof HTMLSelectElement;

    // A held Enter would click its way through every screen that opens under it.
    if (e.repeat && !typing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; }

    const activeOverlay = this.modal
      ? this.modalOverlay
      : this.appState === 'module-select'
        ? this.moduleSelectOverlay
        : OVERLAY_STATES.has(this.appState) ? this.screenOverlay : null;
    if (activeOverlay && trapTab(activeOverlay, e)) return;

    const ctx: KeyContext = {
      state: this.appState,
      modal: this.modal,
      // Enter belongs to the control that has the focus, if there is one.
      screenKeys: new Set(Object.keys(this.screenKeys).filter((key) => key !== 'enter' || !(target instanceof Element && target.closest('button, a, input, select, textarea')))),
      logOpen: this.logOpen,
      hasSelection: this.aimingAbility || this.combat.snapshot().selectedUid !== null,
      hasCursor: this.hasCursor && document.activeElement === document.body,
    };
    const action = resolveKey({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat, typing }, ctx);
    if (action.type === 'none') return;
    if (this.lessonOver() && !this.modal && !['help', 'settings', 'mute', 'deck'].includes(action.type)) return;
    e.preventDefault();

    switch (action.type) {
      case 'help': this.toggleModal('help'); break;
      case 'settings': this.toggleModal('settings'); break;
      case 'mute': this.toggleMute(); break;
      case 'closeModal': this.closeModal(); break;
      case 'deck': this.toggleModal('deck'); break;
      case 'endTurn': this.endTurn(); break;
      case 'ability': this.onAbility(); break;
      case 'cancel': this.cancelSelection(); break;
      case 'undo': this.undo(); break;
      case 'log': this.setLogOpen(!this.logOpen); break;
      case 'closeLog': this.setLogOpen(false); break;
      case 'cursor': this.moveBoardCursor(action.direction); break;
      case 'confirm': if (this.aimedHex) this.onHexClick(this.aimedHex); break;
      case 'card': {
        const card = this.combat.snapshot().hand[action.index];
        if (card) this.onCardClicked(card);
        break;
      }
      case 'screen': this.screenKeys[action.key]?.(); break;
    }
  }

  // ── Rendering ──────────────────────────────────────────────────────────────

  private musicMood(snap: CombatSnapshot): { mood: Mood; intensity: number } {
    switch (this.appState) {
      case 'module-select': case 'gameover': case 'victory': return { mood: 'menu', intensity: 0 };
      case 'combat': {
        const phase2 = snap.enemies.some((e) => e.hp > 0 && e.phaseTwo);
        const hurt = snap.player.hp / snap.player.maxHp < 0.35;
        return { mood: snap.enemyTier === 'boss' ? 'boss' : 'combat', intensity: Math.min(3, (phase2 ? 1 : 0) + (hurt ? 1 : 0) + (snap.enemyTier === 'elite' ? 1 : 0)) };
      }
      default: return { mood: 'map', intensity: 0 };
    }
  }

  /** What a command decided: a lesson, or the run. */
  private takeStock(events: readonly CombatEvent[]): void {
    const snap = this.combat.snapshot();
    if (this.lesson) {
      if (this.lesson.state === 'playing') this.lesson.state = LESSONS[this.lesson.index].judge(events, snap);
      return;
    }
    this.lastBlow = this.blowIn(events, snap) ?? this.lastBlow;
    this.remember(snap.enemies.map((e) => e.id));
    this.recordOutcome();
  }

  /** The last thing that cost the player HP. */
  private blowIn(events: readonly CombatEvent[], snap: CombatSnapshot): LastBlow | null {
    let blow: LastBlow | null = null;
    let action = '';
    for (const event of events) {
      if (event.type === 'action') action = event.label;
      if (event.type !== 'hit' || event.target !== snap.player.uid || event.net <= 0) continue;
      blow = { cause: event.cause, action, damage: event.net };
    }
    return blow;
  }

  /** Books a finished run as soon as it is decided; closing the page during the last blow changes nothing. */
  private recordOutcome(): void {
    const snap = this.combat.snapshot();
    if (snap.combatOutcome === 'defeat') this.finishRun(snap, false);
    if (snap.combatOutcome === 'victory' && snap.encounterNumber >= snap.maxEncounters) this.finishRun(snap, true);
  }

  /** What is on screen: the engine, or the copy that is still catching up with it. */
  private view(): CombatSnapshot {
    if (!this.shown) return this.combat.snapshot();
    const snap = this.shown.snapshot();
    snap.stepTargets = [];
    const alive = new Set(snap.enemies.filter((e) => e.hp > 0).map((e) => e.uid));
    return { ...snap, intents: this.shownIntents.filter((i) => alive.has(i.uid)) };
  }

  private observeCombat(snap: CombatSnapshot): void {
    const maxHp = snap.player.maxHp;
    if (this.appState === 'combat' && snap.player.hp > 0 && snap.player.hp / maxHp < 0.25 && this.prevPlayerHp / maxHp >= 0.25) {
      soundSystem.play('lowHp');
      this.announcer.say(t('say.critical'));
    }
    this.prevPlayerHp = snap.player.hp;

    // New round
    if (snap.round > this.prevRound && this.appState === 'combat') {
      this.prevRound = snap.round;
      showRoundBanner(this.shell, snap.round);
      soundSystem.play('roundStart');
      this.announcer.say(t('say.round', { n: snap.round, intents: [...snap.intents.map((i) => intentText(snap, i.uid)), ...(snap.falling ? [fallingText(snap)] : [])].join('. ') }));
    }

    // Deaths
    for (const enemy of snap.enemies) {
      const prev = this.prevEnemyHps.get(enemy.uid) ?? enemy.maxHp;
      if (prev > 0 && enemy.hp === 0) {
        this.announcer.say(t('say.destroyed', { name: enemy.name }));
      }
      if (this.prevEnemyHps.has(enemy.uid) ? prev <= 0 && enemy.hp > 0 : enemy.extra) {
        soundSystem.play('phaseTwo');
        this.announcer.say(t(this.prevEnemyHps.has(enemy.uid) ? 'say.revived' : 'say.copied', { name: enemy.name }));
      }
      this.prevEnemyHps.set(enemy.uid, enemy.hp);
    }

    // Phase two
    for (const enemy of snap.enemies) {
      if (enemy.phaseTwo && !this.prevEnemyPhaseTwo.has(enemy.uid)) {
        this.prevEnemyPhaseTwo.add(enemy.uid);
        soundSystem.play('phaseTwo');
        this.announcer.say(t('say.phaseTwo', { name: enemy.name }));
      }
    }

    // Outcome transitions wait until the last blow has been shown.
    if (this.shown || this.lesson) return;
    if (this.appState === 'combat') {
      if (snap.combatOutcome === 'victory' && this.prevOutcome !== 'victory') {
        soundSystem.play('victory');
        if (snap.encounterNumber >= snap.maxEncounters) {
          if (this.setState('victory')) this.finishRun(snap, true);
        } else if (this.setState('draft')) {
          this.draftItems = this.combat.getDraftItems();
          this.draftOpened = false;
        }
      } else if (snap.combatOutcome === 'defeat' && this.prevOutcome !== 'defeat') {
        soundSystem.play('defeat');
        if (this.setState('gameover')) this.finishRun(snap, false);
      }
    }
    this.prevOutcome = snap.combatOutcome;
  }

  /** The containers that every render fills anew: HUD, board overlay, hand. */
  private rebuiltParts(): [HTMLElement, HTMLElement, HTMLElement] {
    const hud = this.layoutEl.querySelector<HTMLElement>('[data-role="hud"]');
    const top = this.boardHost.querySelector<HTMLElement>('.overlay-top');
    const hand = this.layoutEl.querySelector<HTMLElement>('[data-role="hand"]');
    if (!hud || !hand || !top) throw new Error('UI container missing');
    return [hud, top, hand];
  }

  private render(): void {
    const snap = this.view();
    this.observeCombat(snap);
    const state = this.appState;
    const live = snap;
    const music = this.musicMood(live);
    soundSystem.setMusicMood(music.mood, music.intensity);
    this.renderer.setActive(this.appState === 'combat');
    if (this.appState === 'module-select') { this.renderOverlay(live); return; }

    const [hud, top, hand] = this.rebuiltParts();

    // A control that is disabled for one beat loses the focus; the playback still knows where it was.
    const focus = rememberFocus([hud, top, hand]) ?? (document.activeElement === document.body ? this.playFocus : null);

    setChildren(hud,
      buildBoot(live, () => this.openModal('settings')),
      buildStats(live),
      buildLog(live.log));
    const panels = buildBoardOverlay(live, this.acting);
    top.classList.toggle('is-crowded', panels.length > 2);
    top.classList.toggle('is-packed', panels.length > 3);
    top.classList.toggle('is-full', panels.length > 4);
    if (panels.length !== this.panelCount) this.topInset = 0;
    this.panelCount = panels.length;
    setChildren(top, ...panels);
    this.renderHand(live, hand);
    if (focus) restoreFocus(focus);

    this.fitBoard();
    // While the ability is aimed, the board offers its targets instead of steps.
    if (this.aimingAbility) this.renderer.render({ ...live, stepTargets: [] }, live.ability.targets);
    else if (this.holdsFreeCard()) this.renderer.render({ ...live, stepTargets: [] }, []);
    else this.renderer.render(live, live.validTargetHexes);
    this.boardHost.querySelector('canvas')?.setAttribute('aria-label', describeBoard(live));

    this.renderOverlay(state === this.appState ? live : this.combat.snapshot());
    this.syncLesson(live);
  }

  private renderHand(live: CombatSnapshot, hand: HTMLElement): void {
    const enemyTurn = this.shown !== null && this.skipOnly;
    const uids = live.hand.map((c) => c.uid);
    // Hardly any step of an enemy phase changes the hand, and building it is slow on phones.
    const key = enemyTurn ? [getLang(), this.logOpen, live.player.cpu, ...uids].join('|') : '';
    if (key !== '' && key === this.handKey) return;
    this.handKey = key;
    const before = hand.querySelector<HTMLElement>('.hand-grid');
    const kept = before?.querySelector(uids.map((uid) => `[data-card-uid="${uid}"]`).join(',') || ':not(*)');
    const scrolled = kept ? before?.scrollLeft ?? 0 : 0;

    setChildren(hand, buildHand(live, (card) => this.previewFor(card, live), {
      onCard: (card) => this.onCardClicked(card),
      onCancel: () => this.cancelSelection(),
      onDeck: () => this.toggleModal('deck'),
      onEndTurn: () => this.endTurn(),
      onUndo: () => this.undo(),
      onAbility: () => this.onAbility(),
      onLog: () => this.setLogOpen(!this.logOpen),
    }, {
      forecast: this.appState === 'combat' && !enemyTurn && this.combat.snapshot().canEndTurn ? this.combat.forecastTurn() : null,
      canUndo: this.undoStack.length > 0,
      aiming: this.aimingAbility,
      logOpen: this.logOpen,
      enemyTurn,
    }));

    const away = this.heldUid && hand.querySelector(`[data-card-uid="${this.heldUid}"]`);
    if (away) { away.classList.remove('selected'); away.classList.add('is-away'); }

    // Phones scroll the hand sideways: it stays where it was, with the chosen card in view.
    const grid = hand.querySelector<HTMLElement>('.hand-grid');
    if (grid) fitCards(grid);
    const chosen = grid?.querySelector<HTMLElement>('.selected');
    if (!grid || grid.scrollWidth <= grid.clientWidth) return;
    const right = chosen ? chosen.offsetLeft + chosen.offsetWidth + 10 - grid.clientWidth : 0;
    grid.scrollLeft = chosen ? Math.min(Math.max(scrolled, right), chosen.offsetLeft - 10) : scrolled;
  }

  /** The board fills the window; the figures and plates keep to the part that nothing covers. */
  private fitBoard(): void {
    const [hud, top, hand] = this.rebuiltParts();
    const box = (el: Element | null) => el?.getBoundingClientRect() ?? new DOMRect();
    const boot = box(hud.querySelector('.boot'));
    const player = box(hud.querySelector('.stat-card'));
    const enemies = box(top);
    const bottom = window.innerHeight - box(hand).top;
    if (!matches(UPRIGHT)) { this.renderer.setInsets({ top: boot.bottom, left: player.right, right: window.innerWidth - enemies.left, bottom }); return; }
    this.topInset = Math.max(this.topInset, player.bottom, enemies.bottom);
    this.renderer.setInsets({ top: this.topInset, left: 0, right: 0, bottom });
  }

  private renderOverlay(snap: CombatSnapshot): void {
    if (this.appState === 'module-select') {
      this.screenOverlay.classList.add('hidden');
      setChildren(this.screenOverlay);
      this.renderModuleSelect();
      return;
    }
    this.moduleSelectOverlay.classList.add('hidden');
    setChildren(this.moduleSelectOverlay);

    let screen: Screen | null = null;
    let id: string = this.appState;
    switch (this.appState) {
      case 'draft':
        screen = buildDraftScreen(snap, this.draftItems, {
          pick: (item) => this.pickDraft(item),
          skip: () => (relicFirst(this.draftItems) ? this.leaveDraft('relic') : this.afterNode()),
          reroll: () => this.rerollDraft(),
          rerollCost: this.canReroll() ? this.combat.draftRerollCost() : null,
        });
        break;
      case 'map':
        screen = buildMapScreen(snap, (i) => this.chooseNode(i));
        this.renderer.prepareBoard(snap.route.plan[Math.min(snap.route.path.length, snap.route.plan.length - 1)]?.act ?? snap.act);
        break;
      case 'event':
        screen = buildEventScreen(this.currentEvent, this.currentEvent.choices.map((c) => this.combat.canChoose(c)), (i) => this.pickEventChoice(i));
        break;
      case 'rest':
        screen = buildRestScreen({
          hp: snap.player.hp,
          maxHp: snap.player.maxHp,
          healAmount: this.combat.restHealAmount(),
          upgradeable: this.combat.upgradeableCards(),
        }, {
          heal: () => this.restHeal(),
          beginUpgrade: () => this.restBeginUpgrade(),
          skip: () => this.afterNode(),
        });
        break;
      case 'shop':
        screen = buildShopScreen(snap, {
          buy: (i) => this.shopBuy(i),
          leave: () => this.afterNode(),
        });
        break;
      case 'gameover':
        screen = buildGameOver(this.endView(snap, false), () => this.backToModuleSelect());
        break;
      case 'victory':
        screen = buildVictory(this.endView(snap, true), () => this.backToModuleSelect());
        break;
      default:
        break;
    }

    const between = screen !== null && BETWEEN_FIGHTS.has(this.appState);
    if (between && this.revealed) {
      id = 'reveal';
      screen = buildReveal(this.revealed, () => { this.revealed = null; this.afterNode(); });
    } else if (between && this.cardPick) {
      const { pick, chosen, last, apply } = this.cardPick;
      id = `pick:${chosen}`;
      screen = buildCardPick(pick, snap.deckContents, this.combat.cardsFor(pick), { chosen, last }, {
        choose: (cardId) => this.chooseCard(cardId),
        confirm: apply,
        cancel: () => { this.cardPick = null; soundSystem.play('uiBack'); this.render(); },
      });
    }

    if (!screen) {
      this.screenKeys = {};
      this.screenOverlay.classList.add('hidden');
      setChildren(this.screenOverlay);
      this.screenId = '';
      this.syncInert();
      return;
    }

    this.screenKeys = screen.keys;
    // The line above the screen and the screen itself grow apart from each other.
    const parts = () => [...this.screenOverlay.children] as HTMLElement[];
    const part = id === this.screenId ? parts().findIndex((p) => p.contains(document.activeElement)) : -1;
    const focusIndex = part < 0 ? -1 : captureFocusIndex(parts()[part]);
    setChildren(this.screenOverlay, ...(between ? [buildRunBar(snap, () => this.toggleModal('deck'))] : []), screen.el);
    this.screenOverlay.classList.remove('hidden');
    this.screenOverlay.classList.toggle('has-bar', between);
    makeDialog(this.screenOverlay, 'screen-title');
    this.syncInert();
    if (id !== this.screenId) {
      this.screenId = id;
      this.screenChange = { at: performance.now() };
      const title = screen.el.querySelector('#screen-title')?.textContent;
      if (title) this.announcer.say(title);
      // The line above the screen comes first for the Tab key, but the choice is what matters now.
      this.screenOverlay.scrollTop = id === 'pick:null' ? this.cardPick?.scroll ?? 0 : 0;
      focusFirst(between ? screen.el : this.screenOverlay);
    } else {
      if (part >= 0) restoreFocusIndex(parts()[part], focusIndex);
    }
  }

  private renderModuleSelect(): void {
    if (this.appState !== 'module-select') return;
    this.renderer.prepareBoard(0);
    const screen = buildModuleSelect({
      meta: this.meta,
      savedRun: this.save.loadRun(),
      chosen: this.moduleOnStage(),
      ascension: Math.min(this.ascensionLevel, this.meta.maxAscension),
      seedText: this.seedText,
      today: todayKey(),
      challengeSeed: this.challengeSeed,
      challengeOutdated: this.challengeOutdated,
      installable: this.installer.way !== null,
      updated: this.updated,
    }, {
      choose: (mod) => { this.chosenModule = mod.id; soundSystem.play('cardSelect'); this.renderModuleSelect(); this.focusStage(); },
      pick: (mod) => { void this.booted.then(() => this.pickModule(mod)); },
      continueRun: () => { void this.booted.then(() => this.continueRun()); },
      changeAscension: (d) => {
        this.ascensionLevel = Math.max(0, Math.min(this.meta.maxAscension, this.ascensionLevel + d));
        soundSystem.play('uiClick');
        this.renderModuleSelect();
      },
      setSeed: (text) => { this.seedText = text; },
      useDailySeed: () => { this.seedText = dailySeed(todayKey()); this.renderModuleSelect(); },
      openSettings: () => this.openModal('settings'),
      openBestiary: () => this.openModal('bestiary'),
      playLessons: () => { void this.booted.then(() => { if (this.appState === 'module-select') this.startLessons(null); }); },
      install: () => {
        if (this.installer.way === 'dialog') void this.installer.install();
        else this.askConfirm({ title: t('ms.install'), body: t('ms.installHow') });
      },
      update: () => window.location.reload(),
    });
    this.screenKeys = screen.keys;
    const scroll = this.moduleSelectOverlay.firstElementChild?.scrollTop ?? 0;
    const focusIndex = this.screenId === 'module-select' ? captureFocusIndex(this.moduleSelectOverlay) : -1;
    setChildren(this.moduleSelectOverlay, screen.el);
    this.moduleSelectOverlay.classList.remove('hidden');
    makeDialog(this.moduleSelectOverlay, 'module-select-title');
    this.syncInert();
    screen.el.scrollTop = scroll;
    if (this.screenId !== 'module-select') {
      this.screenId = 'module-select';
      focusFirst(this.moduleSelectOverlay);
    } else {
      restoreFocusIndex(this.moduleSelectOverlay, focusIndex);
    }
  }

  /** Digits choose a module from anywhere: the focus goes to its start button, or to its tab if it cannot start. */
  private focusStage(): void {
    const find = (selector: string) => this.moduleSelectOverlay.querySelector<HTMLElement>(selector);
    if (document.activeElement?.classList.contains('module-card')) return;
    (find('.module-start:not(:disabled)') ?? find('.module-card[aria-pressed="true"]'))?.focus({ preventScroll: true });
  }

  /** The module chosen here, or the one of the last run. */
  private moduleOnStage(): string {
    return [this.chosenModule, this.meta.history[0]?.moduleId].find((id) => MODULES.some((m) => m.id === id)) ?? MODULES[0].id;
  }

  private endView(snap: CombatSnapshot, won: boolean): EndView {
    return {
      stats: snap.runStats,
      cleared: won ? snap.maxEncounters : Math.max(0, snap.encounterNumber - 1),
      maxFloors: snap.maxEncounters,
      moduleId: snap.selectedModuleId,
      seed: this.combat.getSeed(),
      shareUrl: buildShareUrl(`${window.location.origin}${window.location.pathname}`, { seed: this.combat.getSeed(), module: snap.selectedModuleId, ascension: snap.ascension, rules: RULES_VERSION }),
      bounty: this.meta.bounty,
      outcome: this.lastOutcome,
      newAscension: this.newAscensionUnlocked,
      deck: snap.deckContents,
      relics: snap.relics,
      lastBlow: won ? null : this.lastBlow,
    };
  }

  private previewFor(card: DeckCard, snap: CombatSnapshot): CardPreview | null {
    // An area card would be tried on some empty corner; without a hex it takes the nearest enemy.
    const target = snap.selectedUid === card.uid && card.target === 'enemy' ? snap.validTargetHexes[0] : undefined;
    return (this.shown ?? this.combat).previewCard(card.uid, target);
  }

  /** Cycles the effects level (kept for the debug hook and tests). */
  cycleFx(): FxLevel {
    const next = nextFxLevel(this.currentFxLevel());
    this.setFx(next);
    return next;
  }
}
