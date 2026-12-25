# Changelog

## [Unreleased]

- Four minion types with a role of their own: proc.leak, zombie.proc, fork.bomb and watchdog.d.
- Draft reroll for cycles (25, +15 per reroll; key `R`).
- Fix: the 0x7F DEL field also removes the played card from the discard pile.
- CI runs on Node 22.
- Rules: 0x0D only bounces enemies that were pushed onto it, so no hex is safe from melee enemies any more; units never
  share a hex; enemy armor protects during your turn; root holds minions; regen heals for its full duration; dead enemies
  are not hit or counted twice; damage multipliers wait for the next damage card; `MEMORY_LEAK` works (+1 CPU);
  0x7F deletes at most one card per combat and never below six cards; no shop on the second floor.
- Enemy intents match what the enemy really does (walking, rooted, scheduled tasks, phase changes, denied armor).
- Confirmation before a new run replaces a saved one and before spending Bug Bounty.
- Fix: settings and help opened behind the start screen; several screens overflowed on phones; held keys ended several
  turns; damaged saves could break a run; the offline version did not notice changed files.
- Fights play out step by step: beams start at the real attacker, the acting enemy is highlighted, any input skips the enemy
  turn, and the pace can be set to 1×, 2× or instant. Reward and defeat screens wait for the last blow.
- Fix: the growing log pushed the hand down on wide screens.
- **New combat rules:** one free step per round, enemies that chase you or hit marked hexes, straight pushes with collision
  damage, friendly fire, tamer field zones, rising pressure from round 8. Runs saved under the old rules cannot be continued.
- The board shows where you will be hit and for how much; the end turn button tells what the turn will cost.
- Undo (`U`, `Ctrl+Z`) and full keyboard control of the board (arrow keys, `Enter`).
- **New look:** the board is a circuit board with figures modelled in Blender, cards are punch cards with 90 pictures of
  their own, relics and icons are drawn, events come out of the line printer. The fight fills the whole window on desktop
  and phone. New app icon. The CRT filter, code rain, ASCII figures and emojis are gone.
- **Module abilities:** every module has an active ability (`Q`): DROP rules, rollback, half-price cards, swapping places,
  rolling the multiplier again. Passives were reworked so that each module plays differently.
- **Eight boards** with walls and different special hexes, and four cards that change the board (`POKE`, `MPROTECT`,
  `MEMSET`, `MUNMAP`).
- The fight has a layout for every window shape, phones held sideways included. By touch, the first tap on a hex shows what
  would happen and the second one does it.
- Blocked hits, misses and statuses are shown on the board; plans and lock reasons are translated; `L` opens the log.
- **Enemy groups:** 17 set encounters with one to four enemies. proc.leak leaves NULL fields behind, zombie.proc comes back,
  fork.bomb copies itself and the new watchdog.d halves blows on its neighbours.
- **Bosses change the board:** gc.daemon empties whole rows, systemd is supported by units and restarts them, and
  kernel.panic lets the edge of the board break away.
- **Balance:** 4 to 5 CPU per round, so most hands are a choice. Burn has only a strength, deals it and then halves. `LOOP`
  uses up a stack entry, an overflow also hits enemies next to you, and the enemy panel shows how much CPU to drain. Eight cards
  are melee only and hit harder, six are ranged only. Runs saved under the old rules cannot be continued.
- **Hits have weight:** what a card looks like follows from what it does, twelve rare cards have a picture of their own, heavy
  blows stop time for a moment and throw the target back, multi-hits count up, and sounds sit on the impact.
- Fix: upgraded cards named wrong numbers in places, for example `SHR+` and `OR+`.
- MIT license file.
- **Branching route:** three acts of five floors on a map whose ways part and meet. Every way closes others. New places: an
  unguarded store and an unknown signal. Elites and bosses give a relic and a card. Runs saved under the old rules cannot be
  continued.
- **31 new cards:** five for each module that only its runs are offered, and six services that go to the heap and keep working
  for the rest of the fight. Ten older cards got a new job.
- Cards played this round are not shuffled back before the next one, which ends endless turns. The hand holds ten cards, and
  the keys `1` to `9` and `0` play them. `0x80` only charges double for cards it can double.
- **Rewards worth thinking about:** bosses leave three relics of their own, each with a price, and you keep one. Elites guard
  a rare relic. No event repeats before you have seen all 14. You pick which card to upgrade, remove or copy and see it before
  and after, and every choice shows what came of it. HP, cycles, relics and deck stay in view between fights.
- Enemies of the second and third act are stronger, `netfilter.ko` has 8 more HP.
- **Lessons:** six small fights teach the rules one at a time and replace the pop-up tutorial. They never touch the run.
- **New start screen** with the figure, ability and deck of each module, and a **bestiary** (`B`) of the enemies you have met.
- Bosses make an entrance, the arena turns red in their second phase, the last blow lands in slow motion, and the end
  screens show who dealt it and the deck you played.
- **Cards can be pulled onto the board** with mouse or finger: onto the target, or anywhere for cards without one.
- **A board for every act:** green Userland, violet Heap, black and red Ring 0.
- **Install it as an app** from the start screen, on phones and computers. It plays offline, and a new version is one tap away.
- Fix: right after an update the browser could show the old page for ten minutes, whose files are gone from the server.
- Fix: a double click could reach through to the next screen and take a card or choose a way nobody had seen.
- Development: the browser tests run on the production build, compare pictures and check offline play, contrast and keyboard
  access. A size budget guards what players have to load.

## [0.2.0] — 2026-10-23

A large update that turns the vertical slice into a complete game: a real run structure, much more content,
progression between runs, a rebuilt renderer and UI, audio, two languages and offline play.

### Added
- **Run structure:** 3 acts, 12 floors, a route choice on every floor (fight, elite, event, rest, Black Market) and a boss
  at the end of each act. Cycles (run currency), a shop with cards, relics, healing and card removal.
- **Content:** 90 cards (was 52), 19 relics (was 9), 14 events (was 5), 11 enemies (was 4) with data-driven phase-two
  patterns, card upgrades, 5 kernel modules (`wireguard.ko` and `bpf.o` unlock with Bug Bounty).
- **Ascension 0–5** difficulty levels, unlocked by winning.
- **Meta progression:** Bug Bounty, 10 achievements, run history, autosave with "continue run", seed entry, daily seed
  and shareable challenge links.
- **Graphics:** retained PixiJS scene graph, movement tweens, hit flashes and lunges, ASCII data-burst particles, enemy
  intent telegraphs on the board, HP trail bars, optional CRT shader and glow, three effect levels, bundled fonts.
- **Audio:** 35 sound effects, adaptive procedural music (menu, map, combat, boss), master/SFX/music volume.
- **UI/UX:** modular screens, damage previews on cards, hover/focus/long-press tooltips with a glossary, guided
  tutorial, settings dialog, auto-target, cancel button and right-click cancel, mobile layout, dialog focus management,
  screen-reader announcements, reduced-motion support.
- **Languages:** English and Deutsch (UI and game content), switchable at runtime.
- **PWA:** installable, works fully offline (generated service worker, manifest, icons).
- **Tooling:** ESLint, Playwright end-to-end tests (desktop and mobile), CI that gates deployment on lint, typecheck,
  unit tests and e2e, Dependabot, a balance-simulation bot, `docs/ARCHITECTURE.md`.

### Changed
- HP now carries over between fights (previously every fight started at full HP). Rest stops, events and a small
  post-combat repair provide recovery.
- `netfilter.ko` passive reworked (6 damage to all enemies each round); module stats and starting decks retuned.
- Enemy damage and HP scale per act and tier; drained bosses fall back to weaker attacks.
- Skipping the enemy turn is capped (no permanent lock-out); Vulnerable is capped at 2 stacks.
- Draft rewards are rarity-weighted; rare and exhaust cards no longer appear in the first floors.
- Fonts are bundled instead of loaded from Google Fonts.

### Fixed
- The `FIREWALL` relic did nothing.
- Self damage ignored `NULL_DEREFERENCE` and `WATCHDOG_TIMER`.
- Conditional card effects checked the boss instead of the targeted enemy.
- Minions announced the boss's phase-two text; pushed or moved units could overlap.
- Area cards with range 0 could not target your own hex.
- Event randomness and the run seed were not deterministic.
- PixiJS leaked textures on every render; the board did not resize or support high-DPI screens.
- Pressing `D` or `Esc` on some screens corrupted the screen state; the draft screen leaked key listeners.
- Intent boxes were assigned to the wrong enemy once the boss was dead.
- The page scrolled sideways on phones.
- The README promised the `M` shortcut, which did not exist.

### Removed
- Emoji glyphs on the board (replaced by ASCII glyphs), CSS screen shake (the renderer shakes the board instead).

## [0.1.0] — 2026-05-24

### Added
- Initial public release of NULL_POINTER roguelite
- 52 cards across Opcodes (OP-), Deep Packets (DP-), and System Calls (SC-)
- Full relic system: 8 passive upgrades (SIGKILL, HEAP_GUARD, WATCHDOG, etc.)
- 4-encounter run progression with draft rewards between fights
- Phase 2 enemy behavior (triggered at 50% HP)
- Hex grid field zones: 0x0D (repel), 0x0A (advance), 0x80 (double cost/effect)
- Floating damage numbers via Pixi.js ticker
- Web Audio API sound effects (no asset files required)
- Keyboard shortcuts: 1-5 (cards), E (end turn), D (deck viewer), Esc (cancel)
- GitHub Actions CI/CD pipeline with GitHub Pages auto-deploy

### Fixed
- Class field initialization order bug: `relics` array was undefined when
  `createPlayer()` called `hasRelic()` during field initialization. Fix:
  moved `private relics: Relic[] = []` before `private player` declaration.
- All 24 unit tests passing (combat engine, hex grid, RNG)

### Infrastructure
- Public GitHub repository with MIT license
- Vitest test suite — 24 tests
- TypeScript strict mode throughout
- Vite build system with base path for GitHub Pages (`/null-pointer/`)
