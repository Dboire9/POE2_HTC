// Data model — what the app READS out of data/patches/<patch>/{mods,base_items}.json.
// Probabilities are f64 in [0,1] internally; format % only at the UI edge.
//
// It used to say "mirrors ... exactly", and that was the problem: `mods.json` carries four fields no
// code has ever read (`group`, `field`, `categories`, `tiers[].stats`), and while the type declared
// them nothing could tell that from the outside. They stay in the FILE — it is the versioned record,
// `group`/`field` are the RePoE provenance `dataIntegrity.test.ts` checks the import against, and
// `stats` is the named route to cross-family similarity (see alternatives.ts). They are gone from
// this type, which is now the app's contract: `shipMods.ts` projects the file onto exactly these
// fields for the browser, so anything this type does not declare is not in the asset the app loads.
// Add a field here and you must add it there, or the build will ship data the type promises.

export type AffixType = 'prefix' | 'suffix';
export type ModSource = 'normal' | 'desecrated' | 'essence' | 'perfect_essence';
export type Rarity = 'normal' | 'magic' | 'rare';

/** One tier of a modifier. `ilvl` is the item-level gate; `ranges` are [min,max] stat ranges. */
export interface Tier {
  readonly name: string;
  readonly ilvl: number;
  readonly weight: number;
  /** Read by `valueRatio` (alternatives.ts) to rank how much of the asked-for stat a relaxed tier
   * still guarantees — solver data, not decoration, despite also feeding the picker's labels. */
  readonly ranges: readonly (readonly number[])[];
  /**
   * Present only on a tier whose weight did NOT come from poe2db: where it was inferred from
   * (`inferred:0.5.0-same-base`, `inferred:other-weapons`, …) or `placeholder:no-counterpart` when
   * nothing could be inferred and poe2db's placeholder 1 was kept. Written by
   * tools/refresh/infer_weights.mjs; it vanishes by itself when poe2db publishes a real weight.
   */
  readonly weightSource?: string;
}

export interface Mod {
  readonly id: string;
  readonly source: ModSource;
  readonly type: AffixType;
  /** Primary family-exclusion group: an item may hold at most one mod per family. Also the key the
   * poe2db weight join uses and the label the UI shows — keep it stable. */
  readonly family: string;
  /** Present only when a mod spans MORE than one exclusion group (e.g. a desecrated "+Str +Int" sits
   * in both Strength and Intelligence). `families[0]` === `family`. Read it via `familiesOf(mod)` in
   * pool.ts rather than directly — that helper is what makes single- and multi-family mods uniform. */
  readonly families?: readonly string[];
  /** Desecration boss pools are selected by tag (`DES_BOSS_TAG`, probability.ts) — solver data. */
  readonly tags: readonly string[];
  /**
   * This mod comes from an ALLOY, a Runes of Aldur currency, rather than from a Perfect Essence.
   *
   * Present only on `source: 'perfect_essence'` mods, and it changes nothing the solver does — the two
   * share a mechanic (poe2db marks both `Removes: true`), which is why they share a source. It exists
   * so the UI can name the currency correctly: an Alloy is "Sovereign Alloy", not "Perfect Essence of
   * Sovereign Alloy", and it is priced from an entirely different poe.ninja feed.
   */
  readonly alloy?: boolean;
  /**
   * This mod lands FRACTURED: the essence that forces it says so (Essence of the Breach, *"a new guaranteed
   * Fractured Crafted modifier"*, poe2db). Nothing ever removes it, and an item holding it takes no Forgemark.
   * Such a mod arrives no other way, so a held one is fractured too, whether or not it was marked.
   */
  readonly fractures?: true;
  /**
   * This modifier is unlocked by a socketed RUNE — the id of the one that offers it (`runes.ts`).
   *
   * Present only on mods from a `pools.rune` pool. Its `source` stays `'normal'`, and that is the
   * point: once the rune is in, an Exalt rolls it like any other modifier, so every planner must treat
   * it as ordinary. This marks it so the UI can say where it came from and offer it only while its
   * rune is chosen — exactly the split `alloy` makes for a currency whose mechanic is unchanged.
   */
  readonly rune?: string;
  /** Some tier of this mod carries an inferred weight (`Tier.weightSource`) — see `assumedWeightsFor`. */
  readonly weightsAssumed?: true;
  readonly text: string | null;
  /** Ascending by ilvl: tiers[0] = lowest ilvl (worst), tiers[last] = highest ilvl (best). */
  readonly tiers: readonly Tier[];
}

export interface Pool {
  readonly prefixes: readonly string[];
  readonly suffixes: readonly string[];
}

/**
 * How many modifiers of each kind an item on this base can hold.
 *
 * The game's defaults are three a side and ONE crafted modifier — 0.5.0's "items can only have 1
 * crafted modifier at a time", where crafted covers Essences, Perfect Essences and Alloys alike.
 * A socketed rune raises one of them (Astrid's Creativity a crafted modifier, Serle's Triumph a
 * suffix), which is why this belongs to the item rather than to a constant in the engine.
 */
export interface ItemLimits {
  readonly prefixes: number;
  readonly suffixes: number;
  readonly crafted: number;
  /**
   * What the item adds to the game's own count, a side: a Dusk Amulet's "+1 Prefix Modifier allowed, -1 Suffix
   * Modifier allowed", a socketed Serle's Triumph's "+1 Suffix". `prefixes` and `suffixes` above hold it already,
   * for a Rare; it is kept because the game applies it at every rarity (`sideLimit`, item.ts). Absent: none.
   */
  readonly change?: SlotChange;
}

export interface SlotChange { readonly prefixes: number; readonly suffixes: number }

/** Base names that share a row's modifiers but hold another number of them (`base_items.json`, `slotBases`). */
export interface SlotBases { readonly names: readonly string[]; readonly change: SlotChange }

export interface ItemBase {
  readonly id: string;
  /** The picker's caption for this row. Not a lookup key — see `bases`. */
  readonly name: string;
  /**
   * The concrete base names this row covers, as printed on an item: "Knightly Mitts", "Gold Ring".
   *
   * Needed to read an item somebody pasted or that was fetched for them, where all you are given is
   * the base's own name and you have to work back to which row of the picker it belongs to. `name`
   * cannot do that job: for 40 of the 52 shipped bases it is just the id repeated ("Gloves_str"),
   * and where it is a real list it is comma-joined for display rather than structured.
   *
   * OPTIONAL because a synthetic base in a test legitimately has no real-world name. The shipped data
   * must carry it for every base, which `dataIntegrity.test.ts` asserts — the type says "may be
   * absent", the test says "never absent in what we publish".
   */
  readonly bases?: readonly string[];
  readonly category: string;
  readonly pools: {
    readonly normal: Pool;
    readonly desecrated: Pool;
    readonly essence: Pool;
    /**
     * What a socketed "Can roll … modifiers" rune adds, by rune id — Thrud's Might's Destruction pool,
     * Kolr's Hunt's Marksman pool, and the four others (`apply_runes.mjs`).
     *
     * A MAP of pools rather than a pool, because which one applies depends on what the player has
     * socketed, and a base can take more than one (Gloves take two). `withRunes` merges the chosen
     * ones into `normal`, so no planner ever reads this directly. Absent where no rune fits the base.
     */
    readonly rune?: Readonly<Record<string, Pool>>;
  };
  /** Absent means the game's own limits — see `ItemLimits` and `limitsOf` (item.ts). */
  readonly limits?: ItemLimits;
  /**
   * Some mod in this base's pools carries an inferred weight. Every add's odds depend on the WHOLE
   * pool's total weight, so this — not just "my target is inferred" — is what makes a craft's odds
   * estimates. Read it through `assumedWeightsFor` (assumedWeights.ts).
   */
  readonly weightsAssumed?: true;
}

/** A parsed, indexed data snapshot for one patch. The engine takes this — it never does I/O. */
export interface PatchData {
  readonly patch: string;
  readonly mods: ReadonlyMap<string, Mod>;
  readonly bases: ReadonlyMap<string, ItemBase>;
  /**
   * Base ids this patch no longer has, each mapped to the class that replaced it (1.0.0 split `Shields_*`
   * into Tower Shields, Targes and Crest Shields). Data, not logic: `base_items.json` carries it, written
   * by the refresh from `tools/refresh/patch.mjs`. Read through `currentBaseId`.
   */
  readonly renamedBases?: ReadonlyMap<string, string>;
}

/**
 * The id a base goes by in THIS patch: itself where it still exists, its successor where the data says it
 * was renamed or split one-for-one, and `undefined` where it is gone with no successor. A share link or a
 * saved workspace holds ids from the build that made it, so this is what keeps an old link opening.
 */
export function currentBaseId(data: PatchData, id: string): string | undefined {
  if (data.bases.has(id)) return id;
  const next = data.renamedBases?.get(id);
  return next !== undefined && data.bases.has(next) ? next : undefined;
}

/** A modifier currently on an item, at a specific tier. */
export interface PlacedMod {
  readonly modId: string;
  readonly tierName: string;
  /** A fractured mod is locked on the item: it can never be removed and is excluded from the random-
   * removal pool of annul / chaos / essence (so those removal odds improve). Default false. */
  readonly fractured?: boolean;
  /**
   * This mod was placed by a Desecration.
   *
   * An item may carry one such mod, and while it does the Well of Souls will not touch the item again
   * — so removing or rerolling it is what frees the item to be desecrated. The flag belongs to the MOD,
   * not to the pool it came from: a bone that placed an ORDINARY mod marks it exactly the same way,
   * and that mod is then indistinguishable from an exalted one by inspection, which is why this has to
   * be told to the app rather than inferred. A desecrated-pool mod is treated as flagged regardless,
   * since a Desecration is the only way one reaches an item. Default false.
   */
  readonly desecrated?: boolean;
  /**
   * A THROWAWAY: a mod a plan rolls on purpose, "anything on this side", for the Perfect Essence or
   * Alloy right after it to remove. Which mod it is is unknown, so `modId` is a placeholder that names
   * nothing in the data — and nothing may resolve it. See `Throwaway` for why it never needs to be.
   */
  readonly throwaway?: true;
}

/**
 * A throwaway as a plan step names it: the placeholder id its mod carries on the item (what the
 * removing step's `remove` points at), and the side it lands on.
 *
 * It LIVES EXACTLY ONE STEP — `stepProbability` scores every other step 0 on an item holding one —
 * and that is what keeps a route's odds exact rather than approximate. The one step that sees it is
 * a Perfect Essence, whose removal odds count mods (`perfectEssenceProbability`), and whose own mod no
 * throwaway blocks: one that would (a mod of its family) is a miss (`for`). Which mod landed therefore
 * never changes a number, and after that step it is gone.
 */
export interface Throwaway {
  readonly id: string;
  readonly side: AffixType;
  /** The mod the Essence after it adds. Landing one of ITS family is no throwaway: the Essence could not add beside it. */
  readonly for: string;
}

/** Mutable item being crafted. Max 3 prefixes + 3 suffixes. */
export interface ItemState {
  readonly base: ItemBase;
  /** Item level — gates which tiers can roll. Defaults to 100 (matches the Java engine default). */
  readonly level: number;
  readonly rarity: Rarity;
  readonly prefixes: readonly PlacedMod[];
  readonly suffixes: readonly PlacedMod[];
  /** Whether the item currently carries a desecrated mod (gates the Omen of Light). Default false. */
  readonly desecrated?: boolean;
}

/**
 * The category of the Precursor Tablets (tools/refresh/apply_tablets.mjs). A tablet is an item in every
 * sense the engine has — pools, limits, orbs — so nothing in the solvers branches on it; what differs is
 * which bone fits it (none) and which tab crafts it (its own). Read this rather than the string.
 */
export const TABLET_CATEGORY = 'Tablets';

/** Currency strength — restricts rolls to higher-ilvl tiers (Greater/Perfect orbs). */
export type CurrencyTier = 'base' | 'greater' | 'perfect';

/** The orbs sold at Greater and Perfect strength, where the strength sets a minimum modifier level. */
export type StrengthCurrency = 'transmute' | 'augment' | 'regal' | 'exalt';

/**
 * Minimum modifier level each orb strength imposes — PER CURRENCY, because the ladders differ.
 *
 *   • Regal and Exalted: Greater 35, Perfect 50 (ExaltAndRegalProbability.java).
 *   • Transmutation and Augmentation: Greater **55**, Perfect **70** — "guaranteeing 1 modifier with
 *     minimum modifier level of 70. Augmentation is the same" and "for greater both are minimum modifier
 *     level of 55" (the user, 2026-09-10). One shared table used to give them the Exalt's ladder, which
 *     let them land tiers they cannot.
 */
export const CURRENCY_FLOOR: Record<StrengthCurrency, Record<CurrencyTier, number>> = {
  transmute: { base: 0, greater: 55, perfect: 70 },
  augment: { base: 0, greater: 55, perfect: 70 },
  regal: { base: 0, greater: 35, perfect: 50 },
  exalt: { base: 0, greater: 35, perfect: 50 },
};

/**
 * Minimum modifier level a Forgemark's grade imposes on what its reveal rolls — poe2db `/us/Forgemarks`:
 * Greater *"Minimum Modifier Level of 35"*, Perfect *"50"* (2026-12-19). The Regal/Exalt ladder, but its own
 * table: a Forgemark is not an orb, and a shared table is how Transmutation once took the Exalt's floors.
 */
export const FORGEMARK_FLOOR: Record<CurrencyTier, number> = { base: 0, greater: 35, perfect: 50 };

/**
 * The highest item level a Forgemark's grade works on. The basic one stops at 64, as a Gnawed bone does; Greater and
 * Perfect have no limit (the maintainer, 2026-12-23, with six guides; poe2db's item page does not show it).
 */
export const FORGEMARK_MAX_LEVEL: Record<CurrencyTier, number> = { base: 64, greater: Infinity, perfect: Infinity };

/** Which Forgemark material a base takes — Iron, Hide or Gold (`FORGEMARK_BY_CATEGORY`, probability.ts). */
export type ForgemarkMaterial = 'iron' | 'hide' | 'gold';
