import { CombatSystem, MODULES, getEnemyInfo } from '../game/combat/CombatSystem';
import { ACTS, ASCENSION_DESCRIPTIONS, type NodeType } from '../game/run/RunPlan';
import { GAME_EVENTS, type EventChoice } from '../game/data/events';
import {
  ACHIEVEMENTS,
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
import { SaveService, browserStorage } from '../game/meta/SaveService';
import type { DraftItem, RunStats, CombatSnapshot, ModuleDefinition } from '../game/combat/CombatSystem';
import { PixiRenderer } from '../renderer/PixiRenderer';
import { nextFxLevel, type FxLevel } from '../core/fx';
import { soundSystem } from '../audio/SoundSystem';

const MAP_NODE_META: Record<NodeType, { icon: string; title: string; sub: string; reward: string }> = {
  fight: { icon: '⚔️', title: 'FIGHT', sub: 'Standard encounter.', reward: 'Reward: cycles + card draft' },
  elite: { icon: '💀', title: 'ELITE', sub: 'Dangerous process.', reward: 'Reward: relic + card + more cycles' },
  boss: { icon: '👁', title: 'BOSS', sub: 'Act guardian.', reward: 'Reward: relic + card + many cycles' },
  event: { icon: '📋', title: 'EVENT', sub: 'A random system event.', reward: 'Reward: varies — card, relic, or HP' },
  rest: { icon: '🔧', title: 'DEFRAG', sub: 'Rest and defragment memory sectors.', reward: 'Reward: +30% max HP' },
  shop: { icon: '⚙', title: 'BLACK MARKET', sub: 'Spend cycles on cards, relics and repairs.', reward: 'Buy · purge · patch' },
};

// ── App State ──────────────────────────────────────────────────────────────────

type AppState = 'module-select' | 'combat' | 'map' | 'event' | 'shop' | 'rest' | 'draft' | 'gameover' | 'victory' | 'deckviewer';

// ── NullPointerApp ─────────────────────────────────────────────────────────────

export class NullPointerApp {
  private readonly combat = new CombatSystem({ seed: `NP-${Date.now().toString(36)}` });

  private readonly renderer = new PixiRenderer();

  private readonly boardHost = document.createElement('div');

  private readonly shell = document.createElement('div');

  private readonly outcomeOverlay = document.createElement('div');

  private readonly deckViewerOverlay = document.createElement('div');

  private readonly moduleSelectOverlay = document.createElement('div');

  private readonly helpOverlay = document.createElement('div');

  private appState: AppState = 'module-select';

  private draftItems: DraftItem[] = [];

  private draftCallbacks: Array<() => void> = [];

  private prevOutcome: 'ongoing' | 'victory' | 'defeat' = 'ongoing';

  private prevPlayerHp = 80;

  private prevRound = 1;

  private prevEnemyHps = new Map<string, number>();

  private prevEnemyPhaseTwo = new Set<string>();

  private currentEventIdx = 0;

  /** Index of the shop's card-removal service while the player is picking a card to purge. */
  private shopRemoveIndex: number | null = null;

  private ascensionLevel = 0;

  private readonly save = new SaveService(browserStorage());

  private meta: MetaState = this.save.loadMeta();

  /** Text typed into the seed field on the module-select screen (empty = random). */
  private seedText = '';

  /** Date string when the current run uses the daily seed. */
  private runDaily: string | undefined;

  private runRecorded = false;

  private lastOutcome: RunOutcome | null = null;

  private newAscensionUnlocked: number | null = null;

  /** True while the rest screen shows the list of cards to upgrade. */
  private restPickingUpgrade = false;

  constructor(private readonly root: HTMLElement) {
    this.boardHost.className = 'board-shell panel';
    this.shell.className = 'shell';
    this.outcomeOverlay.className = 'outcome-overlay hidden';
    this.deckViewerOverlay.className = 'deck-viewer-overlay hidden';
    this.moduleSelectOverlay.className = 'module-select-overlay';
    this.helpOverlay.className = 'help-overlay hidden';
  }

  async mount(): Promise<void> {
    soundSystem.init();
    soundSystem.setMuted(this.meta.settings.muted);
    this.root.replaceChildren(this.shell);
    this.shell.appendChild(this.buildLayout());
    this.shell.appendChild(this.outcomeOverlay);
    this.shell.appendChild(this.deckViewerOverlay);
    this.shell.appendChild(this.moduleSelectOverlay);
    this.shell.appendChild(this.helpOverlay);
    await this.renderer.attach(this.boardHost);
    this.renderer.setFxLevel(this.currentFxLevel());

    this.renderer.onHexClick((hex) => {
      const snap = this.combat.snapshot();
      if (!snap.selectedCardId) return;
      const isValid = snap.validTargetHexes.some((h) => h.q === hex.q && h.r === hex.r);
      if (!isValid) {
        this.combat.selectCard(snap.selectedCardId);
        this.render();
        return;
      }
      this.combat.playCard(snap.selectedCardId, hex);
      soundSystem.playHit();
      this.flushDamageEvents();
      this.render();
    });

    // ── Keyboard shortcuts ────────────────────────────────────────────────────
    document.addEventListener('keydown', (e) => {
      // Never hijack typing in the seed field.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      // Help overlay toggle (always available)
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        this.toggleHelp();
        return;
      }
      if (this.helpOverlay.classList.contains('help-overlay') &&
          !this.helpOverlay.classList.contains('hidden')) {
        if (e.key === 'Escape' || e.key === '?') { this.toggleHelp(); }
        return;
      }

      // Module select: [1/2/3]
      if (this.appState === 'module-select') {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          this.changeAscension(e.key === 'ArrowRight' ? 1 : -1);
          return;
        }
        if ((e.key === 'c' || e.key === 'C') && this.save.loadRun()) { e.preventDefault(); this.continueRun(); return; }
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= MODULES.length) { e.preventDefault(); this.pickModule(MODULES[n - 1]); }
        return;
      }

      // Map: [A/B/C] pick a node
      if (this.appState === 'map') {
        const idx = ['a', 'b', 'c'].indexOf(e.key.toLowerCase());
        if (idx >= 0) { e.preventDefault(); this.handleMapChoice(idx); }
        return;
      }

      // Rest: [A] heal, [B] upgrade a card
      if (this.appState === 'rest') {
        if (e.key === 'Escape' && this.restPickingUpgrade) {
          e.preventDefault();
          this.restPickingUpgrade = false;
          this.renderOutcomeOverlay(this.combat.snapshot());
          return;
        }
        const k = e.key.toLowerCase();
        if (!this.restPickingUpgrade && k === 'a') { e.preventDefault(); this.restHeal(); }
        else if (!this.restPickingUpgrade && k === 'b') { e.preventDefault(); this.restBeginUpgrade(); }
        return;
      }

      // Shop: [1-6] buy, [L] leave
      if (this.appState === 'shop') {
        if (e.key === 'l' || e.key === 'L' || e.key === 'Escape') {
          e.preventDefault();
          if (this.shopRemoveIndex !== null) this.shopRemoveIndex = null; else this.leaveShop();
          this.renderOutcomeOverlay(this.combat.snapshot());
          return;
        }
        const n = parseInt(e.key, 10);
        if (!isNaN(n) && n >= 1) { e.preventDefault(); this.handleShopBuy(n - 1); }
        return;
      }

      // Event: [A/B/C]
      if (this.appState === 'event') {
        if (e.key === 'a' || e.key === 'A') { e.preventDefault(); this.handleEventChoice(0); }
        if (e.key === 'b' || e.key === 'B') { e.preventDefault(); this.handleEventChoice(1); }
        if (e.key === 'c' || e.key === 'C') { e.preventDefault(); this.handleEventChoice(2); }
        return;
      }

      // Escape: cancel / close deck viewer
      if (e.key === 'Escape') {
        if (this.appState === 'deckviewer') { this.appState = 'combat'; this.renderDeckViewer(); return; }
        if (this.appState === 'combat') {
          const s = this.combat.snapshot();
          if (s.selectedCardId) { this.combat.selectCard(s.selectedCardId); this.render(); }
        }
        return;
      }

      // D: deck viewer
      if (e.key === 'd' || e.key === 'D') {
        this.appState = this.appState === 'deckviewer' ? 'combat' : 'deckviewer';
        this.renderDeckViewer();
        return;
      }

      // Draft: [1/2/3] pick, [S] skip
      if (this.appState === 'draft') {
        const n = parseInt(e.key, 10);
        if (!isNaN(n) && n >= 1 && n <= this.draftCallbacks.length) {
          e.preventDefault(); this.draftCallbacks[n - 1]?.();
        }
        return;
      }

      // Combat shortcuts
      if (this.appState !== 'combat') return;
      const snap = this.combat.snapshot();

      if (e.key === 'e' || e.key === 'E') {
        if (snap.canEndTurn) {
          this.combat.endTurn();
          soundSystem.playEndTurn();
          this.flushDamageEvents();
          this.render();
        }
        return;
      }

      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= 6) {
        const card = snap.hand[num - 1];
        if (!card) return;
        const play = snap.playability[card.id];
        if (!play?.canPlay) { soundSystem.playError(); return; }
        const needsTarget = card.target === 'enemy' || card.target === 'aoe'
          || (card.target === 'self' && card.effects.some((ef) => ef.type === 'moveSelf'));
        if (needsTarget) {
          this.combat.selectCard(card.id);
        } else {
          this.combat.playCard(card.id);
          soundSystem.playCardPlay();
          this.flushDamageEvents();
        }
        this.render();
      }
    });

    this.render();
    this.renderModuleSelect();
  }

  private flushDamageEvents(): void {
    for (const ev of this.combat.takeDamageEvents()) {
      this.renderer.addFloatingText(ev.pos, ev.amount, ev.kind);
      if (ev.kind === 'heal') soundSystem.playHeal();
    }
  }

  // ── Help Overlay ───────────────────────────────────────────────────────────

  private toggleHelp(): void {
    const hidden = this.helpOverlay.classList.toggle('hidden');
    if (!hidden) {
      this.helpOverlay.replaceChildren(this.buildHelpPanel());
    }
  }

  private buildHelpPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'help-panel';
    panel.innerHTML = `
      <div class="outcome-tag">NULL_POINTER</div>
      <h2 class="help-title">KEYBOARD SHORTCUTS</h2>
      <table class="help-table">
        <tr><td>[1–5/6]</td><td>Play or select card for targeting (nvidia: 6 cards)</td></tr>
        <tr><td>[E]</td><td>End turn — enemy phase begins</td></tr>
        <tr><td>[D]</td><td>Open / close deck viewer</td></tr>
        <tr><td>[ESC]</td><td>Cancel targeting selection / close deck viewer</td></tr>
        <tr><td>[1–3]</td><td>Pick draft reward or kernel module</td></tr>
        <tr><td>[S]</td><td>Skip draft reward</td></tr>
        <tr><td>[A/B/C]</td><td>Map path / event choices</td></tr>
        <tr><td>[?]</td><td>Toggle this help panel</td></tr>
      </table>
      <div class="help-close">Press [?] or [ESC] to close</div>
    `;
    panel.addEventListener('click', (e) => e.stopPropagation());
    this.helpOverlay.addEventListener('click', () => this.toggleHelp(), { once: true });
    return panel;
  }

  // ── Module selection ───────────────────────────────────────────────────────

  private resolveSeed(): string {
    const typed = this.seedText.trim();
    if (typed) return typed;
    return `NP-${Date.now().toString(36)}-${Math.floor(Math.random() * 36 ** 3).toString(36)}`;
  }

  private tryUnlockModule(mod: ModuleDefinition): void {
    const next = unlockModule(this.meta, mod.id, mod.unlockCost ?? 0);
    if (!next) { soundSystem.playError(); return; }
    this.meta = next;
    this.save.saveMeta(this.meta);
    soundSystem.playRelicPick();
    this.renderModuleSelect();
  }

  private pickModule(mod: ModuleDefinition): void {
    if (!isModuleUnlocked(this.meta, mod.id)) {
      this.tryUnlockModule(mod);
      return;
    }
    const seed = this.resolveSeed();
    this.runDaily = dailyDateOfSeed(seed);
    this.runRecorded = false;
    this.lastOutcome = null;
    this.save.clearRun();
    this.combat.setSeed(seed);
    this.combat.setAscension(this.runDaily ? 0 : this.ascensionLevel);
    this.combat.selectModule(mod.id);
    this.appState = 'combat';
    this.prevRound = 1;
    this.prevEnemyHps.clear();
    this.prevEnemyPhaseTwo.clear();
    this.renderModuleSelect();
    const snap = this.combat.snapshot();
    this.prevPlayerHp = snap.player.hp;
    this.render();
    this.showCombatIntro(snap);
  }

  private changeAscension(delta: number): void {
    this.ascensionLevel = Math.max(0, Math.min(this.meta.maxAscension, this.ascensionLevel + delta));
    const el = this.moduleSelectOverlay.querySelector<HTMLElement>('[data-role="ascension"]');
    if (el) this.fillAscensionPicker(el);
  }

  private fillAscensionPicker(el: HTMLElement): void {
    const dec = document.createElement('button');
    dec.className = 'action-button ascension-step';
    dec.textContent = '◀';
    dec.disabled = this.ascensionLevel === 0;
    dec.addEventListener('click', () => this.changeAscension(-1));
    const inc = document.createElement('button');
    inc.className = 'action-button ascension-step';
    inc.textContent = '▶';
    inc.disabled = this.ascensionLevel >= this.meta.maxAscension;
    inc.addEventListener('click', () => this.changeAscension(1));

    const label = document.createElement('div');
    label.className = 'ascension-label';
    const title = document.createElement('div');
    title.className = 'ascension-title';
    title.textContent = `ASCENSION ${this.ascensionLevel}`;
    const lines = document.createElement('ul');
    lines.className = 'ascension-list';
    for (let i = 1; i <= this.ascensionLevel; i += 1) {
      const li = document.createElement('li');
      li.textContent = ASCENSION_DESCRIPTIONS[i];
      lines.appendChild(li);
    }
    if (this.ascensionLevel === 0) {
      const li = document.createElement('li');
      li.textContent = ASCENSION_DESCRIPTIONS[0];
      lines.appendChild(li);
    }
    label.append(title, lines);
    el.replaceChildren(dec, label, inc);
  }

  private renderModuleSelect(): void {
    if (this.appState === 'module-select') {
      this.moduleSelectOverlay.className = 'module-select-overlay';
      this.moduleSelectOverlay.replaceChildren(this.buildModuleSelectScreen());
    } else {
      this.moduleSelectOverlay.className = 'module-select-overlay hidden';
      this.moduleSelectOverlay.replaceChildren();
    }
  }

  private buildModuleSelectScreen(): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'module-select-screen';

    const header = document.createElement('div');
    header.className = 'module-select-header';
    header.innerHTML = `
      <div class="outcome-tag">NULL_POINTER</div>
      <h2 class="module-select-title">SELECT KERNEL MODULE</h2>
      <p class="module-select-subtitle">Choose your starting configuration for this run.</p>
    `;
    const bounty = document.createElement('div');
    bounty.className = 'bounty-line';
    bounty.textContent = `BUG BOUNTY: ${this.meta.bounty} · RUNS ${this.meta.totals.runs} · WINS ${this.meta.totals.wins}`;
    header.appendChild(bounty);
    screen.appendChild(header);

    const saved = this.save.loadRun();
    if (saved) {
      const mod = MODULES.find((m) => m.id === saved.moduleId);
      const cont = document.createElement('button');
      cont.className = 'action-button primary continue-run';
      cont.textContent = `CONTINUE RUN :: ${mod?.name ?? saved.moduleId} · floor ${saved.floorIndex + 1} · ascension ${saved.ascension} [C]`;
      cont.addEventListener('click', () => this.continueRun());
      screen.appendChild(cont);
    }

    const grid = document.createElement('div');
    grid.className = 'module-grid';

    MODULES.forEach((mod, idx) => {
      const unlocked = isModuleUnlocked(this.meta, mod.id);
      const card = document.createElement('button');
      card.className = `module-card${unlocked ? '' : ' locked'}`;
      card.dataset.module = mod.id;
      card.innerHTML = `
        <div class="module-shortcut-hint">[${idx + 1}]</div>
        <div class="module-emoji">${mod.emoji}</div>
        <h3 class="module-name">${mod.name}</h3>
        <div class="module-archetype">${mod.archetype}</div>
        <div class="module-flavor">${mod.flavor}</div>
        <div class="module-stats">
          <div class="module-stat">
            <span class="module-stat-label">HP</span>
            <span class="module-stat-value">${mod.hp}</span>
          </div>
          <div class="module-stat">
            <span class="module-stat-label">CPU/rnd</span>
            <span class="module-stat-value">${mod.cpu}</span>
          </div>
        </div>
        <div class="module-complexity">${mod.complexity}</div>
        <div class="module-passive">${mod.passive}</div>
        ${unlocked ? '' : `<div class="module-lock">🔒 UNLOCK · ${mod.unlockCost ?? 0} BOUNTY${this.meta.bounty >= (mod.unlockCost ?? 0) ? ' — click to buy' : ''}</div>`}
      `;
      card.addEventListener('click', () => this.pickModule(mod));
      grid.appendChild(card);
    });
    screen.appendChild(grid);

    const asc = document.createElement('div');
    asc.className = 'ascension-picker';
    asc.dataset.role = 'ascension';
    this.fillAscensionPicker(asc);
    screen.appendChild(asc);

    screen.appendChild(this.buildSeedRow());

    const hint = document.createElement('p');
    hint.className = 'module-select-hint';
    hint.textContent = `Press [1]–[${MODULES.length}] to select · [←] [→] ascension (max ${this.meta.maxAscension}) · [?] for help`;
    screen.appendChild(hint);

    screen.appendChild(this.buildRecords());
    return screen;
  }

  private buildSeedRow(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'seed-row';
    const today = todayKey();
    const best = this.meta.daily[today];

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'seed-input';
    input.placeholder = 'seed (leave empty for a random run)';
    input.maxLength = 40;
    input.value = this.seedText;
    input.setAttribute('aria-label', 'Run seed');
    input.addEventListener('input', () => { this.seedText = input.value; });

    const daily = document.createElement('button');
    daily.className = 'action-button';
    daily.textContent = `DAILY ${today}${best ? (best.won ? ' ✔' : ` · best floor ${best.floors}`) : ''}`;
    daily.title = 'Everyone gets the same seed today. Ascension is fixed to 0.';
    daily.addEventListener('click', () => { this.seedText = dailySeed(today); input.value = this.seedText; });

    row.append(input, daily);
    return row;
  }

  private buildRecords(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'records';

    const ach = document.createElement('div');
    ach.className = 'records-col';
    const achTitle = document.createElement('h4');
    achTitle.textContent = `ACHIEVEMENTS ${this.meta.achievements.length}/${ACHIEVEMENTS.length}`;
    ach.appendChild(achTitle);
    for (const a of ACHIEVEMENTS) {
      const done = this.meta.achievements.includes(a.id);
      const row = document.createElement('div');
      row.className = `record-row${done ? ' done' : ''}`;
      row.textContent = `${done ? '✔' : '○'} ${a.name} — ${a.description}`;
      ach.appendChild(row);
    }

    const hist = document.createElement('div');
    hist.className = 'records-col';
    const histTitle = document.createElement('h4');
    histTitle.textContent = 'RECENT RUNS';
    hist.appendChild(histTitle);
    if (this.meta.history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'record-row';
      empty.textContent = 'No runs yet.';
      hist.appendChild(empty);
    }
    for (const r of this.meta.history.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = `record-row${r.won ? ' done' : ''}`;
      row.textContent = `${r.won ? 'WIN ' : 'LOSS'} · ${r.moduleId} · A${r.ascension} · floor ${r.floors}/12 · ${r.seed}`;
      hist.appendChild(row);
    }

    wrap.append(ach, hist);
    return wrap;
  }

  private continueRun(): void {
    const run = this.save.loadRun();
    if (!run || !this.combat.restoreRun(run)) {
      this.save.clearRun();
      soundSystem.playError();
      this.renderModuleSelect();
      return;
    }
    this.runDaily = dailyDateOfSeed(run.seed);
    this.runRecorded = false;
    this.lastOutcome = null;
    this.draftCallbacks = [];
    this.prevOutcome = 'ongoing';
    this.prevRound = 1;
    this.prevEnemyHps.clear();
    this.prevEnemyPhaseTwo.clear();
    this.ascensionLevel = Math.min(run.ascension, this.meta.maxAscension);
    this.appState = 'map';
    this.renderModuleSelect();
    this.prevPlayerHp = this.combat.snapshot().player.hp;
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
      cycles: snap.cycles,
      daily: this.runDaily,
    };
    this.lastOutcome = applyRunResult(this.meta, {
      record,
      stats: snap.runStats,
      deckSize: snap.deckSize,
      relicCount: snap.relics.length,
    });
    this.newAscensionUnlocked = this.lastOutcome.meta.maxAscension > this.meta.maxAscension ? this.lastOutcome.meta.maxAscension : null;
    this.meta = this.lastOutcome.meta;
    this.save.saveMeta(this.meta);
    this.save.clearRun();
  }

  /** Seed, bounty and achievement summary shown on the game-over and victory screens. */
  private buildRunRewards(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'run-rewards';
    const seedRow = document.createElement('div');
    seedRow.className = 'run-reward-row';
    const seed = this.combat.getSeed();
    const seedText = document.createElement('span');
    seedText.textContent = `SEED ${seed}`;
    const copy = document.createElement('button');
    copy.className = 'action-button';
    copy.textContent = 'COPY';
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(seed).then(() => { copy.textContent = 'COPIED'; }, () => { copy.textContent = 'COPY FAILED'; });
    });
    seedRow.append(seedText, copy);
    box.appendChild(seedRow);

    if (this.lastOutcome) {
      const bounty = document.createElement('div');
      bounty.className = 'run-reward-row';
      bounty.textContent = `BUG BOUNTY +${this.lastOutcome.bountyGained} (total ${this.meta.bounty})`;
      box.appendChild(bounty);
      for (const a of this.lastOutcome.newAchievements) {
        const row = document.createElement('div');
        row.className = 'run-reward-row achievement';
        row.textContent = `★ ACHIEVEMENT: ${a.name} — ${a.description}`;
        box.appendChild(row);
      }
      if (this.newAscensionUnlocked !== null) {
        const row = document.createElement('div');
        row.className = 'run-reward-row achievement';
        row.textContent = `★ ASCENSION ${this.newAscensionUnlocked} UNLOCKED`;
        box.appendChild(row);
      }
    }
    return box;
  }

  // ── Run Map ────────────────────────────────────────────────────────────────

  private handleMapChoice(index: number): void {
    const node = this.combat.enterNode(index);
    if (!node) return;
    if (node.enemyId) {
      this.beginCombat();
      return;
    }
    if (node.type === 'rest') {
      this.restPickingUpgrade = false;
      this.appState = 'rest';
      this.render();
    } else if (node.type === 'event') {
      this.currentEventIdx = this.combat.rollInt(GAME_EVENTS.length);
      this.appState = 'event';
      this.render();
    } else if (node.type === 'shop') {
      this.combat.openShop();
      this.shopRemoveIndex = null;
      this.appState = 'shop';
      this.render();
    }
  }

  private restHeal(): void {
    const amount = this.combat.restHealAmount();
    this.combat.healPlayer(amount);
    soundSystem.playRelicPick();
    this.flashNotice('DEFRAG COMPLETE', `+${amount} HP restored`);
    this.afterNode();
  }

  private restBeginUpgrade(): void {
    if (this.combat.upgradeableCards().length === 0) { soundSystem.playError(); return; }
    this.restPickingUpgrade = true;
    this.renderOutcomeOverlay(this.combat.snapshot());
  }

  private restUpgrade(cardId: string): void {
    const upgraded = this.combat.upgradeCardInDeck(cardId);
    if (!upgraded) { soundSystem.playError(); return; }
    soundSystem.playRelicPick();
    this.flashNotice('COMPILED', `${upgraded.name} upgraded`);
    this.restPickingUpgrade = false;
    this.afterNode();
  }

  private buildRestScreen(snap: CombatSnapshot): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen event-screen';

    const prompt = document.createElement('div');
    prompt.className = 'event-prompt';
    prompt.textContent = '★ DEFRAG STATION ★';
    const title = document.createElement('div');
    title.className = 'event-title';
    title.textContent = '$ defrag --interactive';
    screen.append(prompt, title);

    if (this.restPickingUpgrade) {
      const body = document.createElement('div');
      body.className = 'event-body';
      body.textContent = 'Pick a card to recompile. Numbers grow by about 25%; utility cards get cheaper. [Esc] back';
      const list = document.createElement('div');
      list.className = 'shop-remove-list';
      for (const card of this.combat.upgradeableCards()) {
        const b = document.createElement('button');
        b.className = 'action-button shop-remove-card';
        b.textContent = `${card.id} ${card.name}`;
        b.title = card.description;
        b.addEventListener('click', () => this.restUpgrade(card.id));
        list.appendChild(b);
      }
      screen.append(body, list);
      return screen;
    }

    const body = document.createElement('div');
    body.className = 'event-body';
    body.textContent = 'A quiet sector. Spend the pause on repairs or on sharpening one opcode.';
    const choices = document.createElement('div');
    choices.className = 'event-choices';
    const options = [
      { key: 'A', label: 'Defragment — Heal', sub: `Restore ${this.combat.restHealAmount()} HP.`, cb: () => this.restHeal(), enabled: true },
      { key: 'B', label: 'Recompile — Upgrade a card', sub: 'Choose one card from your deck to upgrade (+).', cb: () => this.restBeginUpgrade(), enabled: this.combat.upgradeableCards().length > 0 },
    ];
    for (const o of options) {
      const btn = document.createElement('button');
      btn.className = `event-choice${o.enabled ? '' : ' unaffordable'}`;
      btn.disabled = !o.enabled;
      const key = document.createElement('div');
      key.className = 'event-choice-key';
      key.textContent = o.key;
      const text = document.createElement('div');
      const label = document.createElement('div');
      label.className = 'event-choice-label';
      label.textContent = o.label;
      const sub = document.createElement('div');
      sub.className = 'event-choice-sub';
      sub.textContent = o.sub;
      text.append(label, sub);
      btn.append(key, text);
      btn.addEventListener('click', o.cb);
      choices.appendChild(btn);
    }
    const hint = document.createElement('p');
    hint.className = 'outcome-subtitle';
    hint.textContent = `HP ${snap.player.hp}/${snap.player.maxHp} · Press [A] or [B].`;
    screen.append(body, choices, hint);
    return screen;
  }

  /** Back to the route map after a non-combat node was resolved. */
  private afterNode(): void {
    this.appState = 'map';
    this.save.saveRun(this.combat.serializeRun());
    this.render();
  }

  private flashNotice(title: string, body: string): void {
    const toast = document.createElement('div');
    toast.className = 'combat-toast';
    const inner = document.createElement('div');
    inner.className = 'combat-toast-inner';
    const t1 = document.createElement('span');
    t1.className = 'toast-enemy-name';
    t1.textContent = title;
    const t2 = document.createElement('span');
    t2.className = 'toast-intro-text';
    t2.textContent = body;
    inner.append(t1, t2);
    toast.appendChild(inner);
    this.shell.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('fading');
      setTimeout(() => toast.remove(), 600);
    }, 1800);
  }

  private buildMapScreen(snap: CombatSnapshot): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen map-screen';

    const floorsPerAct = snap.maxEncounters / ACTS;
    const nextFloor = snap.encounterNumber + 1;
    const actFloor = ((nextFloor - 1) % floorsPerAct) + 1;
    const nextAct = Math.floor((nextFloor - 1) / floorsPerAct) + 1;

    const tag = document.createElement('div');
    tag.className = 'outcome-tag';
    tag.textContent = `ACT ${nextAct} · FLOOR ${actFloor}/${floorsPerAct} · ${snap.cycles} CYCLES`;
    const title = document.createElement('h2');
    title.className = 'outcome-title';
    title.style.fontSize = '36px';
    title.textContent = 'CHOOSE YOUR ROUTE';
    const sub = document.createElement('p');
    sub.className = 'outcome-subtitle';
    sub.textContent = 'Pick one node. [A] [B] [C] to select.';
    screen.append(tag, title, sub);

    const nodes = document.createElement('div');
    nodes.className = 'map-nodes';
    nodes.style.gridTemplateColumns = `repeat(${Math.max(1, snap.nextChoices.length)}, 1fr)`;

    for (const [idx, node] of snap.nextChoices.entries()) {
      const info = node.enemyId ? getEnemyInfo(node.enemyId) : null;
      const meta = MAP_NODE_META[node.type];
      const btn = document.createElement('button');
      btn.className = `map-node ${node.type}`;
      const key = document.createElement('div');
      key.className = 'map-node-key';
      key.textContent = `[${'ABC'[idx]}]`;
      const icon = document.createElement('div');
      icon.className = 'map-node-icon';
      icon.textContent = meta.icon;
      const h = document.createElement('h3');
      h.className = 'map-node-title';
      h.textContent = meta.title;
      const subEl = document.createElement('div');
      subEl.className = 'map-node-sub';
      subEl.textContent = info ? `${info.name} — ${info.archetype}` : meta.sub;
      const reward = document.createElement('div');
      reward.className = 'map-node-reward';
      reward.textContent = meta.reward;
      btn.append(key, icon, h, subEl, reward);
      btn.addEventListener('click', () => this.handleMapChoice(idx));
      nodes.appendChild(btn);
    }

    screen.appendChild(nodes);
    return screen;
  }

  // ── Shop Screen ────────────────────────────────────────────────────────────

  private handleShopBuy(index: number): void {
    const snap = this.combat.snapshot();
    const item = snap.shopStock[index];
    if (!item) return;
    if (item.kind === 'remove') {
      if (snap.cycles < item.price) { soundSystem.playError(); return; }
      this.shopRemoveIndex = index;
      this.renderOutcomeOverlay(snap);
      return;
    }
    const result = this.combat.buyShopItem(index);
    if (result.ok) soundSystem.playRelicPick(); else soundSystem.playError();
    this.render();
  }

  private handleShopRemove(cardId: string): void {
    if (this.shopRemoveIndex === null) return;
    const result = this.combat.buyShopItem(this.shopRemoveIndex, cardId);
    this.shopRemoveIndex = null;
    if (result.ok) soundSystem.playRelicPick(); else soundSystem.playError();
    this.render();
  }

  private leaveShop(): void {
    this.shopRemoveIndex = null;
    this.afterNode();
  }

  private buildShopScreen(snap: CombatSnapshot): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen shop-screen';

    const header = document.createElement('header');
    const tag = document.createElement('div');
    tag.className = 'outcome-tag';
    tag.textContent = 'BLACK MARKET';
    const title = document.createElement('h2');
    title.className = 'outcome-title';
    title.textContent = `CYCLES: ${snap.cycles}`;
    const sub = document.createElement('p');
    sub.className = 'outcome-subtitle';
    sub.textContent = this.shopRemoveIndex === null
      ? '[1]–[6] buy · [L] leave'
      : 'Pick a card to purge from your deck. [Esc] cancel';
    header.append(tag, title, sub);
    screen.appendChild(header);

    if (this.shopRemoveIndex !== null) {
      const list = document.createElement('div');
      list.className = 'shop-remove-list';
      for (const card of snap.deckContents) {
        const b = document.createElement('button');
        b.className = 'action-button shop-remove-card';
        b.textContent = `${card.id} ${card.name}`;
        b.addEventListener('click', () => this.handleShopRemove(card.id));
        list.appendChild(b);
      }
      screen.appendChild(list);
      return screen;
    }

    const grid = document.createElement('div');
    grid.className = 'shop-grid';
    for (const [idx, item] of snap.shopStock.entries()) {
      const wrap = document.createElement('div');
      wrap.className = `shop-item${snap.cycles < item.price ? ' unaffordable' : ''}`;
      const onBuy = () => this.handleShopBuy(idx);
      if (item.kind === 'card') wrap.appendChild(this.buildDraftCardButton(item.card, idx + 1, onBuy));
      else if (item.kind === 'relic') wrap.appendChild(this.buildDraftRelicButton(item.relic, idx + 1, onBuy));
      else {
        const btn = document.createElement('button');
        btn.className = 'draft-card shop-service';
        const label = document.createElement('h3');
        label.className = 'card-name';
        label.textContent = item.kind === 'remove' ? 'PURGE A CARD' : `PATCH +${item.amount} HP`;
        const desc = document.createElement('div');
        desc.className = 'draft-desc';
        desc.textContent = item.kind === 'remove'
          ? 'Permanently delete one card from your deck. Price rises with each purge.'
          : 'Restore integrity from the black market.';
        const hint = document.createElement('div');
        hint.className = 'draft-shortcut-hint';
        hint.textContent = `[${idx + 1}]`;
        btn.append(hint, label, desc);
        btn.addEventListener('click', onBuy);
        wrap.appendChild(btn);
      }
      const price = document.createElement('div');
      price.className = 'shop-price';
      price.textContent = `${item.price} ⚙`;
      wrap.appendChild(price);
      grid.appendChild(wrap);
    }
    screen.appendChild(grid);

    const leave = document.createElement('button');
    leave.className = 'action-button draft-skip';
    leave.textContent = 'LEAVE [L]';
    leave.addEventListener('click', () => this.leaveShop());
    screen.appendChild(leave);
    return screen;
  }

  // ── Event Screen ───────────────────────────────────────────────────────────

  private handleEventChoice(idx: number): void {
    const ev = GAME_EVENTS[this.currentEventIdx];
    if (!ev) { this.afterNode(); return; }
    const choice = ev.choices[idx];
    if (!choice) return;
    this.resolveEventChoice(choice);
  }

  private resolveEventChoice(choice: EventChoice): void {
    if (choice.requiresCycles !== undefined && this.combat.snapshot().cycles < choice.requiresCycles) {
      soundSystem.playError();
      return;
    }
    this.combat.applyEventEffects(choice.effects);
    this.afterNode();
  }

  private buildEventScreen(): HTMLElement {
    const ev = GAME_EVENTS[this.currentEventIdx] ?? GAME_EVENTS[0];
    const screen = document.createElement('div');
    screen.className = 'outcome-screen event-screen';

    const header = document.createElement('div');
    header.innerHTML = `
      <div class="event-prompt">${ev.prompt}</div>
      <div class="event-title">${ev.title}</div>
    `;

    const body = document.createElement('div');
    body.className = 'event-body';
    body.textContent = ev.body;

    const choices = document.createElement('div');
    choices.className = 'event-choices';

    for (const [idx, c] of ev.choices.entries()) {
      const btn = document.createElement('button');
      const affordable = c.requiresCycles === undefined || this.combat.snapshot().cycles >= c.requiresCycles;
      btn.className = `event-choice${affordable ? '' : ' unaffordable'}`;
      btn.disabled = !affordable;
      btn.innerHTML = `
        <div class="event-choice-key">${c.key}</div>
        <div>
          <div class="event-choice-label">${c.label}</div>
          <div class="event-choice-sub">${c.sub}</div>
        </div>
      `;
      btn.addEventListener('click', () => this.handleEventChoice(idx));
      choices.appendChild(btn);
    }

    const hint = document.createElement('p');
    hint.className = 'outcome-subtitle';
    hint.textContent = 'Press [A] [B] [C] to choose.';

    screen.append(header, body, choices, hint);
    return screen;
  }

  // ── Navigation ─────────────────────────────────────────────────────────────

  /** Reset transient UI state and show the freshly started combat (after `enterNode` hit a combat node). */
  private beginCombat(): void {
    this.draftCallbacks = [];
    this.prevOutcome = 'ongoing';
    this.prevRound = 1;
    this.prevEnemyHps.clear();
    this.prevEnemyPhaseTwo.clear();
    this.appState = 'combat';
    const introSnap = this.combat.snapshot();
    this.prevPlayerHp = introSnap.player.hp;
    this.render();
    this.showCombatIntro(introSnap);
  }

  // ── Screen shake ───────────────────────────────────────────────────────────

  private triggerScreenShake(): void {
    this.renderer.screenShake(5);
  }

  private currentFxLevel(): FxLevel {
    if (this.meta.settings.fx) return this.meta.settings.fx;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduce ? 'off' : 'full';
  }

  private cycleFxLevel(): FxLevel {
    const next = nextFxLevel(this.currentFxLevel());
    this.meta = { ...this.meta, settings: { ...this.meta.settings, fx: next } };
    this.save.saveMeta(this.meta);
    this.renderer.setFxLevel(next);
    return next;
  }

  // ── Toasts / banners ───────────────────────────────────────────────────────

  private showCombatIntro(snap: CombatSnapshot): void {
    const enemyName = snap.enemies[0]?.name ?? '???';
    if (!snap.enemyIntroText) return;
    const toast = document.createElement('div');
    toast.className = 'combat-toast';
    toast.innerHTML = `
      <div class="combat-toast-inner">
        <span class="toast-enc-label">ACT ${snap.act + 1} · FLOOR ${snap.encounterNumber} / ${snap.maxEncounters}${snap.enemyTier === 'normal' ? '' : ` · ${snap.enemyTier.toUpperCase()}`}</span>
        <span class="toast-enemy-name">&gt;&gt; ${enemyName}</span>
        <span class="toast-intro-text">${snap.enemyIntroText}</span>
      </div>
    `;
    this.shell.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('fading');
      setTimeout(() => toast.remove(), 600);
    }, 2800);
  }

  private showRoundBanner(round: number): void {
    const banner = document.createElement('div');
    banner.className = 'round-banner';
    banner.innerHTML = `
      <span class="round-banner-num">${round}</span>
      <span class="round-banner-label">ROUND</span>
    `;
    this.shell.appendChild(banner);
    setTimeout(() => {
      banner.classList.add('fading');
      setTimeout(() => banner.remove(), 500);
    }, 900);
  }

  private buildLayout(): HTMLElement {
    const layout = document.createElement('div');
    layout.className = 'layout';
    layout.append(this.buildHud(), this.buildBattleColumn());
    return layout;
  }

  private buildHud(): HTMLElement {
    const hud = document.createElement('aside');
    hud.className = 'hud panel';
    hud.dataset.role = 'hud';
    return hud;
  }

  private buildBattleColumn(): HTMLElement {
    const column = document.createElement('section');
    column.className = 'battle-column';
    const overlayTop = document.createElement('div');
    overlayTop.className = 'overlay-top';
    this.boardHost.appendChild(overlayTop);
    const handPanel = document.createElement('div');
    handPanel.className = 'hand-panel panel';
    handPanel.dataset.role = 'hand';
    column.append(this.boardHost, handPanel);
    return column;
  }

  // ── Main render ────────────────────────────────────────────────────────────

  private render(): void {
    const snap = this.combat.snapshot();

    // Screen shake on significant player damage
    if (snap.player.hp < this.prevPlayerHp && this.prevPlayerHp - snap.player.hp >= 8) {
      this.triggerScreenShake();
    }
    this.prevPlayerHp = snap.player.hp;

    // Round banner
    if (snap.round > this.prevRound && this.appState === 'combat') {
      this.prevRound = snap.round;
      this.showRoundBanner(snap.round);
    }

    // Death flash + sound
    for (const enemy of snap.enemies) {
      const prev = this.prevEnemyHps.get(enemy.id) ?? enemy.maxHp;
      if (prev > 0 && enemy.hp === 0) {
        this.renderer.triggerDeathFlash(enemy.position);
        soundSystem.playEnemyDeath();
      }
      this.prevEnemyHps.set(enemy.id, enemy.hp);
    }

    // Phase 2 sound
    for (const enemy of snap.enemies) {
      if (enemy.phaseTwo && !this.prevEnemyPhaseTwo.has(enemy.id)) {
        this.prevEnemyPhaseTwo.add(enemy.id);
        soundSystem.playPhaseTwo();
        this.renderer.phaseShift(enemy.position);
      }
    }

    // Outcome transitions
    if (this.appState === 'combat') {
      if (snap.combatOutcome === 'victory' && this.prevOutcome !== 'victory') {
        soundSystem.playVictory();
        if (snap.encounterNumber >= snap.maxEncounters) {
          this.appState = 'victory';
          this.finishRun(snap, true);
        } else {
          this.draftItems = this.combat.getDraftItems();
          this.appState = 'draft';
        }
      } else if (snap.combatOutcome === 'defeat' && this.prevOutcome !== 'defeat') {
        soundSystem.playDefeat();
        this.appState = 'gameover';
        this.finishRun(snap, false);
      }
    }
    this.prevOutcome = snap.combatOutcome;

    const hud  = this.shell.querySelector<HTMLElement>('[data-role="hud"]');
    const hand = this.shell.querySelector<HTMLElement>('[data-role="hand"]');
    const top  = this.shell.querySelector<HTMLElement>('.overlay-top');
    if (!hud || !hand || !top) throw new Error('UI container missing');

    hud.replaceChildren(
      this.renderBoot(snap),
      this.renderStats(snap),
      this.renderRelics(snap),
      this.renderTelemetry(snap),
      this.renderLog(snap.log),
    );

    // Overlay: round + combo + intents
    const topChildren: Node[] = [this.renderRoundBox(snap)];
    if (snap.cardsPlayedThisTurn >= 2) topChildren.push(this.renderComboBadge(snap.cardsPlayedThisTurn));
    topChildren.push(...snap.enemyIntents.map((intent, i) =>
      this.renderIntent(intent, snap.enemies[i]?.name, snap.enemies[i]?.phaseTwo)));
    top.replaceChildren(...topChildren);

    hand.replaceChildren(this.renderHand(snap));
    this.renderer.render(snap, snap.validTargetHexes);
    this.renderOutcomeOverlay(snap);
  }

  private renderOutcomeOverlay(snap: CombatSnapshot): void {
    const ov = this.outcomeOverlay;
    if (this.appState === 'draft') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildDraftScreen(snap));
      return;
    }
    if (this.appState === 'map') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildMapScreen(snap));
      return;
    }
    if (this.appState === 'shop') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildShopScreen(snap));
      return;
    }
    if (this.appState === 'rest') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildRestScreen(snap));
      return;
    }
    if (this.appState === 'event') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildEventScreen());
      return;
    }
    if (this.appState === 'gameover') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildGameOverScreen(snap.runStats, snap.encounterNumber, snap.maxEncounters, snap.selectedModuleId));
      return;
    }
    if (this.appState === 'victory') {
      ov.className = 'outcome-overlay';
      ov.replaceChildren(this.buildVictoryScreen(snap.runStats, snap.selectedModuleId, snap.maxEncounters));
      return;
    }
    ov.className = 'outcome-overlay hidden';
    ov.replaceChildren();
  }

  private renderDeckViewer(): void {
    const ov = this.deckViewerOverlay;
    if (this.appState === 'deckviewer') {
      ov.className = 'deck-viewer-overlay';
      ov.replaceChildren(this.buildDeckViewerScreen(this.combat.snapshot()));
    } else {
      ov.className = 'deck-viewer-overlay hidden';
      ov.replaceChildren();
    }
  }

  // ── Draft Screen ───────────────────────────────────────────────────────────

  private buildDraftScreen(snap: CombatSnapshot): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen draft-screen';

    const hasRelic = this.draftItems.some((i) => i.kind === 'relic');
    const header = document.createElement('header');
    header.innerHTML = `
      <div class="outcome-tag">MODULE PURGED · ENCOUNTER ${snap.encounterNumber}/${snap.maxEncounters}</div>
      <h2 class="outcome-title">SELECT REWARD</h2>
      <p class="outcome-subtitle">${hasRelic ? 'Choose a card or install a relic. ' : 'Install a new opcode. '}Route selection follows.</p>
      <p class="outcome-subtitle" style="margin-top:2px;font-size:11px;color:var(--muted)">[1] [2] [3] pick &nbsp;·&nbsp; [S] skip</p>
    `;

    const grid = document.createElement('div');
    grid.className = 'draft-grid';
    this.draftCallbacks = [];

    for (const [idx, item] of this.draftItems.entries()) {
      const key = idx + 1;
      if (item.kind === 'card') {
        const cb = () => { this.combat.addCardToDeck(item.card); soundSystem.playCardPlay(); this.advanceFromDraft(); };
        this.draftCallbacks.push(cb);
        grid.appendChild(this.buildDraftCardButton(item.card, key, cb));
      } else {
        const cb = () => { this.combat.addRelic(item.relic); soundSystem.playRelicPick(); this.advanceFromDraft(); };
        this.draftCallbacks.push(cb);
        grid.appendChild(this.buildDraftRelicButton(item.relic, key, cb));
      }
    }

    const skip = document.createElement('button');
    skip.className = 'action-button draft-skip';
    skip.textContent = 'SKIP [S] — forfeit reward';
    skip.addEventListener('click', () => this.advanceFromDraft());

    const skipHandler = (e: KeyboardEvent) => {
      if (this.appState !== 'draft') { document.removeEventListener('keydown', skipHandler); return; }
      if (e.key === 's' || e.key === 'S') { document.removeEventListener('keydown', skipHandler); this.advanceFromDraft(); }
    };
    document.addEventListener('keydown', skipHandler);

    screen.append(header, grid, skip);
    return screen;
  }

  private buildDraftCardButton(
    card: import('../game/cards/types').CardDefinition,
    key: number,
    onClick: () => void,
  ): HTMLElement {
    const btn = document.createElement('button');
    btn.className = `draft-card rarity-${card.rarity ?? 'common'}${card.exhaust ? ' is-exhaust' : ''}`;
    btn.innerHTML = `
      <div class="draft-item-tag">${card.rarity?.toUpperCase() ?? 'COMMON'}</div>
      <div class="draft-shortcut-hint">[${key}]</div>
      ${card.exhaust ? '<div class="exhaust-badge">EXHAUST</div>' : ''}
      <div class="card-header">
        <div><div class="card-id">${card.id}</div><h3 class="card-name">${card.name}</h3></div>
        <div class="card-cost">CPU ${card.cost}</div>
      </div>
      <div class="card-ascii">${card.ascii}</div>
      <div class="draft-desc">${card.description}</div>
      <div class="card-tags">${card.tags.slice(0, 4).map((t) => `<span class="chip">${t}</span>`).join('')}</div>
    `;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private buildDraftRelicButton(
    relic: import('../game/combat/CombatSystem').Relic,
    key: number,
    onClick: () => void,
  ): HTMLElement {
    const btn = document.createElement('button');
    btn.className = 'draft-card relic-card';
    btn.innerHTML = `
      <div class="draft-item-tag relic-tag">RELIC</div>
      <div class="draft-shortcut-hint">[${key}]</div>
      <div class="relic-ascii">${relic.ascii}</div>
      <h3 class="card-name relic-name">${relic.name}</h3>
      <div class="draft-desc">${relic.description}</div>
    `;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private advanceFromDraft(): void {
    this.draftCallbacks = [];
    this.prevOutcome = 'ongoing';
    this.afterNode();
  }

  // ── Game Over + Victory ────────────────────────────────────────────────────

  private buildGameOverScreen(stats: RunStats, encNum: number, maxEnc: number, moduleId: string): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen gameover-screen';
    const addr = `0x${Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0')}`;
    const cleared = Math.max(0, encNum - 1);
    const mod = MODULES.find((m) => m.id === moduleId);
    screen.innerHTML = `
      <div class="outcome-tag danger">KERNEL PANIC</div>
      <h2 class="outcome-title">Segment_0x00 :: TERMINATED</h2>
      <pre class="bsod-art">*** STOP: 0x0000007B
  INACCESSIBLE_BOOT_DEVICE
  Module: ${mod?.name ?? moduleId}
  Segment_0x00 has been garbage collected.
  Memory freed: ${addr}</pre>
      <div class="run-stats">
        <div class="run-stat"><span class="label">ENCOUNTERS</span><span class="stat-value">${cleared}/${maxEnc}</span></div>
        <div class="run-stat"><span class="label">DAMAGE DEALT</span><span class="stat-value">${stats.totalDamageDealt}</span></div>
        <div class="run-stat"><span class="label">DAMAGE TAKEN</span><span class="stat-value">${stats.totalDamageTaken}</span></div>
        <div class="run-stat"><span class="label">CARDS PLAYED</span><span class="stat-value">${stats.totalCardsPlayed}</span></div>
        <div class="run-stat"><span class="label">ROUNDS</span><span class="stat-value">${stats.totalRoundsSurvived}</span></div>
        <div class="run-stat"><span class="label">BEST HIT</span><span class="stat-value">${stats.highestSingleHit} dmg</span></div>
      </div>
    `;
    screen.appendChild(this.buildRunRewards());
    const reboot = document.createElement('button');
    reboot.className = 'action-button primary outcome-reboot';
    reboot.textContent = 'REBOOT :: select new module';
    reboot.addEventListener('click', () => {
      this.prevOutcome = 'ongoing';
      this.prevRound = 1;
      this.prevEnemyHps.clear();
      this.prevEnemyPhaseTwo.clear();
      this.appState = 'module-select';
      this.outcomeOverlay.className = 'outcome-overlay hidden';
      this.renderModuleSelect();
    });
    screen.appendChild(reboot);
    return screen;
  }

  private buildVictoryScreen(stats: RunStats, moduleId: string, maxEnc: number): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'outcome-screen victory-screen';
    const mod = MODULES.find((m) => m.id === moduleId);
    screen.innerHTML = `
      <div class="outcome-tag victory-tag">RUN COMPLETE</div>
      <h2 class="outcome-title victory-title">ROOT ACCESS RESTORED</h2>
      <pre class="victory-art">Module: ${mod?.name ?? moduleId}
  Segment_0x00 survived.
  kernel.panic :: TERMINATED
  Garbage collector :: OFFLINE
  All daemons :: KILLED</pre>
      <div class="run-stats">
        <div class="run-stat"><span class="label">ENCOUNTERS</span><span class="stat-value">${maxEnc}/${maxEnc}</span></div>
        <div class="run-stat"><span class="label">DAMAGE DEALT</span><span class="stat-value">${stats.totalDamageDealt}</span></div>
        <div class="run-stat"><span class="label">DAMAGE TAKEN</span><span class="stat-value">${stats.totalDamageTaken}</span></div>
        <div class="run-stat"><span class="label">CARDS PLAYED</span><span class="stat-value">${stats.totalCardsPlayed}</span></div>
        <div class="run-stat"><span class="label">ROUNDS</span><span class="stat-value">${stats.totalRoundsSurvived}</span></div>
        <div class="run-stat"><span class="label">BEST HIT</span><span class="stat-value">${stats.highestSingleHit} dmg</span></div>
      </div>
    `;
    screen.appendChild(this.buildRunRewards());
    const newRun = document.createElement('button');
    newRun.className = 'action-button primary outcome-reboot victory-btn';
    newRun.textContent = 'NEW RUN :: select module';
    newRun.addEventListener('click', () => {
      this.prevOutcome = 'ongoing';
      this.prevRound = 1;
      this.prevEnemyHps.clear();
      this.prevEnemyPhaseTwo.clear();
      this.appState = 'module-select';
      this.outcomeOverlay.className = 'outcome-overlay hidden';
      this.renderModuleSelect();
    });
    screen.appendChild(newRun);
    return screen;
  }

  // ── Deck Viewer ────────────────────────────────────────────────────────────

  private buildDeckViewerScreen(snap: CombatSnapshot): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'deck-viewer-screen';
    const header = document.createElement('div');
    header.className = 'deck-viewer-header';
    header.innerHTML = `
      <div>
        <div class="outcome-tag">DECK VIEWER</div>
        <h2 class="deck-viewer-title">${snap.deckContents.length} cards in memory</h2>
      </div>
      <span class="deck-viewer-hint">Press D or ESC to close</span>
    `;
    const grid = document.createElement('div');
    grid.className = 'deck-viewer-grid';
    const countMap = new Map<string, number>();
    for (const c of snap.deckContents) countMap.set(c.id, (countMap.get(c.id) ?? 0) + 1);
    const seen = new Set<string>();
    for (const card of snap.deckContents) {
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      const count = countMap.get(card.id) ?? 1;
      const el = document.createElement('div');
      el.className = `deck-card rarity-${card.rarity ?? 'common'}${card.exhaust ? ' is-exhaust' : ''}`;
      el.innerHTML = `
        ${count > 1 ? `<div class="deck-card-count">×${count}</div>` : ''}
        ${card.exhaust ? '<div class="exhaust-badge">EXHAUST</div>' : ''}
        <div class="card-header">
          <div><div class="card-id">${card.id}</div><div class="card-name" style="font-size:22px">${card.name}</div></div>
          <div class="card-cost">CPU ${card.cost}</div>
        </div>
        <div class="card-ascii">${card.ascii}</div>
        <div class="draft-desc">${card.description}</div>
        <div class="card-tags">${card.tags.slice(0, 3).map((t) => `<span class="chip">${t}</span>`).join('')}</div>
      `;
      grid.appendChild(el);
    }
    screen.append(header, grid);
    return screen;
  }

  // ── HUD ────────────────────────────────────────────────────────────────────

  private renderBoot(snap: CombatSnapshot): HTMLElement {
    const boot = document.createElement('header');
    boot.className = 'boot';
    const pct = Math.round((snap.encounterNumber - 1) / snap.maxEncounters * 100);
    const nodes = Array.from({ length: snap.maxEncounters }, (_, i) => {
      const past = i < snap.encounterNumber - 1;
      const curr = i === snap.encounterNumber - 1;
      return `<span class="${past ? 'node done' : curr ? 'node current' : 'node'}">${i + 1 === snap.maxEncounters ? '★' : '●'}</span>`;
    }).join('<span class="node-line">─</span>');
    const mod = MODULES.find((m) => m.id === snap.selectedModuleId);
    boot.innerHTML = `
      <div>
        <h1>NULL_POINTER</h1>
        <span>Segment_0x00 :: ${mod?.name ?? 'kernel module'}</span>
        ${mod ? `<div class="module-hud-badge">${mod.emoji} ${mod.archetype}</div>` : ''}
      </div>
      <div class="encounter-tracker">
        <div class="encounter-nodes">${nodes}</div>
        <div class="encounter-label">ACT ${snap.act + 1} · FLOOR ${snap.encounterNumber}/${snap.maxEncounters} · ⚙ ${snap.cycles}</div>
        <div class="bar encounter-bar" style="margin-top:4px"><div class="bar-fill player" style="width:${pct}%"></div></div>
      </div>
    `;
    return boot;
  }

  private renderStats(snap: CombatSnapshot): HTMLElement {
    const grid = document.createElement('section');
    grid.className = 'stats-grid';
    grid.appendChild(this.renderFighterCard('PLAYER', snap.player, 'player'));
    for (const [i, enemy] of snap.enemies.entries()) {
      grid.appendChild(this.renderFighterCard(i === 0 ? 'ENEMY' : 'MINION', enemy, 'enemy'));
    }
    return grid;
  }

  private renderFighterCard(label: string, fighter: CombatSnapshot['player'], tone: 'player' | 'enemy'): HTMLElement {
    const card = document.createElement('article');
    const hpPct = (fighter.hp / fighter.maxHp) * 100;
    const cpuPct = (fighter.cpu / fighter.cpuMax) * 100;
    const lowHp = tone === 'player' && hpPct < 25;
    const critHp = tone === 'player' && hpPct < 10;
    card.className = `stat-card panel ${tone === 'enemy' ? 'enemy' : ''}${fighter.phaseTwo ? ' phase-two' : ''}${critHp ? ' hp-critical' : ''}`;

    const statuses = fighter.statuses.length > 0
      ? fighter.statuses.map((s) => {
          const desc = statusDesc(s.kind);
          return `<span class="chip status-chip" title="${desc}">${s.kind} ${s.value}/${s.duration}</span>`;
        }).join('')
      : '<span class="chip">stable</span>';

    const stack = fighter.stackCount > 0
      ? `<span class="label">Stack</span><span class="value stack-count">${fighter.stackCount} entr${fighter.stackCount === 1 ? 'y' : 'ies'}</span>`
      : '';
    const armor = fighter.armor > 0
      ? `<span class="label">Armor</span><span class="value" style="font-size:16px;color:var(--info)">${fighter.armor}</span>`
      : '';

    card.innerHTML = `
      ${fighter.phaseTwo ? '<div class="phase-two-badge">⚠ PHASE 2</div>' : ''}
      <span class="label">${label}</span>
      <span class="value" style="font-size:16px">${fighter.name}</span>
      <span class="label" style="margin-top:2px">${fighter.archetype}</span>
      <span class="label" style="margin-top:8px">HP ${fighter.hp}/${fighter.maxHp}</span>
      <div class="bar"><div class="bar-fill ${tone}${lowHp ? ' low-hp' : ''}" style="width:${hpPct}%"></div></div>
      <span class="label">CPU ${fighter.cpu}/${fighter.cpuMax}</span>
      <div class="bar"><div class="bar-fill cpu" style="width:${cpuPct}%"></div></div>
      ${armor}${stack}
      <div class="card-tags" style="margin-top:8px">${statuses}</div>
    `;
    return card;
  }

  private renderRelics(snap: CombatSnapshot): HTMLElement | DocumentFragment {
    if (snap.relics.length === 0) return document.createDocumentFragment();
    const section = document.createElement('section');
    section.className = 'relics-section';
    section.innerHTML = `<span class="label">Installed Relics</span>`;
    const list = document.createElement('div');
    list.className = 'relics-list';
    for (const relic of snap.relics) {
      const el = document.createElement('div');
      el.className = 'relic-chip';
      el.title = relic.description;
      el.innerHTML = `<span class="relic-ascii">${relic.ascii}</span><span>${relic.name}</span>`;
      list.appendChild(el);
    }
    section.appendChild(list);
    return section;
  }

  private renderTelemetry(snap: CombatSnapshot): HTMLElement {
    const t = document.createElement('section');
    t.className = 'telemetry';
    const fieldDef = snap.playerFieldAddress
      ? snap.fieldCells.find((fc) => fc.address === snap.playerFieldAddress)
      : null;
    t.append(
      this.makeInfoCard('Position', `${snap.player.position.q},${snap.player.position.r}`),
      this.makeInfoCard('Field Zone', snap.playerFieldAddress ?? 'none'),
      this.makeInfoCard('Deck / Discard', `${snap.drawPileCount} / ${snap.discardPileCount}`),
      this.makeInfoCard('Enemy Range', `${snap.grid.distance(snap.player.position, snap.enemy.position)} hex`),
    );
    if (snap.playerStackCount > 0) t.appendChild(this.makeInfoCard('Stack', `${snap.playerStackCount} → POP for ${snap.playerStackCount * 4} burst`));
    if (fieldDef) t.appendChild(this.makeInfoCard('Zone Effect', fieldDef.description));
    return t;
  }

  private makeInfoCard(title: string, value: string): HTMLElement {
    const p = document.createElement('div');
    p.className = 'panel telemetry-card';
    p.innerHTML = `<span class="label">${title}</span><span class="telemetry-value">${value}</span>`;
    return p;
  }

  private renderLog(lines: string[]): HTMLElement {
    const log = document.createElement('section');
    log.className = 'log';
    log.innerHTML = '<span class="label">System Log</span>';
    const body = document.createElement('div');
    body.className = 'log-lines';
    for (const line of lines) {
      const row = document.createElement('div');
      row.className = `log-line ${classifyLog(line)}`;
      row.textContent = `> ${line}`;
      body.appendChild(row);
    }
    log.appendChild(body);
    return log;
  }

  private renderRoundBox(snap: CombatSnapshot): HTMLElement {
    const box = document.createElement('div');
    box.className = 'round-box';
    box.innerHTML = `<span class="label">Round</span><strong>${snap.round}</strong>`;
    return box;
  }

  private renderComboBadge(count: number): HTMLElement {
    const box = document.createElement('div');
    box.className = 'combo-badge';
    box.innerHTML = `<span class="label">CHAIN</span><strong>×${count}</strong>`;
    return box;
  }

  private renderIntent(intent: string, name?: string, isP2?: boolean): HTMLElement {
    const box = document.createElement('div');
    box.className = `intent${isP2 ? ' intent-p2' : ''}`;
    box.innerHTML = `<span class="label">${name ?? 'Enemy'}</span><strong>${intent}</strong>`;
    return box;
  }

  // ── Hand ───────────────────────────────────────────────────────────────────

  private renderHand(snap: CombatSnapshot): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.append(this.renderHandHeader(snap));
    const grid = document.createElement('div');
    grid.className = 'hand-grid';

    if (snap.hand.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Hand empty. End turn to draw new cards.';
      grid.appendChild(empty);
    } else {
      snap.hand.forEach((card, idx) => {
        const play = snap.playability[card.id];
        const isSelected = snap.selectedCardId === card.id;
        const isTgt = isSelected && snap.validTargetHexes.length > 0;

        const btn = document.createElement('button');
        btn.className = `card rarity-${card.rarity ?? 'common'}${isSelected ? ' selected' : ''}${card.exhaust ? ' is-exhaust' : ''}`;
        btn.disabled = !play.canPlay;
        btn.innerHTML = `
          <div class="card-shortcut">${idx + 1}</div>
          ${card.exhaust ? '<div class="exhaust-badge">EXHAUST</div>' : ''}
          <div class="card-header">
            <div><div class="card-id">${card.id}</div><h3 class="card-name">${card.name}</h3></div>
            <div class="card-cost">CPU ${card.cost}</div>
          </div>
          <div class="card-ascii">${card.ascii}</div>
          <div class="card-desc">${card.description}</div>
          <div class="label">${formatCardTarget(card)}</div>
          ${isTgt ? '<div class="targeting-hint label">TARGETING — click hex</div>' : ''}
          ${play.reason ? `<div class="label locked-hint">LOCKED :: ${play.reason}</div>` : ''}
          <div class="card-tags">${card.tags.slice(0, 3).map((t) => `<span class="chip">${t}</span>`).join('')}</div>
        `;
        btn.addEventListener('click', () => {
          const needsTarget = card.target === 'enemy' || card.target === 'aoe'
            || (card.target === 'self' && card.effects.some((ef) => ef.type === 'moveSelf'));
          if (needsTarget) { this.combat.selectCard(card.id); }
          else { this.combat.playCard(card.id); soundSystem.playCardPlay(); this.flushDamageEvents(); }
          this.render();
        });
        grid.appendChild(btn);
      });
    }

    wrapper.appendChild(grid);
    return wrapper;
  }

  private renderHandHeader(snap: CombatSnapshot): HTMLElement {
    const header = document.createElement('div');
    header.className = 'hand-header';
    const handLimit = snap.selectedModuleId === 'nvidia' ? 6 : 5;
    const title = document.createElement('div');
    title.innerHTML = `
      <span class="label">Opcode Hand</span>
      <div class="value" style="font-size:15px">${snap.hand.length}/${handLimit} cards · ${snap.player.cpu} CPU · <span style="color:var(--muted);font-size:12px">[1–${handLimit}] select · [E] end · [D] deck · [?] help</span></div>
    `;
    const actions = document.createElement('div');
    actions.className = 'hand-actions';

    const muteBtn = document.createElement('button');
    muteBtn.className = 'action-button';
    muteBtn.textContent = soundSystem.isMuted ? '🔇 Unmute' : '🔊 Mute';
    muteBtn.addEventListener('click', () => { soundSystem.toggleMute(); this.meta = { ...this.meta, settings: { ...this.meta.settings, muted: soundSystem.isMuted } }; this.save.saveMeta(this.meta); muteBtn.textContent = soundSystem.isMuted ? '🔇 Unmute' : '🔊 Mute'; });

    const deckBtn = document.createElement('button');
    deckBtn.className = 'action-button';
    deckBtn.textContent = `Deck [${snap.deckSize}]`;
    deckBtn.addEventListener('click', () => { this.appState = this.appState === 'deckviewer' ? 'combat' : 'deckviewer'; this.renderDeckViewer(); });

    const endTurn = document.createElement('button');
    endTurn.className = 'action-button primary';
    endTurn.textContent = 'End Turn [E]';
    endTurn.disabled = !snap.canEndTurn;
    endTurn.addEventListener('click', () => { this.combat.endTurn(); soundSystem.playEndTurn(); this.flushDamageEvents(); this.render(); });

    const fxLabel = () => `FX: ${this.currentFxLevel().toUpperCase()}`;
    const fxBtn = document.createElement('button');
    fxBtn.className = 'action-button';
    fxBtn.textContent = fxLabel();
    fxBtn.title = 'Visual effects: full (CRT, glow, particles) / low / off (also respects reduced motion)';
    fxBtn.addEventListener('click', () => { this.cycleFxLevel(); fxBtn.textContent = fxLabel(); });
    actions.append(muteBtn, fxBtn, deckBtn, endTurn);
    header.append(title, actions);
    return header;
  }
}

// ── Module-level helpers ──────────────────────────────────────────────────────

function formatCardTarget(card: CombatSnapshot['hand'][number]): string {
  if (card.target === 'enemy') return `TARGET ENEMY · RANGE ${card.range?.min ?? 1}–${card.range?.max ?? 1}`;
  if (card.target === 'aoe')   return `TARGET AREA · BLAST R${card.range?.max ?? 2}`;
  if (card.target === 'self')  return 'TARGET SELF';
  return 'NO TARGET';
}

function classifyLog(line: string): string {
  const l = line.toLowerCase();
  if (l.includes('kernel panic') || l.includes('terminated') || l.includes('process killed')) return 'log-crit';
  if (l.includes(' takes ') || l.includes('damage') || l.includes('burn tick') || l.includes('overflow')
    || l.includes('leak') || l.includes('self-inflicted') || l.includes('exhausted')
    || l.includes('event hazard')) return 'log-dmg';
  if (l.includes('integrity') || l.includes('heal') || l.includes('regen tick') || l.includes('patch applied')
    || l.includes('restored') || l.includes('armor') || l.includes('event ::')) return 'log-heal';
  if (l.includes('relic') || l.includes('acquired') || l.includes('boot ok') || l.includes('detected')
    || l.includes('engaged') || l.includes('triggered') || l.includes('phase 2')
    || l.includes('module') || l.includes('netfilter')) return 'log-ev';
  if (l.includes('cpu') || l.includes('stack') || l.includes('round ')
    || l.includes('draw') || l.includes('play ') || l.includes('interrupt')) return 'log-sys';
  return '';
}

function statusDesc(kind: string): string {
  const map: Record<string, string> = {
    burn: 'BURN: Deals damage at the start of each turn.',
    root: 'ROOT: Cannot move or use movement cards.',
    vulnerable: 'VULNERABLE: Takes 50% more damage.',
    regen: 'REGEN: Restores HP at the start of each turn.',
    shieldBreak: 'SHIELD BREAK: Cannot gain armor. Existing armor stripped.',
  };
  return map[kind] ?? kind;
}
