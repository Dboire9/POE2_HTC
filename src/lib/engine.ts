// Browser facade over the pure TS crafting engine + optimizer. This is the client-side replacement
// for the Java HTTP backend: it loads the patch data snapshot once (fetched as static assets so the
// mods data never lands in the JS bundle) and exposes a small, UI-shaped API — list bases,
// list a base's rollable mods with their tiers, and compute the (cost ↔ probability) Pareto frontier
// for a tier-targeted craft.
//
// The UI-shaped types live in ./engineTypes.ts and the presentation/mapping helpers in ./engineMap.ts;
// this file is the thin public API (data loading + the list/compute/currency calls the UI imports).

import { modWords } from './modWords.ts';
import { indexPatch, type BasesFile, type ModsFile } from '../../packages/engine/src/indexPatch.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { assumedWeightsFor } from '../../packages/engine/src/assumedWeights.ts';
import { runeOpportunity } from '../../packages/engine/src/runeConvert.ts';
import { withRunes, usesAssumedPool } from '../../packages/engine/src/runes.ts';
import type { RuneOpportunity } from '../../packages/engine/src/runeConvert.ts';
import type { ItemState, Mod, PatchData } from '../../packages/engine/src/types.ts';
import { TABLET_CATEGORY } from '../../packages/engine/src/types.ts';
import {
  annulProbability, augmentationProbability, bossOmenAllowed, chaosProbability, desecrationOmenForMod,
  essenceRivals, exaltProbability, isEssenceMod, regalProbability,
} from '../../packages/engine/src/probability.ts';
// Whether a Desecration on this base can be boss-targeted ("Weapon or Jewellery" only). Re-exported
// because the UI has to DESCRIBE desecration differently on armour, not just cost it differently.
export { bossOmenAllowed };
import {
  cheapestEssenceLevel, currencyKey, essenceLevelOf, indexPrices, pricesForBase, stepAvailable, stepCost, stepIsPriced,
  type CurrencyPolicy, type PricedStep, type Prices, type PricesFile,
} from '../../packages/optimizer/src/cost.ts';
import { withOwnPrices, type OwnPrices } from '../../packages/optimizer/src/ownPrices.ts';
import { atStrength } from '../../packages/optimizer/src/levers.ts';
import { forgemarkRows } from './forgemarkRows.ts';
import { fractureRow } from './fractureRow.ts';
import { FRACTURING_ORB } from './policyPath.ts';
import { omenRows } from './omenRows.ts';
import { desecrationRows } from './desecrationRows.ts';
import { stepProbability, type PlanStep } from '../../packages/engine/src/plan.ts';
import { optimizePareto, type OptimizeParetoOptions } from '../../packages/optimizer/src/optimize.ts';
import { optimizeFromItem } from '../../packages/optimizer/src/fromItem.ts';
import { withEssenceTwins } from '../../packages/optimizer/src/essenceTwins.ts';
import { asHeld, looseTwins } from './heldTwins.ts';
import { offerWins, perfectOffer, withPerfectOffer, worthOffering } from './perfectOffer.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import type { TierTarget } from '../../packages/optimizer/src/optimize.ts';
import { markovFromItem, type MarkovOptions } from '../../packages/optimizer/src/markovFromItem.ts';
import { markovNarrowed } from '../../packages/optimizer/src/markovNarrowed.ts';
import { BUILD_MILLIS, boneFreeCraft, markovBoneFreeFirst, type BoneFreeOptions } from '../../packages/optimizer/src/markovBoneFree.ts';
import { slotIndexGroups } from '../../packages/optimizer/src/slots.ts';
import { noSourceLeft } from '../../packages/optimizer/src/noSource.ts';
import { routeFrom, stepFrom } from '../../packages/optimizer/src/markovRoute.ts';
import { keyOfItem, type Located } from '../../packages/optimizer/src/markovLocate.ts';
import { whittles } from '../../packages/optimizer/src/markovWhittling.ts';
import { markovUses } from '../../packages/optimizer/src/markovUses.ts';
import {
  bestValues, checkWith, methodCraft, methodPlayer, sameLattice, type Method, type MethodCraft,
} from '../../packages/optimizer/src/markovMethod.ts';
import { prefillFromBest } from '../../packages/optimizer/src/markovMethodFirstMoves.ts';
import type { ReplayOptions } from '../../packages/optimizer/src/markovReplay.ts';
import { mapMethod, methodUnavailable } from './methodWords.ts';
import {
  alternativesFromWhite, alternativesFromItem, type AlternativesOptions,
} from '../../packages/optimizer/src/alternatives.ts';
import type {
  EngineBase, EngineMod, EngineBaseMods, EngineResult, TargetInput,
  ExistingItem, CurrencyAction, AltTargetInput, EngineAlternatives, EngineMarkovResult,
  EnginePriceBasis, RuneChoice, EngineMethodBest, EngineMethodResult, EngineWholePlan, EngineFirstMoves,
} from './engineTypes.ts';
import {
  prettyName, toEngineMod, toTierTargets, toAltTargets, buildItemState, addBlockedReason, craftedBlockedReason, removeBlockedReason, withoutMod,
  inModWords, mapFrontier, mapAlternatives, mapMarkov, mapRoute, rollLabel,
} from './engineMap.ts';
import { fetchLiveSheet, newerSheet, setLoadedSheet, withinGrace } from './livePrices.ts';

// Fetched as URLs (Vite copies them to /assets) rather than imported as modules, so the big JSON is
// lazily loaded and never inflates the main bundle or the TS type-checker.
// The app ships the patch named in data/shipped-patch.json (poe2db + RePoE), through the `@shipped` alias
// that vite.config.ts and vitest.config.ts both define. The 0.5.0 data stays frozen as the anchor for
// exact-value tests, and the Java-extracted 0.5 data as the engine-vs-Java differential anchor.
import modsUrl from '@shipped/mods.json?url';
import basesUrl from '@shipped/base_items.json?url';
import pricesUrl from '@shipped/prices.json?url';

// Re-export the UI-shaped types so components keep importing them from '../../lib/engine'.
export { modFamilies, isRollable } from './engineTypes.ts';

/**
 * The Aldur rune that would fuse the gain-as-extra targets a player has chosen, or nothing.
 *
 * Routed through this facade rather than imported into the component directly, because that is how
 * every other engine read in the UI works — and because it is the difference between a component
 * that can be tested with a stubbed engine and one that cannot. `EngineLab.test.tsx` mocks this
 * module with `data: {} as never`, which is honest (those tests are about the picker, not the data)
 * and immediately fatal to anything that reaches into the snapshot itself.
 */
export function runeHint(
  data: PatchData, baseId: string, targets: readonly { readonly modId: string; readonly slot?: number }[],
): RuneOpportunity | undefined {
  const base = data.bases?.get(baseId);
  return base ? runeOpportunity(data, base, targets) : undefined;
}
export type {
  EngineBase, EngineTier, EngineMod, EngineBaseMods, TargetInput, EngineStep, EnginePlan, EngineResult,
  ItemModInput, ExistingItem, CurrencyAction, AltTargetInput, EngineSlot, EngineAlternative, EngineAlternatives,
  EngineMarkovResult, EnginePolicyNode, EnginePolicyEdge, EnginePriceBasis, EngineUse, PolicyMod,
} from './engineTypes.ts';

// ── Data loading (memoized) ──────────────────────────────────────────────────

export interface Engine {
  data: PatchData; prices: Prices;
  /** The sheet as the market has it, when `prices` holds some of the player's own (`pricedWith`). */
  market?: Prices;
}

/** The engine on the player's own prices where they typed one, and the market's everywhere else. */
export function pricedWith(eng: Engine, own: OwnPrices | undefined): Engine {
  const market = eng.market ?? eng.prices;
  const prices = withOwnPrices(market, own);
  return prices === market ? (eng.market ? { data: eng.data, prices: market } : eng) : { ...eng, prices, market };
}

let cache: Promise<Engine> | null = null;

/**
 * A data file's body as JSON, or an error that says which file and what the server answered.
 *
 * `Response.json()` on a non-OK response parses whatever the server sent, and a missing file on Vercel
 * is the plain-text page "The page could not be found". That surfaced in the issue tracker as
 * `Unexpected token 'T', "The page c"... is not valid JSON` — true, and useless: it names neither the
 * file nor the 404, which is the whole story. The usual cause is a tab older than the live site: these
 * URLs are content-hashed and a deploy with new prices replaces `prices.json`, so a tab opened before it
 * asks for a file the new deployment no longer has. `engineClient` recognises that case and tells the
 * player to reload; this makes sure every OTHER case at least says what failed.
 */
async function jsonOf<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`couldn't load ${what} (HTTP ${res.status} ${res.statusText || ''}`.trimEnd() + ')');
  return res.json() as Promise<T>;
}

let patchCache: Promise<PatchData> | null = null;

/** The modifiers and bases, without prices: what the solve worker loads for itself. Loaded once. */
export function loadPatchData(): Promise<PatchData> {
  if (!patchCache) {
    patchCache = (async () => {
      // `mods.json` is the biggest asset the app fetches and its download would otherwise not START
      // until this function runs —
      // after the JS bundle has been fetched and parsed. The build injects a tiny head script that
      // kicks the fetch off during HTML parse and leaves the Promise here (see `preloadPatchData` in
      // vite.config.ts). Reusing that exact Promise is what makes it one request rather than two.
      // Absent (dev, tests, and the worker, which has no `window`) this is just a normal fetch.
      const warm = (globalThis as { __patchPreload?: { mods?: Promise<Response | null> } }).__patchPreload;
      // `Response.json()` is `any`, so without these the files entered `indexPatch` /
      // `indexPrices` unchecked — the one place a data refresh could change a shape and nothing would
      // complain until a probability came out wrong. Named here, at the boundary they cross.
      const [mods, bases] = await Promise.all([
        Promise.resolve(warm?.mods).then((r) => r ?? fetch(modsUrl)).then((r) => jsonOf<ModsFile>(r, 'the modifier data')),
        fetch(basesUrl).then((r) => jsonOf<BasesFile>(r, 'the base-item data')),
      ]);
      return indexPatch(mods, bases);
    })();
    // A FAILED load must not be memoised. It was: one dropped request left `cache` holding a rejected
    // promise for the life of the page, so every later Compute failed identically with no network
    // traffic at all. Forgetting it lets the next call try again, which is the right answer to a
    // transient failure and costs nothing when the failure is permanent.
    patchCache.catch(() => { patchCache = null; });
  }
  return patchCache;
}

/** Load and index the patch snapshot and the newest price sheet once; later calls reuse the same promise. */
export function loadEngine(): Promise<Engine> {
  if (!cache) {
    cache = (async () => {
      const live = fetchLiveSheet();
      const shipped = Promise.all([
        loadPatchData(),
        fetch(pricesUrl).then((r) => jsonOf<PricesFile>(r, 'the price sheet')),
      ]);
      const [[data, built], newest] = await Promise.all([shipped, withinGrace(live, shipped)]);
      const sheet = newerSheet(built, newest);
      setLoadedSheet(sheet);
      return { data, prices: indexPrices(sheet) };
    })();
    cache.catch(() => { cache = null; }); // forgotten for the same reason as `patchCache`
  }
  return cache;
}

/** Where the loaded price sheet came from — see EnginePriceBasis. Kept tiny and UI-shaped so the
 *  cost views can caveat their own numbers without reaching into the optimizer's Prices type. */
export function priceBasis(eng: { prices: Prices }): EnginePriceBasis {
  const m = eng.prices.meta;
  // The found sheet lists a Chaos Orb at its scarcity weight, 8 — read as an exchange rate that is
  // "1 chaos = 8", and `pickUnit` would relabel weights as Chaos Orbs. It carries no rates at all.
  if (m?.basis === 'found') {
    return {
      estimated: true, found: true,
      ...(m.generated ? { asOf: m.generated } : {}),
      ...(m.unit ? { unit: m.unit } : {}),
      ...(m.caveat ? { caveat: m.caveat } : {}),
    };
  }
  return {
    estimated: m?.estimated ?? true, // absent provenance ⇒ assume estimated; never overclaim
    ...(m?.updated ?? m?.generated ? { asOf: m?.updated ?? m?.generated } : {}),
    ...(m?.updatedAt ? { at: m.updatedAt } : {}),
    ...(m?.patch ? { patch: m.patch } : {}),
    ...(m?.unit ? { unit: m.unit } : {}),
    ...(m?.caveat ? { caveat: m.caveat } : {}),
    ...(m?.league ? { league: m.league } : {}),
    // Read straight off the sheet rather than hardcoded: these move with the economy, and a stale
    // conversion would misreport every large cost while looking authoritative.
    // Optional-chained on purpose. `currency` is required by the type, but this accessor exists to
    // report honestly on whatever sheet it was handed, and rates are only a display nicety — blanking
    // the whole panel because one key is missing would be a wildly disproportionate failure.
    rates: {
      ...(eng.prices.currency?.chaos ? { chaos: eng.prices.currency.chaos } : {}),
      ...(eng.prices.currency?.divine ? { divine: eng.prices.currency.divine } : {}),
    },
  };
}

// ── Listing ───────────────────────────────────────────────────────────────────

/** All craftable bases, sorted by display name. */
export function listBases(data: PatchData): EngineBase[] {
  return [...data.bases.values()]
    // Gear only. Precursor Tablets are crafted on their own tab, which lists them itself: the Plan and
    // Item tabs' controls — item level, runes, essences, desecration — have nothing to say to a tablet.
    .filter((b) => b.category !== TABLET_CATEGORY)
    // The DATA's name wins when it carries more than the id does. For most bases the two are the same
    // string and `prettyName` is what makes "Body_Armours_str_int" readable; for a spell-element wand
    // or staff variant the data holds the real game bases that row covers ("Frigid Wand"), which is
    // how a player recognises the item in their stash and is not derivable from the id at all.
    .map((b): EngineBase => ({
      id: b.id, name: b.name && b.name !== b.id ? b.name : prettyName(b.id), category: b.category,
      // Read from the data's own tags, the same as EstimatedOddsNote, so the two can never disagree.
      ...(assumedWeightsFor(data, b.id).poolAssumed ? { oddsEstimated: true } : {}),
      ...(b.limits ? { limits: b.limits } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The prefixes and suffixes a base can carry, each with its tiers (best-first): the rollable normal
 * pool plus the essence-only mods (obtainable only via an essence, their tiers being essence levels).
 */
export function listMods(data: PatchData, baseId: string, runes: readonly string[] = []): EngineBaseMods {
  const raw = data.bases.get(baseId);
  if (!raw) return { prefixes: [], suffixes: [] };
  // Socketed runes are applied HERE rather than filtered afterwards, so the picker offers exactly what
  // the planners will roll: `withRunes` folds a "Can roll …" rune's pool into `normal`, which is the
  // same base every solve runs on. Defaulting to none keeps every existing caller — and every test —
  // asking the question it already asked.
  const base = withRunes(raw, runes);
  const map = (ids: readonly string[], type: 'prefix' | 'suffix'): EngineMod[] =>
    ids.map((id) => toEngineMod(data, id, type)).filter((m): m is EngineMod => m !== null);
  const byText = (a: EngineMod, b: EngineMod) => a.text.localeCompare(b.text);
  return {
    prefixes: [...map(base.pools.normal.prefixes, 'prefix'), ...map(base.pools.essence.prefixes, 'prefix')].sort(byText),
    suffixes: [...map(base.pools.normal.suffixes, 'suffix'), ...map(base.pools.essence.suffixes, 'suffix')].sort(byText),
  };
}

/**
 * The perfect-essence mods a base can carry (from its essence pool, source 'perfect_essence'). These are
 * NOT from-white targets — a Perfect Essence adds its guaranteed mod on a Rare while removing one random
 * mod — so they're offered only in the from-item flow. Single "tier" (the perfect level), best-first.
 */
export function listPerfectEssences(data: PatchData, baseId: string): EngineMod[] {
  const base = data.bases.get(baseId);
  if (!base) return [];
  const build = (ids: readonly string[], type: 'prefix' | 'suffix'): EngineMod[] =>
    ids.flatMap((id): EngineMod[] => {
      const mod = data.mods.get(id);
      if (!mod || mod.source !== 'perfect_essence' || mod.tiers.length === 0) return [];
      const t = mod.tiers[0]!;
      const values = (t.ranges ?? []).map(rollLabel).filter((v) => v !== '');
      const range = values[0] ?? '';
      return [{
        id: mod.id, text: mod.text ?? mod.id, type, family: mod.family,
        ...(mod.families && mod.families.length > 1 ? { families: mod.families } : {}),
        source: mod.alloy === true ? 'alloy' : 'perfect',
        tiers: [{ display: 1, name: t.name, ilvl: t.ilvl, label: `${t.name} · ilvl ${t.ilvl}${range ? ` · ${range}` : ''}`, range, values }],
      }];
    });
  return [...build(base.pools.essence.prefixes, 'prefix'), ...build(base.pools.essence.suffixes, 'suffix')]
    .sort((a, b) => a.text.localeCompare(b.text));
}

/**
 * The desecrated mods a base can carry (its desecrated pool). These are NOT crafted-from-white here —
 * a desecrated mod is added by the Desecration currency on a Rare — so they're offered only so you can
 * MODEL an item that already carries one: it occupies a slot + family (shifting every other currency's
 * odds) and is the only mod an Omen of Light annul removes for certain. Single "tier", best-first.
 */
export function listDesecrated(data: PatchData, baseId: string): EngineMod[] {
  const base = data.bases.get(baseId);
  if (!base) return [];
  const build = (ids: readonly string[], type: 'prefix' | 'suffix'): EngineMod[] =>
    ids.flatMap((id): EngineMod[] => {
      const mod = data.mods.get(id);
      if (!mod || mod.source !== 'desecrated' || mod.tiers.length === 0) return [];
      const t = mod.tiers[0]!;
      const values = (t.ranges ?? []).map(rollLabel).filter((v) => v !== '');
      const range = values[0] ?? '';
      return [{
        id: mod.id, text: mod.text ?? mod.id, type, family: mod.family,
        ...(mod.families && mod.families.length > 1 ? { families: mod.families } : {}),
        source: 'desecrated',
        tiers: [{ display: 1, name: t.name, ilvl: t.ilvl, label: `desecrated · ilvl ${t.ilvl}${range ? ` · ${range}` : ''}`, range, values }],
      }];
    });
  return [...build(base.pools.desecrated.prefixes, 'prefix'), ...build(base.pools.desecrated.suffixes, 'suffix')]
    .sort((a, b) => a.text.localeCompare(b.text));
}

// ── Compute ───────────────────────────────────────────────────────────────────

/**
 * Compute the (expected cost ↔ success probability) Pareto frontier for a tier-targeted craft on
 * `baseId` at item level `level`. A target whose mod is essence-only is guaranteed by an essence at
 * its chosen level (its tier picks the essence level → real value/gate/price); at most one such mod
 * is allowed and the target must also include a rollable mod. Throws on an invalid target shape
 * (0 or >6 mods, >3 of a side, off-pool mod, two essences); the caller surfaces the message.
 */
export function optimize(
  eng: Engine, baseId: string, level: number, targets: readonly TargetInput[],
  opts: OptimizeParetoOptions & RuneChoice = {},
): EngineResult {
  const { data, prices } = eng;
  const raw = data.bases.get(baseId);
  if (!raw) throw new Error(`Unknown base: ${baseId}`);
  // A from-white craft has no item to carry its runes, so they ride in on the options.
  const base = withRunes(raw, opts.runes ?? []);
  // A white base passes through Magic, so a rolled target may be forced by its Essence (essenceTwins.ts), or by a Perfect one.
  const twins = withEssenceTwins(data, base, toTierTargets(data, targets), level, limitsOf(base).crafted,
    buyable(prices, opts.policy));
  const tiers = withPerfectOffer(data, prices, { base, level, prefixes: [], suffixes: [] }, twins, opts.policy);
  const res = optimizePareto(data, prices, base, tiers, { ...opts, level });
  // A pool rune's weights are assumed, and weight is in the denominator of every weighted draw — so
  // the whole result is qualified, not the steps that happen to land one of its modifiers.
  return saidWhy(eng, { base, level, rarity: 'normal', prefixes: [], suffixes: [] }, tiers, opts.policy,
    mapFrontier(data, res, usesAssumedPool(opts.runes ?? []), pricesForBase(prices, base)));
}

/** No list at all, because nothing left gives a wanted modifier: which one, and what gave it (noSource.ts). */
function saidWhy(
  { data, prices }: Engine, start: ItemState, tiers: readonly TierTarget[], policy: CurrencyPolicy | undefined, res: EngineResult,
): EngineResult {
  if (res.frontier.length > 0) return res;
  const reason = noSourceLeft(data, pricesForBase(prices, start.base), start, tiers, policy);
  return reason === undefined ? res : { ...res, reason: inModWords(data, reason) };
}

/**
 * Plan the full sequence to turn an item you already hold (`item`, a Rare) into `targets` — the
 * (expected cost ↔ probability) frontier, using the reset-to-your-item cost model that keeps the good
 * mods you started with. Mods on the item but not in the target are removed; missing target mods are
 * added. Throws on a Magic item or an illegal target shape; the caller surfaces the message.
 */
export function optimizeItem(
  eng: Engine, item: ExistingItem, targets: readonly TargetInput[], opts: OptimizeParetoOptions = {},
): EngineResult {
  const { data, prices } = eng;
  const start = buildItemState(data, item);
  const tiers = toTierTargets(data, asHeld(data, item, targets));
  const res = optimizeFromItem(data, prices, start, withPerfectOffer(data, prices, start, tiers, opts.policy), opts);
  return saidWhy(eng, start, tiers, opts.policy, mapFrontier(data, res, usesAssumedPool(item.runes ?? []), pricesForBase(prices, start.base)));
}

/**
 * The average cost + optimal-policy graph for a from-item craft, from the MDP model (push-forward,
 * no restart — see markovFromItem). Rollable, desecrated and BOTH essence grades go through it.
 *
 * There used to be a blanket `applicable: false` here for any regular-essence target, on the reasoning
 * that those need a Magic item while the model starts from the Rare you hold. Half of that was right:
 * the model now HAS an Essence action, and the Lab's from-white craft reaches Magic on its way up, so
 * the gate was refusing the case it works for. The genuinely unreachable case — a target needing a
 * regular Essence on an item that is already Rare — is refused inside `markovFromItem`, which can name
 * the mod and the rule instead of speaking for every essence craft at once.
 */
export function optimizeItemMarkov(
  eng: Engine, item: ExistingItem, wanted: readonly TargetInput[], asked: MarkovOptions = {},
  /** A from-white craft whose bones are optional is solved without them first, on this clock of its own,
   *  and that plan seeds the solve with them — or answers as a ceiling (`markovBoneFree.ts`). Absent ⇒ the
   *  craft is solved once, as it always was. */
  withoutBones?: BoneFreeOptions,
  /** Also count what the plan uses (`EngineMarkovResult.uses`). Off ⇒ the result is what it always was. */
  countUses = false,
): EngineMarkovResult {
  const { data, prices } = eng;
  const state = buildItemState(data, item);
  const gear = asGear(state, asked);
  // An item there is only one of falls back on smaller crafts (below), so its own building is not waited for without end.
  const opts = gear.restartCost === undefined && gear.maxMillis !== undefined && gear.buildMillis === undefined
    ? { ...gear, buildMillis: Math.max(BUILD_MILLIS, gear.maxMillis) } : gear;
  // A modifier the item has from an Essence is the one asked for, and the other way round (heldTwins.ts).
  const targets = asHeld(data, item, wanted);
  const named = toTierTargets(data, targets);
  const tiers = twinsFor(data, state, named, buyable(prices, opts.policy));
  const solve = (t: readonly TierTarget[]) => (withoutBones
    ? markovBoneFreeFirst(data, prices, state, t, opts, withoutBones)
    : markovFromItem(data, prices, state, t, opts));
  let res = solve(tiers);
  /*
   * A twin is an offer, and an offer must never cost the player an answer they had. Every twin is a
   * position, and a craft that settles as asked can run out of its clock with them — the caster Wand
   * example did at Quick (3,934 as asked, nothing with its two twins; docs/validation.md, 2026-11-13). So
   * a craft whose twins did not settle is solved again as asked, and that answer stands when it is exact
   * and no dearer than what the twins reached. Only a craft that already ran out pays the second solve, and not one so far
   * beyond the clock that it would run out again (`outOfReach`): 20 to 30 s on a held Ring for nothing.
   */
  if (tiers.length !== named.length && !(res.feasible && (res.bound === 'exact' || res.outOfReach))) {
    const plain = solve(named);
    const settled = plain.feasible && plain.bound === 'exact';
    if (settled && (!res.feasible || plain.expectedCost <= res.expectedCost)) res = plain;
  }
  // A wanted modifier a Perfect Essence gives (perfectOffer.ts): only where the craft costs enough for one to pay.
  let played = tiers;
  const offer = perfectOffer(data, prices, state, tiers, opts.policy);
  if (offer && worthOffering(offer, res)) {
    const offered = solve(offer.tiers);
    if (offerWins(offered, res)) { res = offered; played = offer.tiers; }
  }
  // An item there is only one of, and no number still: what smaller crafts that finish it cost (markovNarrowed.ts).
  res = markovNarrowed(data, prices, state, named, opts, res);
  // `targets` is handed on so every position can carry the tier it was ASKED at. It is the UI-shaped
  // list, which is the only place `tierDisplay` survives — `toTierTargets` converts it to the engine's
  // worst-first index on the way in, and the graph needs it back the way the player wrote it. A twin
  // stands in for the target in its slot, so it reads at that target's tier: a Greater Essence of
  // Insulation in a Fire Resistance T3 slot is shown as T3, not as the essence's own level.
  const shown = [...targets, ...played.flatMap((t) => {
    if (!t.essenceTwin) return [];
    const named = played.findIndex((x) => !x.essenceTwin && x.slot === t.slot);
    const tierDisplay = targets[named]?.tierDisplay;
    return tierDisplay === undefined ? [] : [{ modId: t.modId, tierDisplay }];
  })];
  // Read off the plan the result already carries — no second solve — and only where there is one: an
  // exact solve, or a ceiling whose plan was checked to finish (`routes`). Priced on the sheet the solve
  // resolved for this base, since a bone's price is the base's.
  const uses = countUses && res.routes ? markovUses(res.routes, pricesForBase(prices, state.base)) : undefined;
  return mapMarkov(data, res, usesAssumedPool(item.runes ?? []), shown, uses);
}

/**
 * Gear is solved with the Omen of Whittling (markovWhittled.ts) and the Mark of the Abyssal Lord in play, a Precursor Tablet
 * without: nothing read says the omen works on one, and no Essence gives a tablet the Mark. A caller that says otherwise is obeyed.
 */
const asGear = (state: ItemState, opts: MarkovOptions): MarkovOptions =>
  (state.base.category === TABLET_CATEGORY ? { ownJunk: true, ...opts } : { whittling: true, abyssalMark: true, ownJunk: true, ...opts });

/** Whether a solve on this base ends with that second pass: the sheet prices the omen, and the player has not excluded it. */
export const playsWhittling = (eng: Engine, baseId: string, policy: CurrencyPolicy | undefined): boolean =>
  eng.data.bases.get(baseId)?.category !== TABLET_CATEGORY && whittles(eng.prices, policy, Infinity).length > 0;

/** The stages of a method check, in order (`checkItemMethod`). */
export type MethodPhase = 'rebuild' | 'bestPlan' | 'shorten' | 'check';

/**
 * "Check my method": a player's rules costed exactly on the craft the true cost solved, against its best
 * plan (packages/optimizer/src/markovMethod.ts), worded for the Plan tab (methodWords.ts).
 *
 * The lattice is rebuilt from EXACTLY the inputs the solve had — `opts` must be the solve's model options
 * (restart cost, currency policy, free slots, fill on finish) — on the craft the solve settled on: with
 * the essence twins `optimizeItemMarkov` offers, or as asked; and, where the result is the plan without
 * Desecration given as a ceiling (`best.withoutBones`), without bones, as `markovBoneFreeFirst` solved it.
 * The first of those whose states are `best.routes`' is the one checked, and the best plan's values are
 * read off that table — never solved again. Only where no table was given (or none fits) is the best plan
 * solved, once, on the request's own clock. A best plan that is only a bound gives the method's cost alone.
 *
 * `method: 'best'` is "Start from the best plan": the best plan written as short rules (`prefillFromBest`,
 * markovMethodFirstMoves.ts) — each keeping only the tests it needs, and costing exactly what the best plan
 * costs — and checked at once. Where those rules run over `RULE_CAP` or cannot say the plan exactly, only
 * its first moves are written, and NOT checked (`prefilled.kind`). It is worked out here, on the lattice,
 * because what a rule needs is judged at the states the plan reaches. `prefilled` carries the rules;
 * absent where the craft would not set up.
 *
 * `report` hears each stage as it goes (`MethodPhase`, 0–1 within it); the play-out reports through `replay`.
 */
export function checkItemMethod(
  eng: Engine, item: ExistingItem, targets: readonly TargetInput[], opts: MarkovOptions, method: Method | 'best',
  best?: EngineMethodBest, replay?: ReplayOptions, report?: (phase: MethodPhase, fraction: number) => void,
): MethodAnswer {
  const { data, prices } = eng;
  const state = buildItemState(data, item);
  const named = toTierTargets(data, asHeld(data, item, targets));
  const twins = twinsFor(data, state, named, buyable(prices, opts.policy));
  // The Perfect Essence's modifier is in the craft only where the plan it settled on has a place for it.
  const offer = best && perfectOffer(data, prices, state, twins, opts.policy);
  const tiers = offer?.tiers.every((t) => best!.routes.positions.some((ids) => ids.includes(t.modId))) ? offer.tiers : twins;
  const { onProgress: _solveProgress, ...gear } = asGear(state, opts);
  // The locks the solve left out are left out here too, or the craft rebuilt is not the one it solved.
  const lockCeiling = best?.routes.locate.lockCeiling;
  const model: MarkovOptions = lockCeiling === undefined ? gear : { ...gear, lockCeiling };
  // Rebuilding reports per lattice: a second one (when the first is not the solve's) starts the bar over.
  const building: MarkovOptions = report
    ? { ...model, onProgress: (p) => { report('rebuild', p.phase === 'actions' ? p.done / p.total : 1); } }
    : model;
  // The crafts the solve could have settled on, likeliest first.
  const kinds: { readonly targets: readonly TierTarget[]; readonly withoutBones: boolean }[] = [];
  const add = (t: readonly TierTarget[], withoutBones: boolean): void => {
    if (!withoutBones) { kinds.push({ targets: t, withoutBones }); return; }
    const free = boneFreeCraft(data, prices, state, t, opts);
    if (free && sameSlots(t, free.targets)) kinds.push({ targets: free.targets, withoutBones });
  };
  for (const t of tiers.length !== named.length ? [tiers, named] : [tiers]) add(t, best?.withoutBones === true);
  if (best?.withoutBones) for (const t of tiers.length !== named.length ? [tiers, named] : [tiers]) add(t, false);
  let craft: MethodCraft | { readonly refused: string } = { refused: 'no plan' };
  let first: MethodCraft | undefined;
  for (const k of kinds) {
    const c = methodCraft(data, prices, state, k.targets, building, k.withoutBones);
    if ('refused' in c) { if (!first) craft = c; continue; }
    first ??= c;
    if (!best || sameLattice(best.routes, c.lattice)) { craft = c; break; }
  }
  if ('refused' in craft && first) craft = first;
  if ('refused' in craft) return { result: methodUnavailable(craft.refused) };
  const values = bestValues(craft, best, report ? (p) => { report('bestPlan', p.phase === 'solve' ? p.done / p.total : 0); } : undefined);
  if ('refused' in values) return { result: methodUnavailable(values.refused) };
  report?.('bestPlan', 1);
  const pl = methodPlayer(craft, values.V);
  const pre = method === 'best' ? prefillFromBest(pl, report ? { onProgress: (f) => { report('shorten', f); } } : {}) : undefined;
  if (pre?.kind === 'first-moves') {
    // Not checked: first moves alone rarely finish a craft, and "never finishes" is no answer to "start here".
    report?.('shorten', 1);
    return { prefilled: { kind: 'first-moves', method: pre.method, why: pre.why, wholeRules: pre.whole.rules } };
  }
  report?.('check', 0);
  const check = checkWith(pl, values.bound, pre ? pre.method : method as Method, replay ? { replay } : {});
  return {
    result: mapMethod(data, check, targets),
    ...(pre ? { prefilled: { kind: 'whole', method: pre.method, complete: pre.complete } } : {}),
  };
}

/**
 * A method check's answer: the check, with the whole best plan's rules on "Start from the best plan" — or,
 * where that plan is too intricate for a short list, only its first moves and no check.
 */
export type MethodAnswer =
  | { readonly result: EngineMethodResult; readonly prefilled?: EngineWholePlan }
  | { readonly result?: undefined; readonly prefilled: EngineFirstMoves };

/**
 * Whether `rest` (a target list with some targets dropped) numbers its slots as `all` does: every slot of
 * `rest` in the same order. A method names slots by the Plan tab's rows, so a craft that renumbers them
 * cannot be the one it is checked on.
 */
function sameSlots(all: readonly TierTarget[], rest: readonly TierTarget[]): boolean {
  if (rest === all) return true;
  const groupOf = new Map<TierTarget, number>();
  slotIndexGroups(all).forEach((g, k) => { for (const i of g) groupOf.set(all[i]!, k); });
  const order = slotIndexGroups(rest).map((g) => groupOf.get(rest[g[0]!]!) ?? -1);
  return order.length === slotIndexGroups(all).length && order.every((k, n) => k === n);
}

/**
 * A rolled target may also be met by its Essence (essenceTwins.ts) — on an item a regular Essence can
 * still go on: Normal or Magic, carrying no crafted modifier. A Rare you hold cannot take one, so all it
 * is offered is the Essence's modifier it already holds (`looseTwins`).
 */
function twinsFor(
  data: PatchData, state: ItemState, tiers: TierTarget[], available: (modId: string, tierName: string) => boolean,
): TierTarget[] {
  if (state.rarity === 'rare') return looseTwins(data, state, tiers);
  const held = [...state.prefixes, ...state.suffixes].some((m) => isEssenceMod(resolveMod(data, m.modId)));
  if (held) return tiers;
  return withEssenceTwins(data, state.base, tiers, state.level, limitsOf(state.base).crafted, available);
}

/** Whether an essence at a level can be bought: priced on the sheet, and not excluded by the player. */
function buyable(prices: Prices, policy: CurrencyPolicy | undefined): (modId: string, tierName: string) => boolean {
  return (modId, tierName) => stepAvailable(prices, policy, { currency: 'essence', add: modId, essenceLevel: essenceLevelOf(tierName) });
}

/**
 * The route from one of a Lab result's starting items (`holdings[].key`) — a walk over the solved
 * policy the result already carries, so it costs a fraction of a second where another solve would
 * cost the whole craft again. Null when the result carries no table (see `EngineMarkovResult.routes`) or
 * the key is not a state of it.
 */
export function routeFor(eng: Engine, markov: EngineMarkovResult, key: string): EngineMarkovResult | null {
  const t = markov.routes;
  if (!t) return null;
  const root = t.keys.indexOf(key as (typeof t.keys)[number]);
  return root < 0 ? null : mapRoute(eng.data, routeFrom(t, root), markov);
}

/**
 * One move of the plan from state `key` — the state, the move, and every state it can leave the item in
 * — for following the plan along with the game (`CraftAlong`). A lookup in the solved policy the result
 * already carries, labelled the way the route graph labels it. Null without a table (see
 * `EngineMarkovResult.routes`) or for a key that is not a state of it.
 */
export function stepFor(eng: Engine, markov: EngineMarkovResult, key: string): EngineMarkovResult | null {
  const t = markov.routes;
  if (!t) return null;
  const i = t.keys.indexOf(key as (typeof t.keys)[number]);
  return i < 0 ? null : mapRoute(eng.data, stepFrom(t, i), markov);
}

/**
 * Where an item the player holds sits in the solved plan — so Craft along can pick up from a pasted item
 * after a mis-click or a break (`keyOfItem`). Read the way every planner reads an item (`buildItemState`:
 * runes, tier names, the desecrated flag), then placed exactly as the solve placed its own start.
 */
export function locateItem(eng: Engine, markov: EngineMarkovResult, item: ExistingItem): Located {
  const t = markov.routes;
  if (!t) return { ok: false, reason: 'This result carries no plan to follow.' };
  if (!eng.data.bases.has(item.baseId)) return { ok: false, reason: 'That item’s base is not one this app knows.' };
  return keyOfItem(t, eng.data, buildItemState(eng.data, item));
}

// ── Existing-item currency actions (Option 1) ─────────────────────────────────
// "I already have this item — what does each currency do to it, and with what odds?" Every number here
// is the EXACT probability of a SINGLE use of that currency producing the outcome you asked for. It is
// deliberately NOT a total "how many orbs / how much cost" — for currencies that change the item on a
// miss (chaos rerolls, annul removes a random mod), the total depends on your retry strategy, which is
// the harder planner math. So we report the honest per-use odds and leave the budget to the full planner.

/**
 * What each currency can do to an item you already hold. `addModId` = a mod you want ONTO the item;
 * `removeModId` = a mod currently on it you'd sacrifice. Returns the applicable currencies with their
 * exact per-use probability and feasibility:
 *   • Rare + add → **Exalted** (fill an open slot); + a removeModId → **Chaos** (swap it out for the
 *     add); + a **Desecration**, plus its boss omen when the mod is a carved one.
 *   • Magic + add → **Augmentation** (fill the open slot) and **Regal** (upgrade to Rare adding it).
 *   • removeModId alone → **Annulment** (remove one random mod — odds it's the one you named).
 *
 *   • Every add orb also appears at **Greater** and **Perfect** strength where the sheet prices one and
 *     it can actually land — the route cards beside this panel have named those orbs since the
 *     orb-strength axis shipped, and a check that only knew base orbs disagreed with them on one screen.
 *   • **Forgemark** rows (Magic or Rare + add + removeModId, on a base that takes one): mark the sacrifice, the odds
 *     the reveal lands the add — one per grade the sheet prices (`forgemarkRows`).
 *   • removeModId on a Rare → **Fracturing Orb** too: the odds it locks that one (`fractureRow`).
 *   • Exalted, Chaos and Annulment again with each **omen** worth buying there (`omenRows`).
 *   • An **Essence** row: Perfect (Rare — adds its mod for certain while eating one at random, with the
 *     Crystallisation omens that choose the side) and regular (Magic — the forced add, P=1).
 */
export function currencyActions(
  eng: Engine, item: ExistingItem, sel: { addModId?: string; removeModId?: string },
): CurrencyAction[] {
  const { data, prices } = eng;
  const state = buildItemState(data, item);
  const actions: CurrencyAction[] = [];
  // Every row is priced by the PLANNERS' own `stepCost`, on a base-resolved sheet. Two reasons, and
  // the panel got both wrong before: a Desecration's bone depends on the item's category (jawbone
  // 0.62ex, rib 0.30ex, collarbone 4.00ex) and only `pricesForBase` knows which; and the Omen of Light
  // surcharge was summed by hand here — `prices.currency[k] ?? 0` plus `prices.omens[id] ?? 0` — a
  // second copy of the pricing rule, which is the exact shape the D8 mispricing hid in. A row that
  // quotes a different number from the route that uses the same orb is worse than no row.
  const sheet = pricesForBase(prices, state.base);
  const text = (id: string): string => modWords(data.mods.get(id)?.text ?? id);
  /** "adds Cold damage to Attacks": a modifier that itself starts with "Adds" does not say it twice. */
  const adds = (id: string): string => `adds ${text(id).replace(/^Adds /, '')}`;
  const push = (
    step: PricedStep, label: string, detail: string, prob: number, reason?: string, extraCost = 0,
  ): void => {
    const row = {
      currency: step.currency, label, detail, prob, feasible: prob > 0,
      // A missing price is not 0: `stepCost` would read it so, and quote a bone-and-omen step at the bone.
      ...(stepIsPriced(sheet, step) ? { cost: stepCost(sheet, step) + extraCost } : {}),
    };
    actions.push(reason === undefined ? row : { ...row, reason });
  };

  /**
   * The same orb at Greater and Perfect strength, pushed under the base row it belongs to.
   *
   * Three gates, and the first two are not optional. A strength the sheet does not list is SKIPPED,
   * never priced at the base key — `stepCost` charges 0 for a missing key, so an unlisted Perfect orb
   * would read FREE and be the panel's top recommendation. And `atStrength` decides which currencies
   * have strengths at all, imported rather than restated, because a second copy of that switch is how
   * this panel and the planners would come to disagree about what the game sells.
   *
   * The third is a judgement: a strength that cannot land (`prob <= 0`) is dropped rather than shown
   * blocked. A raised ilvl floor puts the LOW tiers out of reach, so a Perfect orb legitimately can't
   * produce a T8 mod — true, and a different question from "can this mod go on this item at all",
   * which the base row above already answers. Showing both makes the panel argue with itself.
   */
  const pushStrengths = (step: PlanStep, name: string, detail: string): void => {
    for (const [tier, adjective] of [['greater', 'Greater'], ['perfect', 'Perfect']] as const) {
      const at = atStrength(step, tier);
      if (at === undefined || sheet.currency[currencyKey(at)] === undefined) continue;
      const prob = stepProbability(data, state, at);
      if (!(prob > 0)) continue;
      push(at, `${adjective} ${name}`, `${detail} — ${adjective.toLowerCase()} orbs only roll the better tiers`, prob);
    }
  };
  /** The same orb with the omens worth buying for it (omenRows.ts). */
  const pushOmens = (step: PlanStep, name: string, detail: string): void => {
    for (const row of omenRows(data, state, sheet, step, name, detail)) push(row.step, row.label, row.detail, row.prob);
  };

  const { addModId, removeModId } = sel;
  if (addModId) {
    const add = resolveMod(data, addModId);
    const reason = (): string => addBlockedReason(data, state, add);
    /** How many mods the Essence that gives `mod` chooses between here: 1 for all but the attribute ones. */
    const picks = (mod: Mod): number => 1 + essenceRivals(data, state.base.pools.essence, mod).length;
    // Why a currency that takes `gone` off and then adds can't: the removal, else the add on what is left.
    const swapReason = (gone: string): string =>
      removeBlockedReason(data, state, gone) ?? addBlockedReason(data, withoutMod(state, gone), add);
    if (state.rarity === 'rare') {
      const p = exaltProbability(data, state, addModId);
      const exalt = `${adds(addModId)} to an open ${add.type}`;
      push({ currency: 'exalt' }, 'Exalted Orb', exalt, p, p > 0 ? undefined : reason());
      pushStrengths({ currency: 'exalt', add: addModId }, 'Exalted Orb', exalt);
      pushOmens({ currency: 'exalt', add: addModId }, 'Exalted Orb', exalt);
      if (removeModId) {
        const c = chaosProbability(data, state, removeModId, addModId);
        const swap = `removes ${text(removeModId)}, ${adds(addModId)}`;
        push({ currency: 'chaos' }, 'Chaos Orb', swap, c,
          c > 0 ? undefined : swapReason(removeModId));
        pushStrengths({ currency: 'chaos', add: addModId, remove: removeModId }, 'Chaos Orb', swap);
        pushOmens({ currency: 'chaos', add: addModId, remove: removeModId }, 'Chaos Orb', swap);
        // A Forgemark marks the sacrifice and reveals in its place (forgemarkRows.ts) — one row per grade.
        for (const row of forgemarkRows(data, state, sheet, add, removeModId)) push(row.step, row.label, row.detail, row.prob, row.reason);
      }
      for (const row of desecrationRows(data, state, add, sheet, removeModId)) push(row.step, row.label, row.detail, row.prob, row.reason, row.extraCost);
      const boss = bossOmenAllowed(state.base.category) ? desecrationOmenForMod(add) : undefined;
      for (const owner of boss === undefined ? [undefined] : [undefined, boss]) {
        pushOmens({ currency: 'desecrate', add: addModId, ...(owner ? { boss: owner } : {}) }, 'Desecration', `offers 3 modifiers — the odds one of them is ${text(addModId)}`);
      }
      // A Perfect Essence adds its mod for CERTAIN and takes one at random in exchange, so the only
      // uncertainty — and the only thing worth quoting — is which mod it eats. That makes a sacrifice
      // mandatory to the question, not optional to it: `PlanStep`'s perfect-essence variant requires
      // `remove`, and without one there is no probability to state, only the trade to explain.
      if (add.source === 'perfect_essence') {
        const pick = picks(add);
        const essence = pick > 1 ? `adds one of ${pick} attributes at random, in exchange for one modifier at random`
          : `${adds(addModId)} for certain, in exchange for one modifier at random`;
        const aim = pick > 1 ? `odds it gives ${text(addModId)} and takes` : 'odds it’s';
        if (removeModId === undefined) {
          push({ currency: 'perfect-essence', add: addModId }, 'Perfect Essence', essence, 0,
            'pick a modifier to remove and this shows the odds it takes that one');
        } else {
          for (const [omen, label, note] of [
            [undefined, 'Perfect Essence', 'it takes any mod'],
            ['sinistral', 'Perfect Essence + Omen of Sinistral Crystallisation', 'it can only take a prefix'],
            ['dextral', 'Perfect Essence + Omen of Dextral Crystallisation', 'it can only take a suffix'],
          ] as const) {
            const step: PlanStep = { currency: 'perfect-essence', add: addModId, remove: removeModId, ...(omen ? { omen } : {}) };
            const prob = stepProbability(data, state, step);
            if (omen !== undefined && !(prob > 0)) continue; // an omen for the side the mod isn't on
            // The crafted one on the item blocks it even as the sacrifice: the game looks before it removes.
            const why = prob > 0 ? undefined : craftedBlockedReason(data, state) ?? swapReason(removeModId);
            push(step, label, `${essence} — ${aim} ${text(removeModId)}, ${note}`, prob,
              why === `the ${add.type} side is full` ? `${why} — pick a ${add.type} to remove` : why);
          }
        }
      }
    }
    if (state.rarity === 'magic') {
      const a = augmentationProbability(data, state, addModId);
      const augment = `${adds(addModId)} to the open ${add.type}`;
      push({ currency: 'augment' }, 'Orb of Augmentation', augment, a, a > 0 ? undefined : reason());
      pushStrengths({ currency: 'augment', add: addModId }, 'Orb of Augmentation', augment);
      const rg = regalProbability(data, state, addModId);
      const regal = `upgrades to Rare, ${adds(addModId)}`;
      push({ currency: 'regal' }, 'Regal Orb', regal, rg,
        rg > 0 ? undefined : addBlockedReason(data, { ...state, rarity: 'rare' }, add));
      pushStrengths({ currency: 'regal', add: addModId }, 'Regal Orb', regal);
      // A regular Essence is the Magic-only branch: it forces its mod and turns the item Rare, P=1.
      // Which LEVEL to quote is a real choice — Abrasion runs Lesser 116ex against Greater 0.81ex, so
      // naming the wrong one misprices the row by 140x — and it is already made once, by the same
      // function both planners use.
      if (add.source === 'essence') {
        const essenceTier = cheapestEssenceLevel(sheet, add, 0, state.level);
        const level = essenceLevelOf(add.tiers[essenceTier]?.name ?? '');
        const step: PlanStep = { currency: 'essence', add: addModId, essenceTier, ...(level ? { essenceLevel: level } : {}) };
        const prob = stepProbability(data, state, step);
        const gives = picks(add) > 1 ? `one of ${picks(add)} attributes at random` : text(addModId);
        push(step, 'Essence', `forces ${gives} onto the open ${add.type} and makes the item Rare`, prob,
          prob > 0 ? undefined : reason());
      }
    }
  }
  if (removeModId) {
    const p = annulProbability(data, state, removeModId);
    push({ currency: 'annul' }, 'Orb of Annulment', `removes one random modifier — odds it’s ${text(removeModId)}`, p,
      p > 0 ? undefined : removeBlockedReason(data, state, removeModId));
    pushOmens({ currency: 'annul', remove: removeModId }, 'Orb of Annulment', `odds it removes ${text(removeModId)}`);
    // Omen of Light makes the Annulment remove the DESECRATED mod for certain (P=1) — the targeted-
    // removal lever. Only meaningful when the sacrifice is the mod a bone placed, ordinary ones included.
    const lp = annulProbability(data, state, removeModId, { omen: 'light' });
    if (lp > 0) {
      push({ currency: 'annul', omen: 'light' }, 'Orb of Annulment + Omen of Light',
        `removes the desecrated ${text(removeModId)} for certain`, lp);
    }
    const lock = fractureRow(data, state, removeModId);
    if (lock) push({ currency: 'fracture' }, FRACTURING_ORB, lock.detail, lock.prob, lock.reason);
  }
  return actions;
}

// ── Budget-constrained alternatives ──────────────────────────────────────────
// "I have 200ex — what's the closest thing to my item I can actually get for it?" Every row is a
// near-miss item plus the odds you FINISH it inside the budget (not an expected cost, which busts
// about half the time). Row 0 is always exactly what you asked for.

/**
 * Near-miss alternatives to a from-white craft, ranked closest-first, each with the odds you finish it
 * inside `budget` (exalt-equivalents). An alternative may slide a tier, swap one mod for a same-family
 * sibling, or drop one mod — at most one slot swapped-or-dropped. Pinned targets are never touched.
 */
export function alternatives(
  eng: Engine, baseId: string, level: number, targets: readonly AltTargetInput[], budget: number,
  opts: AlternativesOptions & RuneChoice = {},
): EngineAlternatives {
  const { data, prices } = eng;
  const raw = data.bases.get(baseId);
  if (!raw) throw new Error(`Unknown base: ${baseId}`);
  const base = withRunes(raw, opts.runes ?? []);
  return mapAlternatives(data, alternativesFromWhite(data, prices, base, toAltTargets(data, targets), budget, { ...opts, level }), pricesForBase(prices, base));
}

/**
 * Near-miss alternatives for transforming an item you already hold — same relaxations, costed with the
 * reset-to-your-item model. A fractured mod on the item is inherently pinned (it's locked there).
 */
export function alternativesForItem(
  eng: Engine, item: ExistingItem, targets: readonly AltTargetInput[], budget: number,
  opts: AlternativesOptions = {},
): EngineAlternatives {
  const { data, prices } = eng;
  const start = buildItemState(data, item);
  return mapAlternatives(data, alternativesFromItem(data, prices, start, toAltTargets(data, asHeld(data, item, targets)), budget, opts), pricesForBase(prices, start.base));
}
