// The true-cost solve's FRACTURING ORB: lock one modifier of a Rare item, picked at random.
//
// THE RULE (poe2db's item text, read 2026-12-25): "Fracture a random modifier on a rare item with at least 4
// Fracturable modifiers, locking it in place." "Cannot be used on Fractured items." "Desecrated Modifiers cannot
// be Fractured." So the orb needs four modifiers that are NOT desecrated, and picks among exactly those, evenly
// (no source gives any other odds). A modifier an Essence crafted can be fractured, and still counts as crafted.
//
// It adds, removes and rerolls nothing, so every outcome is the same item with one modifier locked — the shapes
// one Forgemark's reveal already reaches (`ForgeTag`). The item after it is a forged class (markovForgemark.ts),
// built by the same machinery.
//
// THE BRICK RULE is the Forgemark's: locking a modifier that blocks a wanted one (below its tier, or another of its
// family) ends the attempt. Where the craft can be begun again that outcome is the `BRICK` state; on a held item an
// orb with any chance of it is not offered.

import type { Prices } from './cost.ts';
import type { ActionDef, McAction } from './markovActionTypes.ts';
import { actionCostOf } from './markovActionTypes.ts';
import type { Dist, ForgeTag, McState, McTarget } from './markovState.ts';
import {
  BRICK_KEY, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, addTo, bit, encodeState, flaggedTarget, forgedKey, has, representative,
} from './markovState.ts';

/** The orb refuses an item with fewer modifiers it could lock. */
export const FRACTURE_MIN_MODS = 4;

/** The key the orb is priced and excluded under — its currency name, which `currencyKey` falls through to. */
export const FRACTURE_KEY = 'fracture';

const ORB: McAction = { currency: 'fracture' };

/** The Fracturing Orb from `s`, or none where the item cannot take one. */
export function fractureActions(s: McState, list: readonly McTarget[], prices: Prices, canRestart: boolean): ActionDef[] {
  if (s.rarity !== 'rare' || s.forge !== undefined) return [];
  // Fractured already, by the essence that placed it (`Mod.fractures`).
  if (list.some((t, i) => t.fractured && has(s.present, i))) return [];
  const flaggedIdx = flaggedTarget(s.flagged);
  const lockable = (mask: number): number[] => list.flatMap((t, i) =>
    (has(mask, i) && i !== flaggedIdx && representative(t).source !== 'desecrated' ? [i] : []));
  const present = lockable(s.present);
  const blocked = lockable(s.blocked);
  const jp = s.jp - (s.flagged === FLAG_JUNK_PREFIX ? 1 : 0);
  const js = s.js - (s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0);
  const n = present.length + blocked.length + jp + js;
  if (n < FRACTURE_MIN_MODS || (blocked.length > 0 && !canRestart)) return [];
  const dist: Dist = new Map();
  const lock = (tag: ForgeTag, junkP: number, junkS: number, p: number): void => {
    addTo(dist, forgedKey(encodeState(s.present, s.blocked, junkP, junkS, s.flagged, 'rare'), tag), p);
  };
  for (const i of present) lock({ fp: bit(i), fjp: 0, fjs: 0 }, s.jp, s.js, 1 / n);
  if (jp > 0) lock({ fp: 0, fjp: 1, fjs: 0 }, s.jp - 1, s.js, jp / n);
  if (js > 0) lock({ fp: 0, fjp: 0, fjs: 1 }, s.jp, s.js - 1, js / n);
  if (blocked.length > 0) addTo(dist, BRICK_KEY, blocked.length / n);
  return [{ action: ORB, cost: actionCostOf(prices, ORB), dist }];
}
