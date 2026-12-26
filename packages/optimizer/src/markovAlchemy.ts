// The Orb of Alchemy in the average cost: a Normal or Magic item becomes Rare with four new random modifiers.
//
// "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers … Current modifiers are not retained"
// (poe2db.tw/us/Orb_of_Alchemy, read 2026-12-23). So a Magic item with an unwanted modifier has a way on that
// neither buys another base nor digs the modifier out, and that is where it pays: on Precursor Tablets, whose pool is
// small enough for four draws to land what was asked (docs/engineering-notes.md, The MDP solver).
//
// It is never offered on an item with a fractured modifier: fracturing needs four modifiers, so such an item is Rare.

import { ALCHEMY_MOD_COUNT } from '../../engine/src/probability.ts';
import type { Dist, McState, StateEncoder } from './markovState.ts';
import { addTo, decodeState, FLAG_NONE } from './markovState.ts';

/**
 * Where an Orb of Alchemy lands: four draws one after the other onto an empty Rare item, as `alchemyProbability`
 * has it. `draw` is one add at no level floor. What the item held plays no part, so every Normal and Magic state of a
 * craft shares this one answer.
 */
export function alchemyOutcomes(encode: StateEncoder, draw: (s: McState) => Dist): Dist {
  let dist: Dist = new Map([[encode(0, 0, 0, 0, FLAG_NONE, 'rare'), 1]]);
  for (let k = 0; k < ALCHEMY_MOD_COUNT; k++) {
    const next: Dist = new Map();
    for (const [key, p] of dist) {
      const adds = draw(decodeState(key));
      if (adds.size === 0) { addTo(next, key, p); continue; } // nothing left to roll: the item keeps what it has
      for (const [to, q] of adds) addTo(next, to, p * q);
    }
    dist = next;
  }
  return dist;
}

/** The same four draws over items the caller names once each: every item they can make, with its chance (markovWhittled.ts). */
export function alchemyDraws<T>(empty: T, draw: (item: T, visit: (to: T, q: number) => void) => boolean): (readonly [T, number])[] {
  let now = new Map<T, number>([[empty, 1]]);
  for (let k = 0; k < ALCHEMY_MOD_COUNT; k++) {
    const next = new Map<T, number>();
    for (const [item, p] of now) if (!draw(item, (to, q) => { next.set(to, (next.get(to) ?? 0) + p * q); })) next.set(item, (next.get(item) ?? 0) + p);
    now = next;
  }
  return [...now];
}
