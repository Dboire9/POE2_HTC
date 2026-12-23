// Which orb the price of a currency is read in: exalts, Chaos or Divine Orbs. The player's choice, kept
// between visits and shared by every place that prices one orb (the Prices list, the steps, the next move).
// The cost of a craft is not one of them: it keeps the unit its own size asks for (`pickUnit`).
import { useSyncExternalStore } from 'react';
import { PREFS_PREFIX } from './currencyPrefs';
import { pickUnit, priceUnits, type CostUnit, type Rates } from './currency';

export type PriceUnitKey = CostUnit['key'];
const KEYS: readonly string[] = ['exalt', 'chaos', 'divine'];
export const PRICE_UNIT_KEY = `${PREFS_PREFIX}price-unit.v1`;

function read(): PriceUnitKey | null {
  try {
    const raw = localStorage.getItem(PRICE_UNIT_KEY);
    return raw !== null && KEYS.includes(raw) ? raw as PriceUnitKey : null;
  } catch {
    return null; // storage blocked: the choice lasts as long as the page
  }
}

let current = read();
const listeners = new Set<() => void>();
const get = (): PriceUnitKey | null => current;

/** `null` goes back to the unit the prices' own size asks for. */
export function setPriceUnit(next: PriceUnitKey | null): void {
  current = next;
  try {
    if (next === null) localStorage.removeItem(PRICE_UNIT_KEY);
    else localStorage.setItem(PRICE_UNIT_KEY, next);
  } catch {
    // Storage full or blocked. The choice still applies for this session.
  }
  for (const l of listeners) l();
}

export function usePriceUnit(): PriceUnitKey | null {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, get, get);
}

/** One unit for a set of prices: the player's, when the sheet has its rate, else the one the dearest asks for. */
export const unitFor = (picked: PriceUnitKey | null, dearest: number, rates: Rates | undefined): CostUnit =>
  priceUnits(rates).find((u) => u.key === picked) ?? pickUnit(dearest, rates);
