// A ROLLED MODIFIER FROM A PERFECT ESSENCE — asked for by a player on 2026-12-27 (TODO 58): "use Essence of Hysteria to get the
// increased Damage with Bow Skills".
//
// The offer is `withPerfectTwins` (essenceTwins.ts). What is decided here is when to make it. The Essence costs over 200 Exalted
// Orbs, and one more way to fill a place makes a craft slower to solve, so a craft is first solved without it, as it always was.
// Only one that costs at least twice the Essence is solved again with it, and the cheaper of the two plans stands.

import type { ItemState, PatchData } from '../../packages/engine/src/types.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { isEssenceMod } from '../../packages/engine/src/probability.ts';
import { withPerfectTwins } from '../../packages/optimizer/src/essenceTwins.ts';
import type { CurrencyPolicy, Prices } from '../../packages/optimizer/src/cost.ts';
import { stepAvailable, stepCost } from '../../packages/optimizer/src/cost.ts';
import type { MarkovResult } from '../../packages/optimizer/src/markovFromItem.ts';
import type { TierTarget } from '../../packages/optimizer/src/optimize.ts';

/** A craft that costs less than this many of the Essence is left as it is. */
export const PERFECT_WORTH = 2;

type Holding = Pick<ItemState, 'base' | 'level' | 'prefixes' | 'suffixes'>;

export interface PerfectOffer {
  readonly tiers: TierTarget[];
  /** The cheapest of the Essences offered. */
  readonly price: number;
}

/**
 * `tiers` with the Perfect Essences that give a wanted modifier, or undefined where there is none to offer: none does, it is not
 * on the sheet or excluded, or the item holds a crafted modifier already.
 */
export function perfectOffer(
  data: PatchData, prices: Prices, state: Holding, tiers: readonly TierTarget[], policy: CurrencyPolicy | undefined,
): PerfectOffer | undefined {
  const held = [...state.prefixes, ...state.suffixes];
  const room = limitsOf(state.base).crafted - held.filter((m) => isEssenceMod(resolveMod(data, m.modId))).length;
  const step = (id: string) => ({ currency: 'perfect-essence', add: id }) as const;
  const locked = new Set(held.filter((m) => m.fractured === true).map((m) => m.modId));
  const offered = withPerfectTwins(data, state.base, tiers, state.level, room, (id) => stepAvailable(prices, policy, step(id)));
  // Nothing takes a fractured modifier off, so nothing has to bring it back.
  const slots = new Set(offered.filter((t) => locked.has(t.modId)).map((t) => t.slot));
  const named = new Set(tiers.map((t) => t.modId));
  const added = offered.filter((t) => !named.has(t.modId) && !slots.has(t.slot));
  if (added.length === 0) return undefined;
  return {
    tiers: offered.filter((t) => named.has(t.modId) || added.includes(t)),
    price: Math.min(...added.map((t) => stepCost(prices, step(t.modId)))),
  };
}

/**
 * `tiers` for the fixed step lists, which weigh every way to fill a place at once. Not beside a wanted desecrated modifier: its loop
 * can lean on an Essence of its own (`removerSides`), and no list plays that with another one on offer.
 */
export function withPerfectOffer(
  data: PatchData, prices: Prices, state: Holding, tiers: TierTarget[], policy: CurrencyPolicy | undefined,
): TierTarget[] {
  if (tiers.some((t) => resolveMod(data, t.modId).source === 'desecrated')) return tiers;
  return perfectOffer(data, prices, state, tiers, policy)?.tiers ?? tiers;
}

/** Whether a craft that came out at `without` is worth solving again with the offer. */
export const worthOffering = (offer: PerfectOffer, without: MarkovResult): boolean =>
  !without.feasible || without.bound === 'lower' || without.expectedCost >= PERFECT_WORTH * offer.price;

/** Whether the plan with the offer replaces the one without: it finishes, and for less than the other is known to. */
export const offerWins = (offered: MarkovResult, without: MarkovResult): boolean =>
  offered.feasible && offered.bound !== 'lower'
  && (!without.feasible || without.bound === 'lower' || offered.expectedCost < without.expectedCost);
