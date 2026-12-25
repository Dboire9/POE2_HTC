// The from-item MDP's ACTION SPACE — every currency the policy may play, what each costs, and the
// distribution over next states it induces. Split out of markovFromItem.ts so the solver there reads
// as orchestration and this file owns "what can I do from here, and where does it land me".
//
// Actions fan out over the levers the price sheet actually lists: Exalted Orbs at base/Greater/Perfect
// strength (ilvl floor 0/35/50, which shrinks the below-tier band — a Perfect Exalt can skip the
// off-tier trap), side-constrained exalts and annuls (Omen of Sinistral/Dextral), and Chaos. A strength
// or omen with no price is NOT offered, so a missing price can't mint a free super-orb.

import { CURRENCY_FLOOR, type ItemBase, type Mod, type PatchData } from '../../engine/src/types.ts';
import { excluded, familiesOf, modTierWeight, poolTotalWeight, resolveMod } from '../../engine/src/pool.ts';
import type { DesecrationBossOmen } from '../../engine/src/probability.ts';
import {
  ANCIENT_BONE_FLOOR, carvedInReach, DESECRATION_OFFER_COUNT, desecrationOmenForMod, essenceRivals, isEssenceMod,
} from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { alchemyOutcomes } from './markovAlchemy.ts';
import { createJunk } from './markovJunk.ts';
import type { Siblings } from './markovSiblings.ts';
import { ECHOES_OMEN, cheapestEssenceLevel, essenceLevelOf, stepIsPriced } from './cost.ts';
import type { ActionDef, DesecrateAction, ExaltStrength, McAction } from './markovActionTypes.ts';
import { actionCostOf, addPriceKey, allowsAction, pricedStepOf, strengthPriceKey } from './markovActionTypes.ts';
import type { Dist, FlagCode, McRarity, McState, McTarget, SideIndex, StateEncoder } from './markovState.ts';
import type { RemovalOdds } from './markovWhittling.ts';
import { ceilingChoices, createWhittling } from './markovWhittling.ts';
import type { EssenceFillers } from './essenceFillers.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, addTo, anyWeightOf, bit, decodeState,
  encodeState as encodeStateRaw, flagJunkSide, flagTarget, flaggedTarget, has, hasDesecrated,
  occupiedFamilies, perSideCap, popcount, prefUsed, representative, succWeightOf, sufUsed,
} from './markovState.ts';

import type { CatalystTag, CatalystWeights } from './markovCatalyst.ts';
import { catalystWeights, usefulTags } from './markovCatalyst.ts';

export type { ActionDef, ExaltStrength, McAction } from './markovActionTypes.ts';
export {
  REACHABLE_FLOORS, actionCostOf, actionPriceParts, allowsAction, forgemarkCount, pricedStepOf,
} from './markovActionTypes.ts';

const NO_EXTRA = { succ: 0, any: 0 } as const;

/** Everything the distribution builders close over — resolved once per solve. */
export interface ActionSpaceParams {
  readonly data: PatchData;
  readonly prices: Prices;
  /** Item level — caps which tiers can roll. */
  readonly level: number;
  /** The base's pools: `normal` feeds exalts/chaos, `desecrated` feeds Desecrations. */
  readonly pools: ItemBase['pools'];
  readonly list: readonly McTarget[];
  readonly side: SideIndex;
  /**
   * The base's Rare per-side limits (`limitsOf`) — a socketed Serle's Triumph allows a fourth suffix.
   * Absent means the game's three a side. The Magic rung holds one per side whatever this says.
   */
  readonly limits?: { readonly prefixes: number; readonly suffixes: number; readonly crafted?: number };
  /** Whether desecration is in play at all — see `desecratable` in markovFromItem. */
  readonly desecratable: boolean;
  /** Currencies the player doesn't have; actions needing one are never offered. */
  readonly policy?: CurrencyPolicy;
  /** False on armour: boss omens are "Weapon or Jewellery" only, and every desecrate action here
   *  carries one. See `bossOmenAllowed`. */
  readonly bossTargetable: boolean;
  /**
   * How a successor state is spelt. Defaults to `encodeState`; `markovFromItem` supplies a
   * canonicalising encoder when the target has interchangeable alternatives, which collapses the
   * permuted spellings of one situation onto a single state. See markovSymmetry.ts.
   */
  readonly encode?: StateEncoder;
  /**
   * Whether the craft can be abandoned and begun again, and at what price.
   *
   * Absent for a held item: a specific Rare in your stash cannot be rebought, which is the whole
   * premise of the push-forward model. Present for a from-white craft, where it is not a refinement
   * but a requirement — a white base costs almost nothing, so without this action the policy is forced
   * to dig a bad Transmute out with a 158.7ex Annulment instead of throwing away 0.18ex and rerolling,
   * and every from-white number would come out far too high.
   */
  readonly restart?: { readonly cost: number; readonly dist: Dist };
  /**
   * Each position's same-side family siblings, and which position each one blocks (markovSiblings.ts).
   * A roll of one lands that position as `blocked` — exactly what its own off-tier roll does. Absent
   * means none, which is every craft whose targets share a family with nothing the base can roll.
   */
  readonly siblings?: Pick<Siblings, 'sameSide' | 'blocks'>;
  /**
   * Take each junk mod's family out of the next roll's pool, as the game does — on average (TODO 23).
   * The lattice counts junk, never which junk, so without this every roll with junk on the item is
   * priced a little worse than it is. See markovJunk.ts.
   */
  readonly junkFamilies?: boolean;
  /**
   * Offer a Chaos Orb with the Omen of Whittling (TODO 12b) — on a Rare, where the sheet prices the omen
   * and the player has not excluded it, like every other omen. OFF unless `true`: the level model fails the
   * replay (docs/validation.md, 2026-11-22: a whittle's survivors are its high-level mods, which the
   * average forgets). `'ceiling'` offers
   * instead the best-case stand-in, whose removal the player names (`WhittlingChoice`): a measurement
   * that bounds what the real omen could save, never passed by the app.
   */
  readonly whittling?: boolean | 'ceiling';
  /** Junk no state counts that keeps its family out of every roll: a forged class's fractured junk. */
  readonly fixedJunk?: { readonly prefix: number; readonly suffix: number };
  /**
   * The essence-cycle loop's remover (`removerOutcomes`): per side, the cheapest priced Perfect Essence or
   * Alloy mod no target wants, and the base's own per-side caps (to count the fractured slots a held or
   * forged item has lost). Absent wherever `resolveProblem` did not build it.
   */
  /** The full-side rules (`MarkovOptions.fullSideRules`): ON unless `false`. Off, a full side refuses a bone
   *  and an un-omened Perfect Essence, and the remover is never offered — the model before 2026-12-21. */
  readonly fullSideRules?: boolean;
  readonly remover?: {
    readonly mods: { readonly prefix?: string; readonly suffix?: string };
    readonly baseLimits: { readonly prefixes: number; readonly suffixes: number };
  };
  /** Offer the Orb of Alchemy below Rare (`alchemyOutcomes`): set unless the item holds a fractured mod. */
  readonly alchemy?: boolean;
  /** Catalysed Exalts (markovCatalyst.ts): the tags on offer, and how many times likelier each makes its modifiers. */
  readonly catalysts?: { readonly tags: readonly CatalystTag[]; readonly times: number };
  /** An Essence that only fills a free position (`fillerOutcomes`), per side. Built by `essenceFillers`. */
  readonly fillers?: EssenceFillers;
}

/**
 * Build the action space for one solve. Returns `actionsOf`, which yields every action available in a
 * given state together with its cost and outcome distribution — the only thing the solver needs.
 */
export function createActionSpace(params: ActionSpaceParams): {
  actionsOf: (s: McState) => ActionDef[];
  /** One weighted add at `floor`, both sides — the draw a Forgemark reveal repeats (markovForgemark.ts). */
  addOutcomes: (s: McState, floor: number) => Dist;
} {
  const {
    data, prices, level, pools, list, side, desecratable, policy, bossTargetable, restart,
    limits = { prefixes: perSideCap('rare'), suffixes: perSideCap('rare') },
  } = params;
  const n = list.length;
  // THE choke point. Every successor in this file is named through `encodeState`, so canonicalising
  // here reaches all of them at once — no call site below knows, or needs to, that two arrangements of
  // an interchangeable pair are one state. `addTo` already sums duplicates, so the collapse is free.
  const encodeState: StateEncoder = params.encode ?? encodeStateRaw;
  const fixedJunk = params.fixedJunk ?? { prefix: 0, suffix: 0 };

  // Per-position weights: success = a roll that fills it; any = one that occupies its family at all.
  // Both sum over the position's members — see `succWeightOf` in markovState.ts for why, and for why
  // the interchangeability test has to ask through the same function.
  const succWeight = (t: McTarget, floor: number): number => succWeightOf(t, floor, level);
  const anyWeight = (t: McTarget, floor: number): number => anyWeightOf(t, floor, level);
  // Only mods in the NORMAL pool can be exalted/chaosed on. A desecrated target carries its own tier
  // weight, but it is absent from poolTotalWeight's denominator — counting it in the numerator would
  // let an Exalt conjure a desecrated mod and break the distribution's sum.
  const rollable = (t: McTarget): boolean => representative(t).source === 'normal';
  const sameSide = params.siblings?.sameSide ?? [];
  const blocks = params.siblings?.blocks ?? new Map<string, number>();
  /**
   * Weight at `floor` of the mods that would land position `i` as BLOCKED without being it — its
   * same-side family siblings (markovSiblings.ts). Normal-pool ones for an Exalt-like roll; a Desecration
   * draws from both pools, so `withDesecrated` adds the carved ones. Zero for every position with none.
   */
  const siblingWeight = (i: number, floor: number, withDesecrated: boolean): number => {
    let w = 0;
    for (const m of sameSide[i] ?? []) if (withDesecrated || m.source === 'normal') w += modTierWeight(m, floor, level);
    return w;
  };

  // Strengths/omens available on the price sheet (base always; the rest only if listed) AND not
  // excluded by the player. Pruning here rather than only in `push` keeps the solver from building
  // outcome distributions for actions that can never be offered — with omens excluded that is most of
  // the branching factor.
  const notExcluded = (key: string): boolean => !policy?.excluded.has(key);
  const strengths: ExaltStrength[] = (['base', 'greater', 'perfect'] as const)
    .filter((s) => s === 'base' || prices.currency[strengthPriceKey(s)] !== undefined)
    .filter((s) => notExcluded(strengthPriceKey(s)));
  const catalysts = params.catalysts?.tags ?? [];
  const catalysed = new Map(catalysts.map((tag) => [tag, catalystWeights(data, level, tag, params.catalysts!.times)]));
  const omenOk = (id: string): boolean => prices.omens[id] !== undefined && notExcluded(id);
  const sinistralExaltOk = omenOk('OmenofSinistralExaltation');
  const dextralExaltOk = omenOk('OmenofDextralExaltation');
  const lightOk = omenOk('OmenofLight');
  const necromancyOk = (sd: 'prefix' | 'suffix'): boolean =>
    omenOk(sd === 'prefix' ? 'OmenofSinistralNecromancy' : 'OmenofDextralNecromancy');
  // The omen is spent only on a reroll, so its price travels as the reroll's cost — never in an action's
  // up-front `cost` (see ECHOES_OMEN in cost.ts).
  const echoesPrice = prices.omens[ECHOES_OMEN];
  const echoesOk = echoesPrice !== undefined && notExcluded(ECHOES_OMEN);
  // The grades of bone this solve can spend: a Preserved one wherever desecration is in play, an Ancient
  // one only where the sheet prices it — an absent price must never read as a free bone. Exclusion is
  // enforced by `push` like everything else.
  const bonesOffered: readonly Pick<DesecrateAction, 'ancient'>[] = [
    {},
    ...(prices.currency.desecrate_ancient !== undefined && notExcluded('desecrate_ancient')
      ? [{ ancient: true } as const] : []),
  ];

  // Slot room depends on the RARITY, not on the Rare cap: a Magic item holds one per side. The `into`
  // override is for a Regal, which converts to Rare as it adds and so places against the Rare cap.
  const prefixOpenIn = (s: McState, into: McRarity = s.rarity): boolean =>
    prefUsed(s, side) < perSideCap(into, limits.prefixes);
  const suffixOpenIn = (s: McState, into: McRarity = s.rarity): boolean =>
    sufUsed(s, side) < perSideCap(into, limits.suffixes);

  // What the junk on a side takes out of a roll's pool, on average (markovJunk.ts). An item that cannot be
  // started over on is cleaned and rolled again, so its junk is not the last roll's: `looped`.
  const junkTakesOut = createJunk(data, pools, level, occupiedFamilies((1 << n) - 1, 0, list));
  const looped = (s: McState): boolean => restart === undefined && s.rarity === 'rare';

  /** The add-distribution from a state at ilvl `floor`, optionally constrained to one side (side omen).
   *  A weighted add lands a target at tier (→ present), the target below tier (→ blocked), or foreign
   *  junk (→ jp/js). Empty if no slot is open or nothing is addable; probabilities sum to 1. */
  const addOutcomes = (
    s: McState, floor: number, constrainTo?: 'prefix' | 'suffix',
    /** Rarity the item ends at. Same as it started for an Exalt/Augment; 'magic' for a Transmute,
     *  'rare' for a Regal — those two convert as they add, which is also what opens the extra slots. */
    into: McRarity = s.rarity,
    /** What a catalyst adds to its tag's weights (markovCatalyst.ts). */
    boost?: CatalystWeights,
  ): Dist => {
    const prefixOpen = constrainTo !== 'suffix' && prefixOpenIn(s, into);
    const suffixOpen = constrainTo !== 'prefix' && suffixOpenIn(s, into);
    const occ = occupiedFamilies(s.present, s.blocked, list);
    // What the positions could draw on each side: their own weight and their siblings'. The rest of the
    // side is junk — which, with `junkFamilies`, the junk already on the item has made smaller.
    const positionWeight = { prefix: 0, suffix: 0 };
    const positionExtra = { prefix: 0, suffix: 0 };
    const siblingExtra = (i: number): number => boost?.extraOfSiblings(sameSide[i], floor) ?? 0;
    for (let i = 0; i < n; i++) {
      if (has(s.present, i) || has(s.blocked, i)) continue;
      const t = list[i]!;
      if (excluded(representative(t), occ)) continue;
      positionWeight[t.type] += (rollable(t) ? anyWeight(t, floor) : 0) + siblingWeight(i, floor, false);
      if (boost) positionExtra[t.type] += (rollable(t) ? boost.extraOf(t, floor).any : 0) + siblingExtra(i);
    }
    const whole = (sd: 'prefix' | 'suffix', open: boolean): number =>
      (open ? poolTotalWeight(data, sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes, floor, level, occ) : 0);
    // Never below what the positions draw on: the correction only ever shrinks the junk share.
    const withoutJunk = (sd: 'prefix' | 'suffix', total: number, other: number, junkHeld: number): number => {
      if (!params.junkFamilies || junkHeld === 0 || total === 0) return total;
      const junk = Math.max(0, total - positionWeight[sd]);
      return total - Math.min(junk, junkTakesOut({
        side: sd, floor, held: junkHeld, carved: s.flagged === flagJunkSide(sd), grand: total + other, looped: looped(s),
      }));
    };
    const wholeSuffix = whole('suffix', suffixOpen);
    const wholePrefix = whole('prefix', prefixOpen);
    const plainPref = withoutJunk('prefix', wholePrefix, wholeSuffix, s.jp + fixedJunk.prefix);
    const plainSuf = withoutJunk('suffix', wholeSuffix, plainPref, s.js + fixedJunk.suffix);
    // With a catalyst: the junk on the item has taken out the same SHARE of the tagged junk as of the rest.
    const lifted = (sd: 'prefix' | 'suffix', total: number, full: number): number => {
      if (!boost || full === 0) return total;
      const junk = full - positionWeight[sd];
      const left = junk > 0 ? (total - positionWeight[sd]) / junk : 1;
      const extra = boost.extraOfPool(sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes, floor, occ);
      return total + positionExtra[sd] + Math.max(0, extra - positionExtra[sd]) * left;
    };
    const prefTotal = lifted('prefix', plainPref, wholePrefix);
    const sufTotal = lifted('suffix', plainSuf, wholeSuffix);
    const grand = prefTotal + sufTotal;
    const out: Dist = new Map();
    if (grand <= 0) return out;
    let anyPref = 0; // Σ whole-family weight of the free positions on the prefix side (the non-junk share)
    let anySuf = 0;
    for (let i = 0; i < n; i++) {
      if (has(s.present, i) || has(s.blocked, i)) continue; // family already occupied
      const t = list[i]!;
      if (excluded(representative(t), occ)) continue; // defensive (validated distinct upstream)
      const open = t.type === 'prefix' ? prefixOpen : suffixOpen;
      if (!open) continue;
      // An Exalt can't produce a desecrated or essence-only mod — but it can still roll one of that
      // position's same-side siblings, which blocks it all the same.
      const more = boost && rollable(t) ? boost.extraOf(t, floor) : NO_EXTRA;
      const succ = rollable(t) ? succWeight(t, floor) + more.succ : 0;
      const any = rollable(t) ? anyWeight(t, floor) + more.any : 0;
      const sib = siblingWeight(i, floor, false) + siblingExtra(i);
      if (succ > 0) addTo(out, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, s.flagged, into), succ / grand);
      const below = any - succ + sib;
      if (below > 0) addTo(out, encodeState(s.present, s.blocked | bit(i), s.jp, s.js, s.flagged, into), below / grand);
      if (t.type === 'prefix') anyPref += any + sib; else anySuf += any + sib;
    }
    // Everything else the add can produce is foreign junk on its side: a family no position is in.
    const junkPref = Math.max(0, prefTotal - anyPref);
    const junkSuf = Math.max(0, sufTotal - anySuf);
    if (junkPref > 0) addTo(out, encodeState(s.present, s.blocked, s.jp + 1, s.js, s.flagged, into), junkPref / grand);
    if (junkSuf > 0) addTo(out, encodeState(s.present, s.blocked, s.jp, s.js + 1, s.flagged, into), junkSuf / grand);
    return out;
  };

  /**
   * The removal distribution, optionally constrained to one side (omen annul). Removes a uniformly-
   * random removable mod: a non-fractured present target (→ absent), a blocked off-tier roll (→ frees
   * the family, target addable again), junk, or the desecrated mod if the item carries one.
   *
   * NOTHING is spared here, and that includes the desecrated mod. A Chaos Orb takes it at the same
   * uniform odds as any other affix, and so does an Annulment — which is what leaves the Omen of Light
   * something to be for: it makes that removal CERTAIN, not possible.
   *
   * There was a `sparesCarvedWhenAble` flag here for a few hours on 2026-08-24, built on a ruling that
   * a Chaos cannot touch a desecrated mod. That ruling was RETRACTED by the user in the same
   * conversation and the retraction was missed, so it shipped. See docs/validation.md.
   */
  /*
   * `odds` replaces the uniform pick with the Omen of Whittling's, branch by branch (markovWhittling.ts);
   * the branches and the flag each one leaves are the same. A branch it gives no chance is left out.
   */
  const removeOutcomes = (s: McState, constrainTo?: 'prefix' | 'suffix', odds?: RemovalOdds): Dist => {
    const presentRem: number[] = [];
    const blockedRem: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = list[i]!;
      if (constrainTo && t.type !== constrainTo) continue;
      if (has(s.present, i) && !t.fractured) presentRem.push(i);
      if (has(s.blocked, i)) blockedRem.push(i); // an off-tier occupier is a random roll — never locked
    }
    const jpRem = constrainTo === 'suffix' ? 0 : s.jp;
    const jsRem = constrainTo === 'prefix' ? 0 : s.js;
    const total = presentRem.length + blockedRem.length + jpRem + jsRem;
    const out: Dist = new Map();
    if (total <= 0) return out;
    // Removing the flagged mod frees the item to be desecrated again, so every branch has to say
    // whether it took that one.
    const flaggedIdx = flaggedTarget(s.flagged);
    const after = (i: number): FlagCode => (flaggedIdx === i ? FLAG_NONE : s.flagged);
    const pick = (i: number): number => (odds ? odds.position.get(i) ?? 0 : 1 / total);
    for (const i of presentRem) {
      const p = pick(i);
      if (p > 0) addTo(out, encodeState(s.present & ~bit(i), s.blocked, s.jp, s.js, after(i), s.rarity), p);
    }
    for (const i of blockedRem) {
      const p = pick(i);
      if (p > 0) addTo(out, encodeState(s.present, s.blocked & ~bit(i), s.jp, s.js, after(i), s.rarity), p);
    }
    /**
     * Junk removal splits when the flagged mod is one of that side's junk.
     *
     * Junk mods are interchangeable except in this one respect, so with `jp = 2` and one of them
     * flagged, a random removal takes the flagged one half the time. Collapsing that to "the flag
     * survives" would make the item harder to free than it is; collapsing it the other way would make
     * clearing the flag free.
     */
    const junk = (count: number, side: 'prefix' | 'suffix'): void => {
      if (count <= 0) return;
      const jp = side === 'prefix' ? s.jp - 1 : s.jp;
      const js = side === 'suffix' ? s.js - 1 : s.js;
      const share = count / total;
      if (s.flagged === flagJunkSide(side)) {
        const flagged = odds ? odds.junk[side].flagged : share / count;
        if (flagged > 0) addTo(out, encodeState(s.present, s.blocked, jp, js, FLAG_NONE, s.rarity), flagged);
        if (count > 1) {
          const plain = odds ? odds.junk[side].plain : share * (count - 1) / count;
          if (plain > 0) addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, s.rarity), plain);
        }
        return;
      }
      const plain = odds ? odds.junk[side].plain : share;
      if (plain > 0) addTo(out, encodeState(s.present, s.blocked, jp, js, s.flagged, s.rarity), plain);
    };
    junk(jpRem, 'prefix');
    junk(jsRem, 'suffix');
    return out;
  };

  /**
   * Omen of Light: removes the item's flagged mod outright (P=1), wherever it sits and whatever pool it
   * came from — an ORDINARY mod a bone placed counts, confirmed 2026-08-24. Empty when nothing is
   * flagged, and `push` drops empty distributions, so the action simply isn't offered there.
   *
   * Removing a flagged TARGET is a real move, not a mistake: it is how you free the item to desecrate
   * again when the bone landed the wrong thing, and the solver decides whether that is worth it.
   */
  const lightOutcomes = (s: McState): Dist => {
    const out: Dist = new Map();
    if (s.flagged === FLAG_NONE) return out;
    if (s.flagged === FLAG_JUNK_PREFIX) {
      addTo(out, encodeState(s.present, s.blocked, s.jp - 1, s.js, FLAG_NONE, s.rarity), 1);
      return out;
    }
    if (s.flagged === FLAG_JUNK_SUFFIX) {
      addTo(out, encodeState(s.present, s.blocked, s.jp, s.js - 1, FLAG_NONE, s.rarity), 1);
      return out;
    }
    const i = flaggedTarget(s.flagged);
    if (i < 0 || i >= n) return out;
    if (list[i]!.fractured) return out; // a fractured mod cannot be removed, by anything
    if (has(s.present, i)) addTo(out, encodeState(s.present & ~bit(i), s.blocked, s.jp, s.js, FLAG_NONE, s.rarity), 1);
    else if (has(s.blocked, i)) addTo(out, encodeState(s.present, s.blocked & ~bit(i), s.jp, s.js, FLAG_NONE, s.rarity), 1);
    return out;
  };

  /** Chaos = remove one uniformly-random mod, then add one weighted mod (base strength) on the freed item. */
  const chaosOutcomes = (s: McState): Dist => addAfter(removeOutcomes(s));
  /** The add half of a Chaos, after whichever removal: one weighted mod at base strength on each mid-state. */
  const addAfter = (removals: Dist): Dist => {
    const out: Dist = new Map();
    for (const [midKey, pRem] of removals) {
      const mid = decodeState(midKey);
      const adds = addOutcomes(mid, 0);
      if (adds.size === 0) { addTo(out, midKey, pRem); continue; } // no add possible → just the removal
      for (const [toKey, pAdd] of adds) addTo(out, toKey, pRem * pAdd);
    }
    return out;
  };

  // ── Desecration ────────────────────────────────────────────────────────────────────────────────
  // A boss omen draws COUNT-uniformly from that boss's desecrated pool (weights are ignored — see
  // validation.md D3). Unconstrained the draw spans both sides; a Necromancy side omen narrows it to
  // one, which is what recovers the engine's per-slot 1/N. Candidates whose family is already on the
  // item, or whose side is full, are excluded from the draw rather than wasting it — the same way
  // poolTotalWeight excludes occupied families from a normal add. So is a tier above the item's level.
  const bossPool: Record<DesecrationBossOmen, { readonly prefix: string[]; readonly suffix: string[] }> = {
    blackblooded: { prefix: [], suffix: [] }, liege: { prefix: [], suffix: [] }, sovereign: { prefix: [], suffix: [] },
  };
  if (desecratable) {
    for (const sd of ['prefix', 'suffix'] as const) {
      for (const id of sd === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes) {
        const mod = data.mods.get(id);
        if (!mod || !carvedInReach(mod, level)) continue;
        const boss = desecrationOmenForMod(mod);
        if (boss) bossPool[boss][sd].push(id);
      }
    }
  }

  /**
   * The bosses whose omen can land something this craft WANTS.
   *
   * A boss omen's only effect is to confine the draw to that boss's carved pool, so with none of that pool
   * among the targets every draw it makes is flagged junk — which a Preserved bone's own draw, or an
   * Exalt, puts on the item more cheaply. This is a pruning, NOT a proof: junk can be worth something
   * (filling a side steers the next Exalt), so an action that only adds junk is not dominated by
   * construction. Measured instead: dropping them changed no cost on the crafts in docs/validation.md
   * (2026-09-10), and on a weapon they are 18 of its 30 Desecration actions — the difference between
   * fubgun's staff finishing inside Exhaustive and not.
   */
  const bossesWanted = new Set<DesecrationBossOmen>();
  for (const t of list) {
    for (const m of t.mods) {
      const boss = m.mod.source === 'desecrated' ? desecrationOmenForMod(m.mod) : undefined;
      if (boss) bossesWanted.add(boss);
    }
  }

  const desecrateDraw = (s: McState, boss: DesecrationBossOmen, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    if (!desecratable || hasDesecrated(s)) return out; // an item holds at most one desecrated mod
    const occ = occupiedFamilies(s.present, s.blocked, list);
    const sides = (constrainTo ? [constrainTo] : ['prefix', 'suffix'] as const).filter(
      (sd) => (sd === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s)));
    const candidates: { id: string; sd: 'prefix' | 'suffix' }[] = [];
    for (const sd of sides) {
      for (const id of bossPool[boss][sd]) {
        const mod = data.mods.get(id)!;
        if (excluded(mod, occ)) continue; // family exclusion shrinks the pool (all of a mod's families)
        candidates.push({ id, sd });
      }
    }
    if (candidates.length === 0) return out;
    const p = 1 / candidates.length;
    for (const { id, sd } of candidates) {
      // A merged position answers to any of its members' ids, and two pool ids landing on one
      // position simply sum through `addTo` — which is right: either draw fills the slot.
      const i = list.findIndex((t) => t.mods.some((m) => m.mod.id === id));
      // A same-side sibling of a position blocks it (markovSiblings.ts) — and carries the bone's mark.
      const blocked = blocks.get(id);
      // Whatever the bone applies becomes the item's flagged mod — a target it wanted just as much as
      // junk it didn't. Landing a target you asked for still locks the item out of desecrating again.
      if (i >= 0) {
        addTo(out, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, flagTarget(i), s.rarity), p);
      } else if (blocked !== undefined) {
        addTo(out, encodeState(s.present, s.blocked | bit(blocked), s.jp, s.js, flagTarget(blocked), s.rarity), p);
      } else if (sd === 'prefix') {
        addTo(out, encodeState(s.present, s.blocked, s.jp + 1, s.js, FLAG_JUNK_PREFIX, s.rarity), p);
      } else {
        addTo(out, encodeState(s.present, s.blocked, s.jp, s.js + 1, FLAG_JUNK_SUFFIX, s.rarity), p);
      }
    }
    return out;
  };

  /**
   * The UNTARGETED desecration — no boss omen. The draw spans the base's combined normal ∪ desecrated
   * pool BY WEIGHT, which is exactly the model `desecrationProbability` gives the linear planner
   * (plan.ts's no-`boss` branch); keeping the two identical is the D8 lesson.
   *
   * This is the ONLY desecration an armour base can perform, since the boss omens are "Weapon or
   * Jewellery" only. On a weapon it sits alongside them as the cheap, long-odds alternative — and it
   * is what keeps a desecrated target reachable for a player who has excluded every omen. A
   * Sinistral/Dextral Necromancy omen still narrows it to one side: that omen constrains the SLOT,
   * not the boss, so no base gates it.
   *
   * Unlike a boss draw this can land a NORMAL mod, so the leftover weight splits two ways — foreign
   * normal weight and foreign desecrated weight BOTH become ordinary junk on their side, differing
   * only in that the bone's mod carries the flag. Which pool a mod came from stops mattering the
   * moment it is on the item: it occupies the same slot, blocks the same family, and is removed by the
   * same currencies. The two used to be tracked apart — junk on jp/js, desecrated on its own axis with
   * its own slot — which double-counted the desecrated mod as an extra affix the item did not have.
   */
  const desecrateAnyDraw = (s: McState, constrainTo?: 'prefix' | 'suffix', floor = 0): Dist => {
    const out: Dist = new Map();
    if (!desecratable || hasDesecrated(s)) return out; // an item holds at most one desecrated mod
    const prefixOpen = constrainTo !== 'suffix' && prefixOpenIn(s);
    const suffixOpen = constrainTo !== 'prefix' && suffixOpenIn(s);
    const occ = occupiedFamilies(s.present, s.blocked, list);
    // `floor` is the bone's grade: 0 for a Preserved bone, which has no minimum modifier level, and
    // ANCIENT_BONE_FLOOR for an Ancient one. Every desecrated mod in the data is ilvl 65, so only the
    // normal pool feels it. See desecrationBoneFor.
    const weigh = (ids: readonly string[], open: boolean): number =>
      (open ? poolTotalWeight(data, ids, floor, level, occ) : 0);
    // The positions that can land, and the whole-family weight they claim by side — the residue on each
    // side is junk, whichever pool it came out of.
    const landing: number[] = [];
    const claimed = { prefix: 0, suffix: 0 };
    for (let i = 0; i < n; i++) {
      if (has(s.present, i) || has(s.blocked, i)) continue; // family already occupied
      const t = list[i]!;
      const src = representative(t).source;
      if (src !== 'normal' && src !== 'desecrated') continue; // essence-only mods are in neither pool
      if (excluded(representative(t), occ)) continue;
      if (!(t.type === 'prefix' ? prefixOpen : suffixOpen)) continue;
      landing.push(i);
      claimed[t.type] += anyWeight(t, floor) + siblingWeight(i, floor, true);
    }
    // With `junkFamilies`, the junk already on the item has taken its families out of the normal pool —
    // on average, as in `addOutcomes`; never more than the side's junk.
    // No carved junk here: an item with a desecrated mod takes no bone.
    const whole = (sd: 'prefix' | 'suffix', open: boolean): number =>
      weigh(sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes, open)
      + weigh(sd === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes, open);
    const withoutJunk = (sd: 'prefix' | 'suffix', total: number, other: number, junkHeld: number): number => {
      if (!params.junkFamilies || junkHeld === 0 || total === 0) return total;
      return total - Math.min(Math.max(0, total - claimed[sd]), junkTakesOut({
        side: sd, floor, held: junkHeld, carved: false, grand: total + other, looped: looped(s),
      }));
    };
    const wholeSuffix = whole('suffix', suffixOpen);
    const prefTotal = withoutJunk('prefix', whole('prefix', prefixOpen), wholeSuffix, s.jp + fixedJunk.prefix);
    const sufTotal = withoutJunk('suffix', wholeSuffix, prefTotal, s.js + fixedJunk.suffix);
    const grand = prefTotal + sufTotal;
    if (grand <= 0) return out;
    for (const i of landing) {
      const t = list[i]!;
      const succ = succWeight(t, floor);
      const below = anyWeight(t, floor) - succ + siblingWeight(i, floor, true);
      if (succ > 0) addTo(out, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, flagTarget(i), s.rarity), succ / grand);
      if (below > 0) addTo(out, encodeState(s.present, s.blocked | bit(i), s.jp, s.js, flagTarget(i), s.rarity), below / grand);
    }
    const junkPref = Math.max(0, prefTotal - claimed.prefix);
    const junkSuf = Math.max(0, sufTotal - claimed.suffix);
    if (junkPref > 0) addTo(out, encodeState(s.present, s.blocked, s.jp + 1, s.js, FLAG_JUNK_PREFIX, s.rarity), junkPref / grand);
    if (junkSuf > 0) addTo(out, encodeState(s.present, s.blocked, s.jp, s.js + 1, FLAG_JUNK_SUFFIX, s.rarity), junkSuf / grand);
    return out;
  };

  /**
   * A bone on a FULL side REPLACES (the maintainer's ruling, 2026-12-21; plan.ts's desecrate `remove`): with
   * a Necromancy omen and that side full, or with none and the whole item full, it first removes a mod there
   * uniformly among the non-fractured, then draws onto what is left. The three offers are drawn AFTER the
   * removal, from that one item, so the per-draw `offer` arithmetic holds only when the removal has one
   * outcome — so the replace is offered only then (a pruning: on the loop it is always so, two of three
   * prefixes fractured). Where the draw has room it is the plain draw, unchanged.
   */
  const replacing = (s: McState, constrainTo: 'prefix' | 'suffix' | undefined, draw: (mid: McState) => Dist): Dist => {
    if (!desecratable || hasDesecrated(s)) return new Map();
    const full = constrainTo === 'prefix' ? !prefixOpenIn(s)
      : constrainTo === 'suffix' ? !suffixOpenIn(s) : !prefixOpenIn(s) && !suffixOpenIn(s);
    if (!full) return draw(s);
    if (params.fullSideRules === false) return new Map();
    const removals = removeOutcomes(s, constrainTo);
    if (removals.size !== 1) return new Map();
    const [midKey] = [...removals.keys()];
    return draw(decodeState(midKey!));
  };
  const desecrateOutcomes = (s: McState, boss: DesecrationBossOmen, constrainTo?: 'prefix' | 'suffix'): Dist =>
    replacing(s, constrainTo, (mid) => desecrateDraw(mid, boss, constrainTo));
  const desecrateAnyOutcomes = (s: McState, constrainTo?: 'prefix' | 'suffix', floor = 0): Dist =>
    replacing(s, constrainTo, (mid) => desecrateAnyDraw(mid, constrainTo, floor));

  // ── The remover (the essence-cycle loop's Alloy) ─────────────────────────────────────────────────
  // On a FULL side whose one removable mod is the item's desecrated mod, a Perfect Essence or Alloy adding
  // to that side removes it for certain (the full-side rule) and lands its own mod there as junk — an Omen
  // of Light's work for a few exalts. Offered only on the side with the most fractured slots, so a craft
  // never holds two crafted mods (one crafted at a time — the game's rule): `resolveProblem` builds it only
  // where no target and nothing held is crafted.
  const removerSide = ((): 'prefix' | 'suffix' | undefined => {
    const r = params.remover;
    if (!r || params.fullSideRules === false) return undefined;
    const lockedOn = (sd: 'prefix' | 'suffix'): number =>
      (sd === 'prefix' ? r.baseLimits.prefixes - limits.prefixes : r.baseLimits.suffixes - limits.suffixes)
      + list.filter((t) => t.fractured && t.type === sd).length;
    const lp = lockedOn('prefix');
    const ls = lockedOn('suffix');
    const sd = lp > ls ? 'prefix' : ls > lp ? 'suffix' : undefined;
    return sd !== undefined && r.mods[sd] !== undefined ? sd : undefined;
  })();
  const removerOutcomes = (s: McState, sd: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    if (s.rarity !== 'rare' || !hasDesecrated(s)) return out;
    if (sd === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s)) return out;
    const removals = removeOutcomes(s, sd);
    if (removals.size !== 1) return out;
    const mid = decodeState([...removals.keys()][0]!);
    if (hasDesecrated(mid)) return out; // the one removable mod was not the desecrated one
    addTo(out, encodeState(mid.present, mid.blocked, mid.jp + (sd === 'prefix' ? 1 : 0), mid.js + (sd === 'suffix' ? 1 : 0),
      FLAG_NONE, s.rarity), 1);
    return out;
  };

  // ── Perfect Essence ────────────────────────────────────────────────────────────────────────────
  // Forces its own mod on while eating one existing mod at random — so the removal half is exactly the
  // uniform draw removeOutcomes already computes (perfectEssenceProbability's 1/(pf+sf), 1/pf and 1/sf
  // branches are the same formulas), and the add half is deterministic. On an empty item there is
  // nothing to eat, so it simply adds (P=1), matching plan.ts's empty-item branch.
  //
  // The add is only legal if the target's side has room. When that side isn't full the removal can only
  // help, so every branch is legal; when it IS full the add depends on the removal landing on that same
  // side, which is guaranteed only under a matching Crystallisation omen. Rather than invent what the
  // game does in the ambiguous case, the action simply isn't offered there.
  /** Positions holding a crafted mod, of the `limits.crafted` an item may carry. */
  const craftedPositions = list.reduce((m, t, i) => (isEssenceMod(representative(t)) ? m | bit(i) : m), 0);
  /** The other mods the Essence behind position `i` can give, where they are positions (`essenceRivals`). */
  const rivalsAt = (i: number): number[] => {
    const ids = new Set(essenceRivals(data, pools.essence, representative(list[i]!)).map((m) => m.id));
    return ids.size === 0 ? [] : list.flatMap((t, j) => (ids.has(representative(t).id) ? [j] : []));
  };
  const perfectEssenceOutcomes = (s: McState, i: number, constrainTo?: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    const t = list[i]!;
    if (has(s.present, i) || has(s.blocked, i)) return out;
    // …or another position holds its family (the rolled mod it is an alternative to).
    if (excluded(representative(t), occupiedFamilies(s.present, s.blocked, list))) return out;
    const sideOpen = t.type === 'prefix' ? prefixOpenIn(s) : suffixOpenIn(s);
    // On a FULL side the essence removes from that side only (the maintainer's ruling, 2026-12-21) — what a
    // matching Crystallisation omen does. An omen pointing at the other side would free no room: not offered.
    if (!sideOpen && constrainTo !== undefined && constrainTo !== t.type) return out;
    if (!sideOpen && constrainTo === undefined && params.fullSideRules === false) return out;
    const removals = removeOutcomes(s, sideOpen ? constrainTo : t.type);
    if (removals.size === 0) {
      // Nothing removable: only legal when the item is genuinely empty, which is the deterministic add.
      const empty = s.present === 0 && s.blocked === 0 && s.jp === 0 && s.js === 0 && s.flagged === FLAG_NONE;
      const gives = empty ? [i, ...rivalsAt(i)] : [];
      for (const j of gives) addTo(out, encodeState(bit(j), 0, 0, 0, FLAG_NONE, s.rarity), 1 / gives.length);
      return out;
    }
    // It lands a crafted mod, and the item holds `limits.crafted` of them (plan.ts). Offered only where every
    // removal leaves room for it, so with one crafted mod allowed a wrong attribute has to come off first.
    const mids = [...removals].map(([k, p]) => ({ mid: decodeState(k), p }));
    if (mids.some(({ mid }) => popcount(mid.present & craftedPositions) >= (limits.crafted ?? 1))) return new Map();
    // The essence's own mod is never flagged; the removal half may well have cleared a flag, which
    // `removeOutcomes` has already recorded in each mid-state.
    for (const { mid, p } of mids) {
      const occ = occupiedFamilies(mid.present, mid.blocked, list);
      const gives = [i, ...rivalsAt(i).filter((j) => !has(mid.present, j) && !excluded(representative(list[j]!), occ))];
      for (const j of gives) {
        addTo(out, encodeState(mid.present | bit(j), mid.blocked, mid.jp, mid.js, mid.flagged, s.rarity), p / gives.length);
      }
    }
    return out;
  };
  /**
   * A REGULAR Essence: forces its mod on and converts the item Magic → Rare, removing nothing.
   *
   * The mirror of `essenceForcedProbability` (packages/engine/src/probability.ts), condition for
   * condition, because the two planners must agree on when a step is legal as well as what it costs —
   * that is the D8 lesson. One outcome at P=1 — except an Essence that picks an attribute at random
   * (`essenceRivals`): each one the item can still take equally likely, landing on its own position when it has
   * one and as junk otherwise. Not offered at a level too low for another attribute the craft also wants from
   * it: that attribute's own action buys a level good for both.
   *
   * The side-room check is against the RARE cap, not the Magic one, exactly as a Regal's is: the
   * essence converts as it adds, so the slot it needs is a slot on the item it produces. Checking the
   * Magic cap would refuse a legal essence on a 1-prefix Magic item.
   *
   * WHICH LEVEL is not this function's choice — see `essenceTargets` below.
   */
  /**
   * How often such an Essence picks the mod wanted (`own`) and each of its `rivals`, on a Magic item holding
   * `junk` unwanted modifiers on that side: one at most, and if it is a rolled attribute the Essence cannot give
   * that one. Which it is, is the odds of a roll at base strength.
   */
  const pickOdds = (rivals: readonly Mod[], junk: number, occ: ReadonlySet<string>): { own: number; each: number[] } => {
    const even = 1 / (1 + rivals.length);
    if (rivals.length === 0 || junk === 0) return { own: even, each: rivals.map(() => even) };
    const ids = pools.normal[rivals[0]!.type === 'prefix' ? 'prefixes' : 'suffixes'];
    const mine = occupiedFamilies((1 << n) - 1, 0, list);
    const could = ids.filter((id) => { const m = resolveMod(data, id); return !excluded(m, occ) && !excluded(m, mine); });
    const all = poolTotalWeight(data, could, 0, level);
    const share = rivals.map((r) => {
      const fams = new Set(familiesOf(r));
      return all === 0 ? 0 : poolTotalWeight(data, could.filter((id) => excluded(resolveMod(data, id), fams)), 0, level) / all;
    });
    const gone = share.reduce((a, b) => a + b, 0);
    const oneLess = 1 / rivals.length;
    return { own: (1 - gone) * even + gone * oneLess, each: share.map((x) => (1 - gone) * even + (gone - x) * oneLess) };
  };
  const essencePositions = list.reduce((m, t, i) => (representative(t).source === 'essence' ? m | bit(i) : m), 0);
  const essenceOutcomes = (s: McState, i: number, tierIndex: number): Dist => {
    const out: Dist = new Map();
    if (s.rarity !== 'magic') return out;              // a regular Essence needs a Magic item
    const t = list[i]!;
    if (has(s.present, i) || has(s.blocked, i)) return out;  // its family is already occupied
    // A Magic item never carries an essence mod (the Essence made it Rare), so a state that holds one is
    // not a Magic item anyone has. Only essence twins can put such a state in the lattice at all — and
    // `resolveProblem` prunes them — so this guard changes nothing reachable.
    if (essencePositions & s.present) return out;
    const mod = representative(t);
    const occ = occupiedFamilies(s.present, s.blocked, list);
    if (excluded(mod, occ)) return out;                // defensive (validated distinct upstream)
    const open = t.type === 'prefix' ? prefixOpenIn(s, 'rare') : suffixOpenIn(s, 'rare');
    if (!open) return out;
    const tier = mod.tiers[tierIndex];
    if (tier === undefined || tier.ilvl > level) return out;  // the level outranks the item
    const rivals = essenceRivals(data, pools.essence, mod).filter((r) => !excluded(r, occ));
    const { own, each } = pickOdds(rivals, mod.type === 'prefix' ? s.jp : s.js, occ);
    addTo(out, encodeState(s.present | bit(i), s.blocked, s.jp, s.js, s.flagged, 'rare'), own);
    for (const [k, r] of rivals.entries()) {
      const p = each[k]!;
      const j = list.findIndex((x) => representative(x).id === r.id);
      if (j < 0) {
        const pre = r.type === 'prefix' ? 1 : 0;
        addTo(out, encodeState(s.present, s.blocked, s.jp + pre, s.js + 1 - pre, s.flagged, 'rare'), p);
      } else if (list[j]!.mods[0]!.minIndex > tierIndex) return new Map();
      else addTo(out, encodeState(s.present | bit(j), s.blocked, s.jp, s.js, s.flagged, 'rare'), p);
    }
    return out;
  };

  /**
   * The essence targets, and the level each one is bought at.
   *
   * `cheapestEssenceLevel` (cost.ts) makes the choice, and BOTH planners call it — which is what keeps
   * them from pricing the same step two ways, the failure that produced the D8 desecration bug.
   *
   * It used to be `clamp(minTierIndex)` here and in optimize.ts, mirrored on purpose. That agreed, but
   * agreed on the wrong number: the sheet is not monotone in level (Essence of Abrasion runs Lesser
   * 116ex, Normal 107ex, Greater 0.81ex), and every level at or above `minIndex` satisfies the target
   * while rolling better stats. Fixed once, in the place they share.
   */
  const essenceTargets = list.map((t, i) => {
    const mod = representative(t);
    if (mod.source !== 'essence') return undefined;
    const tierIndex = cheapestEssenceLevel(prices, mod, t.mods[0]!.minIndex, level, policy);
    return { i, tierIndex, level: essenceLevelOf(mod.tiers[tierIndex]?.name), target: mod.id };
  }).filter((e) => e !== undefined);

  // ── An Essence that only fills a free position (TODO 40) ─────────────────────────────────────────
  // The mod is certain and so is its side, where a Regal's is neither: a Magic item holding everything asked
  // for, with one free position left, is finished by it. It lands as junk, and junk counts do not say that the
  // mod is a crafted one, so it is played where that cannot matter: where it FINISHES the item, or in a craft
  // where nothing else ever lands a crafted mod (`EssenceFillers.anywhere`). Never beside junk on its side: the
  // counts do not say which mod that is, and one of the filler's family would refuse it.
  const fillers = params.fillers;
  const fillerOutcomes = (s: McState, sd: 'prefix' | 'suffix'): Dist => {
    const out: Dist = new Map();
    const f = fillers!;
    if (s.rarity !== 'magic' || (craftedPositions & s.present) !== 0) return out; // one crafted mod an item
    if ((sd === 'prefix' ? s.jp : s.js) > 0) return out;
    if (!(sd === 'prefix' ? prefixOpenIn(s, 'rare') : suffixOpenIn(s, 'rare'))) return out;
    const to: McState = { ...s, jp: s.jp + (sd === 'prefix' ? 1 : 0), js: s.js + (sd === 'suffix' ? 1 : 0), rarity: 'rare' };
    if (!f.anywhere && !f.isGoal(to)) return out;
    addTo(out, encodeState(to.present, to.blocked, to.jp, to.js, to.flagged, 'rare'), 1);
    return out;
  };

  // Always singleton positions: a Perfect Essence FORCES its mod at its own price, so two of them are
  // a choice rather than a union and `mergeKey` keeps them apart (see markovSymmetry.ts).
  const perfectTargets = list.map((t, i) => (!t.obstacle && representative(t).source === 'perfect_essence' ? i : -1)).filter((i) => i >= 0);
  const crystallisationOk = (sd: 'prefix' | 'suffix'): boolean =>
    omenOk(sd === 'prefix' ? 'OmenofSinistralCrystallisation' : 'OmenofDextralCrystallisation');

  // ── Omen of Whittling ──────────────────────────────────────────────────────────────────────────
  // The real omen: the removal by level, averaged (markovWhittling.ts), then exactly a Chaos's add. Where
  // the level model has nothing to choose between it is the plain removal, which the fold then drops as
  // the dearer twin of the plain Chaos.
  const whittlingMode = params.whittling ?? false;
  const whittlingOk = omenOk('OmenofWhittling');
  const whittling = whittlingOk && whittlingMode === true ? createWhittling({
    data, level, pools, list, sameSide,
    // An Essence lands at the level the action space buys (`essenceTargets`); a Perfect Essence at the tier
    // the craft asks, as the replay places it.
    forcedTier: (i) => essenceTargets.find((e) => e.i === i)?.tierIndex ?? list[i]!.mods[0]!.minIndex,
  }) : undefined;
  const whittleOutcomes = (s: McState): Dist => {
    const odds = whittling!.oddsOf(s);
    return addAfter(removeOutcomes(s, undefined, odds));
  };
  /**
   * Two actions with the same outcome distribution are the SAME MOVE at two prices, and the dearer one
   * can never be worth playing: value is `(cost + Σ p·V)/(1 − pStay)`, which with the distribution held
   * fixed is monotone in cost. So the solver need only ever see the cheapest spelling of each
   * distribution — every sweep of both phases, and every policy-improvement round, then costs less.
   *
   * The redundancy is not a corner case; measured on real 0.5.0 crafts it is 23-31% of every action the
   * solver evaluates, from four independent causes:
   *
   *   • A SIDE OMEN that constrains nothing. `addOutcomes` uses `constrainTo` only to close the other
   *     side, so a Sinistral Exaltation is bit-identical to a plain one wherever the suffix side is
   *     already full — at 20-27x the price, since an omen costs that much more than the orb it wraps.
   *     (The opposite variant is already dropped by the empty-`dist` guard below, which is why it is
   *     the surviving one that duplicates.)
   *   • A STRENGTH that buys nothing. Greater/Perfect raise the minimum tier the roll can produce; on a
   *     high-ilvl base, or once the remaining addable mods all sit above the floor anyway, the
   *     distribution is unchanged and only the price moves.
   *   • A BOSS whose pool happens to be the whole legal pool — the case the desecrate block below has
   *     always noted, now acted on rather than merely tie-broken.
   *   • An OMEN OF LIGHT where the flagged mod is the only thing an Annulment could take, so making the
   *     removal certain makes no difference.
   *
   * Keeping the cheapest, first-pushed spelling reproduces today's policy EXACTLY rather than merely
   * costing the same: a strictly cheaper duplicate already had strictly lower value and already won the
   * argmin, and on equal cost the first survives, which is the order `bestAction`'s strict `<` already
   * resolved in. That is also the answer the player wants — the unomened action is pushed first
   * everywhere, so it is the one that survives: same odds, same cost, one fewer thing they must own.
   *
   * `isRestart` is part of the signature and MUST stay there. Phase A of the solve runs push-forward
   * only, so it skips restarts; an Annulment that empties a one-mod item lands on the start state with
   * P=1 exactly as a restart does, and folding those two together would leave phase A with no action at
   * all at that state — an Infinity where a real value belongs, and a different seed for phase B.
   *
   * The reroll is in it too: an Echoes-omened offer shares its plain twin's draw exactly and is worth
   * more, so should the two ever be offered side by side they are different moves.
   */
  const signatureOf = (action: McAction, dist: Dist, offer: number, reroll: boolean): string =>
    `${action.currency === 'restart'}|${offer}|${reroll ? 1 : 0}|`
    + [...dist].map(([k, p]) => `${k}=${p}`).sort().join(';');

  // The one place an action enters the space, so the one place exclusion has to hold. The `*Ok` gates
  // below also consult the policy, but only to avoid building distributions that would be thrown away
  // here — this is what makes the guarantee, not them.
  //
  // A factory rather than a plain function because the fold needs a second piece of per-state memory
  // alongside the action list, and the two must not drift apart: binding them together here means a
  // caller cannot hold one without the other, and `actionsOf` gets a `push` that reads exactly as it
  // did before the fold existed.
  const pusher = (acts: ActionDef[]) => {
    const seen = new Map<string, number>(); // outcome signature → its slot in `acts`
    return (action: McAction, dist: Dist, offer?: number, reroll?: { readonly cost: number }): void => {
      if (dist.size === 0) return;
      if (!allowsAction(policy, action)) return;
      // Unpriced is UNAVAILABLE, never free (`stepIsPriced`) — the same test the step planners apply.
      // This is what gates the boss omens, which had no price gate of their own (TODO 12d).
      if (action.currency !== 'restart' && !stepIsPriced(prices, pricedStepOf(action))) return;
      const cost = actionCostOf(prices, action);
      const def: ActionDef = {
        action, cost, dist, ...(offer === undefined ? {} : { offer }), ...(reroll ? { reroll } : {}),
      };
      const sig = signatureOf(action, dist, offer ?? 1, reroll !== undefined);
      const at = seen.get(sig);
      // Replace IN PLACE rather than appending, so the survivor keeps the earlier slot and the solver
      // still sees the push order the tie-breaks above rely on.
      if (at !== undefined) {
        const kept = acts[at]!;
        if (cost < kept.cost) acts[at] = { ...def, aliases: [...(kept.aliases ?? []), kept.action] };
        else if (kept.aliases) kept.aliases.push(action);
        else acts[at] = { ...kept, aliases: [action] };
        return;
      }
      seen.set(sig, acts.length);
      acts.push(def);
    };
  };

  let alchemised: Dist | undefined;

  /** Strengths this add currency can be bought at: base always, the rest only if priced and allowed. */
  const strengthsFor = (c: 'transmute' | 'augment' | 'regal'): ExaltStrength[] =>
    (['base', 'greater', 'perfect'] as const)
      .filter((st) => st === 'base' || prices.currency[addPriceKey(c, st)] !== undefined)
      .filter((st) => notExcluded(addPriceKey(c, st)));

  const actionsOf = (s: McState): ActionDef[] => {
    const acts: ActionDef[] = [];
    const push = pusher(acts);

    // ── Below Rare: the add-chain, and nothing else that needs a Rare item ────────────────────────
    // Transmute converts Normal→Magic, Regal converts Magic→Rare, and both add a mod as they do it —
    // which is why `addOutcomes` takes the rarity it lands in, not the one it started from. An Exalt,
    // a Chaos, a Desecration and a Perfect Essence all require a Rare item and are simply absent here;
    // that is the game's rule, enforced in plan.ts for the other planner and here for this one.
    if (s.rarity !== 'rare') {
      const chain: ('transmute' | 'augment' | 'regal')[] = s.rarity === 'normal' ? ['transmute'] : ['augment', 'regal'];
      if (params.alchemy) push({ currency: 'alchemy' }, alchemised ??= alchemyOutcomes(encodeState, (it) => addOutcomes(it, 0)));
      for (const currency of chain) {
        const into: McRarity = currency === 'regal' ? 'rare' : 'magic';
        for (const strength of strengthsFor(currency)) {
          push({ currency, strength }, addOutcomes(s, CURRENCY_FLOOR[currency][strength], undefined, into));
        }
      }
      // A regular Essence also converts Magic → Rare, forcing its mod instead of rolling one. It is
      // the ONLY way an essence-source target ever reaches the item, so without this the whole craft
      // is unreachable rather than merely expensive.
      for (const e of essenceTargets) {
        push({ currency: 'essence', target: e.target, tierIndex: e.tierIndex, level: e.level },
          essenceOutcomes(s, e.i, e.tierIndex));
      }
      for (const sd of ['prefix', 'suffix'] as const) {
        const e = fillers?.[sd];
        if (e) push({ currency: 'essence', ...e, filler: true }, fillerOutcomes(s, sd));
      }
      // An Annulment works on a Magic item too. It is nearly always the wrong move there — 158.7ex to
      // undo a 0.18ex Transmute — but the policy should reach that conclusion from the prices rather
      // than from the action being hidden.
      for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
        push({ currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, removeOutcomes(s, constrainTo));
      }
      if (restart) push({ currency: 'restart', cost: restart.cost }, restart.dist);
      return acts;
    }

    const exaltSides: (undefined | 'prefix' | 'suffix')[] = [undefined];
    if (sinistralExaltOk) exaltSides.push('prefix');
    if (dextralExaltOk) exaltSides.push('suffix');
    for (const constrainTo of exaltSides) {
      for (const strength of strengths) {
        push({ currency: 'exalt', strength, ...(constrainTo ? { side: constrainTo } : {}) },
          addOutcomes(s, CURRENCY_FLOOR.exalt[strength], constrainTo));
      }
    }
    // Never beside a side omen: nothing read says the two work on one Exalt (TODO 42).
    for (const catalyst of usefulTags(catalysts, list, s.present, s.blocked)) {
      for (const strength of strengths) {
        push({ currency: 'exalt', strength, catalyst },
          addOutcomes(s, CURRENCY_FLOOR.exalt[strength], undefined, s.rarity, catalysed.get(catalyst)));
      }
    }
    for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
      push({ currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, removeOutcomes(s, constrainTo));
    }
    if (lightOk) push({ currency: 'annul', light: true }, lightOutcomes(s));
    push({ currency: 'chaos' }, chaosOutcomes(s));
    if (whittling) push({ currency: 'chaos', whittling: true }, whittleOutcomes(s));
    else if (whittlingOk && whittlingMode === 'ceiling') {
      // The CEILING (TODO 12b): the removal the player names, then a Chaos's add — see `ceilingChoices`.
      for (const { choice, mid } of ceilingChoices(s, list, encodeState)) {
        push({ currency: 'chaos', whittling: true, named: choice }, addAfter(new Map([[mid, 1]])));
      }
    }
    if (desecratable) {
      // The untargeted draw is always available: it needs no omen, so nothing about the base or the
      // player's omen stock can gate it. On armour it is the ONLY desecration (see
      // desecrateAnyOutcomes); everywhere else it is the cheap alternative to a boss omen.
      //
      // It is pushed FIRST deliberately, and that ordering is now load-bearing rather than a tie-break.
      // Two of these CAN be the same draw — whenever the boss's pool happens to be the whole legal
      // pool — and `pusher` folds the later spelling into the earlier one, so the omen-free action is
      // the one that survives to the solver at all: same odds, same cost, one fewer thing the player
      // must own. (It used to survive only by winning `bestAction`'s strict `<`, after both had been
      // evaluated on every sweep.)
      //
      // Where the player has an Omen of Abyssal Echoes every draw is offered WITH it, and not also
      // without: the omen is spent only if they reroll, and they are free not to, so the omened draw is
      // worth at least the plain one in every state. Offering both would double the work for nothing.
      // Where the reroll is never worth taking, the solve publishes the step as the plain draw it then
      // is (`published` in markovFromItem.ts).
      const offerDraw = (action: DesecrateAction, dist: Dist): void => {
        if (echoesOk) push({ ...action, echoes: true }, dist, DESECRATION_OFFER_COUNT, { cost: echoesPrice });
        else push(action, dist, DESECRATION_OFFER_COUNT);
      };
      // Preserved first, then Ancient: where the floor changes nothing (every outcome of the draw already
      // at ilvl 40 or above) the two draws are identical, and the fold keeps the cheaper bone.
      for (const grade of bonesOffered) {
        const floor = grade.ancient ? ANCIENT_BONE_FLOOR : 0;
        offerDraw({ currency: 'desecrate', ...grade }, desecrateAnyOutcomes(s, undefined, floor));
        for (const sd of ['prefix', 'suffix'] as const) {
          if (necromancyOk(sd)) {
            offerDraw({ currency: 'desecrate', ...grade, side: sd }, desecrateAnyOutcomes(s, sd, floor));
          }
        }
      }
      // Boss targeting is "Weapon or Jewellery" only — offering it on armour would plan a step the
      // game refuses. Preserved bones only: a boss draw is count-uniform over carved mods, all ilvl 65,
      // so an Ancient bone's floor cannot change it — the same odds for a dearer bone.
      if (bossTargetable) {
        for (const boss of ['blackblooded', 'liege', 'sovereign'] as const) {
          if (!bossesWanted.has(boss)) continue;
          offerDraw({ currency: 'desecrate', boss }, desecrateOutcomes(s, boss));
          for (const sd of ['prefix', 'suffix'] as const) {
            if (necromancyOk(sd)) offerDraw({ currency: 'desecrate', boss, side: sd }, desecrateOutcomes(s, boss, sd));
          }
        }
      }
    }
    for (const i of perfectTargets) {
      const target = representative(list[i]!).id;
      push({ currency: 'perfect-essence', target }, perfectEssenceOutcomes(s, i));
      for (const sd of ['prefix', 'suffix'] as const) {
        if (crystallisationOk(sd)) {
          push({ currency: 'perfect-essence', target, side: sd }, perfectEssenceOutcomes(s, i, sd));
        }
      }
    }
    if (removerSide !== undefined) {
      push({ currency: 'perfect-essence', target: params.remover!.mods[removerSide]!, remover: true }, removerOutcomes(s, removerSide));
    }
    if (restart) push({ currency: 'restart', cost: restart.cost }, restart.dist);
    return acts;
  };

  return { actionsOf, addOutcomes: (s, floor) => addOutcomes(s, floor, undefined, s.rarity) };
}
