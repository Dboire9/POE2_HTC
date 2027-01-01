# POE2_HTC — Path of Exile 2 crafting planner

A React web app (poe2htc.com). A player picks an item base and the modifiers they want; the app prices
the cheapest way to craft it — step routes with their odds, and the true expected cost of playing the
craft optimally (an MDP). It also plans from an item the player already holds and
prices Precursor Tablets. Everything runs in the browser on a pure-TypeScript engine; the only server
code is two functions: `api/feedback.ts`, and `api/craft.ts` (counts which crafts are looked for).

> **This file is the canonical project instructions**, version-controlled here; `../CLAUDE.md` is a stub
> pointing at it. It holds the rules, one line each. **The reasons — the bug, the measurement, the design
> that was built and reverted — are in `docs/engineering-notes.md`, by area. Read that area's section
> before changing code in it** (the table at the end says which).

## Layout

- `src/` — React 19 + Vite + Tailwind. One view, `EngineLab` (`src/features/engine/`), with three tabs
  (`ModeTabs`, in the header): **Plan from scratch** (from a white base), **I have an item** and **Tablets**
  (`src/features/tablets/`). Each is a `Workbench`: choices left, answer right, a bottom bar on a phone.
  **`docs/ui-design.md` holds the layout, the words, the colours and the shared pieces of `src/components/ui/`:
  read it before touching a screen.** `src/lib/engine.ts` is the browser facade over the engine. `EngineLab` is
  the shell and holds both gear tabs' state (`useLabCraft`, `useItemCraft`): it never unmounts, so a solve and
  its answer survive a tab switch; the Tablets tab stays mounted, hidden, once opened. Every tab loads the engine
  with `useEngine` and runs solves with `useSolveRunner`; both gear tabs draw a true cost in `TrueCostCard`,
  which also hosts what a craft can cost (`CostSpread.tsx`; it plays itself out after a quick exact solve), Craft along
  (`CraftAlong.tsx`: the solved plan read one move at a time) and the folds under "More about this craft", which start closed (Sell it, Buy a head start…). The profit tools — verdict,
  run plan, breakdown, risk chart, price box — live in `src/features/profit/`, shared with the Tablets tab.
- `packages/engine` — the game rules: pools, weights, probabilities, item state. Pure TS, no I/O, no DOM.
- `packages/optimizer` — the planners. Step routes: `optimize.ts` (from white), `fromItem.ts`,
  `alternatives.ts`. True expected cost: `markovFromItem.ts` and the other `markov*.ts`. Pricing: `cost.ts`.
- **Every solve runs in a Web Worker**: `src/lib/solve.ts` (pure request → result; test here) →
  `engine.worker.ts` (thin adapter) → `engineClient.ts` (cancel = terminate + respawn). The main thread
  keeps its own copy of the data for the mod lists it filters as you type — keep that duplication.
- `data/patches/1.0.0/` — the shipped game data (RePoE + poe2db; weights poe2db has not published are
  inferred and marked) and `prices.json`, the prices built into the site (a daily copy). The hourly ones are on the
  `prices` branch, read through `/live/prices.json` (`livePrices.ts`, `vercel.json`). **`data/shipped-patch.json`
  names the shipped patch once**: the app (`@shipped` alias), the bots, the scripts and the tests whose subject
  is the shipped data read it through `SHIPPED_PATCH_DIR` (`loadPatch.ts`). `data/patches/0.5.0/` is the frozen
  anchor for exact-value and golden tests (cross-checked exact against Craft of Exile; its prices are no longer
  refreshed). `data/patches/0.5/` is the frozen Java-era anchor for the differential tests and nothing else.
  `data/languages/` — other languages' item text, for pastes; rerun `tools/refresh/paste_languages.mjs` after a refresh.
  `data/tablets/` — tablet weights, the curated watch list, tablet trade ids. `data/trade/` — gear trade ids.
- `tools/refresh/` — the data pipeline (`run.sh` → `refresh.mjs` → `apply_*.mjs`; `prices.mjs`).
  `scripts/` — measurement harnesses (`coe-*`, `policy-vs-mc`); `scripts/fixtures/` holds the anonymised real
  gear they read (never shipped).
- `docs/` — for players: `USER_GUIDE.md`, `CHANGELOG.md`, `WHATS-NEW.md`, and `pages/` (short pages served at their
  own address; numbers from `scripts/page-costs.mts`). For contributors:
  `engineering-notes.md` (why), `validation.md` (every measurement and divergence), `copy-audit.md`
  (every claim the UI makes and what enforces it), `DEVELOPMENT.md`. Backlog: `TODO.md`.

## Commands

- `npm run dev` · `npm run build` (the static site, into `dist/`) · `npm run preview`
- `npm run update-data` (game data, via `tools/refresh/run.sh`) · `npm run update-prices` (poe.ninja)
- `npm run test:engine` / `npm run test:optimizer` — scoped test runs.
- `npm run craft-counts` — which crafts players looked for, as a page in the browser (`craftCountsPage.ts`; asks once for the store's address and
  read-only key, then keeps them in the desktop's keyring). Page and totals stay in `~/.local/share/poe2htc/`, never in the repo.
- `npm run random-crafts -- --seed 20261224 --count 60` — random crafts solved, played out and compared, their methods checked; `--only 17`
  runs one again. `random-crafts.yml` does 300 every night.

## Verify — every step, by exit code

```bash
npm run lint && npm run type-check && npm run type-check:engine && npm run type-check:optimizer \
  && npm test -- --run && npm run build && npm run test:e2e
```

- **Judge each step by its exit code.** Never pipe a step through `| tail` or `| head` inside a chain —
  the pipe returns the last command's status, and a lint failure reached CI that way. Gate a commit on
  the chain with `&&`. Report a failure with its output.
- **Three type-checks, not one**: the package tsconfigs enable `exactOptionalPropertyTypes`; the root
  one does not.
- **Never clear lint with a blanket `--fix`** — it once deleted parameter defaults `markovSymmetry.ts`
  depends on. Use a targeted `eslint-disable-next-line` with its reason.
- `test:e2e` is the only run in a real browser (Playwright/Chromium against `dist/`; run
  `npx playwright install chromium` once). If it was skipped, say so.
- Some solve tests take minutes on a loaded machine (their timeouts are 300 s): a timeout there is load
  until a re-run says otherwise.
- CI runs the same steps side by side, the unit tests in four parts. "Type-check, test, build" is the job that waits
  for the others: it appears last, so its absence means "still running".
- A red "Random crafts" night is a cost that may be wrong: play it again with its seed and number, on its commit.
  Never widen the limits in `randomCrafts.ts` to turn it green.
- Visual checks happen in the maintainer's browser (the beta preview sits behind Vercel's login): say
  what changed on screen instead of claiming a visual pass.

## Branches and shipping

- **Work lands on `beta`; production is `main`.** Commit, push `beta`, check CI. **`main` moves only when
  the maintainer says so** — then fast-forward it to `beta`. Vercel builds every branch, so `beta` has its
  own preview.
- **Never force-push.** The price bot merges straight to `main` once a day (`refresh-prices.yml`) — so `main` is
  often ahead of `beta`: merge `main` into `beta`,
  then push. A direct push to `main` prints `remote: Bypassed rule
  violations` — expected.
- Check CI through the public API: `https://api.github.com/repos/Dboire9/POE2_HTC/commits/<sha>/check-runs`
  (and `…/status` for Vercel). Unauthenticated calls are limited to 60 an hour — poll 45 s or more apart.
- `git add -A` sweeps in everything on disk: read `git diff --cached` before committing.
- A commit message says what changed for the player. Releases: tag `vX.Y.Z` on `main`;
  `build-release.yml` publishes the release page from `docs/CHANGELOG.md`.
- Branch `prices` belongs to the price bot, which replaces it hourly: never merge or edit it. Branches `C` (abandoned C/WASM engine) and `static` hold history found nowhere else — never delete
  either without asking.

## Writing: UI copy, docs, comments, commit messages

- **Cut the text on screen. The app is data-dense, and a sentence around a number buries it** (a
  player's report, 2026-12-15). Before adding any visible sentence, try these in order:
  1. **Nothing:** the number, a label or the layout already says it.
  2. **A chip or badge** of one to three words: `base free`, `best buy`, `estimated`.
  3. **An ⓘ** (`InfoTip`, `src/components/ui/info-tip.tsx`) holding the explanation. It opens on tap
     as well as hover, so phones get it too. Never use a `title=` alone for anything a player needs.

  A visible sentence is kept only when the player must act on it now. When one is kept, it is one
  short line. A disclosure the rule below requires (an estimated or bound number) still shows on
  screen, as a chip or badge next to the number with the full sentence in its ⓘ. Shrink it, never drop
  it. When you touch a screen, shorten what you touch. Example of the change:

  - Before: "Crafting from scratch costs 4.04 ex — the white base counted as free; set Base cost if it
    is not".
  - After: "From scratch **4.04 ex** [base free ⓘ]".

- **Never state a game rule you haven't traced to the code or data that enforces it — and never call
  something a planner limit without tracing that either.** If you can't settle it, say it neutrally.
  Both have shipped: a legal filler → annul → desecrate route called impossible, and a real game rule
  presented as a planner limit. Every such claim has a row in `docs/copy-audit.md`; add one with yours.
- **A route says "aims for X", never "add X"** — the player chooses the orb, never the outcome (and
  "most likely lands X" is false whenever the route follows a step's less likely outcome).
- **A number the app can't know exactly says so on screen**: an assumed weight, an inferred price, a
  bound instead of an exact cost. Silence reads as a claim of exactness. An inferred weight (`weightSource`,
  `weightsAssumed`) is said through `EstimatedOddsNote` / `assumedWeightsFor`, never by a base name.
- **No personal names in anything committed** — docs, comments, data files, UI copy, commit messages. A
  decision is "the maintainer's call", a report is "a player's", or give just the date. Data a
  third party shared is credited by name where it is shown (Morce Faster's tablet odds; Exiled Exchange 2's
  trade ids; poe.ninja, RePoE, poe2db, Craft of Exile).
- Dates are absolute (`2026-09-24`), never "yesterday" or "last week".

## Code rules

- **Never hand-edit a file in `data/patches/`: the next refresh undoes it, silently.** A weight poe2db lacks goes in
  `tools/refresh/known_weights.json` with its source.
- **Data lives in JSON, never in source.** A wrong probability is fixed in the data or its generator
  (`tools/refresh/`), never in engine logic. A number that is a judgement rather than data (an assumed
  weight) sits in its generator with its source written beside it, and the app discloses it.
  `weights_overrides.json` is an empty stub nothing reads.
- **PoE2 semantics only**: no scouring, no alteration spam. Chaos removes one modifier and adds one.
  Family exclusion and item-level gates apply everywhere; fractured modifiers are never removed.
- **Analytic first**: exact weight-pool math; Monte Carlo only to validate.
- Strict TypeScript, no `any` in `packages/`. Probabilities are f64 in [0,1], formatted at the UI edge.
  Costs are exalt-equivalents, formatted only by `src/lib/currency.ts` (`pickUnit`: one unit per view).
- **A bone deals a hand of three** (`bone.ts`): one side, one desecrated for certain where the side has any; with a boss omen all three are that boss's, none twice. Never one draw to a
  power, and never one line for an Echoes reroll: it is per side.
- **A bone on the Mark of the Abyssal Lord leaves out modifiers under 40% of the item level** (`markBoneFloor`), on the Mark's own side; from a marked item only that bone or a restart. The Mark's side is picked before what comes off.
- **The game looks before it removes**: an Essence or Alloy is refused for a desecrated (Abyss only), same-family or crafted modifier on the item, even the one it would take off. A rule of the game needs its source in the notes before a move ships.
- **What the Omen of Whittling takes is costed at its worst wherever the plan can't tell, never averaged** (`markovWhittled.ts`): an average promised held items a
  quarter of what they cost. `scripts/whittling.mts` must end GATE PASSED, held items included.
- **Every omen a step can take is offered, named and charged** (`stepOmens.test.ts`); one left out is listed there with its reason. A bone aims for any modifier, not only a desecrated one (`boneAdds.ts`).
- **A step has one price.** Every planner prices through `stepCost` / `currencyKey` /
  `cheapestEssenceLevel` (`cost.ts`). Pricing a step two ways is how the D8 desecration bug survived.
- **A price that moves over x10 between two refreshes waits for the next to agree** (`holdJumps`, `pendingJumps`).
- **A price the player typed is laid over the sheet** (`withOwnPrices`, keyed by `listingOf`), never passed to a planner
  beside it; every request kind carries `ownPrices`, `method` included.
- **A missing price means UNAVAILABLE.** `stepCost` still reads it as 0, so every planner offers a step
  only through `stepIsPriced` / `stepAvailable` (`cost.ts`); a new step kind goes through them too. Show an
  unpriced currency with no price, never "0 ex". A fixture that wants a free orb prices it at `0`.
- **Read `bound`, never infer it from `converged`.** A solve cut short is ≤ once it has costed a
  whole plan, held item or white base, and ≥ before that; `formatBoundedCost` is the only renderer. Tables are drawn only when
  `bound === 'exact'`.
- **Ask the engine, not a constant**: capacity `limitsOf(base)` (never 3/3/1), at one rarity `sideLimit` (never "Magic holds one"), the essence count
  `isEssenceMod`, exclusion `familiesOf`, a base's prices `pricesForBase`.
- **A craft too big for the browser closes the tab, uncaught**: what grows with a craft counts against `room` (`markovRoom.ts`), and advice to raise Search effort checks `outOfRoom` first. Never spread a move.
- **A share link (`?s=`) is untrusted input.** It decodes through `WireIn`, one `clamp*` per field; a bad
  link decodes to `null` and never throws.
- **A Forgemark or Fracturing Orb that costs as much as the craft is never built** (`markovLockFree.ts`): exact, and most of the time of a small craft. Measuring what locks cost: take both off the sheet.
- **The page and the worker price on one sheet**: the page loads it and `engineClient` sends it with each solve
  (`loadedSheet`). Never fetch prices in the worker.
- **The site redeploys at least daily** (the daily price copy renames every hashed asset), so an open tab goes stale:
  a new lazy fetch or chunk routes its failure through `failureOf` / `servesNewerBuild`.
- **Solvers report progress only when the displayed value changes** — a `postMessage` per sweep once
  turned a 24 s solve into a ten-minute wait.
- **An answer the choices have moved on from stays, dimmed and marked** (`outdated`, compared as the request the
  fields would send). Never drop it on an edit, never leave it unmarked.
- **Reset where the user acts, not in an effect**: `changeBase` on the picker, never
  `useOnChange(baseId)` — imports and share links move the base too, and were wiped by it.
- Price boxes are `type="text"` read by `parsePrice` (Chrome's number box turns "0,5" into 5). Every
  `localStorage` read and write sits in try/catch.
- An `aria-label` replaces the visible label, so it must contain the visible words.
- `vercel.json` takes no comments (its schema rejects unknown keys). The CSP is a response header there,
  never a `<meta>` tag.
- **Prices come from poe.ninja's economy endpoints**, never poe2db. Its builds / profiles API is internal
  and closed to third parties (their API page, 2026-12-21): nothing reads it. **The trade site is links only**: `tradeUrl` builds a
  search the player opens; nothing fetches pathofexile.com (GGG ToS §7(c)/(f)).
- **Secrets**: the app's Sentry DSN (`VITE_SENTRY_DSN`) is public by design. The feedback inbox's
  (`FEEDBACK_SENTRY_DSN`) is server-only — never `VITE_`, never in the repo or `.env`. So are the count store's keys (`KV_REST_API_*`).
- **Crafts are counted, never players** (`api/craft.ts`, `craftCounts.ts`): totals only. Never add an id, an address, a
  time of day, a typed price or pasted text to a note; a held item goes as modifier ids and tiers, never its name or rolls. `countUse` adds the parts of the site a visit used: a short fixed list (`USES`), named in the guide's FAQ. A new solve the player asks for passes `countAs` to `runner.run`.
- **Keep files under ~1,000 lines.** The true-cost solver is split by phase (`markovProblem.ts`,
  `markovLattice.ts`, `markovSolve.ts`, `markovReadout.ts`; `markovFromItem.ts` only wires them): new
  solver code goes in the phase it belongs to, or a module of its own. A new panel on the gear tabs goes in
  `TrueCostCard` or its own component, never back into the tab shells.

## Tests

- **Mutation-check every regression test**: undo the fix and watch it fail. Several tests here passed
  against the bug they were written for, with a plausible reason attached.
- **An exact-cost assertion reads `loadFrozenPrices()`**, never the shipped sheet, which changes hourly.
  A test may read the live sheet only when the sheet is its subject or it holds at any price — listed with
  its reason in `src/test/liveSheetReaders.test.ts`, proven by `scripts/market-sweep.mts` (GATE PASSED).
- **A test whose subject is the shipped data reads `SHIPPED_PATCH_DIR`; one that asserts an exact value stays on
  `data/patches/0.5.0`** — never move it to turn it green, and never regenerate a golden to follow the data.
- **Code the browser runs is tested on `loadShippedPatch`** — the shipped mods file has no `tiers[].stats`.
- **Never regenerate a golden fixture to turn a test green** (`__fixtures__/*-java.json`,
  `pre-throwaway-frontiers.json`, `pre-sibling-markov.json`) — only for a change meant to move those
  crafts, and say so.
- A synthetic fixture prices every currency the policy might reach (missing = free).
- React: `waitFor` after a click; never assert on a mock in the same tick.
- An MDP test that walks `r.nodes` guards the policy's path, not the state space.
- Profile a slow solve before naming its cause: TODO 60 blamed the sweeps, and most of the time went elsewhere.
- Timing: interleave the runs and take medians — single runs spread ~40%. Monte Carlo against V: read
  the sign across seeds, never the z of one.
- `e2e/` asserts that a cost appears, never its value.

## Decided — don't re-propose or rebuild

Each was built or weighed, measured and turned down; the notes say why.

- Splitting `mods.json` into solver and display files (TODO 13): the worker reads both halves, and two
  files are bigger on the wire.
- A load-time `weights_overrides.json`: never built; nothing reads the stub.
- A Whittling on/off toggle, or any currency excluded by default.
- The Omen of Greater Exaltation as an MDP action, or a Chaos strength axis in the MDP: slower, and no
  answer moved (re-measure only if prices move a lot).
- A looser VI tolerance (answers move).
- Converging big routes in `routeFrom` (TODO 22): nothing drawn changes. A worker "session" for routes:
  a cancel terminates it.
- Re-sorting a table while a price is typed into it.
- Charms and Jewels as craftable bases: their caps are untraced and Jewels roll differently.
- A desktop (Electron) build: Chromium blocks module Workers from `file://`.
- Features Exiled Exchange 2 already covers (e.g. "paste a tablet: sell or bin?").
- An Annulment Orb in a tablet plan, or a tablet finished Magic: tablets always run with four modifiers.
- BotID Deep Analysis: it needs a CSP change first.

## Where the reasons are — `docs/engineering-notes.md`

| Before touching… | read the section |
|---|---|
| omens, orb strengths, Whittling, Greater Exaltation (`probability.ts`) | Game mechanics: orbs and omens |
| Desecration, bones, boss omens, the carved flag | Game mechanics: desecration and bones |
| Essences, Perfect Essences, throwaway steps | Game mechanics: essences |
| item limits, crafted modifiers, runes | Game mechanics: what an item can hold |
| `tools/refresh/`, `shipMods.ts`, `vite.config.ts`, tablet data, display units | Data pipeline and what ships |
| pastes, profiles, `resolveMods`, `gearReading.ts` | Reading real items |
| `markov*.ts` — the model, its speed, how results are read | The MDP solver |
| `ladder*.ts` — the never-risk-a-locked-mod planner | The ladder planner (and `docs/ladder-design.md`) |
| `optimize.ts`, `fromItem.ts`, `alternatives.ts`, `leverDp.ts` | The step planners |
| `prices.json`, `prices.mjs`, `cost.ts`, the price bot | Prices |
| `src/` panels, Search effort, trade links | The app |
| `src/features/tablets/`, `src/lib/tablet*.ts` | Tablets |
| `vercel.json`, the CSP, Sentry, `api/`, the hourly deploy, `e2e/` | Deploy, monitoring and security |
| `markovReplay.ts`, `scripts/policy-vs-mc.mts`, timings | Testing and measuring |

**Keeping this useful**: learn something the hard way → the rule goes here in one line, the story in the
notes under its area. When a rule stops being true, delete it — a stale rule is worse than none.
