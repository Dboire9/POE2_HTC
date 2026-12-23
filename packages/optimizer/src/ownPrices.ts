// The player's own prices laid over a sheet.
//
// The sheet follows the market about once an hour; the market does not wait. A player who sees another price
// types it, and every planner then has to read THAT price — so it is laid over the sheet itself, before
// `pricesForBase`, and nothing downstream knows the difference: a step still has one price (`stepCost`).
//
// A price is kept per LISTING, not per sheet key. After `pricesForBase` the key `desecrate` is whichever bone
// the base takes and `forgemark_greater` whichever material it is made of, so a price typed under those keys
// on a Wand would have come back as the price of an Armour's bone.

import { desecrationBoneFor, forgemarkMaterialFor } from '../../engine/src/probability.ts';
import type { ItemBase } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';

/** What the player pays, in exalts, by listing (`listingOf`). */
export type OwnPrices = Readonly<Record<string, number>>;

/** The unit every price is counted in. It has no price of its own to type. */
export const UNIT_LISTING = 'exalt';

const BONE = 'bone:';
const MARK = 'mark:';
const OMEN = 'Omen';

/** The market listing behind a sheet key (`currencyKey`, or an omen id) on a base of this category. */
export function listingOf(key: string, category: ItemBase['category']): string {
  if (key === 'desecrate' || key === 'desecrate_ancient') {
    const bone = desecrationBoneFor(category);
    return bone === undefined ? key : `${BONE}${bone}${key.slice('desecrate'.length)}`;
  }
  if (key === 'forgemark' || key.startsWith('forgemark_')) {
    const material = forgemarkMaterialFor(category);
    return material === undefined ? key : `${MARK}${material}${key.slice('forgemark'.length)}`;
  }
  return key;
}

/** What a sheet asks for a listing; undefined when it has no price for it. */
export function priceOfListing(prices: Prices, listing: string): number | undefined {
  if (listing.startsWith(BONE)) return prices.bones?.[listing.slice(BONE.length)];
  if (listing.startsWith(MARK)) return prices.forgemarks?.[listing.slice(MARK.length)];
  if (listing.startsWith(OMEN)) return prices.omens[listing];
  return prices.currency[listing];
}

/** The sheet with the player's prices in place of its own. The same object when there are none to lay. */
export function withOwnPrices(prices: Prices, own: OwnPrices | undefined): Prices {
  const typed = Object.entries(own ?? {}).filter(([k, v]) => k !== UNIT_LISTING && Number.isFinite(v) && v >= 0);
  if (typed.length === 0) return prices;
  const currency = { ...prices.currency };
  const omens = { ...prices.omens };
  const bones = { ...prices.bones };
  const forgemarks = { ...prices.forgemarks };
  for (const [k, v] of typed) {
    if (k.startsWith(BONE)) bones[k.slice(BONE.length)] = v;
    else if (k.startsWith(MARK)) forgemarks[k.slice(MARK.length)] = v;
    else if (k.startsWith(OMEN)) omens[k] = v;
    else currency[k] = v;
  }
  return {
    ...prices, currency, omens,
    // A sheet without the block prices bones under a flat key; a block with one bone in it would switch
    // every other off (`pricesForBase`).
    ...(prices.bones ? { bones } : {}),
    ...(prices.forgemarks ? { forgemarks } : {}),
  };
}
