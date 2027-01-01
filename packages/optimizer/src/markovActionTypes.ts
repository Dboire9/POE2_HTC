// What an action of the from-item MDP IS and what it costs: the action type, one bound action, and the
// translation to the step planners' price table. Split from markovActions.ts, which builds each action's
// outcomes and re-exports all of this.

import { CURRENCY_FLOOR, type ForgemarkMaterial } from '../../engine/src/types.ts';
import type { DesecrationBossOmen } from '../../engine/src/probability.ts';
import { ANCIENT_BONE_FLOOR } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, PricePart, Prices, PricedStep } from './cost.ts';
import { allowsStep, stepCost, stepPriceParts } from './cost.ts';
import type { Hands } from './markovBone.ts';
import type { CatalystTag } from './markovCatalyst.ts';
import type { Dist } from './markovState.ts';
import { popcount } from './markovState.ts';
import type { WhittlingChoice } from './markovWhittling.ts';

export type ExaltStrength = 'base' | 'greater' | 'perfect';

/** Every currency+omen the MDP can play. Exalts fan out over {side} × {strength}. */
export type McAction =
  | { readonly currency: 'exalt'; readonly strength: ExaltStrength; readonly side?: 'prefix' | 'suffix'; readonly catalyst?: CatalystTag }
  // `light` = Omen of Light: removes the item's desecrated mod outright (P=1) instead of rolling the
  // uniform 1/N. Mutually exclusive with a side omen — Light already names its target exactly.
  | { readonly currency: 'annul'; readonly side?: 'prefix' | 'suffix'; readonly light?: true }
  // `whittling` = Omen of Whittling: the removal takes the lowest-LEVEL mod instead of a uniform one, on
  // second pass's states, which remember level bands (markovWhittled.ts). `named` is its best case — the player
  // names the removal (`WhittlingChoice`) — which only bounds what the omen could save: no plan plays it.
  // `strength`: a Greater or Perfect Chaos Orb, played only under the omen (a plain one moved no answer).
  // `side` = Omen of Sinistral / Dextral Erasure: only a prefix, or only a suffix, comes off. It does not steer what is added.
  // With `whittling` too, that side's lowest-level one.
  | { readonly currency: 'chaos'; readonly side?: 'prefix' | 'suffix'; readonly whittling?: true; readonly strength?: 'greater' | 'perfect'; readonly named?: WhittlingChoice }
  // A Desecration. WITH a boss omen it draws from that boss's desecrated pool (count-uniform);
  // unconstrained it draws across both sides, and a Sinistral/Dextral Necromancy omen (`side`)
  // restricts it to one, shrinking the pool. WITHOUT a boss omen (`boss` absent) it deals
  // the hand of bone.ts (`hands`): one side, one desecrated modifier for certain where the side has any. No omen to
  // buy, and the only desecration armour can perform at all (the boss omens are "Weapon or Jewellery" only).
  //
  // `ancient` is the bone's grade: an Ancient bone draws its three offers at minimum modifier level 40
  // (ANCIENT_BONE_FLOOR), a Preserved one at 0. `echoes` is an Omen of Abyssal Echoes: see the offer,
  // and pay the omen to throw all three back for a fresh three when that beats keeping the best of them.
  | {
    readonly currency: 'desecrate'; readonly boss?: DesecrationBossOmen; readonly side?: 'prefix' | 'suffix';
    readonly ancient?: true; readonly echoes?: true;
    /** Used on the Mark of the Abyssal Lord: it takes the Mark off and leaves out low modifiers (`markBoneFloor`). */
    readonly marked?: true;
  }
  // A Perfect Essence forces one specific mod on while removing one at random. `side` is a
  // Sinistral/Dextral Crystallisation omen constraining WHICH mod the essence eats.
  // `remover`: the essence-cycle loop's Alloy (or Perfect Essence) whose mod no target wants — played only to
  // take the item's desecrated mod off a full side, for certain (`removerOutcomes`). Its mod lands as junk.
  | {
    readonly currency: 'perfect-essence'; readonly target: string; readonly side?: 'prefix' | 'suffix';
    readonly remover?: true;
    /** Essence of the Abyss, played for its Mark: the next bone replaces it (`markOutcomes`). `target` is the Mark. */
    readonly mark?: true;
  }
  // A REGULAR Essence: forces one specific mod on and converts the item Magic → Rare, removing nothing.
  // `tierIndex` picks the essence LEVEL — an essence mod's tiers ARE its levels (Lesser / Essence /
  // Greater, ascending), so the index into `mod.tiers` is both the tier the player gets and the level
  // they buy. It is the mod, not the currency, that carries the price: see `PricedStep`.
  //
  // `level` is derivable from `tierIndex` given the mod, and is carried anyway because `pricedStepOf`
  // is a pure translation with no `PatchData` to look it up in. Resolved once where the mod IS in
  // scope, by the linear planner's own `essenceLevelOf`.
  | {
    readonly currency: 'essence'; readonly target: string; readonly tierIndex: number;
    readonly level: string;
    /** Played only to fill a free position, on this side: its mod is no target's and lands as junk (`fillerOutcomes`). */
    readonly filler?: 'prefix' | 'suffix';
  }
  // The add-chain, for a craft that starts below Rare. Transmute takes a white base to Magic, Augment
  // fills the Magic item's second slot, Regal converts to Rare — each adding one random mod as it goes,
  // and each with the same Greater/Perfect strengths an Exalt has (all six variants are priced).
  | { readonly currency: 'transmute' | 'augment' | 'regal'; readonly strength: ExaltStrength }
  // An Orb of Alchemy (markovAlchemy.ts): a Normal or Magic item becomes Rare with four new random mods, its own lost.
  | { readonly currency: 'alchemy' }
  // A Forgemark mark-and-reveal (markovForgemark.ts): `markJp` / `markJs` junk mods and the blocked
  // positions in `markBlocked` (a mask), revealed at once at `strength`'s floor. One Forgemark per mark.
  | {
    readonly currency: 'forgemark'; readonly strength: ExaltStrength;
    readonly markJp: number; readonly markJs: number; readonly markBlocked: number;
    /** One of the marks is on the modifier a bone placed (counted above like the rest): the item can take a bone again. */
    readonly markFlagged?: true;
    /** A Fracturing Orb is used once the marks are on and before the reveal: it may lock what is not marked. */
    readonly fracture?: true;
    /** Which Forgemark the base takes — read only to NAME it (the price is `pricesForBase`'s). */
    readonly material: ForgemarkMaterial;
  }
  // A Fracturing Orb (markovFracture.ts): one modifier of a Rare with four or more, picked at random, is locked for good.
  | { readonly currency: 'fracture' }
  // Scrap what you have and buy another base. NOT a currency — it carries its own cost because the
  // price is a property of the craft (which base), not of the currency sheet. Offered only when the
  // caller says starting over is actually possible; a specific Rare in your stash cannot be rebought.
  | { readonly currency: 'restart'; readonly cost: number };

export type DesecrateAction = Extract<McAction, { readonly currency: 'desecrate' }>;

/** An action bound to a state: what it is, what it costs, and where it lands. */
export interface ActionDef {
  readonly action: McAction;
  readonly cost: number;
  /** Where the action leads and how often. With `hands` it only says where the bone can land. */
  readonly dist: Dist;
  /**
   * A Desecration's three offers, dealt together (markovBone.ts), of which the player keeps ONE; they cannot decline.
   *
   * It cannot be folded into `dist` ahead of time: which offer a player keeps is whichever leads to the cheapest state
   * from here, so the value of the action is `E[min over the hand]`, which depends on V and has to be evaluated inside
   * value iteration (`keepWeights`, markovOffer.ts).
   */
  readonly hands?: Hands;
  /**
   * The player may throw the whole offer back ONCE for a fresh one — an Omen of Abyssal Echoes — paying
   * `cost` only if they do. Absent means no reroll. Only meaningful with `hands`; see `keepWeights`.
   */
  readonly reroll?: { readonly cost: number };
  /** Dearer spellings `pusher` folded into this one (same outcomes): a player's move resolves to them, at its own price (markovMethod.ts). */
  readonly aliases?: McAction[];
}

/**
 * The pricing view of an McAction — a rename, not a second price table.
 *
 * The MDP and the linear planner describe the same orb in different words (`strength` vs `tier`,
 * `side` vs `constrainTo`/`omen`), and an McAction names no mods, so it can never BE a PlanStep. But
 * both cost exactly the same thing, so translating here and deferring to `stepCost` leaves one table
 * to keep correct. Keeping two is how the D8 desecration mispricing survived: the linear planner
 * charged for a boss omen the MDP did not.
 */
export function pricedStepOf(action: McAction): PricedStep {
  // On exalt and desecrate a side constraint is a Sinistral/Dextral omen on `constrainTo`; on annul
  // and perfect-essence the same idea is spelled `omen`. That split is PlanStep's, and it is load-
  // bearing for probability, so it is mirrored rather than "tidied" here.
  const asOmen = (side?: 'prefix' | 'suffix'): 'sinistral' | 'dextral' | undefined =>
    side === 'prefix' ? 'sinistral' : side === 'suffix' ? 'dextral' : undefined;
  switch (action.currency) {
    case 'exalt':
      return { currency: 'exalt', tier: action.strength, ...(action.side ? { constrainTo: action.side } : {}), ...(action.catalyst ? { catalyst: action.catalyst } : {}) };
    case 'annul': {
      // Light names its target outright, so it is never combined with a side omen (see McAction).
      const omen = action.light ? 'light' : asOmen(action.side);
      return { currency: 'annul', ...(omen ? { omen } : {}) };
    }
    case 'desecrate':
      // No boss omen → no boss surcharge; `stepOmenIds` already prices `boss` being absent as zero
      // omens, so the step costs the bone alone (which `pricesForBase` has already resolved).
      return {
        currency: 'desecrate',
        ...(action.boss ? { boss: action.boss } : {}),
        ...(action.side ? { constrainTo: action.side } : {}),
        ...(action.ancient ? { ancient: true } : {}),
        ...(action.echoes ? { echoes: true } : {}),
      };
    case 'perfect-essence': {
      const omen = asOmen(action.side);
      // `target` is the mod the essence forces, which is what prices it — see PricedStep.
      return { currency: 'perfect-essence', add: action.target, ...(omen ? { omen } : {}) };
    }
    case 'essence':
      // Both halves of the price come from the mod: `add` selects `essence:<level>:<modId>`, and
      // `essenceLevel` is the fallback for a sheet with no per-essence entry.
      // No `essenceTier` here: that is a PlanStep field the PROBABILITY side reads. Pricing needs
      // only which mod and which level, and `PricedStep` carries exactly that.
      return { currency: 'essence', add: action.target, essenceLevel: action.level };
    case 'forgemark':
      return { currency: 'forgemark', tier: action.strength, marks: { length: forgemarkCount(action) }, ...(action.fracture ? { fracture: true as const } : {}) };
    case 'transmute':
    case 'augment':
    case 'regal':
      // `tier` is what `currencyKey` turns into `regal_greater` and friends — the same mapping the
      // linear planner's add steps use, so the two cannot drift.
      return { currency: action.currency, tier: action.strength };
    case 'alchemy':
      return { currency: 'alchemy' };
    case 'fracture':
      return { currency: 'fracture' };
    case 'chaos': {
      // Both the omen and its stand-in are priced as the omen: Chaos Orb + Omen of Whittling.
      const side = asOmen(action.side);
      const omen = action.whittling ? (side ? `whittling-${side}` as const : 'whittling') : side;
      return { currency: 'chaos', ...(action.strength ? { tier: action.strength } : {}), ...(omen ? { omen } : {}) };
    }
    default:
      return { currency: 'chaos' };
  }
}

/** How many mods a Forgemark action marks — and so how many Forgemarks it spends. */
export const forgemarkCount = (a: Extract<McAction, { readonly currency: 'forgemark' }>): number =>
  a.markJp + a.markJs + popcount(a.markBlocked);

/**
 * Cost of a single McAction from a price sheet — the same table the linear planner's steps use.
 *
 * `restart` is the one action that is not a currency purchase: it is the price of another base, which
 * belongs to the craft rather than to the sheet, so it travels on the action itself.
 */
export function actionCostOf(prices: Prices, action: McAction): number {
  if (action.currency === 'restart') return action.cost;
  return stepCost(prices, pricedStepOf(action));
}

/**
 * What one play of an action spends, item by item — its orb and each omen paid up front — through the
 * same pricing view as `actionCostOf`, so the parts always sum to it. Empty for `restart`, which buys a
 * base rather than anything on the sheet. Read by markovUses.ts to count each currency a plan uses.
 */
export function actionPriceParts(prices: Prices, action: McAction): PricePart[] {
  if (action.currency === 'restart') return [];
  return stepPriceParts(prices, pricedStepOf(action));
}

/** Whether the player can play this action — the same permission the linear planner's steps get. */
export function allowsAction(policy: CurrencyPolicy | undefined, action: McAction): boolean {
  // Nobody can "not own" the ability to start over, so there is nothing for a policy to exclude.
  if (action.currency === 'restart') return true;
  return allowsStep(policy, pricedStepOf(action));
}

/**
 * Every ilvl floor a craft can draw at: every orb strength of every currency (CURRENCY_FLOOR — the
 * ladders differ, a Perfect Transmute sits at 70), an Ancient bone's 40, and 0 for the draws that have
 * none (a Preserved bone, a Chaos). Exported because the interchangeability test in markovSymmetry.ts
 * has to compare weights at each of them — miss one and two positions could pass as swappable while
 * behaving differently under a Perfect Exalt.
 */
export const REACHABLE_FLOORS: readonly number[] = [...new Set([
  0, ANCIENT_BONE_FLOOR, ...Object.values(CURRENCY_FLOOR).flatMap((ladder) => Object.values(ladder)),
])];
/** Map each exalt strength to its price key in the Prices record. */
export const strengthPriceKey = (s: ExaltStrength): string => s === 'base' ? 'exalt' : s === 'greater' ? 'exalt_greater' : 'exalt_perfect';
/** The price key for any add currency at a strength — `regal_greater`, `transmute_perfect`, … */
export const addPriceKey = (c: 'transmute' | 'augment' | 'regal' | 'exalt', s: ExaltStrength): string =>
  s === 'base' ? c : `${c}_${s}`;
