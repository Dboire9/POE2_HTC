import { createContext, useContext } from 'react';
import { orbText } from '../../lib/orbNames';
import { START_OVER } from '../../lib/stateWords';

/**
 * True inside the answer for an item the player holds (`TrueCostCard`'s `held`). Starting over there buys another
 * item like theirs, at the price they typed: "a new base" would send them to buy a white one.
 */
export const HeldItem = createContext(false);

/** A move in the words of the answer it is shown in. */
export function useMoveText(): (label: string) => string {
  const held = useContext(HeldItem);
  return (label) => (held && label === START_OVER ? 'Start over with another item like yours' : orbText(label));
}
