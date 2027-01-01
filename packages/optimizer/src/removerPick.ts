// Which Perfect Essence or Alloy the essence-cycle loop spends as its remover. One choice for both planners
// (markovProblem.ts and loopUnits.ts): two pickers would let a route name a cheaper one than the true cost plays.

import type { AffixType, ItemState, PatchData } from '../../engine/src/types.ts';
import { isAbyssalMark } from '../../engine/src/bone.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { essenceRivals, isEssenceMod } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices, PricedStep } from './cost.ts';
import { stepAvailable, stepCost } from './cost.ts';

/**
 * The sides a remover may be played on. It lands a crafted mod, and an item holds one at a time: so on none
 * while a crafted mod is wanted (`craftedWanted`), and otherwise only where every crafted mod the item STARTS
 * with is loose on that same side. The remover fires only when the side's one removable mod is the desecrated
 * one, so by then such a mod has left the item. That case is the middle of the loop itself: the item right
 * after its Alloy, which a player may plan from.
 */
export function removerSides(
  data: PatchData, start: ItemState, craftedWanted: boolean,
): { readonly prefix: boolean; readonly suffix: boolean } {
  const heldOff = (side: AffixType): boolean => (['prefix', 'suffix'] as const).some((sd) =>
    (sd === 'prefix' ? start.prefixes : start.suffixes).some((p) =>
      p.throwaway !== true && isEssenceMod(resolveMod(data, p.modId)) && (sd !== side || p.fractured === true)));
  return { prefix: !craftedWanted && !heldOff('prefix'), suffix: !craftedWanted && !heldOff('suffix') };
}

/**
 * The cheapest priced and allowed Perfect Essence or Alloy mod among `ids` (one side of a base's essence
 * pool, already without the wanted ones) that the item level allows. A tie keeps the first in pool order.
 * Never the Mark of the Abyssal Lord: the bone after it is not the plain bone the loop prices (`markOutcomes` plays it).
 * Never one whose mod lands fractured (Essence of the Breach): the next bone could not take it off.
 * Never one that picks its mod at random (Essence of the Infinite): the loop's next bone replaces the mod BY NAME.
 */
export function cheapestRemover(
  data: PatchData, prices: Prices, policy: CurrencyPolicy | undefined, ids: readonly string[], level: number,
): string | undefined {
  let best: { id: string; cost: number } | undefined;
  const pool = { prefixes: ids, suffixes: ids }; // one side's ids: a mod's rivals share its side
  for (const id of ids) {
    const m = data.mods.get(id);
    if (!m || m.source !== 'perfect_essence' || isAbyssalMark(m) || m.fractures || (m.tiers[0]?.ilvl ?? Infinity) > level) continue;
    if (essenceRivals(data, pool, m).length > 0) continue;
    const step: PricedStep = { currency: 'perfect-essence', add: id };
    if (!stepAvailable(prices, policy, step)) continue;
    const cost = stepCost(prices, step);
    if (!best || cost < best.cost) best = { id, cost };
  }
  return best?.id;
}

/**
 * The one side the remover plays on: the one with more slots locked on, where it has a mod. `limits` are the craft's own, what is
 * locked outside it taken out (`baseLimits` are the item's), and `fractured` counts the positions locked on.
 */
export function removerSideOf(
  r: { readonly mods: { readonly prefix?: string; readonly suffix?: string }; readonly baseLimits: { readonly prefixes: number; readonly suffixes: number } },
  limits: { readonly prefixes: number; readonly suffixes: number }, fractured: (sd: AffixType) => number,
): AffixType | undefined {
  const lp = r.baseLimits.prefixes - limits.prefixes + fractured('prefix');
  const ls = r.baseLimits.suffixes - limits.suffixes + fractured('suffix');
  const sd = lp > ls ? 'prefix' : ls > lp ? 'suffix' : undefined;
  return sd !== undefined && r.mods[sd] !== undefined ? sd : undefined;
}
