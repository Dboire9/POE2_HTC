// Omen prices, decided apart from prices.mjs, which fetches on import, so the rule can be tested.
import { DEPTH } from './priceDepth.mjs';
import { OMEN_KEYS, omenId } from './omenKeys.mjs';

/**
 * Live omen prices from the Ritual feed, in exalt-equivalents.
 *
 * Same depth rule as everything else: a line under `DEPTH.minUnits` traded per day is not a market, so its
 * quote is not taken. Within a league the omen then keeps its `previous` price, as a thin currency does. Until
 * 2026-12-22 it fell straight to the hand-saved quote, which can date from the league before: on that day's
 * sheet a quiet day for the Omen of Abyssal Echoes would have read 7.4 ex instead of 701. The quote is the last
 * resort, for an omen with no previous price. On a NEW league there is no `previous` (`newLeaguePrevious`), and
 * a thin line of the right market beats the old economy's quote (the maintainer's ruling, 2026-12-11).
 *
 * @returns `kept` the omens left at their previous price, `fallback` those priced from the saved quotes.
 */
export function priceOmens(feedLines, { quotes, previous, exalt, rates, newLeague = false }) {
  const lines = new Map(feedLines.map((l) => [l.id, l]));
  const omens = {};
  const fallback = [];
  const kept = [];
  const thin = [];
  for (const key of new Set([...Object.keys(quotes ?? {}), ...OMEN_KEYS])) {
    const line = lines.get(omenId(key));
    const units = line && line.primaryValue ? (line.volumePrimaryValue ?? 0) / line.primaryValue : 0;
    if (line && units >= DEPTH.minUnits) {
      omens[key] = Number((line.primaryValue / exalt).toPrecision(4));
      continue;
    }
    if (line) thin.push(`${key} (${Math.round(units)}/day)`);
    if (line && line.primaryValue && newLeague) { omens[key] = Number((line.primaryValue / exalt).toPrecision(4)); continue; }
    if (previous?.[key] > 0) { omens[key] = previous[key]; kept.push(key); continue; }
    const q = quotes?.[key];
    if (!q) continue; // no live line, no previous price and no quote: absent, never a free omen
    const rate = rates[q.unit];
    if (!rate) throw new Error(`omen ${key}: no exalt rate for unit "${q.unit}"`);
    omens[key] = Number(((q.price * rate) / q.quantity).toPrecision(4));
    fallback.push(key);
  }
  return { omens, fallback, kept, thin };
}
