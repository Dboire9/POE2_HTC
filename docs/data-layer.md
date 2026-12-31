# Data layer

All game data lives in versioned JSON under `data/patches/<patch>/`, never in source code. The
pure-TypeScript engine (`packages/engine`) reads it directly — there is no database and no backend.

> **History:** this split started as SPEC Phase 0, which moved the engine's mod/item data out of
> hardcoded Java classes into per-patch JSON so the old Java engine and the new TS engine could share
> one source during the migration. The Java engine has since been retired; the JSON data is now the
> single source of truth, and the loader lives in `packages/engine` (`loadPatch.ts` / `indexPatch.ts`).

## Two patch datasets

- **`data/patches/1.0.0/`** — the **dataset the app ships** (named once, in `data/shipped-patch.json`; `data/patches/0.5.0/` is the frozen previous patch that exact-value tests read). What follows describes the pipeline that built both. Structure (bases, mods, tiers, ilvls,
  ranges, pools) from the RePoE-fork PoE2 dump; **normal spawn weights from poe2db community data**,
  joined onto the structure by `(base, type, family, ilvl)`. Cross-checked *exact* against Craft of
  Exile for Wands / Amulets / Rings / Body Armour / Quivers (see [validation.md](validation.md),
  "External cross-check, round 2"). Game-file weights are useless (0/1 only); poe2db carries the
  community-verified weights the project relies on. The **essence, desecrated, and perfect-essence
  pools** are also populated — built directly from poe2db per-class pages by `apply_pools.mjs`:
  regular-essence tiers are the Lesser/Normal/Greater levels and perfect essences are single-tier, both
  deterministic so weight 0; desecrated = one mod per row, weight 1, with boss tags preserved for the
  omen path. Perfect essences (source `perfect_essence`, e.g. the Alloys, Hysteria, "the Abyss") sit in
  the essence pool but are offered only in the from-item flow — a Perfect Essence adds its guaranteed mod
  on a Rare while removing one random mod.
- **`data/patches/0.5/`** — the **Java-era snapshot**: a 1:1 extraction of the old hardcoded Java
  (~0.2/0.3-era values). It is **stale vs the live game** and is kept for exactly one reason: it's the
  engine's **differential anchor**. The frozen golden fixtures in
  `packages/engine/src/__fixtures__/*-java.json` were generated from this data by the old Java engine;
  the differential tests replay them (no live Java) to prove the TS port matches. Don't ship it.

The two snapshots use **different mod-id schemes** — `0.5.0` is CamelCase (`IncreasedMana`), `0.5` is
SCREAMING_SNAKE (`MAXIMUM_MANA`). The app and facade tests are id-agnostic (they list ids from the
loaded data); a test that hardcodes ids must match whichever patch it loads.

The loader **rejects mixed-patch data** — every file in a patch dir carries a `patch` stamp and they
must agree.

## Files (per patch dir)

| File | How produced | Notes |
|------|--------------|-------|
| `mods.json` | RePoE structure + poe2db weights (0.5.0); Java extraction (0.5) | every mod: `text`, `family`, `type`, `source`, tiers |
| `base_items.json` | same pipeline | each base's prefix/suffix pools as mod-id lists |
| `essences.json` | derived from essence-sourced mods | essence → strength → forced mod ids |
| `currencies.json` | authored catalog | currency identity + omens; mechanics stay in engine code |
| `prices.json` | poe.ninja, by `tools/refresh/prices.mjs`: a daily copy here, the hourly one on the `prices` branch | exalt-equivalent prices for the cost model |
| `weights_overrides.json` | hand-authored, community-verified | **always wins over `mods.json`** |

Each file is stamped `{"patch","generated","source"}`.

**Precursor Tablets** live in the same two files — eight bases in category
`Tablets`, 86 mods `Tablets/<RePoE mod type>` — built by `apply_tablets.mjs` from RePoE structure and
`data/tablets/morce-faster.json`: Morce Faster's rolling counts per tablet, and the weight read from
them for every mod with where it came from. RePoE and poe2db publish 1 for every tablet mod, so those
counts are the only recorded weight data there is. The 38 suffixes only a Breach, Delirium, Abyss or Expedition Tablet
rolls are estimated from trade listings instead: `data/tablets/trade-counts.json` holds the totals and the method, and
`tools/refresh/tabletCounts.mjs` turns them into weights.

## Rules

- **`weights_overrides.json` beats base weights.** If a probability is wrong, fix the weight data (or
  add an override with a source comment) — never "fix" it by editing engine logic.
- **Data edits are surgical raw-text edits**, not a JSON re-stringify — that preserves integer-vs-decimal
  ranges (e.g. `[15, 20]` staying integers, not `15.0`). Every edit carries a source comment in
  `weights_overrides.json`.
- Patch versioning is what makes a re-refresh safe: when 1.0 lands, drop a new `data/patches/1.0/`
  and re-validate with the `scripts/coe-*` harness rather than mutating an existing snapshot.

## Refresh the shipped data

```bash
npm run update-data           # tools/refresh/ : RePoE structure -> poe2db weights -> diff report
```

The refresh pipeline is `refresh.mjs` (RePoE structure) → `apply_weights.mjs` (poe2db normal weights)
→ `apply_pools.mjs` (poe2db essence + desecrated + perfect-essence pools, and `essences.json`) → `apply_codes.mjs`
→ `apply_tablets.mjs` (the eight Precursor Tablets) → `apply_slots.mjs` (the Amulets and Rings that hold another number of modifiers) → `diff.mjs` (writes
`docs/refresh-0.5.0-diff.md`). RePoE dumps and poe2db pages are cached under `tools/refresh/cache/`
(gitignored). `currencies.json` / `weights_overrides.json` are edited by hand.

## Refresh the prices

```bash
npm run update-prices         # tools/refresh/prices.mjs : poe.ninja -> prices.json
```

`.github/workflows/refresh-prices.yml` runs this every hour. It publishes the sheet to the `prices` branch (one commit,
replaced each time), which the site reads at run time through `/live/prices.json`, and once a day merges a pull request
with the copy built into the site. `tools/refresh/liveSheet.mjs` decides which. Both happen by themselves when the script's last line reads `DEPTH-VERDICT: clean` and the whole test suite passes on the new
sheet. poe.ninja is the reference, so a single bad quote never holds the refresh — the script handles
it and reports it:

- a currency or bone line that is **thin and moving** (under 50 units traded a day, and moved 50% or
  more in a week) keeps its **previous** price; with no previous price it keeps the thin quote, never 0;
- an essence the feed does not list keeps its previous price rather than being dropped (a missing key
  would price it at 0); essences are thin every day by nature.

A sheet that fails either check goes to neither, and waits in a pull request. What holds it for a human (`depthBlockers` in `tools/refresh/priceDepth.mjs`, tested in
`priceDepth.test.mjs`): the first hour after the bot first sees a new league (`leagueHoldHours`; it was 7 days, handled by hand, until 2026-12-11);
more than a quarter of the sheet's currency and bone lines thin-and-moving in one run (the feed
breaking, not a market); and 90% or more of the essence lines moving at once. The reasons are in
`engineering-notes.md`, "Prices". Between leagues (only Standard / Hardcore and variants listed) the
script leaves the sheet alone.

> `tools/extractor/` (the original Java-source extractor that produced the `0.5` snapshot) and the old
> Java round-trip gate are historical — they targeted the retired Java engine and are no longer part
> of the live workflow.

## Data-integrity guardrail

`packages/engine/src/dataIntegrity.test.ts` audits every shipped patch on each test run: no orphan
pool refs, no duplicate ids, well-formed mods (group/field/type/≥1 tier), tiers ascending by ilvl with
non-negative (rollable ⇒ positive) weights, mod `type` matching the pool side, and no family holding
both a prefix and a suffix on one base. `0.5.0` runs against an **empty baseline** (fully clean — any
regression fails immediately); `0.5` keeps its known-ambiguous Java-era findings as a ratchet.
