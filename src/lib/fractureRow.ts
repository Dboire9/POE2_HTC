// The Fracturing Orb in "Odds of one orb": the chance it locks the modifier picked, and why it can't.
// Its own module, as the Forgemark's and the bone's rows are.

import type { ItemState, PatchData } from '../../packages/engine/src/types.ts';
import { FRACTURE_MIN_MODS, fracturable, fractureProbability, fractureRefusal } from '../../packages/engine/src/fracture.ts';
import { modWords } from './modWords.ts';

export interface FractureRow { readonly detail: string; readonly prob: number; readonly reason?: string }

/** Nothing on an item that is not Rare: the orb is not for it, as an Exalted Orb is not. */
export function fractureRow(data: PatchData, state: ItemState, modId: string): FractureRow | undefined {
  const why = fractureRefusal(data, state, modId);
  if (why === 'rarity' || why === 'not-held') return undefined;
  const n = fracturable(data, state).length;
  const reason = {
    fractured: 'the item already holds a fractured mod',
    desecrated: 'it never locks a desecrated modifier',
    'too-few': `it needs ${FRACTURE_MIN_MODS} modifiers it can lock, and the item has ${n}`,
  };
  const text = modWords(data.mods.get(modId)?.text ?? modId);
  return {
    detail: `locks one modifier at random, for good — odds it’s ${text}`, prob: fractureProbability(data, state, modId),
    ...(why === undefined ? {} : { reason: reason[why] }),
  };
}
