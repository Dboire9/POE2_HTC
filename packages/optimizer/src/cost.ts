// Cost model for the optimizer. Turns per-step success probabilities + a price sheet into the
// EXPECTED cost of completing a plan, which is what makes "guarantee with an essence (dear, P=1) vs
// roll it (cheap, retry)" a real decision rather than a trivial win for essences.
//
// Retry model: **restart-on-first-failure** — you run the sequence, and the moment a step gives the
// wrong outcome you scrap the item and start over from a white base. For per-step success probs
// p_1..p_n and per-step costs c_1..c_n this has the exact closed form
//
//     E = ( Σ_k c_k · S_{k-1} ) / S_n ,   S_k = Π_{j≤k} p_j ,  S_0 = 1
//
// i.e. cheap early steps are paid on every attempt, dear late steps only once the earlier ones land.
// (Derivation: E = c_1 + (1-p_1)E + p_1[c_2 + (1-p_2)E + ...]; solve for E.) A smarter annul-and-
// reroll strategy would cost less; that's a documented future refinement (see docs/validation.md).
//
// `planCostCdf` gives the same model's full DISTRIBUTION rather than its mean — P(finish within a
// budget) — which is what a budget actually asks: E is roughly a coin flip, so "expected 200ex" busts
// about half the time. Same recursion, solved over a cost grid instead of collapsed to a scalar.

import type { PlanResult, PlanStep } from '../../engine/src/plan.ts';
import type { AffixType, CurrencyTier, ItemBase, Mod } from '../../engine/src/types.ts';
import type { AnnulOmen, ChaosOmen, DesecrationBossOmen, EssenceOmen } from '../../engine/src/probability.ts';
import { desecrationBoneFor, forgemarkMaterialFor } from '../../engine/src/probability.ts';

/**
 * The Omen of Abyssal Echoes — the one omen spent only when it is USED: it rerolls a Desecration's three
 * offered mods, and is consumed by the reroll, not by the Desecration (confirmed 2026-09-10). So it is in
 * `stepOmenIds` — a player without one must never be handed the step — but not in `stepCost`'s up-front
 * price: `averageStepCost` adds it for a step list, the solver and the Quick check add it themselves.
 */
export const ECHOES_OMEN = 'OmenofAbyssalEchoes';

/**
 * The only fields of a step that PRICING reads.
 *
 * Naming that subset is what lets the MDP price its own actions through this one table instead of
 * keeping a second copy of it. The two planners describe an action differently (the MDP says
 * `strength`/`side`, a PlanStep says `tier`/`constrainTo`|`omen`), but both collapse to the same
 * price keys, and duplicating that collapse is exactly how the D8 desecration mispricing hid: one
 * planner learned about an omen surcharge and the other did not. `PlanStep` satisfies this
 * structurally.
 *
 * This used to say pricing never reads a mod id. That is no longer true, and pretending otherwise
 * would be worse than the churn: an ESSENCE is priced individually, not by level. Essence of
 * Abrasion runs Lesser 116ex, Normal 107ex, Greater 0.81ex, Perfect 9.18ex — there is no such thing
 * as "what a Greater essence costs", so the mod being forced is genuinely part of the price. Only
 * the essence currencies read `add`; everything else still ignores mod ids entirely.
 */
export interface PricedStep {
  /** A step's currency, or the Fracturing Orb: only the true-cost solve plays it, so no `PlanStep` names it. */
  readonly currency: PlanStep['currency'] | 'fracture';
  /**
   * Orb strength — transmute/augment/regal/exalt **and chaos**.
   *
   * Chaos was missing from `currencyKey`'s list for as long as this field existed, while the engine
   * honoured it the whole time: `chaosProbability` forwards its `opts` to `exaltProbability`, so the
   * ilvl floor applied and the odds moved. Only the price stayed put. Latent while no planner emitted
   * a tiered chaos; the from-item orb-strength axis emits them constantly, and chaos is that planner's
   * main transform — a Perfect Chaos would have been billed at 33.39ex instead of 2058ex (62x under),
   * and a player's "I don't have Perfect Chaos" would have been ignored, since `allowsStep` reads this
   * same key.
   */
  readonly tier?: CurrencyTier;
  /** Regular-essence level (lesser/normal/greater) — selects `essence_*`. */
  readonly essenceLevel?: string;
  /** Side constraint that costs a Sinistral/Dextral omen on exalt and desecrate. */
  readonly constrainTo?: AffixType;
  /** Side (or Light) omen on annul and perfect-essence; Whittling and/or an Erasure side on chaos. */
  readonly omen?: AnnulOmen | EssenceOmen | ChaosOmen;
  /** Which boss pool a desecration draws from — each is its own omen. */
  readonly boss?: DesecrationBossOmen;
  /** An ANCIENT bone ("Minimum Modifier Level: 40") rather than a Preserved one — priced `desecrate_ancient`. */
  readonly ancient?: boolean;
  /** An Omen of Abyssal Echoes on a desecration: the offer may be rerolled once, the omen spent only then. */
  readonly echoes?: boolean;
  /** The mod an essence forces. Read ONLY for essence pricing — see the note above. */
  readonly add?: string;
  /** The tag of the catalysts an Exalt is played with, under an Omen of Catalysing Exaltation (markovCatalyst.ts). */
  readonly catalyst?: string;
  /** The orb a THROWAWAY step spends (`ThrowawayStep`, plan.ts) — what it is priced as. */
  readonly orb?: 'regal' | 'exalt';
  /**
   * A Forgemark step's marks: each mark spends one Forgemark, so the orb is charged once per mark
   * (`orbCount`). Only its length is read — the MDP, which names no mods, passes `{ length: k }`.
   */
  readonly marks?: { readonly length: number };
  /** A Fracturing Orb used on the item while it is marked (markovForgemark.ts): one more orb, priced and excluded as its own. */
  readonly fracture?: true;
}

/** The key a Fracturing Orb is priced and excluded under: its currency name, which `currencyKey` falls through to. */
export const FRACTURE_KEY = 'fracture';

/** How many of its orb a step spends: one per mark on a Forgemark, one otherwise. */
function orbCount(step: PricedStep): number {
  return step.currency === 'forgemark' ? Math.max(1, step.marks?.length ?? 1) : 1;
}

/** The omen a catalysed Exalt spends. */
export const CATALYSING_OMEN = 'OmenofCatalysingExaltation';
/** The key one catalyst is priced and excluded under. */
export const catalystKey = (tag: string): string => `catalyst_${tag}`;
/**
 * How many catalysts take an item from no quality to 20%: each adds 1% or 2% (the maintainer, 2026-12-24), taken here as
 * even odds. The last one can overshoot, so it is a little over 20 / 1.5.
 */
export const CATALYSTS_TO_FULL = ((): number => {
  const left = [0];
  for (let q = 1; q <= 20; q++) left[q] = 1 + (left[q - 1]! + left[Math.max(0, q - 2)]!) / 2;
  return left[20]!;
})();

/** Where a price sheet came from — carried so the UI can be honest about how firm the numbers are. */
export interface PricesMeta {
  readonly patch?: string;
  /** ISO date the sheet was authored. */
  readonly generated?: string;
  readonly updated?: string;
  /** The moment the sheet was last rewritten, which the price bot does only when a price moved. */
  readonly updatedAt?: string;
  /** Free text describing provenance (e.g. "Currency from poe.ninja's PoE2 economy API…"). */
  readonly source?: string;
  readonly unit?: string;
  /** The league the sheet priced — what a trade search has to be pointed at to mean anything. */
  readonly league?: string;
  /** True when the sheet is hand-authored guesswork rather than observed market data. Every cost the
   *  optimizer reports is only as good as this, so the UI must not present those costs as exact. */
  readonly estimated?: boolean;
  /** What specifically is estimated, when a sheet is part-observed and part-guessed. Without this the
   *  UI can only say "all guesses" — an overclaim in the opposite direction once most keys are live. */
  readonly caveat?: string;
  /**
   * `'found'` on the FOUND sheet (foundPrices.ts): scarcity weights, not prices, so the sheet carries no
   * exchange rate and no cost on it is an amount of any currency. Absent on a trade sheet.
   */
  readonly basis?: 'found';
}

export interface Prices {
  /** Base currency price in exalt-equivalents, keyed by currency (transmute, exalt, perfect_essence, …). */
  readonly currency: Record<string, number>;
  /** What a Desecration costs, by the bone it consumes — see `pricesForBase`. */
  readonly bones?: Record<string, number>;
  /** What a Forgemark costs, by material and grade (`iron`, `iron_greater`, …) — see `pricesForBase`. */
  readonly forgemarks?: Record<string, number>;
  /** Surcharge for using an omen, keyed by omen id (OmenofSinistralExaltation, …). */
  readonly omens: Record<string, number>;
  /** Provenance, when the source file carried any. */
  readonly meta?: PricesMeta;
}

export interface PricesFile {
  patch?: string; prices: Record<string, number>; omens?: Record<string, number>;
  bones?: Record<string, number>;
  forgemarks?: Record<string, number>;
  generated?: string; updated?: string; updatedAt?: string; source?: string; unit?: string; estimated?: boolean; league?: string;
  caveat?: string; basis?: 'found';
}

/** Build a Prices sheet from an already-parsed prices.json (no I/O — browser/worker safe). */
export function indexPrices(file: PricesFile): Prices {
  // Default to ESTIMATED. Absence of provenance is not evidence of accuracy, so a sheet must declare
  // `estimated: false` to be treated as observed market data — silence never earns that claim.
  // (An earlier version sniffed `source` for words like "seed"; that read a source-less sheet as firm,
  // which is precisely the overclaim this guards against.)
  const estimated = file.estimated ?? true;
  const meta: PricesMeta = {
    ...(file.patch !== undefined ? { patch: file.patch } : {}),
    ...(file.generated !== undefined ? { generated: file.generated } : {}),
    ...(file.updated !== undefined ? { updated: file.updated } : {}),
    ...(file.updatedAt !== undefined ? { updatedAt: file.updatedAt } : {}),
    ...(file.source !== undefined ? { source: file.source } : {}),
    ...(file.unit !== undefined ? { unit: file.unit } : {}),
    ...(file.league !== undefined ? { league: file.league } : {}),
    ...(file.caveat !== undefined ? { caveat: file.caveat } : {}),
    ...(file.basis === 'found' ? { basis: 'found' as const } : {}),
    estimated,
  };
  return {
    currency: file.prices,
    omens: file.omens ?? {},
    ...(file.bones ? { bones: file.bones } : {}),
    ...(file.forgemarks ? { forgemarks: file.forgemarks } : {}),
    meta,
  };
}

/**
 * The `prices.currency` key a step maps to, including its orb strength — e.g. an exalt step with
 * `tier: 'greater'` costs `exalt_greater`. Base tier (or no tier) uses the plain currency key.
 *
 * A missing key is charged 0 by `stepCost`, so a caller enumerating strengths must skip one the sheet
 * does not list rather than let it come back free — see `leverOptions`. **Exported for exactly that**:
 * `leverOptions` used to rebuild the key inline as `` `${step.currency}_${tier}` ``, which agreed with
 * this function only by coincidence and stopped agreeing the moment a step's currency name differed
 * from the orb it buys — a `greater-exalt` would have been gated on a nonexistent
 * `greater-exalt_perfect` key, so every strength above base would have been silently skipped. One
 * function, one key: the same rule the D8 mispricing was fixed by.
 */
export function currencyKey(step: PricedStep): string {
  // Essences are priced per ESSENCE, not per level — `essence:<level>:<modId>` — because the market
  // prices each one separately and their levels don't form a ladder. The old per-level keys remain
  // the fallback for a sheet that predates this (or an essence with no listing).
  if (step.currency === 'perfect-essence' || step.currency === 'essence') {
    const level = step.currency === 'perfect-essence' ? 'perfect' : (step.essenceLevel ?? 'normal');
    return step.add ? `essence:${level}:${step.add}` : legacyEssenceKey(step);
  }
  // An Omen of Greater Exaltation is spent ON an Exalted Orb, so the orb is what the sheet charges
  // for and `exalt`/`exalt_greater`/`exalt_perfect` is the right key — the omen itself is a separate
  // surcharge in `stepOmenIds`. Keying it as its own currency would have made it FREE (no such key on
  // the sheet) and made "I don't own Exalted Orbs" stop excluding it, since `allowsStep` reads this.
  // A bone's GRADE is its own listing: an Ancient one is resolved per base by `pricesForBase`, exactly as
  // the Preserved one is under the plain key.
  if (step.currency === 'desecrate' && step.ancient) return 'desecrate_ancient';
  // A Forgemark is priced by GRADE under a flat key that `pricesForBase` fills from the base's own
  // material (Iron, Hide or Gold) — the bone pattern. Its currency name is no listing, so it never falls
  // through to the orb keys below.
  if (step.currency === 'forgemark') return !step.tier || step.tier === 'base' ? 'forgemark' : `forgemark_${step.tier}`;
  // A throwaway is a Regal or an Exalt spent on landing anything, so it is priced — and excluded by
  // "I don't have Exalted Orbs" — as that orb. Its currency name is no listing at all, and falling
  // through with it would price the step at 0 and make it free.
  if (step.currency === 'throwaway' && step.orb === undefined) throw new Error('a throwaway step must name its orb');
  const orb = step.currency === 'greater-exalt' ? 'exalt' : step.currency === 'throwaway' ? step.orb! : step.currency;
  // Which currencies the sheet sells at a strength. NOT "is this an add" — a chaos both removes and
  // adds, and it belongs here because `chaos_greater` / `chaos_perfect` are real listings.
  const hasStrengths = orb === 'transmute' || orb === 'augment'
    || orb === 'regal' || orb === 'exalt' || orb === 'chaos';
  if (hasStrengths && step.tier && step.tier !== 'base') return `${orb}_${step.tier}`;
  return orb;
}

/**
 * Every omen id a step invokes (for the omen surcharge); empty when it uses none. A step can invoke
 * MORE than one: a Desecration may carry both a boss omen (which pool it draws from) and a
 * Sinistral/Dextral Necromancy omen (which side it draws on) — two separate omens, two surcharges.
 */
export function stepOmenIds(step: PricedStep): string[] {
  switch (step.currency) {
    case 'exalt':
      return [
        ...(step.catalyst !== undefined ? [CATALYSING_OMEN] : []),
        ...(step.constrainTo === 'prefix' ? ['OmenofSinistralExaltation'] : step.constrainTo === 'suffix' ? ['OmenofDextralExaltation'] : []),
      ];
    // A throwaway Exalt forced onto one side spends the same Exaltation omen. A Regal takes no side
    // omen here — none is modelled for a named Regal either — and its odds ignore the field to match.
    case 'throwaway':
      if (step.orb !== 'exalt') return [];
      if (step.constrainTo === 'prefix') return ['OmenofSinistralExaltation'];
      if (step.constrainTo === 'suffix') return ['OmenofDextralExaltation'];
      return [];
    case 'annul':
      if (step.omen === 'sinistral') return ['OmenofSinistralAnnulment'];
      if (step.omen === 'dextral') return ['OmenofDextralAnnulment'];
      if (step.omen === 'light') return ['OmenofLight'];
      return [];
    case 'perfect-essence':
      if (step.omen === 'sinistral') return ['OmenofSinistralCrystallisation'];
      if (step.omen === 'dextral') return ['OmenofDextralCrystallisation'];
      return [];
    // The Omen of Whittling: "your next Chaos Orb will remove the lowest level modifier". A CHAOS
    // omen — traced to poe2db 2026-09-02, internal id OmenOnChaosLowestLevelMod.
    //
    // `constrainTo` on a chaos step is deliberately NOT priced here, and must not be "fixed" by
    // treating it as an Erasure omen. The two traced chaos side-omens — Sinistral and Dextral Erasure
    // — constrain what a Chaos Orb REMOVES ("will remove only prefix modifiers"), whereas this field
    // tunes what the step ADDS (`addOpts` feeds it to the exalt half). They are different mechanics
    // that happen to share a word. Nothing emits a chaos `constrainTo` today, so the field is inert;
    // pricing it as Erasure would charge for an omen that does something else. (Erasure itself is
    // `omen: 'sinistral' | 'dextral'`, priced below.)
    case 'chaos':
      // The Erasure omens (traced 2026-12-10) take the Chaos Orb's REMOVAL side; `whittling-*` spends both.
      if (step.omen === 'whittling') return ['OmenofWhittling'];
      if (step.omen === 'sinistral') return ['OmenofSinistralErasure'];
      if (step.omen === 'dextral') return ['OmenofDextralErasure'];
      if (step.omen === 'whittling-sinistral') return ['OmenofWhittling', 'OmenofSinistralErasure'];
      if (step.omen === 'whittling-dextral') return ['OmenofWhittling', 'OmenofDextralErasure'];
      return [];
    // The Omen of Greater Exaltation is not optional on this step — it IS the step. A `greater-exalt`
    // without it is just an Exalt, which the plan vocabulary already has, so there is no unomened
    // variant to branch on the way `constrainTo` branches above.
    case 'greater-exalt':
      return ['OmenofGreaterExaltation'];
    case 'desecrate': {
      const ids: string[] = [];
      if (step.boss === 'blackblooded') ids.push('OmenoftheBlackblooded');
      else if (step.boss === 'liege') ids.push('OmenoftheLiege');
      else if (step.boss === 'sovereign') ids.push('OmenoftheSovereign');
      if (step.constrainTo === 'prefix') ids.push('OmenofSinistralNecromancy');
      else if (step.constrainTo === 'suffix') ids.push('OmenofDextralNecromancy');
      if (step.echoes) ids.push(ECHOES_OMEN);
      return ids;
    }
    default:
      return [];
  }
}

/**
 * The price sheet as it applies to ONE base.
 *
 * A Desecration consumes a bone, and which bone depends on the gear: "Desecrates a Rare Weapon or
 * Quiver" (jawbone, 0.20ex) vs "a Rare Armour" (rib, 0.31ex) vs "a Rare Amulet, Ring or Belt"
 * (collarbone, 7.69ex) — a 38x spread the old single `desecrate` key could not express.
 *
 * Resolved once per solve rather than per step, because the base is a property of the CRAFT while
 * `PricedStep` describes one action. Threading a base through every step to answer a question that
 * cannot vary within a plan would be noise; every planner entry point already holds the base.
 *
 * Each bone comes in two grades the sheet prices apart: Preserved under the bone's own key, and Ancient
 * ("Minimum Modifier Level: 40") under `<bone>_ancient`, which resolves to `desecrate_ancient`.
 *
 * A sheet with no `bones` block is left untouched, so older data keeps working off the flat key.
 */
export function pricesForBase(prices: Prices, base: ItemBase): Prices {
  return withForgemarks(withBone(prices, base), base);
}

/** The flat keys a Forgemark step is priced under, one per grade (`currencyKey`). */
const FORGEMARK_KEYS = ['forgemark', 'forgemark_greater', 'forgemark_perfect'] as const;

/**
 * The Forgemark prices as they apply to ONE base: its material's three grades, from the sheet's
 * `forgemarks` block, under the flat keys `currencyKey` reads. Never anything else — a base no Forgemark
 * fits (Tablets), a sheet with no block, or a grade the block lacks leaves that key ABSENT, which is what
 * switches the step off (`stepIsPriced`); a surviving flat key would price another material's mark here.
 */
function withForgemarks(prices: Prices, base: ItemBase): Prices {
  const material = forgemarkMaterialFor(base.category);
  const drop = new Set<string>(FORGEMARK_KEYS);
  const currency: Record<string, number> = Object.fromEntries(Object.entries(prices.currency).filter(([k]) => !drop.has(k)));
  if (material !== undefined && prices.forgemarks !== undefined) {
    for (const [key, grade] of [['forgemark', ''], ['forgemark_greater', '_greater'], ['forgemark_perfect', '_perfect']] as const) {
      const v = prices.forgemarks[`${material}${grade}`];
      if (v !== undefined) currency[key] = v;
    }
  }
  return { ...prices, currency };
}

function withBone(prices: Prices, base: ItemBase): Prices {
  const bone = desecrationBoneFor(base.category);
  if (bone === undefined) {
    // No bone desecrates this base, so no Desecration price may survive — including the sheet's flat
    // fallback key. An ABSENT price is what switches the action off (both planners read it as "no
    // bone", never as a free one); a surviving one would let the solver desecrate a tablet.
    const { desecrate: _preserved, desecrate_ancient: _ancient, ...currency } = prices.currency;
    return { ...prices, currency };
  }
  if (prices.bones === undefined) return prices;
  const preserved = prices.bones[bone];
  const ancient = prices.bones[`${bone}_ancient`];
  // With a bones block the base's own bone is the ONLY price for each grade: a grade it lacks is
  // unavailable, and the flat key must not stand in for it (2026-12-12: a new league had not traded the
  // Ancient bones yet, and the flat `desecrate_ancient` priced them at the old league's 1,040 ex).
  const { desecrate: _preserved, desecrate_ancient: _ancient, ...currency } = prices.currency;
  return {
    ...prices,
    currency: {
      ...currency,
      ...(preserved === undefined ? {} : { desecrate: preserved }),
      ...(ancient === undefined ? {} : { desecrate_ancient: ancient }),
    },
  };
}

/**
 * Currencies and omens the player says they do not have, as price-sheet keys ('chaos_perfect',
 * 'OmenofLight', …). A planner must never hand back a plan that uses one: it would be optimal advice
 * the player cannot act on.
 */
export interface CurrencyPolicy {
  readonly excluded: ReadonlySet<string>;
}

/**
 * Whether a step is available under `policy`. No policy means everything is.
 *
 * Deliberately derived from the same `currencyKey` / `stepOmenIds` that price the step: "what does
 * this cost" and "am I allowed this" are two questions about one descriptor, and answering them from
 * two different mappings is exactly how the D8 desecration bug hid — one planner learned about a
 * lever and the other did not. A step is out if its orb is excluded, or ANY omen it invokes is (a
 * Desecration can invoke two, and being unable to afford either one blocks the step).
 */
export function allowsStep(policy: CurrencyPolicy | undefined, step: PricedStep): boolean {
  if (!policy || policy.excluded.size === 0) return true;
  const key = currencyKey(step);
  if (policy.excluded.has(key)) return false;
  // An essence is priced per essence (`essence:<level>:<modId>`), but "I don't have Greater Essences" is
  // excluded by LEVEL (`essence_greater`, currencyPrefs.ts). Both name the step, so either keeps it out —
  // until 2026-11-13 only the per-essence key was read, and excluding a level excluded nothing.
  if (key.startsWith('essence:') && policy.excluded.has(legacyEssenceKey(step))) return false;
  if (step.catalyst !== undefined && policy.excluded.has(catalystKey(step.catalyst))) return false;
  if (step.fracture && policy.excluded.has(FRACTURE_KEY)) return false;
  return !stepOmenIds(step).some((id) => policy.excluded.has(id));
}

/**
 * Whether the sheet prices EVERYTHING this step charges: its orb (an essence may fall back to its level's
 * price, exactly as `stepCost` does) and every omen it spends.
 *
 * A step that is not priced is UNAVAILABLE, never free. `stepCost` reads a missing key as 0, so an
 * unpriced orb or omen would win every plan it could reach — on a currency the sheet cannot even quote.
 * The gates against that used to be scattered (orb strengths in `levers.ts` and `markovActions.ts`,
 * Whittling, the Greater Exaltation route) and the boss omens had none (TODO 12d). Both planners now ask
 * this at the one place a step or action enters their search, through `stepAvailable`.
 */
export function stepIsPriced(prices: Prices, step: PricedStep): boolean {
  const key = currencyKey(step);
  const orb = prices.currency[key] !== undefined
    || (key.startsWith('essence:') && prices.currency[legacyEssenceKey(step)] !== undefined);
  if (step.fracture && prices.currency[FRACTURE_KEY] === undefined) return false;
  return orb && (step.catalyst === undefined || prices.currency[catalystKey(step.catalyst)] !== undefined) && stepOmenIds(step).every((id) => prices.omens[id] !== undefined);
}

/** A step a planner may offer: priced on this sheet, and not excluded by the player's policy. */
export function stepAvailable(prices: Prices, policy: CurrencyPolicy | undefined, step: PricedStep): boolean {
  return stepIsPriced(prices, step) && allowsStep(policy, step);
}

/** An essence mod's level (its tiers ARE Lesser/Normal/Greater), read from the tier name for pricing. */
export function essenceLevelOf(tierName: string | undefined): string {
  const n = (tierName ?? '').toLowerCase();
  if (n.startsWith('lesser')) return 'lesser';
  if (n.startsWith('greater')) return 'greater';
  return 'normal';
}

/**
 * Which ESSENCE LEVEL to buy for a target that will accept tier `minIndex` or better.
 *
 * Both planners used to take `minIndex` itself, on the reasonable-sounding assumption that a weaker
 * essence is a cheaper one. The sheet says otherwise, and not marginally: **Essence of Abrasion runs
 * Lesser 116ex, Normal 107ex, Greater 0.81ex.** An essence mod's tiers ascend, so every level at or
 * above `minIndex` satisfies the target AND rolls better stats — buying the named one was quoting
 * ~140x the price of a strictly better item. Since the optimizer ranks plans BY cost, that is a wrong
 * recommendation, not merely a wrong total.
 *
 * ONE function, called by both planners, and that is the point rather than tidiness: the linear
 * planner and the MDP pricing the same step differently is exactly how the D8 desecration mispricing
 * survived. They cannot drift while they share this.
 *
 * Priced through `stepCost` rather than the raw key so the `essence_<lvl>` fallback is respected — a
 * level whose per-mod entry is missing must be compared at what it will actually be charged, or the
 * choice and the bill disagree. Ties keep the lowest index, so a sheet with one flat price reproduces
 * the old behaviour exactly. Levels the item outranks are skipped (`tier.ilvl > itemLevel`), which is
 * the same gate `essenceForcedProbability` applies.
 *
 * **Only a level the planner may OFFER is a candidate** (`stepAvailable`: priced, and not excluded by
 * `policy`). `stepCost` reads an absent key as 0, so before 2026-11-14 an unpriced level won this
 * comparison as "free", the caller's availability gate then dropped the action, and the levels that
 * WERE on offer were never tried — the essence target went infeasible. Measured on a white
 * Quarterstaff at item level 70 (flat Physical Damage + an Essence modifier): on the found sheet, which
 * lists no Greater Essence, no plan at all; on the trade sheet with Greater Essences excluded — Greater
 * being the cheap level there — the same, though Lesser and Normal were allowed. A caller that has a
 * policy must pass it; with nothing excluded and every level priced the choice is unchanged.
 */
export function cheapestEssenceLevel(
  prices: Prices, mod: Mod, minIndex: number, itemLevel: number, policy?: CurrencyPolicy,
): number {
  const lo = Math.max(0, Math.min(mod.tiers.length - 1, minIndex));
  let best = lo;
  let bestCost = Infinity;
  for (let j = lo; j < mod.tiers.length; j++) {
    const tier = mod.tiers[j];
    if (tier === undefined || tier.ilvl > itemLevel) continue;
    const step: PricedStep = { currency: 'essence', add: mod.id, essenceLevel: essenceLevelOf(tier.name) };
    if (!stepAvailable(prices, policy, step)) continue;
    const c = stepCost(prices, step);
    if (c < bestCost) { best = j; bestCost = c; }
  }
  // No level both buyable at this item level and on offer: hand back the one the target named and let
  // the caller's own gates (ilvl, `stepAvailable`) refuse it. Choosing here would hide the refusal.
  return bestCost === Infinity ? lo : best;
}

/** The pre-per-essence key: one price per LEVEL. Still used when a sheet has no per-essence entry. */
function legacyEssenceKey(step: PricedStep): string {
  if (step.currency === 'perfect-essence') return 'perfect_essence';
  const lvl = step.essenceLevel;
  return lvl === 'lesser' || lvl === 'greater' ? `essence_${lvl}` : 'essence';
}

/** What a step's ORB costs, under its `currencyKey`. The one reading of that price — see `stepCost`. */
function orbPrice(prices: Prices, step: PricedStep, key: string): number {
  // Fall back to the per-level price when this specific essence isn't in the sheet, rather than
  // charging 0 — a free essence would look like a bargain and dominate every frontier.
  return prices.currency[key]
    ?? (key.startsWith('essence:') ? prices.currency[legacyEssenceKey(step)] ?? 0 : 0);
}

/** Cost of a single step: its currency price plus any omen surcharge. Unknown keys cost 0. */
export function stepCost(prices: Prices, step: PricedStep): number {
  const base = orbPrice(prices, step, currencyKey(step)) * orbCount(step);
  // Up front only: the Echoes omen is paid on a reroll, if one happens — see ECHOES_OMEN.
  const omens = stepOmenIds(step).reduce((sum, id) => (id === ECHOES_OMEN ? sum : sum + (prices.omens[id] ?? 0)), 0);
  const catalysts = step.catalyst === undefined ? 0 : (prices.currency[catalystKey(step.catalyst)] ?? 0) * CATALYSTS_TO_FULL;
  return base + omens + catalysts + (step.fracture ? prices.currency[FRACTURE_KEY] ?? 0 : 0);
}

/**
 * What one play of a step costs on average: its price, and an Omen of Abyssal Echoes as often as the offer is thrown back
 * (`rerolled`, `BoneReroll.spent`).
 */
export function averageStepCost(prices: Prices, step: PricedStep, rerolled = 0): number {
  return stepCost(prices, step) + (rerolled > 0 ? rerolled * (prices.omens[ECHOES_OMEN] ?? 0) : 0);
}

/** One thing a step spends, by its sheet key, and what the sheet charges for it. */
export interface PricePart {
  /** A `prices.currency` key (`currencyKey`) for the orb, or an omen id. */
  readonly key: string;
  readonly kind: 'orb' | 'omen';
  readonly price: number;
  /** How many of it one play spends on average, where that is not one: a catalysed Exalt's catalysts, an Echoes omen. */
  readonly count?: number;
}

/**
 * What a step spends, item by item: its orb, then each omen it pays for up front — `stepCost` is their
 * sum. The Echoes omen is paid on a reroll, so it is here only for a caller that says how often that is (`rerolled`), and
 * the sum is then `averageStepCost`; markovUses.ts counts its own.
 *
 * The same `currencyKey`, `orbPrice` and `stepOmenIds` that make the total, so a bill read line by line
 * can never disagree with the step's one price.
 */
export function stepPriceParts(prices: Prices, step: PricedStep, rerolled = 0): PricePart[] {
  const key = currencyKey(step);
  // One part per orb SPENT, so a two-mark Forgemark counts two Forgemarks wherever parts are counted.
  const parts: PricePart[] = Array.from({ length: orbCount(step) }, () => ({ key, kind: 'orb' as const, price: orbPrice(prices, step, key) }));
  if (step.fracture) parts.push({ key: FRACTURE_KEY, kind: 'orb', price: prices.currency[FRACTURE_KEY] ?? 0 });
  for (const id of stepOmenIds(step)) if (id !== ECHOES_OMEN) parts.push({ key: id, kind: 'omen', price: prices.omens[id] ?? 0 });
  if (step.catalyst !== undefined) {
    const catalyst = catalystKey(step.catalyst);
    parts.push({ key: catalyst, kind: 'orb', price: prices.currency[catalyst] ?? 0, count: CATALYSTS_TO_FULL });
  }
  if (rerolled > 0) parts.push({ key: ECHOES_OMEN, kind: 'omen', price: prices.omens[ECHOES_OMEN] ?? 0, count: rerolled });
  return parts;
}

/** One way an attempt can end: `cost` spent, with probability `prob`. The branches sum to 1. */
interface AttemptBranch {
  readonly cost: number;
  readonly prob: number;
}

/**
 * The attempt's outcome branches: fail at step k (spent Σ_{j≤k} c_j), or succeed (spent Σ c_j). An Omen of Abyssal Echoes is
 * spent or not in either, so each run through one splits in two.
 */
function attemptBranches(
  prices: Prices, plan: PlanResult, steps: readonly PlanStep[],
): { fails: AttemptBranch[]; successes: AttemptBranch[] } {
  const fails: AttemptBranch[] = [];
  let alive: AttemptBranch[] = [{ cost: 0, prob: 1 }]; // still going before step k: Σ_{j<k} c_j spent, S_{k-1} between them
  for (let k = 0; k < steps.length; k++) {
    const c = stepCost(prices, steps[k]!);
    const { prob: p, reroll } = plan.steps[k]!;
    const omen = prices.omens[ECHOES_OMEN] ?? 0;
    const next: AttemptBranch[] = [];
    for (const { cost, prob } of alive) {
      const end = (to: AttemptBranch[], extra: number, chance: number): void => {
        if (prob * chance > 0) to.push({ cost: cost + c + extra, prob: prob * chance });
      };
      if (reroll === undefined || reroll.spent <= 0) {
        end(fails, 0, 1 - p);
        end(next, 0, p);
      } else {
        end(fails, 0, 1 - reroll.spent - (p - reroll.lands));
        end(fails, omen, reroll.spent - reroll.lands);
        end(next, 0, p - reroll.lands);
        end(next, omen, reroll.lands);
      }
    }
    alive = next;
  }
  return { fails, successes: alive };
}

export interface CostCdfOptions {
  /**
   * Cap on DP cells. The quantum is normally chosen to divide the plan's costs EXACTLY (see
   * `exactQuantum`), which needs ~budget/quantum cells — 2000 for a 200ex budget on a 0.1-quantum
   * price sheet. Only if that exceeds this cap (or the prices are incommensurable) does it fall back
   * to a uniform grid, and then `exact: false` flags that the answer is a bracket. Default 200000.
   */
  readonly maxCells?: number;
  /** What starting a run costs besides its steps, first run included: another white base. Default 0. */
  readonly runCost?: number;
  /**
   * One run only: a miss is not followed by another. For an item that cannot be bought again, where
   * "start over" would hand the player a free copy of it after every miss.
   */
  readonly oneRun?: boolean;
}

/** P(total cost ≤ budget). `exact` ⇒ lower === upper; otherwise the true value lies in [lower, upper]. */
export interface CostCdfBounds {
  readonly lower: number;
  readonly upper: number;
  /** True when the cost quantum divided every price exactly, so no discretisation error remains. */
  readonly exact: boolean;
}

/** Safety cap on DP cells. Typical price sheets need ~2000, so this only bites on odd prices. */
export const DEFAULT_COST_CELLS = 200_000;

/** gcd of two non-negative integers. */
function gcdInt(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/**
 * The LARGEST cost quantum dividing every one of `costs` exactly, or undefined if they aren't
 * commensurable at ≤6 decimal places.
 *
 * This is what makes the CDF below exact rather than approximate, and it matters more than it looks:
 * with a quantum picked off the budget instead (h = B/G), each atom rounds by up to h and the error
 * COMPOUNDS once per restart — a plan that can restart B/c_min times drifts by (B/c_min)·h, which on
 * a 200ex budget with 0.2ex chaos orbs and G=4096 is a ~49ex drift. Dividing the prices instead puts
 * every atom exactly on a cell boundary, so there is nothing to round and no drift to compound. Real
 * sheets (0.2, 1, 1.5, 15, …) give a 0.1 quantum ⇒ ~2000 cells for a 200ex budget.
 */
function exactQuantum(costs: readonly number[]): number | undefined {
  const positive = costs.filter((c) => c > 0);
  if (positive.length === 0) return undefined;
  for (let d = 0; d <= 6; d++) {
    const scale = Math.pow(10, d);
    let g = 0;
    let ok = true;
    for (const c of positive) {
      const v = c * scale;
      const r = Math.round(v);
      // ABSOLUTE tolerance, deliberately: a relative one (1e-6·|v|) grows with the scale and by d=6
      // would "accept" π as 3141593/10⁶ — making `exact` a claim we hadn't earned. 1e-6 absolute still
      // absorbs float noise (0.1+0.2 → 0.30000000000000004) but rejects a truly incommensurable price.
      if (Math.abs(v - r) > 1e-6) {
        ok = false;
        break;
      }
      g = gcdInt(g, r);
    }
    if (ok && g > 0) return g / scale;
  }
  return undefined;
}

/**
 * P(you actually finish this plan spending ≤ `budget`) under the same restart-on-first-failure model
 * as `planExpectedCost` — the honest companion to `expected`, which is only a mean and busts about
 * half the time.
 *
 * Analytic, not Monte Carlo. Condition on the FIRST attempt and recurse on the remaining budget:
 *
 *     g(x) = S_n·1[C ≤ x]  +  Σ_k S_{k-1}(1−p_k)·g(x − A_k)     (`runCost` in C and every A_k; `oneRun`: no Σ)
 *
 * with S_k = Π_{j≤k} p_j, A_k = Σ_{j≤k} c_j, C = A_n (each split in two by an Omen of Abyssal Echoes, `attemptBranches`). Every restart count is folded in implicitly by
 * the recursion — we never iterate the geometric tail (at S_n ≈ 1e-4 that would need ~276k
 * convolutions to reach the same answer).
 *
 * `x` is discretised in units of a cost quantum, so each g(x) reads only strictly-smaller cells
 * (A_k > 0) and one forward sweep suffices: O(cells × branches). The quantum is chosen to DIVIDE the
 * plan's costs (see `exactQuantum`), which leaves nothing to round — hence `exact: true` and
 * lower === upper. Only incommensurable prices (or a budget/quantum ratio past `maxCells`) fall back
 * to a uniform grid; there, rounding every cost DOWN makes the plan look cheaper and yields an UPPER
 * bound while rounding UP yields a LOWER bound, so the pair still brackets the truth rather than
 * hiding the error.
 *
 * Evaluating at cell floor(budget/h) is not a truncation: every reachable total cost is a sum of
 * atoms, hence a multiple of h, so no attainable cost hides in (floor(budget/h)·h, budget].
 */
export function planCostCdf(
  prices: Prices, plan: PlanResult, steps: readonly PlanStep[], budget: number, opts: CostCdfOptions = {},
): CostCdfBounds {
  const run = attemptBranches(prices, plan, steps);
  const runCost = opts.runCost ?? 0;
  const started = (b: AttemptBranch): AttemptBranch => ({ cost: b.cost + runCost, prob: b.prob });
  const successes = run.successes.map(started);
  const within = (bs: readonly AttemptBranch[], most: number): number => bs.reduce((s, b) => (b.cost <= most ? s + b.prob : s), 0);
  if (opts.oneRun) {
    const p = within(successes, budget + 1e-9);
    return { lower: p, upper: p, exact: true };
  }
  const fails = run.fails.map(started);
  // A plan that can never complete never completes within any budget.
  if (within(successes, Infinity) <= 0 || budget < 0) return { lower: 0, upper: 0, exact: true };
  // Degenerate: with a zero budget (or a wholly free plan) the answer needs no sweep.
  const costless = [...successes, ...fails].every((b) => b.cost === 0);
  if (budget === 0 || costless) {
    const free = within(successes, 0);
    const p = costless ? 1 : free > 0 ? free / (1 - within(fails, 0)) : 0;
    return { lower: p, upper: p, exact: true };
  }

  const maxCells = Math.max(1, Math.floor(opts.maxCells ?? DEFAULT_COST_CELLS));
  const quantum = exactQuantum([...fails, ...successes].map((b) => b.cost));
  const exact = quantum !== undefined && budget / quantum <= maxCells;
  const h = exact ? quantum : budget / maxCells;
  // floor, NOT max(1, floor): cell i represents a cost of i·h, so when the budget can't even cover one
  // quantum the honest cell count is 0 (only a free plan fits) — clamping up to 1 would invent a cell
  // ABOVE the budget and report plans as affordable that aren't.
  const cells = Math.max(0, Math.min(maxCells, Math.floor(budget / h + 1e-6)));

  const sweep = (round: (x: number) => number): number => {
    const done = successes.map((s) => ({ cost: round(s.cost / h), prob: s.prob }));
    if (done.every((s) => s.cost > cells)) return 0; // one clean run already busts the budget
    // A failing branch that rounds to zero cost is a self-loop — g(x) sits on both sides. Solve it
    // algebraically (divide by 1 − q0) instead of recursing forever. Branches costing more than the
    // whole budget contribute g(negative) = 0, so they simply drop out (no renormalisation!).
    let q0 = 0;
    const atoms: AttemptBranch[] = [];
    for (const f of fails) {
      const i = round(f.cost / h);
      if (i === 0) q0 += f.prob;
      else if (i <= cells) atoms.push({ cost: i, prob: f.prob });
    }
    if (q0 >= 1) return 0; // every miss is free and success impossible — unreachable (success > 0), defensive
    const g = new Float64Array(cells + 1);
    for (let i = 0; i <= cells; i++) {
      let acc = 0;
      for (const s of done) if (i >= s.cost) acc += s.prob;
      for (const a of atoms) {
        const j = i - a.cost;
        if (j >= 0) acc += a.prob * g[j]!;
      }
      g[i] = acc / (1 - q0);
    }
    return Math.min(1, Math.max(0, g[cells]!));
  };

  // With an exact quantum every cost IS a whole number of cells, so one sweep is the answer — rounded to
  // the NEAREST cell: a float sum a hair under its cell (3.242 + 680.454) floored to the cell below, where
  // a one-cell cost is free, and a 683.7 ex craft read "100% within 1 ex" (2026-12-22).
  const upper = sweep(exact ? Math.round : Math.floor);
  return exact ? { lower: upper, upper, exact: true } : { lower: sweep(Math.ceil), upper, exact: false };
}

export interface CostBreakdown {
  /** Expected total cost to complete, under the restart-on-first-failure model (∞ if unachievable). */
  readonly expected: number;
  /** Cost of one run that gets to the last step (Σ average step costs) — the numerator's "everything lands" case. */
  readonly perAttempt: number;
  /** Expected number of full restarts = 1 / P(total) (∞ if P=0). */
  readonly expectedAttempts: number;
}

/**
 * Expected cost of `plan` (its per-step probabilities) given `steps` (their currencies/omens) under
 * the restart-on-first-failure model. `steps` and `plan.steps` must line up 1:1.
 */
export function planExpectedCost(prices: Prices, plan: PlanResult, steps: readonly PlanStep[]): CostBreakdown {
  let survive = 1; // S_{k-1}
  let numerator = 0;
  let perAttempt = 0;
  for (let k = 0; k < steps.length; k++) {
    const c = averageStepCost(prices, steps[k]!, plan.steps[k]!.reroll?.spent);
    perAttempt += c;
    numerator += c * survive;
    survive *= plan.steps[k]!.prob; // S_k
  }
  const total = survive; // S_n = P(total)
  return {
    expected: total > 0 ? numerator / total : Infinity,
    perAttempt,
    expectedAttempts: total > 0 ? 1 / total : Infinity,
  };
}
