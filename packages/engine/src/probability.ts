import type { AffixType, CurrencyTier, ForgemarkMaterial, ItemBase, ItemState, Mod, PatchData, PlacedMod } from './types.ts';
import { CURRENCY_FLOOR, FORGEMARK_FLOOR, FORGEMARK_MAX_LEVEL, TABLET_CATEGORY } from './types.ts';
import { CRAFTED_SOURCES, excluded, familiesOf, familyAvailable, itemFamilies, modTierWeight, poolTotalWeight, resolveMod } from './pool.ts';
import { limitsOf, prefixCount, prefixesFull, slotLimitsOf, suffixCount, suffixesFull, whiteItem } from './item.ts';

export interface AddAffixOptions {
  /** Currency-strength floor ilvl. Default 0 (base). */
  floor?: number;
  /** Only the desired tier and better (higher ilvl). Index into mod.tiers. Default 0 (any tier). */
  minTierIndex?: number;
  /** Omen constraint: restrict the roll to one side (Sinistral = prefix, Dextral = suffix). */
  constrainTo?: AffixType;
  /**
   * Families already on the item, excluded from the denominator (real-game family exclusion, D6).
   * Omit for the Java-parity denominator (no exclusion). The currency wrappers set this from the item.
   */
  occupiedFamilies?: ReadonlySet<string>;
  /**
   * Max mods per side for the slot-branch, overriding BOTH sides — the Magic 1+1 rung (D2), which is
   * the only caller that needs it. Absent means the ITEM's own limits (`limitsOf`), which a socketed
   * rune may have raised on one side, so a Rare's cap is never written down here.
   */
  slotLimit?: number;
}

/**
 * Analytic probability that adding one random affix yields `desiredModId`.
 * Faithful port of `ExaltAndRegalProbability.NormalCompute` (shared by transmute/aug/regal/exalt):
 *
 *   numerator   = summed weight of the desired mod's eligible tiers
 *   denominator = total eligible weight of the pool(s) the roll draws from, per the slot state
 *
 * The caller is responsible for legality (family available, correct rarity/slots) — this only does
 * the weight-pool math, exactly as the Java routine does.
 */
export function addAffixProbability(data: PatchData, item: ItemState, desiredModId: string, opts: AddAffixOptions = {}): number {
  return addAffixProbabilityFromPools(
    data, item, desiredModId, item.base.pools.normal.prefixes, item.base.pools.normal.suffixes, opts,
  );
}

/**
 * Shared slot-branch weight-pool math, parameterised by the prefix/suffix id-pools it draws from.
 * `addAffixProbability` passes the base's normal pools; desecration passes normal ∪ desecrated.
 */
function addAffixProbabilityFromPools(
  data: PatchData, item: ItemState, desiredModId: string,
  prefixPool: readonly string[], suffixPool: readonly string[], opts: AddAffixOptions = {},
): number {
  const mod = resolveMod(data, desiredModId);
  const floor = opts.floor ?? 0;
  const cap = item.level;
  const constrainTo = opts.constrainTo;

  // A one-sided omen can't produce a mod of the other side.
  if (constrainTo !== undefined && mod.type !== constrainTo) return 0;

  const weight = modTierWeight(mod, floor, cap, opts.minTierIndex ?? 0);
  if (weight === 0) return 0;

  const usePrefixes = constrainTo !== 'suffix';
  const useSuffixes = constrainTo !== 'prefix';
  const exclude = opts.occupiedFamilies;
  const totalPrefix = usePrefixes ? poolTotalWeight(data, prefixPool, floor, cap, exclude) : 0;
  const totalSuffix = useSuffixes ? poolTotalWeight(data, suffixPool, floor, cap, exclude) : 0;

  // Per SIDE, since a rune can raise one of them (Serle's Triumph allows a fourth suffix). A given
  // `slotLimit` still overrides both, which is how the Magic rung is enforced.
  const limits = limitsOf(item.base);
  const limP = opts.slotLimit ?? limits.prefixes;
  const limS = opts.slotLimit ?? limits.suffixes;
  const pf = prefixCount(item);
  const sf = suffixCount(item);
  const hasPrefixes = usePrefixes && totalPrefix > 0;
  const hasSuffixes = useSuffixes && totalSuffix > 0;

  // Both sides open → draw from the combined pool.
  if (pf < limP && sf < limS && hasPrefixes && hasSuffixes) {
    return weight / (totalPrefix + totalSuffix);
  }
  // Only prefixes reachable (suffixes full or unavailable).
  if (mod.type === 'prefix' && pf < limP && hasPrefixes && (sf >= limS || !hasSuffixes)) {
    return weight / totalPrefix;
  }
  // Only suffixes reachable.
  if (mod.type === 'suffix' && sf < limS && hasSuffixes && (pf >= limP || !hasPrefixes)) {
    return weight / totalSuffix;
  }
  return 0;
}

/** Currencies that add one random NORMAL-pool affix — they share the same weight-pool math and
 *  differ only in the item rarity they act on. */
export type NormalAddCurrency = 'transmute' | 'augment' | 'regal' | 'exalt';

/** Rarity a currency legally acts on (transmute white, aug/regal magic, exalt rare). */
const VALID_RARITY: Record<NormalAddCurrency, ReadonlySet<ItemState['rarity']>> = {
  transmute: new Set(['normal']),
  augment: new Set(['magic']),
  regal: new Set(['magic']),
  exalt: new Set(['rare']),
};

/**
 * The rarity a currency LEAVES the item at, which is what decides how many mods a side can hold (D2,
 * magic = 1+1): transmute/augment leave it Magic, one per side; regal/exalt leave it Rare, where the
 * cap is the ITEM's own (`limitsOf`, which a socketed rune may have raised). So augment on a 1-prefix
 * Magic item can only add a suffix, while regal — which converts to Rare — may add either.
 */
const RESULT_RARITY: Record<NormalAddCurrency, 'magic' | 'rare'> = {
  transmute: 'magic', augment: 'magic', regal: 'rare', exalt: 'rare',
};

export interface CurrencyOptions {
  /** Orb strength (raises the tier floor). Default 'base'. */
  currencyTier?: CurrencyTier;
  /** Desired tier or better. Default 0 (any tier of the mod). */
  minTierIndex?: number;
  /** Omen: 'prefix' (Sinistral) or 'suffix' (Dextral). */
  constrainTo?: AffixType;
}

/**
 * Probability that `currency` adds `desiredModId` to `item`, 0 if the move is illegal: wrong rarity,
 * mod not a normal-pool mod of the base, its family already present, or its side is full. Legal
 * cases defer to the shared `addAffixProbability` (the Java NormalCompute math).
 */
export function addNormalAffixProbability(
  data: PatchData, item: ItemState, currency: NormalAddCurrency, desiredModId: string, opts: CurrencyOptions = {},
): number {
  if (!VALID_RARITY[currency].has(item.rarity)) return 0;
  const mod = data.mods.get(desiredModId);
  if (!mod || mod.source !== 'normal') return 0;
  const pool = item.base.pools.normal;
  if (!pool.prefixes.includes(desiredModId) && !pool.suffixes.includes(desiredModId)) return 0;
  if (!familyAvailable(data, item, mod)) return 0;
  const magicResult = RESULT_RARITY[currency] === 'magic';
  const limits = limitsOf(item.base);
  const sideLimit = magicResult ? 1 : mod.type === 'prefix' ? limits.prefixes : limits.suffixes;
  if (mod.type === 'prefix' && item.prefixes.length >= sideLimit) return 0;
  if (mod.type === 'suffix' && item.suffixes.length >= sideLimit) return 0;

  const addOpts: AddAffixOptions = {
    floor: CURRENCY_FLOOR[currency][opts.currencyTier ?? 'base'],
    occupiedFamilies: itemFamilies(data, item), // real-game family exclusion (D6)
    // The Magic rung is the override (D2); a Rare result lets the math read the item's own limits.
    ...(magicResult ? { slotLimit: 1 } : {}),
  };
  if (opts.minTierIndex !== undefined) addOpts.minTierIndex = opts.minTierIndex;
  if (opts.constrainTo !== undefined) addOpts.constrainTo = opts.constrainTo;
  return addAffixProbability(data, item, desiredModId, addOpts);
}

export interface TransmuteOptions extends CurrencyOptions {
  /** Item level (tier ilvl cap). Default 100. */
  level?: number;
}

/** Transmutation orb on a white `base` → one random normal affix (both slots open). */
export function transmuteProbability(data: PatchData, base: ItemBase, desiredModId: string, opts: TransmuteOptions = {}): number {
  return addNormalAffixProbability(data, whiteItem(base, opts.level ?? 100), 'transmute', desiredModId, opts);
}

/** Augmentation orb on a magic `item` → fills its open affix slot from the normal pool. */
export function augmentationProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'augment', desiredModId, opts);
}

/** Regal orb on a magic `item` (→ rare) → adds one normal affix. */
export function regalProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'regal', desiredModId, opts);
}

/** Exalted orb on a rare `item` → adds one normal affix to an open slot. */
export function exaltProbability(data: PatchData, item: ItemState, desiredModId: string, opts: CurrencyOptions = {}): number {
  return addNormalAffixProbability(data, item, 'exalt', desiredModId, opts);
}

/**
 * Probability that `currency` — a Regal on a Magic item, an Exalt on a Rare — lands ANY modifier on
 * `side`: a throwaway (`Throwaway`, types.ts), rolled for the Perfect Essence after it to remove.
 *
 * The sum of the per-mod chances over that side's pool, so every rule an ordinary add obeys holds here
 * by construction rather than by copy: the rarity the orb acts on, the Magic 1+1 rung, the orb's ilvl
 * floor, the item-level cap, a side omen, and the families already on the item (D6). With the side's
 * own Exaltation omen it is exactly 1 wherever that side has room.
 *
 * Every modifier on the side counts, a target's included, and at any tier: the next step removes the
 * throwaway whatever it turned out to be, so neither which mod nor how well it rolled can matter. All but
 * one kind: a mod of the family that Essence adds (`forMod`) would keep the Essence off the item.
 */
export function throwawayProbability(
  data: PatchData, item: ItemState, currency: 'regal' | 'exalt', side: AffixType, forMod: string,
  opts: Pick<CurrencyOptions, 'currencyTier' | 'constrainTo'> = {},
): number {
  const pool = side === 'prefix' ? item.base.pools.normal.prefixes : item.base.pools.normal.suffixes;
  const kept = new Set(familiesOf(resolveMod(data, forMod)));
  let p = 0;
  for (const id of pool) if (!excluded(resolveMod(data, id), kept)) p += addNormalAffixProbability(data, item, currency, id, opts);
  return p;
}

/** Annulment omen: none (any mod), sinistral (prefix only), dextral (suffix only), light (desecrated). */
export type AnnulOmen = 'none' | 'sinistral' | 'dextral' | 'light';

/**
 * Omens that change what a CHAOS ORB removes.
 *
 * `whittling` is the Omen of Whittling, and it is a CHAOS omen — not an Annulment one. Traced to
 * poe2db 2026-09-02: *"your next Chaos Orb will remove the lowest level modifier"*, internal id
 * `OmenOnChaosLowestLevelMod`. Worth stating because it is easy to assume otherwise from how players
 * describe the slam-and-clean loop, and TODO 12 specified it as an Annulment omen throughout.
 *
 * **"Lowest LEVEL", not "lowest tier".** The distinction is not pedantry: tier numbers are per-mod and
 * not comparable across mods (a T5 of a five-tier mod is its worst roll; a T5 of a ten-tier mod is
 * mid-range), so "lowest tier" would have no well-defined meaning on an item carrying both. Item
 * level is one scale for every mod on the item, and every tier already carries its `ilvl`.
 *
 * `sinistral` / `dextral` are the Omens of Sinistral / Dextral Erasure. Traced to poe2db 2026-12-10:
 * *"While this item is active in your inventory your next Chaos Orb will remove only prefix
 * modifiers"* (`Metadata/Items/Currency/OmenOnChaosPrefix`) and *"...only suffix modifiers"*
 * (`Metadata/Items/Currency/OmenOnChaosSuffix`). The text names the side and nothing else. Three
 * things it does not say are RULINGS here, not game rules (docs/copy-audit.md):
 *   - the removal is UNIFORM among the non-fractured mods of that side (as a Sinistral/Dextral
 *     Annulment is; the fractured exclusion is the engine-wide one);
 *   - `whittling-sinistral` / `whittling-dextral` (both omens on one Chaos Orb) remove the lowest-LEVEL
 *     mod OF THAT SIDE, ties uniform. poe2db says nothing about the two stacking;
 *   - a side with no removable mod: the orb has no outcome here (every removal probability is 0).
 *     What the game does (refuse, or waste the orb) is untraced, so a planner must not offer the step.
 *
 * The `constrainTo` field on a chaos step is a different thing: it tunes what the step ADDS.
 */
export type ChaosOmen = 'none' | 'whittling' | 'sinistral' | 'dextral' | 'whittling-sinistral' | 'whittling-dextral';

/**
 * The modifiers an Omen of Whittling would consider "lowest level" on this item.
 *
 * Returns every removable mod tied at the minimum tier ilvl, so a caller can price the tie. A
 * FRACTURED mod is excluded, as it is from every other removal pool — it cannot be taken.
 *
 * A placed mod's level is the ilvl of the TIER IT WAS ROLLED AT, which is why `addMod` had to start
 * honouring a step's `minTierIndex` before this could mean anything: while every mid-plan add landed
 * at tier 0 — the lowest ilvl a mod has — everything a plan added tied for lowest.
 */
export function lowestLevelMods(data: PatchData, item: ItemState, side?: AffixType): string[] {
  // With `side` (an Erasure omen stacked on Whittling — a ruling, see `ChaosOmen`) only that side's
  // mods compete for "lowest".
  const sideMods = side === 'prefix' ? item.prefixes : side === 'suffix' ? item.suffixes : [...item.prefixes, ...item.suffixes];
  const placed = sideMods.filter((p) => !p.fractured);
  const levelOf = (p: PlacedMod): number => {
    const mod = data.mods.get(p.modId);
    const tier = mod?.tiers.find((t) => t.name === p.tierName);
    // An unresolvable tier falls back to the mod's lowest, which is the conservative reading: it can
    // only make the mod look MORE likely to be whittled, never less.
    return tier?.ilvl ?? mod?.tiers[0]?.ilvl ?? 0;
  };
  if (placed.length === 0) return [];
  const min = Math.min(...placed.map(levelOf));
  return placed.filter((p) => levelOf(p) === min).map((p) => p.modId);
}

/**
 * Probability that an Orb of Annulment removes the mod `targetModId` currently on `item`.
 * Faithful port of `AnnulProbability.ComputePercentageAnnul` — annul removes a uniformly random mod:
 *   none      → 1 / (total mods)
 *   sinistral → 1 / (prefixes)   for a prefix,  else 0
 *   dextral   → 1 / (suffixes)   for a suffix,  else 0
 *   light     → 1 if the target is a desecrated mod on a desecrated item, else 0
 * Returns 0 if the target isn't on the item.
 */
export function annulProbability(data: PatchData, item: ItemState, targetModId: string, opts: { omen?: AnnulOmen } = {}): number {
  const onPrefix = item.prefixes.some((p) => p.modId === targetModId);
  const onSuffix = item.suffixes.some((p) => p.modId === targetModId);
  if (!onPrefix && !onSuffix) return 0;
  // A fractured mod is locked — it can't be the one annulled, and it's excluded from the removal pool
  // (so removing any OTHER mod is likelier). Only non-fractured mods are removal candidates.
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === targetModId);
  if (placed?.fractured) return 0;

  const pf = item.prefixes.filter((p) => !p.fractured).length;
  const sf = item.suffixes.filter((p) => !p.fractured).length;
  switch (opts.omen ?? 'none') {
    case 'none': return pf + sf > 0 ? 1 / (pf + sf) : 0;
    case 'sinistral': return onPrefix && pf > 0 ? 1 / pf : 0;
    case 'dextral': return onSuffix && sf > 0 ? 1 / sf : 0;
    case 'light': {
      // The flag is the MOD's: an ordinary mod a bone placed is the item's desecrated one too, as the true
      // cost's Light removes it (`lightOutcomes`).
      const mod = data.mods.get(targetModId);
      return placed?.desecrated === true || (item.desecrated === true && mod?.source === 'desecrated') ? 1 : 0;
    }
  }
}

/** Remove the first placed mod matching `modId` (prefixes then suffixes), keeping rarity/level. */
function removeFromItem(item: ItemState, modId: string): ItemState {
  const drop = (arr: readonly PlacedMod[]): PlacedMod[] => {
    const i = arr.findIndex((p) => p.modId === modId);
    return i < 0 ? [...arr] : [...arr.slice(0, i), ...arr.slice(i + 1)];
  };
  const inPrefix = item.prefixes.some((p) => p.modId === modId);
  return { ...item, prefixes: inPrefix ? drop(item.prefixes) : [...item.prefixes], suffixes: inPrefix ? [...item.suffixes] : drop(item.suffixes) };
}

/**
 * Chaos Orb (PoE2): on a **Rare** item, remove one **uniformly-random** existing mod and add one new
 * **weighted** mod. The probability of the specific swap "remove `removeModId`, add `addModId`" factors
 * cleanly into P(remove it) × P(add it):
 *   • removal = a no-omen Annulment → 1 / (total mods on the item), 0 if the mod isn't there;
 *   • add     = an Exalt on the freed item → weighted, any open side (the add is NOT tied to the removed
 *     mod's side — a removed suffix can be replaced by a prefix), family-excluding the mods that remain.
 * `opts` tune the add (orb tier, tier target).
 *
 * With an **Omen of Whittling** the removal stops being uniform and becomes the lowest-LEVEL modifier
 * — see `ChaosOmen`. The add is untouched by the omen, so the factorisation still holds and only the
 * first factor changes.
 */
export function chaosProbability(
  data: PatchData, item: ItemState, removeModId: string, addModId: string,
  opts: CurrencyOptions & { omen?: ChaosOmen } = {},
): number {
  if (item.rarity !== 'rare') return 0; // Chaos Orbs act on Rare items
  const removeP = chaosRemovalProbability(data, item, removeModId, opts.omen ?? 'none');
  if (removeP === 0) return 0;
  return removeP * exaltProbability(data, removeFromItem(item, removeModId), addModId, opts);
}

/**
 * P(a Chaos Orb removes `removeModId`), which is the only factor an omen touches.
 *
 * Without an omen this is a no-omen Annulment: uniform over the removable mods. With Whittling the
 * game takes the lowest-level modifier, so the target is taken iff it IS that modifier.
 *
 * **The tie is the one untraced piece, and is modelled by RULING rather than by evidence.** Where
 * several mods share the lowest level, poe2db's text ("will remove the lowest level modifier") does
 * not say which the game picks. Uniform among the tied is modelled — 50/50 on two, 1/k on k — which
 * the user chose on 2026-09-02 and which matches every other pick-among-equals in this engine (an
 * unomened Annulment, a boss-omened Desecration). Note what that is and is not: a decision to model
 * it this way, NOT an observation of the game. It stays on docs/validation.md's deferred list until
 * someone sees a tie resolve in play. It is also the conservative direction for the common
 * case: a plan that whittles junk off gets a LOWER probability than a deterministic tiebreak in its
 * favour would give it, so the model cannot flatter such a plan.
 */
export function chaosRemovalProbability(
  data: PatchData, item: ItemState, removeModId: string, omen: ChaosOmen = 'none',
): number {
  const side: AffixType | undefined = omen === 'sinistral' || omen === 'whittling-sinistral' ? 'prefix'
    : omen === 'dextral' || omen === 'whittling-dextral' ? 'suffix' : undefined;
  const whittles = omen === 'whittling' || omen === 'whittling-sinistral' || omen === 'whittling-dextral';
  if (!whittles) {
    // No omen, or an Erasure alone: uniform over the removable mods of the side (a side omen's
    // Annulment arithmetic is the same — fractured excluded, 0 when the side is empty).
    return annulProbability(data, item, removeModId, { omen: side === 'prefix' ? 'sinistral' : side === 'suffix' ? 'dextral' : 'none' });
  }
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === removeModId);
  if (!placed || placed.fractured === true) return 0;
  const lowest = lowestLevelMods(data, item, side);
  return lowest.includes(removeModId) ? 1 / lowest.length : 0;
}

/** Number of modifiers an Orb of Alchemy rolls onto a white item (PoE2: fixed at 4). */
export const ALCHEMY_MOD_COUNT = 4;

/** Number of modifiers an Omen of Greater Exaltation makes an Exalted Orb add (PoE2: fixed at 2). */
export const GREATER_EXALT_MOD_COUNT = 2;

/** A mod a multi-draw currency must land, and the tier it must land at or above. */
export interface DrawTarget {
  readonly modId: string;
  /** Index into `mod.tiers`; the draw counts only at this tier or better. Default 0 (any tier). */
  readonly minTierIndex?: number;
}

/**
 * P(every one of `targets` lands) when a currency rolls `draws` modifiers onto `item` at once.
 *
 * ONE recursion, two currencies. An Orb of Alchemy is four draws onto a white base; an Exalted Orb
 * under an Omen of Greater Exaltation is two draws onto the Rare you hold. The mechanics are the
 * same underneath — sequential weighted draws from the normal pool, where each draw shrinks the pool
 * it came from (the mod's families are now occupied) and can close a side (three per side on a Rare)
 * — and the differences are all parameters: how many draws, what the item already carries, and the
 * ilvl floor the orb's strength imposes. Writing it twice is how two currencies come to disagree
 * about family exclusion, so they share it.
 *
 * Exact, not sampled: the recursion enumerates the draw orders and sums them, which is why the
 * caller never has to say which mod lands first.
 *
 * **A target that lands at too LOW a tier is a failure, not a retry.** Its family is occupied, so the
 * craft can no longer reach the tier it asked for — the branch contributes 0. That is why a needed
 * mod advances only on its at-or-above-tier weight (`good`) while every mod, needed or not, occupies
 * its family on its FULL weight (`w`). Alchemy passes no tier requirements, where the two coincide.
 */
function multiDrawProbability(
  data: PatchData, item: ItemState, targets: readonly DrawTarget[], draws: number,
  opts: { floor?: number } = {},
): number {
  const floor = opts.floor ?? 0;
  // The ITEM's per-side limits, not a constant: a socketed rune can allow a fourth suffix, and a side
  // that is full stops being offered for the rest of the draw.
  const limits = slotLimitsOf(item);
  const cap = item.level;
  const need = new Set(targets.map((t) => t.modId));
  if (need.size === 0 || need.size !== targets.length || need.size > draws) return 0;

  // Families already on the item are unreachable for the whole roll — the same D6 exclusion every
  // single-draw currency applies, only here it also has to hold BETWEEN the draws.
  const held = itemFamilies(data, item);
  const goodOf = new Map(targets.map((t) => [t.modId, t.minTierIndex ?? 0]));
  const build = (ids: readonly string[], side: AffixType) =>
    ids.map((id) => {
      const m = resolveMod(data, id);
      return {
        id, side, families: familiesOf(m),
        w: modTierWeight(m, floor, cap, 0),
        good: modTierWeight(m, floor, cap, goodOf.get(id) ?? 0),
      };
    }).filter((x) => x.w > 0 && !x.families.some((f) => held.has(f)));
  const pre = build(item.base.pools.normal.prefixes, 'prefix');
  const suf = build(item.base.pools.normal.suffixes, 'suffix');
  const reachable = new Map([...pre, ...suf].map((x) => [x.id, x]));
  for (const t of need) if ((reachable.get(t)?.good ?? 0) <= 0) return 0;

  const occupied = new Set<string>();
  const f = (left: number, pf: number, sf: number): number => {
    if (need.size === 0) return 1;      // every target already landed
    if (left < need.size) return 0;     // too few draws left to catch them all
    const pool = [...(pf < limits.prefixes ? pre : []), ...(sf < limits.suffixes ? suf : [])]
      .filter((x) => !x.families.some((fam) => occupied.has(fam)));
    let total = 0;
    for (const x of pool) total += x.w;
    if (total === 0) return 0;
    let p = 0;
    for (const x of pool) {
      // A mod occupies ALL of its families for the rest of this branch, not just the primary one.
      const added = x.families.filter((fam) => !occupied.has(fam));
      for (const fam of added) occupied.add(fam);
      const wasNeeded = need.delete(x.id); // true iff x was a still-needed target
      // A needed mod only advances the craft on its at-or-above-tier mass; the rest of its weight is
      // a branch where the family is spent on a roll too low to accept, which can never recover.
      const w = wasNeeded ? x.good : x.w;
      if (w > 0) p += (w / total) * f(left - 1, x.side === 'prefix' ? pf + 1 : pf, x.side === 'suffix' ? sf + 1 : sf);
      if (wasNeeded) need.add(x.id);
      for (const fam of added) occupied.delete(fam);
    }
    return p;
  };
  return f(draws, prefixCount(item), suffixCount(item));
}

/**
 * Orb of Alchemy (PoE2): a white item becomes Rare with 4 modifiers rolled at once — equivalent to 4
 * sequential weighted draws from the normal pool without replacement (family-excluded, max 3 per side,
 * random side). Returns P(all of `targetModIds` land among the 4). Exact via recursion over the draws
 * (each level's pool shrinks as families fill and a side caps out); "any tier" targets for now. 0 if a
 * target is off-pool, if there are >4 targets, or if the targets can't co-exist (shared family / side).
 */
export function alchemyProbability(
  data: PatchData, base: ItemBase, targetModIds: readonly string[], opts: { level?: number } = {},
): number {
  if (new Set(targetModIds).size !== targetModIds.length) return 0;
  return multiDrawProbability(
    data, whiteItem(base, opts.level ?? 100), targetModIds.map((modId) => ({ modId })), ALCHEMY_MOD_COUNT,
  );
}

/**
 * Omen of Greater Exaltation: **"your next Exalted Orb will add two random modifiers"** — traced to
 * poe2db 2026-09-02, internal id `OmenOnExaltAddTwoMods`. Returns P(both `targets` land on this one
 * orb, in either order).
 *
 * NOT a lever on the Exalt step, and `levers.test.ts` is what enforces that: a lever may change a
 * step's odds and price and nothing else, while this leaves a DIFFERENT item behind. So it is its own
 * step, enumerated where the orderings are.
 *
 * `currencyTier` is the strength of the orb the omen is spent on. That a Greater or Perfect Exalted
 * Orb can carry the omen is the user's ruling (2026-09-02) rather than something the item text
 * settles — "your next Exalted Orb" against a Greater Exalted Orb that is its own BaseType
 * (`CurrencyAddModToRare2`). Recorded in docs/validation.md as a ruling, not an observation.
 *
 * Returns 0 for anything the game refuses: a non-Rare item, fewer than two free slots, a target
 * outside the base's normal pool, a family already on the item, and two targets of one family.
 * The **one open slot** case is deliberately unmodelled — see `GREATER_EXALT_MOD_COUNT`'s caller in
 * plan.ts.
 */
export function greaterExaltProbability(
  data: PatchData, item: ItemState, targets: readonly DrawTarget[], opts: CurrencyOptions = {},
): number {
  if (item.rarity !== 'rare' || targets.length !== GREATER_EXALT_MOD_COUNT) return 0;
  // On an item with only ONE free slot this returns 0, and the recursion is what says so rather than
  // a guard here: the second draw finds both sides capped and the branch dies. An explicit
  // `free < 2` check was written first and DELETED — no mutation could distinguish it, which is the
  // project's standing test for a branch that is not really there. What the game does with a
  // half-spendable omen is untraced, and the move is dominated wherever it would be legal (it can
  // only land what a plain Exalt lands, with the omen's price on top), so nothing here claims it.
  for (const t of targets) {
    const mod = data.mods.get(t.modId);
    if (!mod || mod.source !== 'normal') return 0;
  }
  return multiDrawProbability(data, item, targets, GREATER_EXALT_MOD_COUNT, {
    floor: CURRENCY_FLOOR.exalt[opts.currencyTier ?? 'base'],
  });
}

/**
 * Forgemarks (Conquerors of Wraeclast): mark `marks` — modifiers on the item, chosen by the player — then
 * reveal them all at once. Returns P(every one of `targets` is among what the reveal rolls, each at or
 * above its tier). See engineering-notes "Game mechanics: Forgemarks" for where each rule comes from.
 *
 * A reveal is `marks.length` draws onto the item WITHOUT the marked mods (a mark holds its slot until then,
 * and the reveal fills it), from the normal pool at the grade's floor (`FORGEMARK_FLOOR`) — the very
 * recursion Alchemy and the Greater Exaltation omen use, so a revealed mod lands on either side while that
 * side has room and never repeats a family. A mod a mark REPLACED is off the item by then, so its family
 * CAN come back (the maintainer's ruling, 2026-12-21, reversing the 2026-12-19 one that kept it out).
 *
 * What it reveals is fractured — `applyStep` (plan.ts) leaves it so; the odds do not depend on that.
 *
 * 0 for whatever the game or the rulings refuse (`forgemarkRefusal`). A THROWAWAY can be marked: it leaves the
 * item before the reveal, so its unknown family never enters the draw.
 */
export function forgemarkProbability(
  data: PatchData, item: ItemState, marks: readonly string[], targets: readonly DrawTarget[], opts: CurrencyOptions = {},
): number {
  if (forgemarkRefusal(data, item, marks, opts.currencyTier) !== undefined) return 0;
  for (const t of targets) {
    const mod = data.mods.get(t.modId);
    if (!mod || mod.source !== 'normal') return 0;
  }
  return multiDrawProbability(data, revealedOnto(item, marks), targets, marks.length, {
    floor: FORGEMARK_FLOOR[opts.currencyTier ?? 'base'],
  });
}

/**
 * Why the game refuses a mark, or `undefined` where it takes it. The item's own reasons come first, so they can
 * be asked before anything is marked (an empty `marks` then answers `no-mark`).
 */
export type ForgemarkRefusal =
  | 'material'    // no Forgemark fits this base
  | 'rarity'      // Normal: nothing on it to mark
  | 'fractured'   // already holds a fractured modifier
  | 'item-level'  // above the grade's item level (`FORGEMARK_MAX_LEVEL`)
  | 'no-mark'
  | 'bad-mark';   // not on the item, or named twice

export function forgemarkRefusal(
  data: PatchData, item: ItemState, marks: readonly string[], tier: CurrencyTier = 'base',
): ForgemarkRefusal | undefined {
  if (forgemarkMaterialFor(item.base.category) === undefined) return 'material';
  if (item.rarity === 'normal') return 'rarity'; // Magic or Rare (the maintainer, 2026-12-26)
  const placed = [...item.prefixes, ...item.suffixes];
  if (placed.some((p) => p.fractured === true)) return 'fractured';
  if (item.level > FORGEMARK_MAX_LEVEL[tier]) return 'item-level';
  if (marks.length === 0) return 'no-mark';
  if (new Set(marks).size !== marks.length) return 'bad-mark';
  // A desecrated modifier takes a mark like any other (the maintainer, 2026-12-24, reversing 2026-12-19).
  if (marks.some((id) => !placed.some((p) => p.modId === id))) return 'bad-mark';
  return undefined;
}

/** The item a reveal draws onto: the marked modifiers gone, so their families are back in the draw. */
export function revealedOnto(item: ItemState, marks: readonly string[]): ItemState {
  const marked = new Set(marks);
  const keep = (arr: readonly PlacedMod[]): PlacedMod[] => arr.filter((p) => !marked.has(p.modId));
  return { ...item, prefixes: keep(item.prefixes), suffixes: keep(item.suffixes) };
}

/** Essence omen: none (any mod removed), sinistral (prefix-only removal), dextral (suffix-only removal). */
export type EssenceOmen = 'none' | 'sinistral' | 'dextral';

/**
 * Probability that a **perfect essence** removes the specific mod `removedModId`.
 * A perfect essence adds its guaranteed mod (of slot `essenceType`, deterministic — see
 * `essenceForcedProbability`) while removing one random existing mod; this is that random-remove
 * component. Faithful port of `EssenceProbability.ComputePercentageEssence` (pf/sf = prefix/suffix
 * counts *before* the essence):
 *
 *   none      → when the essence's own side is FULL, 1/pf (prefix essence) or 1/sf, and 0 for a mod on the
 *               other side (ruling 2026-12-21 — not in the Java port);
 *               1/pf if the essence adds a prefix and the item has no suffixes (sf===0, pf!==0);
 *               1/sf symmetrically for a suffix essence with no prefixes; otherwise 1/(pf+sf)
 *   sinistral → 1/pf, but 0 unless the removed mod is a prefix
 *   dextral   → 1/sf, but 0 unless the removed mod is a suffix
 *
 * Returns 0 if `removedModId` isn't on the item.
 */
export function perfectEssenceProbability(
  data: PatchData,
  item: ItemState,
  essenceType: AffixType,
  removedModId: string,
  opts: { omen?: EssenceOmen } = {},
): number {
  const onPrefix = item.prefixes.some((p) => p.modId === removedModId);
  const onSuffix = item.suffixes.some((p) => p.modId === removedModId);
  if (!onPrefix && !onSuffix) return 0;
  // Fractured mods are locked: never the one removed, and out of the removal pool (see annulProbability).
  const placed = [...item.prefixes, ...item.suffixes].find((p) => p.modId === removedModId);
  if (placed?.fractured) return 0;

  const pf = item.prefixes.filter((p) => !p.fractured).length;
  const sf = item.suffixes.filter((p) => !p.fractured).length;
  switch (opts.omen ?? 'none') {
    case 'none': {
      // A FULL add side: the essence can only make room there, so it removes from that side alone,
      // uniformly among its removable mods (the maintainer's ruling, 2026-12-21; the item text says only
      // "Removes a random modifier"). This is what lets an Alloy take the one desecrated prefix off an item
      // whose other two prefixes are fractured — certain, where the uniform draw below would say 1/(pf+sf).
      const lim = limitsOf(item.base);
      const addFull = essenceType === 'prefix' ? item.prefixes.length >= lim.prefixes : item.suffixes.length >= lim.suffixes;
      if (addFull) {
        const onAdd = essenceType === 'prefix' ? onPrefix : onSuffix;
        const n = essenceType === 'prefix' ? pf : sf;
        return onAdd && n > 0 ? 1 / n : 0;
      }
      if (essenceType === 'prefix' && sf === 0 && pf !== 0) return 1 / pf;
      if (essenceType === 'suffix' && pf === 0 && sf !== 0) return 1 / sf;
      return pf + sf > 0 ? 1 / (pf + sf) : 0;
    }
    case 'sinistral': return onPrefix && pf > 0 ? 1 / pf : 0;
    case 'dextral': return onSuffix && sf > 0 ? 1 / sf : 0;
  }
}

/** Whether one Essence gives both mods: same kind, same side, and the same Essence by name on their first tier. */
const sameEssence = (a: Mod, b: Mod): boolean =>
  a.source === b.source && a.type === b.type && a.tiers[0]?.name !== undefined && a.tiers[0].name === b.tiers[0]?.name;

const RIVALS = new WeakMap<ItemBase['pools']['essence'], Map<string, readonly Mod[]>>();

/**
 * The OTHER mods the Essence that gives `mod` can give on a base with this Essence pool — empty for every
 * Essence that names one mod.
 *
 * Essence of the Infinite reads "+# to Strength, Dexterity or Intelligence", and the game picks at random
 * among the attributes the base can roll: an Energy Shield armour only ever gets Intelligence, a
 * two-attribute armour one of two, an Amulet one of three (the maintainer's ruling, 2026-12-22). The data
 * already holds one mod per attribute the base can roll, so the mods that share the Essence ARE the choice.
 */
export function essenceRivals(data: PatchData, pool: ItemBase['pools']['essence'], mod: Mod): readonly Mod[] {
  if (!isEssenceMod(mod)) return [];
  let byMod = RIVALS.get(pool);
  if (!byMod) RIVALS.set(pool, byMod = new Map<string, readonly Mod[]>());
  const cached = byMod.get(mod.id);
  if (cached) return cached;
  const out = (mod.type === 'prefix' ? pool.prefixes : pool.suffixes)
    .filter((id) => id !== mod.id).map((id) => resolveMod(data, id)).filter((m) => sameEssence(m, mod));
  byMod.set(mod.id, out);
  return out;
}

/**
 * The chance the Essence that gives `mod` picks it, on `item` as the Essence finds it: 1, or one in the mods
 * it could give there. Each is counted equally likely — no weights are published for the pick.
 */
export function essencePickChance(data: PatchData, item: ItemState, mod: Mod): number {
  return 1 / (1 + essenceRivals(data, item.base.pools.essence, mod).filter((m) => familyAvailable(data, item, m)).length);
}

/**
 * A non-perfect essence (Lesser/Normal/Greater) forces its mod — certain when it names one, and
 * `essencePickChance` when it picks an attribute (no weights; user: "the essence is deterministic"). Per the
 * PoE2 rule these apply ONLY to a **Magic** item (adding the mod and converting it to Rare), never a
 * white or an already-Rare item. Returns 1 only if the forced add is legal: item is Magic, the mod
 * exists, its side has an open slot, its family isn't already present, and the chosen essence level's
 * tier is within the item's level; otherwise 0. `essenceTier` selects which level (Lesser/Normal/
 * Greater) — an essence mod's tiers ARE its levels; it defaults to the lowest (Lesser).
 */
export function essenceForcedProbability(
  data: PatchData, item: ItemState, forcedModId: string, essenceTier?: number,
): number {
  if (item.rarity !== 'magic') return 0; // regular essences apply only to magic items
  const mod = data.mods.get(forcedModId);
  if (!mod) return 0;
  const slotOpen = mod.type === 'prefix' ? !prefixesFull(item) : !suffixesFull(item);
  if (!slotOpen) return 0;
  if (!familyAvailable(data, item, mod)) return 0;
  const tier = mod.tiers[essenceTier ?? 0];
  if (tier === undefined || tier.ilvl > item.level) return 0;
  return essencePickChance(data, item, mod);
}

/** Desecration boss omen: Blackblooded=Kurgal, Liege=Amanamu, Sovereign=Ulaman. */
export type DesecrationBossOmen = 'blackblooded' | 'liege' | 'sovereign';
const DES_BOSS_TAG: Record<DesecrationBossOmen, string> = {
  blackblooded: 'kurgal_mod', liege: 'amanamu_mod', sovereign: 'ulaman_mod',
};

/**
 * The boss omen that targets a desecrated mod, from the mod's own boss tag — the inverse of
 * `DES_BOSS_TAG`. Every desecrated mod carries exactly one boss tag (kurgal/amanamu/ulaman), so its
 * omen is unambiguous. Returns undefined for a mod with no boss tag (not a desecrated mod). This is
 * how the optimizer picks the omen that makes a specific desecrated mod craftable (P = 1/N over that
 * boss's slot pool).
 */
/**
 * Which bone a Desecration consumes, by base category. Straight from the item text:
 *   Jawbone    — "Desecrates a Rare Weapon or Quiver"
 *   Rib        — "Desecrates a Rare Armour"
 *   Collarbone — "Desecrates a Rare Amulet, Ring or Belt"
 *   Cranium    — "Desecrates a Rare Jewel"        (no Jewel bases exist in this app)
 *
 * A game MECHANIC rather than extracted data, so it lives here beside DES_BOSS_TAG and CURRENCY_FLOOR
 * rather than in data/patches — those hold what the poe2db extraction produces, and this is neither
 * extracted nor regenerated.
 *
 * An unknown category falls back to `rib`, which is the conservative answer for both things this
 * drives: a mid-priced bone, and NO boss targeting (see below). Claiming a plan works when it can't is
 * the worse failure.
 */
export type DesecrationBone = 'jawbone' | 'rib' | 'collarbone';

export const BONE_BY_CATEGORY: Record<string, DesecrationBone> = {
  // "Weapon or Quiver". One and Two Hand Swords and Daggers joined with 1.0.0 (2026-12-13): the 1.0.0.2.8
  // dump's bone text is unchanged, "Desecrates a Rare Weapon or Quiver", and they are weapons.
  Bows: 'jawbone', Crossbows: 'jawbone', OneHand_Maces: 'jawbone', Quarterstaves: 'jawbone',
  Sceptres: 'jawbone', Spears: 'jawbone', Staves: 'jawbone', TwoHand_Maces: 'jawbone',
  OneHand_Swords: 'jawbone', TwoHand_Swords: 'jawbone', Daggers: 'jawbone',
  Wands: 'jawbone', Quivers: 'jawbone',
  // "Armour" — shields, bucklers and foci included: all carry armour/evasion/energy-shield. 1.0.0 split
  // `Shields` into three classes; the bone text did not change, so each takes what Shields took.
  // (`Shields` stays for the frozen 0.5.0 data the exact-value tests read.)
  Body_Armours: 'rib', Boots: 'rib', Gloves: 'rib', Helmets: 'rib',
  Shields: 'rib', Tower_Shields: 'rib', Targes: 'rib', Crest_Shields: 'rib', Bucklers: 'rib', Foci: 'rib',
  // "Amulet, Ring or Belt"
  // Belts were listed in this comment for weeks before the category existed, and the fallthrough was
  // NOT harmless: `?? 'rib'` would have charged a belt the armour bone (0.41ex against the
  // collarbone's 4.69ex on the 2026-09-02 sheet, ~11x under) and, because `bossOmenAllowed` is
  // defined as "not rib", silently refused the boss omens the game does allow on a belt.
  Amulets: 'collarbone', Rings: 'collarbone', Belts: 'collarbone',
};

/**
 * Categories no bone desecrates at all. A Precursor Tablet takes the ordinary crafting orbs and nothing
 * from the Abyss (confirmed 2026-09-21) — and the fallthrough below would otherwise hand it the armour bone,
 * which the solver then plays: measured, five of seven tablet crafts routed through a Desecration.
 */
const NO_BONE: ReadonlySet<string> = new Set([TABLET_CATEGORY]);

/** The bone that desecrates this category, or `undefined` where none does (see `NO_BONE`). */
export function desecrationBoneFor(category: string): DesecrationBone | undefined {
  if (NO_BONE.has(category)) return undefined;
  return BONE_BY_CATEGORY[category] ?? 'rib';
}

/**
 * The Forgemark material each category takes — poe2db's item texts (2026-12-19): Iron *"on a Weapon or
 * Quiver"*, Hide *"on an Armour or Belt"*, Gold *"on an Amulet or Ring"*. "Armour" is the game's Equippable
 * Armour — Helmets, Body Armours, Gloves, Boots, Shields and Foci (the maintainer, 2026-12-19) — so Bucklers
 * and the 1.0.0 shield classes take Hide.
 *
 * NOT the bone map with other names: a Belt takes Hide here, where a bone puts it with the jewellery.
 * And there is NO fallback — a category missing here takes no Forgemark at all (Tablets, Jewels, anything a
 * future patch adds), so a forgotten entry turns the action off instead of charging the wrong material,
 * the trap `BONE_BY_CATEGORY`'s `?? 'rib'` once fell into with Belts.
 */
export const FORGEMARK_BY_CATEGORY: Readonly<Record<string, ForgemarkMaterial>> = {
  Bows: 'iron', Crossbows: 'iron', OneHand_Maces: 'iron', Quarterstaves: 'iron', Sceptres: 'iron', Spears: 'iron',
  Staves: 'iron', TwoHand_Maces: 'iron', OneHand_Swords: 'iron', TwoHand_Swords: 'iron', Daggers: 'iron',
  Wands: 'iron', Quivers: 'iron',
  Body_Armours: 'hide', Boots: 'hide', Gloves: 'hide', Helmets: 'hide', Shields: 'hide', Tower_Shields: 'hide',
  Targes: 'hide', Crest_Shields: 'hide', Bucklers: 'hide', Foci: 'hide', Belts: 'hide',
  Amulets: 'gold', Rings: 'gold',
};

/** The Forgemark material this category takes, or `undefined` where none does. */
export function forgemarkMaterialFor(category: string): ForgemarkMaterial | undefined {
  // Own keys only: a category named like an Object.prototype member ('constructor') must not match.
  return Object.prototype.hasOwnProperty.call(FORGEMARK_BY_CATEGORY, category) ? FORGEMARK_BY_CATEGORY[category] : undefined;
}

/**
 * Whether a Desecration on this base can be boss-targeted.
 *
 * The omens say "your next **Weapon or Jewellery** Desecration attempt will guarantee a random
 * Ulaman/Amanamu/Kurgal modifier" — so on ARMOUR there is no way to force a boss's pool at all. That
 * covers 342 of the app's 527 desecrated mods, every one of which the planner used to happily target
 * with an omen the game would refuse. Desecration still works there; it just draws from the whole pool
 * (`desecrationProbability`) instead of the boss's 1/N.
 *
 * Weapon-or-Jewellery is exactly "not armour", i.e. the jawbone and collarbone groups.
 */
export function bossOmenAllowed(category: string): boolean {
  const bone = desecrationBoneFor(category);
  return bone !== undefined && bone !== 'rib';
}

/**
 * Whether this mod is an ESSENCE modifier — regular or perfect.
 *
 * PoE2 rule: **an item carries at most one essence modifier at a time.** A Perfect Essence cannot be
 * applied to an item that already holds a regular-essence mod, and vice versa, so the cap is on the
 * COMBINED count, not one per kind. The two kinds are otherwise unrelated: they draw from disjoint
 * pools (317 `essence` mods vs 363 `perfect_essence`, zero id overlap) and apply at opposite
 * rarities — a regular essence needs a Magic item and turns it Rare, a Perfect Essence works on a
 * Rare. It is only this one-per-item cap that they share.
 *
 * Exported as one predicate because three planners and two pickers all need the same rule, and
 * re-deriving `source === ...` at each site is how the D8 desecration mispricing survived. Every
 * caller counts with THIS, and phrases its own rejection message.
 */
export function isEssenceMod(mod: Mod): boolean {
  // Through `CRAFTED_SOURCES` (pool.ts): the cap that counts these mods
  // and the exclusion group that separates them have to agree on which sources are crafted.
  return CRAFTED_SOURCES.has(mod.source);
}

export function desecrationOmenForMod(mod: Mod): DesecrationBossOmen | undefined {
  for (const omen of ['blackblooded', 'liege', 'sovereign'] as const) {
    if (mod.tags.includes(DES_BOSS_TAG[omen])) return omen;
  }
  return undefined;
}

/**
 * How many modifiers one Desecration puts in front of the player to choose between.
 *
 * A bone does not apply a random mod — it OFFERS this many and you take one (you cannot decline; if
 * every offer is bad you still take one). Confirmed by the user, 2026-08-24.
 *
 * This lives OUTSIDE the three probability primitives on purpose. Those answer "what does one draw
 * produce" — `desecrationBossProbability` and `desecrationBossAnySideProbability` are faithful ports
 * of Java's `DesProbability` and are pinned by a differential fixture, which is the oracle for the
 * per-draw number and must stay untouched. The offer is a property of SPENDING a bone, so it is
 * applied by the callers that spend one (`plan.ts`'s desecrate step, and the MDP's desecrate actions).
 */
export const DESECRATION_OFFER_COUNT = 3;

/**
 * An ANCIENT bone's minimum modifier level. The item text reads "Minimum Modifier Level: 40"; a
 * Preserved bone has no such line and draws at 0. It prunes NORMAL tiers below ilvl 40 from all three
 * offers — every desecrated mod in the data is ilvl 65, so the carved pool is untouched. Confirmed as a
 * bone the player actually uses, 2026-09-10.
 */
export const ANCIENT_BONE_FLOOR = 40;

/**
 * P(the mod you want is somewhere in the offer), from the probability that ONE draw produces it.
 *
 * Treats the offered mods as independent draws. They are drawn from a pool of hundreds whose weights
 * total ~130,000, and no single mod carries a meaningful share of that, so whether the game draws with
 * or without replacement moves this by far less than the assumed desecrated spawn weight already does
 * (see D4). Worth ~3x on a real base: a specific desecrated mod on a Body Armour goes 0.74% -> 2.21%.
 *
 * `rerolls` is the Omen of Abyssal Echoes: see the three, and if none is the mod, reroll all three once
 * (confirmed 2026-09-10). Wanting one mod, you reroll exactly when it is missing, so it is kept if it
 * shows in either set of three — six draws.
 */
export function desecrationOffered(pSingleDraw: number, rerolls = 0): number {
  if (pSingleDraw <= 0) return 0;
  if (pSingleDraw >= 1) return 1;
  return 1 - (1 - pSingleDraw) ** (DESECRATION_OFFER_COUNT * (1 + rerolls));
}

/**
 * Whether the item level reaches a carved mod's one tier. They are all ilvl 65, and a bone, boss-omened or
 * not, never lands a modifier above the item's level.
 */
export function carvedInReach(mod: Mod, level: number): boolean {
  return (mod.tiers[0]?.ilvl ?? Infinity) <= level;
}

/**
 * Boss-omen desecration probability, restricted to the added mod's own slot — a faithful port of
 * `DesProbability.ComputePercentageDesecrated_currency`. A boss omen forces the desecration to add a
 * uniformly-random mod from that boss's desecrated pool for that slot:
 *   P = 1 / (count of that boss's desecrated mods of the slot), 0 unless `desiredModId` carries the
 *   boss tag.
 * Java is COUNT-uniform here — it ignores mod weights (the 0.5 boss pools mix weights 1/3/1000, all
 * counted as one) — so this mirrors that exactly. When real weight-based desecration is adopted at
 * the poe2db refresh this becomes weight/Σweight; tracked for Phase 3.
 *
 * It reads no item: not the families already on it, nor its level. Java models only this narrow path, so the
 * function (and its differential fixture) stays exactly as ported, and nothing prices a step with it: a real
 * bone goes through `desecrationBossAnySideProbability`, whose `constrainTo` is the Necromancy omen's one
 * side (D8, see docs/validation.md).
 */
export function desecrationBossProbability(
  data: PatchData, item: ItemState, desiredModId: string, opts: { omen: DesecrationBossOmen },
): number {
  const mod = data.mods.get(desiredModId);
  if (!mod) return 0;
  const tag = DES_BOSS_TAG[opts.omen];
  if (!mod.tags.includes(tag)) return 0;
  const pool = mod.type === 'prefix' ? item.base.pools.desecrated.prefixes : item.base.pools.desecrated.suffixes;
  let count = 0;
  for (const id of pool) {
    const pm = data.mods.get(id);
    if (pm && pm.tags.includes(tag)) count++;
  }
  return count > 0 ? 1 / count : 0;
}

/**
 * Boss-omen desecration with NO side omen: the draw spans BOTH sides of that boss's desecrated pool
 * (D8), so the denominator is every candidate the desecration could actually land —
 *   P = 1 / (count of that boss's desecrated mods, both sides, that are LEGAL on this item)
 * where legal means the mod's family isn't already present, its side isn't full and the item level reaches
 * its tier. `constrainTo` (a Necromancy omen) keeps the same filter and narrows it to one side. Filtering rather
 * than counting the whole pool is what keeps this a real distribution: an illegal candidate can't be
 * the result, so including it would understate every legal one. This mirrors the MDP's own
 * `desecrateOutcomes` exactly, so the two planners agree.
 *
 * Returns 0 if the desired mod doesn't carry the boss tag or isn't itself legal here. Count-uniform
 * for the same reason as `desecrationBossProbability` — Java ignores weights on this path.
 * Not differential-tested: Java has no unconstrained desecration to compare against.
 */
export function desecrationBossAnySideProbability(
  data: PatchData, item: ItemState, desiredModId: string,
  opts: { omen: DesecrationBossOmen; constrainTo?: AffixType },
): number {
  const mod = data.mods.get(desiredModId);
  if (!mod) return 0;
  const tag = DES_BOSS_TAG[opts.omen];
  if (!mod.tags.includes(tag)) return 0;
  const sideOpen = {
    prefix: opts.constrainTo !== 'suffix' && !prefixesFull(item),
    suffix: opts.constrainTo !== 'prefix' && !suffixesFull(item),
  };
  const legal = (m: Mod): boolean => m.tags.includes(tag) && sideOpen[m.type] && familyAvailable(data, item, m)
    && carvedInReach(m, item.level);
  if (!legal(mod)) return 0;
  const des = item.base.pools.desecrated;
  let count = 0;
  for (const id of [...des.prefixes, ...des.suffixes]) {
    const pm = data.mods.get(id);
    if (pm && legal(pm)) count++;
  }
  return count > 0 ? 1 / count : 0;
}

export interface DesecrationOptions {
  /** Bone-strength floor ilvl (raises the tier floor). Default 0. */
  floor?: number;
  /** Desired tier or better. Default 0 (any tier). */
  minTierIndex?: number;
  /** Necromancy omen: 'prefix' (Sinistral) or 'suffix' (Dextral) restricts the roll to one side. */
  constrainTo?: AffixType;
}

/**
 * Default (no boss omen) desecration probability. The Java engine does NOT model this (its omen enum
 * has no None); per the user's rule the desecrated mods are "meddled with the classic ones", so a
 * plain desecration draws from the COMBINED normal ∪ desecrated pool for the mod's slot, by weight:
 *
 *   P(desiredMod) = weight(desiredMod eligible tiers) / Σ weights of (normal ∪ desecrated) of the slot
 *
 * On a uniform pool this reduces to 1/(normal+desecrated count) — the user's "1 / normal+desecrated"
 * shorthand — but it honours real weights where they differ. Reuses the shared slot-branch math, so
 * both-open / prefix-only / suffix-only and the Sinistral/Dextral (`constrainTo`) constraint all
 * behave as for a normal add. Returns 0 for an illegal add (wrong source, family present, side full,
 * or the mod isn't in the base's combined pool). Not differential-tested — no Java counterpart.
 */
export function desecrationProbability(
  data: PatchData, item: ItemState, desiredModId: string, opts: DesecrationOptions = {},
): number {
  const mod = data.mods.get(desiredModId);
  if (!mod) return 0;
  if (mod.source !== 'normal' && mod.source !== 'desecrated') return 0;
  if (!familyAvailable(data, item, mod)) return 0;
  if (mod.type === 'prefix' && prefixesFull(item)) return 0;
  if (mod.type === 'suffix' && suffixesFull(item)) return 0;

  const prefixPool = [...item.base.pools.normal.prefixes, ...item.base.pools.desecrated.prefixes];
  const suffixPool = [...item.base.pools.normal.suffixes, ...item.base.pools.desecrated.suffixes];
  if (!prefixPool.includes(desiredModId) && !suffixPool.includes(desiredModId)) return 0;

  const addOpts: AddAffixOptions = { floor: opts.floor ?? 0, occupiedFamilies: itemFamilies(data, item) };
  if (opts.minTierIndex !== undefined) addOpts.minTierIndex = opts.minTierIndex;
  if (opts.constrainTo !== undefined) addOpts.constrainTo = opts.constrainTo;
  return addAffixProbabilityFromPools(data, item, desiredModId, prefixPool, suffixPool, addOpts);
}
