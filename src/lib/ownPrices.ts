// The prices the player typed for their own market, kept in this browser.
//
// The sheet is refreshed about once an hour and a price can move in between, so any currency a plan uses can
// be given the price the player sees. One store for the whole app, like the exclusions (currencyPrefs.ts):
// every tab solves on the same sheet, and a price typed on one tab must not be unknown to another.

import { useSyncExternalStore } from 'react';
import { UNIT_LISTING, type OwnPrices } from '../../packages/optimizer/src/ownPrices.ts';
import { PREFS_PREFIX } from './currencyPrefs';
import { priceStore, type PriceEntry, type TypedPrice } from './typedPrices';

const store = priceStore(`${PREFS_PREFIX}own-prices.v1`);

/** Past any price a currency has had. A bigger number is a slip of the keyboard, or a stranger's storage. */
export const MAX_PRICE = 1e9;

const usable = (typed: Record<string, TypedPrice>): Record<string, TypedPrice> =>
  Object.fromEntries(Object.entries(typed).filter(([k, p]) => k !== UNIT_LISTING && p.ex >= 0 && p.ex <= MAX_PRICE));

let current: Readonly<Record<string, TypedPrice>> = usable(store.read());
const listeners = new Set<() => void>();
const publish = (next: Record<string, TypedPrice>): void => {
  current = usable(next);
  for (const l of listeners) l();
};

/** The player's price for one listing (`listingOf`), or `undefined` to go back to the market's. */
export function setOwnPrice(listing: string, price: PriceEntry | undefined): void {
  // Nothing stored, nothing typed: a box merely tabbed through is not a change.
  if (price === undefined && current[listing] === undefined) return;
  const saved = store.write(listing, price);
  // Storage that refuses the write must not lose the price for this visit.
  const next = { ...current, ...saved };
  if (price === undefined) delete next[listing];
  else next[listing] = saved[listing] ?? { ex: price.ex, unit: price.unit, on: new Date().toISOString().slice(0, 10) };
  publish(next);
}

export function clearOwnPrices(): void {
  for (const k of Object.keys(current)) store.write(k, undefined);
  publish({});
}

export const getOwnPrices = (): Readonly<Record<string, TypedPrice>> => current;

export function useOwnPrices(): Readonly<Record<string, TypedPrice>> {
  return useSyncExternalStore(
    (onChange) => { listeners.add(onChange); return () => listeners.delete(onChange); },
    getOwnPrices,
    getOwnPrices,
  );
}

/** As a solve request carries them: exalts by listing, in a fixed order; nothing when none is typed. */
export function ownPricesIn(typed: Readonly<Record<string, TypedPrice>>): { ownPrices?: OwnPrices } {
  const entries = Object.entries(typed).map(([k, p]) => [k, p.ex] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  return entries.length === 0 ? {} : { ownPrices: Object.fromEntries(entries) };
}
