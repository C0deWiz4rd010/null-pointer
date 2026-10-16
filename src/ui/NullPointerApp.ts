import { CombatSystem, MODULES } from '../game/combat/CombatSystem';
import type { DraftItem, RunStats, CombatSnapshot, ModuleDefinition } from '../game/combat/CombatSystem';
import { PixiRenderer } from '../renderer/PixiRenderer';
import { soundSystem } from '../audio/SoundSystem';

// ── Event System ───────────────────────────────────────────────────────────────

type EventEffectType =
  | 'heal'
  | 'addRareCard'
  | 'addUncommonCard'
  | 'addRelic'
  | 'addExhaustCard'
  | 'damageAndAddRare'
  | 'skip';

interface EventChoice {
  key: 'A' | 'B' | 'C';
  label: string;
  sub: string;
  effect: EventEffectType;
  value?: number;
}

interface GameEvent {
  id: string;
  prompt: string;
  title: string;
  body: string;
  choices: EventChoice[];
}

const GAME_EVENTS: GameEvent[] = [
  {
    id: 'fsck',
    prompt: '★ FILESYSTEM ANOMALY ★',
    title: '$ fsck /dev/segment_0x00',
    body: 'Your memory sectors are fragmented. A repair utility offers to patch your allocation table. Decide how to proceed before the next sector scan.',
    choices: [
      { key: 'A', label: 'fsck -y — Heal scan buffer', sub: 'Restore 25 HP from freed buffer space.', effect: 'heal', value: 25 },
      { key: 'B', label: 'mkfs — Reformat and inject', sub: 'Add a random RARE opcode to your deck.', effect: 'addRareCard' },
      { key: 'C', label: 'fsck -n — Ignore warning', sub: 'Nothing happens. Risk remains.', effect: 'skip' },
    ],
  },
  {
    id: 'core_dump',
    prompt: '★ CORE DUMP DETECTED ★',
    title: '/var/crash/segment_0x7A3F.core',
    body: 'A previous crash left a core dump in volatile memory. Analysing it could yield valuable opcodes — or expose more corruption. The dump is decaying. Decide quickly.',
    choices: [
      { key: 'A', label: 'gdb core — Safe analysis', sub: 'Restore 20 HP from stable memory regions.', effect: 'heal', value: 20 },
      { key: 'B', label: 'strings core — Extract opcodes', sub: 'Take 8 damage from unstable parsing. Add a random RARE card.', effect: 'damageAndAddRare', value: 8 },
      { key: 'C', label: 'rm core — Discard safely', sub: 'Nothing. The dump is overwritten.', effect: 'skip' },
    ],
  },
  {
    id: 'strace',
    prompt: '★ UNKNOWN PROCESS TRACED ★',
    title: '$ strace -p 0x???? -e trace=all',
    body: 'You have intercepted a system call trace from an unidentified process. It contains fragments of an unknown module\'s hardware interface. Time-sensitive: the process is about to self-terminate.',
    choices: [
      { key: 'A', label: 'Harvest rare opcode', sub: 'Add a random RARE card to your deck.', effect: 'addRareCard' },
      { key: 'B', label: 'Install hardware relic', sub: 'Install a random hardware RELIC from the trace.', effect: 'addRelic' },
      { key: 'C', label: 'SIGKILL process', sub: 'Safe termination. Restore 15 HP.', effect: 'heal', value: 15 },
    ],
  },
  {
    id: 'chmod',
    prompt: '★ UNAUTHORIZED EXECUTABLE ★',
    title: '-rwsr-xr-x 1 root root exploit.bin',
    body: 'A SUID exploit binary has been found with root-level permissions. Executing it is dangerous but may grant extraordinary power. The binary is self-deleting in 3 cycles.',
    choices: [
      { key: 'A', label: './exploit.bin — Execute', sub: 'Add a once-per-run EXHAUST opcode to your deck.', effect: 'addExhaustCard' },
      { key: 'B', label: 'chmod 000 — Quarantine', sub: 'Restore 22 HP. The binary is locked.', effect: 'heal', value: 22 },
      { key: 'C', label: 'shred — Destroy permanently', sub: 'Nothing. The binary is wiped.', effect: 'skip' },
    ],
  },
  {
    id: 'modprobe',
    prompt: '★ UNVERIFIED MODULE ★',
    title: '$ modprobe 0xBAD_C0DE --force',
    body: 'An unsigned kernel module is requesting load access. Its signature is invalid but its capabilities are tantalising. Loading it bypasses the module verifier — one-way operation.',
    choices: [
      { key: 'A', label: 'insmod — Force load', sub: 'Add a random UNCOMMON opcode to your deck.', effect: 'addUncommonCard' },
      { key: 'B', label: 'insmod + hardware lock', sub: 'Install a random hardware RELIC.', effect: 'addRelic' },
      { key: 'C', label: 'modprobe --dry-run', sub: 'Safe pass. Restore 12 HP.', effect: 'heal', value: 12 },
    ],
  },
];

// ── App State ──────────────────────────────────────────────────────────────────

type AppState = 'module-select' | 'combat' | 'map' | 'event' | 'draft' | 'gameover' | 'victory' | 'deckviewer';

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
    this.root.replaceChildren(this.shell);
    this.shell.appendChild(this.buildLayout());
    this.shell.appendChild(this.outcomeOverlay);
    this.shell.appendChild(this.deckViewerOverlay);
    this.shell.appendChild(this.moduleSelectOverlay);
    this.shell.appendChild(this.helpOverlay);
    await this.renderer.attach(this.boardHost);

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
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= MODULES.length) { e.preventDefault(); this.pickModule(MODULES[n - 1]); }
        return;
      }

      // Map: [A/B/C]
      if (this.appState === 'map') {
        if (e.key === 'a' || e.key === 'A') { e.preventDefault(); this.handleMapChoice('fight'); }
        if (e.key === 'b' || e.key === 'B') { e.preventDefault(); this.handleMapChoice('event'); }
        if (e.key === 'c' || e.key === 'C') { e.preventDefault(); this.handleMapChoice('rest'); }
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

  private pickModule(mod: ModuleDefinition): void {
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

    const grid = document.createElement('div');
    grid.className = 'module-grid';

    MODULES.forEach((mod, idx) => {
      const card = document.createElement('button');
      card.className = 'module-card';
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
      `;
      card.addEventListener('click', () => this.pickModule(mod));
      grid.appendChild(card);
    });

    const hint = document.createElement('p');
    hint.className = 'module-select-hint';
    hint.textContent = 'Press [1] [2] [3] to select · Click to choose · [?] for help';

    screen.append(header, grid, hint);
    return screen;
  }

  // ── Run Map ────────────────────────────────────────────────────────────────

  private handleMapChoice(path: 'fight' | 'event' | 'rest'): void {
    if (path === 'rest') {
      this.combat.healPlayer(25);
      this.goToNextCombat();
    } else if (path === 'event') {
      this.currentEventIdx = this.combat.rollInt(GAME_EVENTS.length);
      this.appState = 'event';
      this.renderOutcomeOverlay(this.combat.snapshot());
    } else {
      this.goToNextCombat();
    }
  }

  private buildMapScreen(currentEncounter: number): HTMLElement {
    const nextEnc = currentEncounter + 1;
    const screen = document.createElement('div');
    screen.className = 'outcome-screen map-screen';

    screen.innerHTML = `
      <div class="outcome-tag">PATH SELECTION</div>
      <h2 class="outcome-title" style="font-size:36px">ROUTE TO ENCOUNTER ${nextEnc}</h2>
      <p class="outcome-subtitle">Choose your approach. [A] [B] [C] to select.</p>
    `;

    const nodes = document.createElement('div');
    nodes.className = 'map-nodes';

    const nodeData = [
      {
        key: 'A', cls: 'fight', icon: '⚔️', title: 'ENGAGE',
        sub: 'Direct engagement. Standard encounter.',
        reward: 'Reward: draft 2–3 cards or relic',
        cb: () => this.handleMapChoice('fight'),
      },
      {
        key: 'B', cls: 'event', icon: '📋', title: 'EVENT',
        sub: 'A random system event. Risk and reward.',
        reward: 'Reward: varies — card, relic, or HP',
        cb: () => this.handleMapChoice('event'),
      },
      {
        key: 'C', cls: 'rest', icon: '🔧', title: 'DEFRAG',
        sub: 'Rest and defragment memory sectors.',
        reward: 'Reward: +25 HP restored',
        cb: () => this.handleMapChoice('rest'),
      },
    ];

    for (const n of nodeData) {
      const btn = document.createElement('button');
      btn.className = `map-node ${n.cls}`;
      btn.innerHTML = `
        <div class="map-node-key">[${n.key}]</div>
        <div class="map-node-icon">${n.icon}</div>
        <h3 class="map-node-title">${n.title}</h3>
        <div class="map-node-sub">${n.sub}</div>
        <div class="map-node-reward">${n.reward}</div>
      `;
      btn.addEventListener('click', n.cb);
      nodes.appendChild(btn);
    }

    screen.appendChild(nodes);
    return screen;
  }

  // ── Event Screen ───────────────────────────────────────────────────────────

  private handleEventChoice(idx: number): void {
    const ev = GAME_EVENTS[this.currentEventIdx];
    if (!ev) { this.goToNextCombat(); return; }
    const choice = ev.choices[idx];
    if (!choice) return;
    this.resolveEventChoice(choice);
  }

  private resolveEventChoice(choice: EventChoice): void {
    switch (choice.effect) {
      case 'heal':
        this.combat.healPlayer(choice.value ?? 20);
        break;
      case 'addRareCard': {
        const card = this.combat.getRandomCardByRarity('rare');
        if (card) this.combat.addCardToDeck(card);
        break;
      }
      case 'addUncommonCard': {
        const card = this.combat.getRandomCardByRarity('uncommon');
        if (card) this.combat.addCardToDeck(card);
        break;
      }
      case 'addRelic': {
        const relic = this.combat.getRandomAvailableRelic();
        if (relic) this.combat.addRelic(relic);
        else this.combat.healPlayer(15); // fallback
        break;
      }
      case 'addExhaustCard': {
        const card = this.combat.getRandomExhaustCard();
        if (card) this.combat.addCardToDeck(card);
        break;
      }
      case 'damageAndAddRare': {
        this.combat.applyEventDamage(choice.value ?? 8);
        const card = this.combat.getRandomCardByRarity('rare');
        if (card) this.combat.addCardToDeck(card);
        break;
      }
      case 'skip':
      default:
        break;
    }
    this.goToNextCombat();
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
      btn.className = 'event-choice';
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

  private goToNextCombat(): void {
    this.draftCallbacks = [];
    this.prevOutcome = 'ongoing';
    this.prevRound = 1;
    this.prevEnemyHps.clear();
    this.prevEnemyPhaseTwo.clear();
    this.combat.advanceEncounter();
    this.appState = 'combat';
    const introSnap = this.combat.snapshot();
    this.prevPlayerHp = introSnap.player.hp;
    this.render();
    this.showCombatIntro(introSnap);
  }

  // ── Screen shake ───────────────────────────────────────────────────────────

  private triggerScreenShake(): void {
    this.shell.classList.remove('screen-shake');
    void this.shell.offsetWidth;
    this.shell.classList.add('screen-shake');
    this.renderer.screenShake(5);
    setTimeout(() => this.shell.classList.remove('screen-shake'), 400);
  }

  // ── Toasts / banners ───────────────────────────────────────────────────────

  private showCombatIntro(snap: CombatSnapshot): void {
    const enemyName = snap.enemies[0]?.name ?? '???';
    if (!snap.enemyIntroText) return;
    const toast = document.createElement('div');
    toast.className = 'combat-toast';
    toast.innerHTML = `
      <div class="combat-toast-inner">
        <span class="toast-enc-label">ENCOUNTER ${snap.encounterNumber} / ${snap.maxEncounters}</span>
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
      }
    }

    // Outcome transitions
    if (this.appState === 'combat') {
      if (snap.combatOutcome === 'victory' && this.prevOutcome !== 'victory') {
        soundSystem.playVictory();
        if (snap.encounterNumber >= snap.maxEncounters) {
          this.appState = 'victory';
        } else {
          this.draftItems = this.combat.getDraftItems();
          this.appState = 'draft';
        }
      } else if (snap.combatOutcome === 'defeat' && this.prevOutcome !== 'defeat') {
        soundSystem.playDefeat();
        this.appState = 'gameover';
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
      ov.replaceChildren(this.buildMapScreen(snap.encounterNumber));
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
      ov.replaceChildren(this.buildVictoryScreen(snap.runStats, snap.selectedModuleId));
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
    const nextEnc = snap.encounterNumber + 1;

    const header = document.createElement('header');
    header.innerHTML = `
      <div class="outcome-tag">MODULE PURGED · ENCOUNTER ${snap.encounterNumber}/${snap.maxEncounters}</div>
      <h2 class="outcome-title">SELECT REWARD</h2>
      <p class="outcome-subtitle">${hasRelic ? 'Choose a card or install a relic. ' : 'Install a new opcode. '}${snap.encounterNumber < snap.maxEncounters - 1 ? `Path selection follows (Encounter ${nextEnc}).` : 'Prepare for the final encounter.'}</p>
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
    const snap = this.combat.snapshot();
    // Show map for encounters 1 and 2 (before 2nd and 3rd encounter)
    if (snap.encounterNumber < snap.maxEncounters - 1) {
      this.appState = 'map';
      this.renderOutcomeOverlay(snap);
      return;
    }
    this.goToNextCombat();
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

  private buildVictoryScreen(stats: RunStats, moduleId: string): HTMLElement {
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
        <div class="run-stat"><span class="label">ENCOUNTERS</span><span class="stat-value">4/4</span></div>
        <div class="run-stat"><span class="label">DAMAGE DEALT</span><span class="stat-value">${stats.totalDamageDealt}</span></div>
        <div class="run-stat"><span class="label">DAMAGE TAKEN</span><span class="stat-value">${stats.totalDamageTaken}</span></div>
        <div class="run-stat"><span class="label">CARDS PLAYED</span><span class="stat-value">${stats.totalCardsPlayed}</span></div>
        <div class="run-stat"><span class="label">ROUNDS</span><span class="stat-value">${stats.totalRoundsSurvived}</span></div>
        <div class="run-stat"><span class="label">BEST HIT</span><span class="stat-value">${stats.highestSingleHit} dmg</span></div>
      </div>
    `;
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
        <div class="encounter-label">ENC ${snap.encounterNumber}/${snap.maxEncounters}</div>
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
    muteBtn.addEventListener('click', () => { soundSystem.toggleMute(); muteBtn.textContent = soundSystem.isMuted ? '🔇 Unmute' : '🔊 Mute'; });

    const deckBtn = document.createElement('button');
    deckBtn.className = 'action-button';
    deckBtn.textContent = `Deck [${snap.deckSize}]`;
    deckBtn.addEventListener('click', () => { this.appState = this.appState === 'deckviewer' ? 'combat' : 'deckviewer'; this.renderDeckViewer(); });

    const endTurn = document.createElement('button');
    endTurn.className = 'action-button primary';
    endTurn.textContent = 'End Turn [E]';
    endTurn.disabled = !snap.canEndTurn;
    endTurn.addEventListener('click', () => { this.combat.endTurn(); soundSystem.playEndTurn(); this.flushDamageEvents(); this.render(); });

    actions.append(muteBtn, deckBtn, endTurn);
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
