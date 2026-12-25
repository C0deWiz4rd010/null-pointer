# NULL_POINTER — Architecture

A short tour of how the game is put together and where to change things. For the original game vision see
[`NULL_POINTER_Primary_Source.md`](NULL_POINTER_Primary_Source.md) (it is a vision document; this file describes what exists).

## Layers

```
 ┌──────────────────────────── src/ui ─────────────────────────────┐
 │ NullPointerApp (orchestrator)  screens/  components/  keyboard   │  DOM, input, dialogs, lessons
 └───────┬──────────────┬──────────────────┬──────────────┬────────┘
         │              │                  │              │
   src/renderer     src/audio          src/i18n        src/pwa.ts
   (PixiJS board)   (Web Audio)        (en / de)       (service worker registration)
         │
 ┌───────┴──────────────────────── src/game ───────────────────────┐
 │ combat/CombatSystem   run/RunPlan   cards/   data/   meta/       │  pure TypeScript, no DOM
 └───────────────────────────────┬─────────────────────────────────┘
                                 │
                           src/core (RNG, fx level)
```

**Rule of thumb:** `src/game` never touches the DOM, audio or Pixi. It takes inputs and returns a `snapshot()`.
Everything else reads that snapshot. This is why the rules can be tested without a browser and why a balance bot
can play whole runs in a unit test.

## Game core (`src/game`)

| Module | Responsibility |
|--------|----------------|
| `combat/CombatSystem.ts` | One class that owns a run: deck, relics, combat state, enemy AI, shop, events, save/restore. Public methods mutate; `snapshot()` returns a read-only view for the UI. |
| `combat/enemies.ts` | Data-driven enemies: an `EnemyTemplate` with an `EnemyAction[]` pattern per phase. The same action object drives the AI *and* the intent text, so they cannot drift apart. |
| `combat/enemyPlans.ts` | `planAction()` turns an action into an `EnemyPlan` (steps, aim). The announcement and the execution read the same plan. |
| `combat/events.ts` | Everything that happens in a fight as a list of `GameEvent`s. The screen plays them back, the engine is already done. |
| `grid/HexGrid.ts` | Distances, ways, lines. Knows the walls of the current board. |
| `modules/moduleKits.ts` | The active ability of every module. The rules are in `CombatSystem.useAbility()`. |
| `data/boards.ts` | The eight boards: special hexes and walls. |
| `run/route.ts` | Draws the branching route from a seed: three acts of five floors. `ROUTE_RULES` lists what every act promises; the generator draws until all of it holds, the tests check the same list. |
| `run/RunPlan.ts` | Types of the route, boards for its fights, act/tier scaling, ascension modifiers, cycle rewards. |
| `cards/` | `CardLibrary` (base set), `CardLibraryExpansion`, `ModuleCards` (cards of one module, and services for the heap), `upgrades` (the "+" version of a card), `types`. |
| `data/events.ts` | Events as data: options are lists of `EventEffect`s that the engine applies. |
| `meta/Meta.ts` | Persistent progress: Bug Bounty, unlocks, ascension, achievements, history, daily results. All pure functions. |
| `meta/SaveService.ts` | `localStorage` wrapper with migration. Every access is guarded; corrupt data falls back to defaults. |
| `sim/simulate.ts` | A greedy bot that plays whole runs. Used by the balance test. |

### Determinism and random streams

A run is reproducible from its seed. There are four independent streams so that one system cannot disturb another:

- `rng` — combat randomness (shuffles, field effects, drafts, event rolls).
- `metaRng` — rewards and shop stock.
- a plan stream (`<seed>:plan`) — the route.
- a board stream (`<seed>:boards`) — which board a fight is on.

After loading a save, `rng`/`metaRng` continue on a fresh deterministic stream (`<seed>:resumeN`), so a reload never
repeats earlier rolls.

### Saving

The run is saved on the route map and as soon as an event choice took effect (`serializeRun()` → `RunSave`, version 2). The route itself is
*not* stored: it is regenerated from the seed, the save only holds the way taken through it. `restoreRun()` validates
everything (module, card ids, relic ids, whether the way is possible) and refuses to change anything when the save is invalid.

### What is translated

The engine reports plans, statuses and "locked because…" reasons as data; `src/ui/engineText.ts` puts them into words.
Only the combat log and the opcode names of enemy actions (`ESCALATE`) stay English in every language, as the voice of the
machine. All other UI text and all game *content* (card/relic/event/module/enemy texts) is translated.

## UI (`src/ui`)

- `NullPointerApp.ts` is a thin orchestrator: it owns the engine, the renderer, the save service and the screen state,
  and wires events between them. Screens are built by functions that return `{ el, keys }`.
- `appState.ts` is a validated state machine (`module-select → combat → draft → map → event|rest|shop → …`). Illegal
  transitions are refused. Help, settings and the deck viewer are *dialogs on top of* a state, never states themselves.
- `src/pwa.ts` registers the service worker (`tools/pwa.ts` writes it) and keeps the browser's offer to install the game.
- `cardDrag.ts` turns a mouse or finger into lift, move, drop and cancel; what a drop means is decided by the app. Moving
  sideways with a finger scrolls the hand instead.
- `keyboard.ts` is a pure `resolveKey(input, context)` function. The app only translates its result into actions.
- `dom.ts` — `h(tag, props, ...children)`. All text goes through text nodes, never `innerHTML`.
- `tooltip.ts`, `glossary.ts` — hover / focus / long-press tooltips and keyword highlighting inside card text.
- `art/` — card pictures, relics and icons as two-ink SVG paths (`draw.ts` explains the notation).
- `a11y.ts` — focus trap, focus restore across re-renders, polite live region.
- `tutorial.ts` — the panel of a lesson. The lessons themselves are data in `src/game/tutorial/lessons.ts`: a small fight
  of its own `CombatSystem`, a goal and a reason to fail. The run waits untouched while a lesson is played.
- `screens/bestiary.ts` shows `src/game/combat/bestiary.ts`: numbers and plans come from the real enemies, not from a table.
- `share.ts` — challenge links (`?seed=…&module=…&asc=…`), strictly validated.

The UI re-renders by rebuilding the affected DOM from the latest snapshot. Keyboard focus is preserved by index for
dialogs and by card id for the hand.

## Renderer (`src/renderer`)

PixiJS draws the hex board, entities, telegraphs and effects; HTML/CSS draws everything else.

- A **retained scene graph**: tiles and entities are created once and updated (no per-frame rebuilds).
- `Tiles.ts`, `Figures.ts` and `Effects.ts` draw one layer each; `PixiRenderer.ts` connects them to the snapshot. Sizes and
  anchors of the rendered pictures live in `textures.ts`, colours in `theme.ts`. Each act has a board picture of its own;
  only the current one is in memory (`loadBoard`).
- `hexGeometry.ts` and `tween.ts` are pure and unit-tested. The board leaves room for the panels around it (`Insets`).
- Three effect levels (`full` / `low` / `off`, see `core/fx.ts`). `off` is also the default when the OS asks for
  reduced motion. `full` adds breathing figures, glowing plates and dust in the light.
- Telegraphs: the snapshot carries one intent per enemy, taken from a trial run of the enemy phase. Fixed attacks mark
  their hexes with red hatching and the damage each hex would cost; a dashed line means that enemy follows the player.

## Audio (`src/audio`)

- `SoundSystem` creates the `AudioContext` on the first user gesture and schedules everything on the audio clock.
- `sfx.ts` is a data table of tone recipes (35 effects). Adding a sound = adding an entry; tests validate it.
- `musicTheory.ts` is a pure step sequencer (`stepEvents(step, mood, intensity)`); `MusicPlayer.ts` plays it.

## Internationalisation (`src/i18n`)

- `en.ts` is the source of truth for UI strings; `de.ts` is typed as `Record<I18nKey, string>`, so a missing key is a
  compile error. Tests also check placeholders and numbers match between languages.
- Game content lives in the game data (English); `contentDe.ts` holds translations keyed by id. `content.ts` exposes
  helpers (`cardDescription`, `relicDescription`, …) that fall back to English.
- Upgraded cards ("+") derive their text from the base card's translation, so numbers stay in sync.

## PWA and offline

`tools/pwa.ts` is a Vite plugin that writes `sw.js` after the build. The worker precaches all built files, serves
navigations network-first (falling back to the cached shell), and everything else cache-first. Cache lookups use
`ignoreVary` because servers often send `Vary: Origin`. Icons are generated by `scripts/make-icons.mjs`.

## Adding content

| I want to add… | Do this |
|----------------|---------|
| A card | Add it to `CardLibraryExpansion.ts` using existing effect types, then its German text to `contentDe.ts` (`cards`) and its picture to `ui/art/cards*.ts`. Tests check ids, structure, pictures, translation and number parity. |
| A relic | Add to `RELIC_LIBRARY` and its id to `RelicId`, implement the hook in `CombatSystem`, add a picture (`ui/art/relics.ts`), a DE text and a test in `tests/relics.test.ts`. |
| An event | Add to `data/events.ts` (use `requiresCycles` for costs), DE text in `contentDe.ts` (`events`). |
| An enemy | Add an `EnemyTemplate` to `PATTERN_ENEMIES`, a figure in `art/figures/` (then `node art/render.mjs <id>`), DE text in `contentDe.ts` (`enemies`). The intent-vs-damage test covers it automatically. |
| An encounter | Add it to `ENCOUNTERS` in `src/game/data/encounters.ts` (tier, acts, members with optional `hp`, `dmg` and start hex). `tests/encounters.test.ts` covers it automatically. |
| A module | Add to `MODULES`, a starting deck in `CardLibrary.ts` (`MODULE_DECKS`), DE text. Run the balance test. |
| A language | Add `xx.ts` with all `I18nKey`s, register it in `i18n/index.ts` and `LANGS`, add content translations. |

## Testing

| Command | What it runs |
|---------|--------------|
| `npm test` | Vitest unit tests (rules, i18n, UI components with jsdom, PWA worker in a simulated scope, audio with a fake `AudioContext`, balance simulation). |
| `npm run test:e2e` | Playwright on desktop and mobile viewports against the production build (`vite build --mode e2e`, served by `vite preview`). Among them `offline.spec.ts` (plays without a network), `quality.spec.ts` (contrast, names, keyboard, no pile-up of nodes) and `pictures.spec.ts`. |
| `npm run pictures` | Draws the comparison pictures in `e2e/pictures/` again. Look at them before committing. |
| `npm run budget` | Fails if scripts, styles, pictures or fonts of `dist` outgrow the limits in `scripts/budget.mjs`. |
| `npm run lint` / `npm run typecheck` | ESLint and `tsc -b`. |

The balance test plays full runs with a greedy bot and asserts wide bounds (no module is hopeless, none is
trivially safe). It is a guard rail, not a tuning tool: the bot plays worse than a human.

`window.__np` exposes the app for debugging and for the e2e tests. It exists in dev builds and in `--mode e2e`, not in the
game that is published.

## Conventions

- Strict TypeScript, no `any`. ESLint must pass.
- No `innerHTML` for data. Use `h()`.
- User-facing text in `src/ui` goes through `t()`. Technical identifiers (opcode and module names, terminal-style titles such as `$ defrag --interactive`) stay as they are.
- Keep the engine free of DOM, timers and `Math.random`; use the seeded RNG.
