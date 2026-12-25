import React, { useMemo, useState } from 'react';
import type { Engine, EngineMarkovResult, EngineResult } from '../../lib/engine';
import { priceBasis } from '../../lib/engine';
import { listingOf, priceOfListing, UNIT_LISTING } from '../../../packages/optimizer/src/ownPrices.ts';
import { formatIn, priceUnits, type Rates } from '../../lib/currency';
import { countWords } from '../../lib/foundUses';
import { listingName } from '../../lib/listingNames';
import { setPriceUnit, unitFor, usePriceUnit } from '../../lib/priceUnit';
import { clearOwnPrices, setOwnPrice, useOwnPrices } from '../../lib/ownPrices';
import { sheetAge } from '../../lib/sheetAge';
import { countUse } from '../../lib/craftCounts';
import { Chip } from '../../components/ui/chip';
import { Fold } from '../../components/ui/fold';
import { Segmented } from '../../components/ui/segmented';
import { PriceBox } from '../profit/PriceBox';

interface Row { readonly listing: string; readonly name: string; readonly count?: number }

/** Beside a cost solved on prices the player typed. */
export const OwnPricesChip: React.FC<{ count: number }> = ({ count }) => (
  <Chip text={`${count} of your prices`} tip="About your prices" tone="info">
    This plan counts {count === 1 ? 'a price' : 'prices'} you typed instead of the market’s, listed under Prices.
  </Chip>
);

/**
 * "Prices", the last fold of an answer, open since nothing sits under it: every currency the answer spends, what the market asks for one, and a box for the price the
 * player sees instead. The sheet follows the market about once an hour; a typed price is counted by every
 * plan until it is cleared (`ownPrices.ts`).
 *
 * The best plan's currencies come first with how many it uses on average, then what only the fixed step
 * lists use. The order is the answer's, never the typed price's: a row that moved while a number was being
 * typed into it read as the price vanishing.
 *
 * The switch sets the orb every price of a currency is read in, here and beside each step (`priceUnit.ts`).
 */
const PlanPrices: React.FC<{
  engine: Engine;
  /** The base the answers were solved for: a bone's and a Forgemark's price are the base's. */
  baseId: string;
  markov?: EngineMarkovResult | null;
  lists?: EngineResult | null;
  rates: Rates | undefined;
}> = ({ engine, baseId, markov, lists, rates }) => {
  const own = useOwnPrices();
  const picked = usePriceUnit();
  // Bumped to empty the boxes: each keeps the text typed into it.
  const [cleared, setCleared] = useState(0);
  const category = engine.data.bases.get(baseId)?.category;
  const rows = useMemo((): Row[] => {
    if (category === undefined) return [];
    const found = new Map<string, Row>();
    const add = (key: string, count?: number): void => {
      const listing = listingOf(key, category);
      if (!found.has(listing)) found.set(listing, { listing, name: listingName(engine.data, listing), ...(count === undefined ? {} : { count }) });
    };
    for (const u of markov?.uses ?? []) if (u.count > 0) add(u.key, u.count);
    for (const plan of lists?.frontier ?? []) for (const s of plan.steps) for (const p of s.spends ?? []) add(p.key);
    return [...found.values()];
  }, [engine.data, category, markov?.uses, lists?.frontier]);

  const listed = new Set(rows.map((r) => r.listing));
  // A price typed for another craft still steers this one — what it made dear is why the plan avoids it.
  const elsewhere = Object.keys(own).filter((k) => !listed.has(k)).map((listing): Row => ({ listing, name: listingName(engine.data, listing) }));
  const shown = [...rows, ...elsewhere];
  if (shown.length === 0) return null;

  const market = engine.market ?? engine.prices;
  // The market's column on the market's own rates: on the player's, a Chaos Orb they price higher would read
  // as less than one Chaos Orb on the market.
  const marketRates = priceBasis({ prices: market }).rates;
  const unit = unitFor(picked, Math.max(0, ...shown.map((r) => priceOfListing(market, r.listing) ?? 0)), marketRates);
  const units = priceUnits(rates);
  const typed = Object.keys(own).length;
  const age = sheetAge(priceBasis(engine));
  return (
    <section aria-label="Prices">
      <Fold
        title="Prices" defaultOpen
        line={typed > 0 ? `${typed} of yours` : `${rows.length} ${rows.length === 1 ? 'currency' : 'currencies'}`}
      >
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {units.length > 1 && (
          <Segmented
            label="Show prices in" value={unit.key} onChange={setPriceUnit}
            options={units.map((u) => ({ value: u.key, label: u.label }))}
          />
        )}
        <Chip text={age === undefined ? 'market' : `market, ${age}`} tip="About these prices">
          <p>From poe.ninja, checked every hour. The time is when a price last moved.</p>
          <p>Seen another price in game? Type it: every plan counts yours until you clear the box.</p>
        </Chip>
        {typed > 0 && (
          <button
            type="button"
            onClick={() => { clearOwnPrices(); setCleared((n) => n + 1); }}
            className="ml-auto min-h-10 rounded-sm text-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
          >
            Use market prices
          </button>
        )}
      </div>
      <ul className="divide-y divide-border rounded-md border border-border text-sm">
        {shown.map(({ listing, name, count }) => {
          const asked = priceOfListing(market, listing);
          const mine = own[listing];
          // A Chaos Orb priced in Chaos Orbs says nothing.
          const typeIn = units.filter((u) => u.key !== listing);
          return (
            <li key={listing} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
              <span className="min-w-0 flex-1 basis-40">
                {name}
                {count !== undefined && <span className="text-muted-foreground">{` · ${countWords(count)}`}</span>}
                {!listed.has(listing) && <span className="text-muted-foreground"> · not in this plan</span>}
              </span>
              <span className={`tabular-nums ${mine ? 'text-muted-foreground line-through' : 'font-medium'}`}>
                {asked === undefined ? 'no price' : formatIn(unit, asked)}
              </span>
              {listing === UNIT_LISTING ? <span className="w-36 text-muted-foreground">not editable</span> : (
                <span className="w-36">
                  <PriceBox
                    // An empty box starts in the unit on show; one already priced keeps the unit it was typed in.
                    key={`${cleared}|${unit.key}`} unit={typeIn.find((u) => u.key === unit.key) ?? typeIn[0]!}
                    placeholder="yours" units={typeIn}
                    price={mine} onPrice={(p) => { if (p) countUse('prices'); setOwnPrice(listing, p); }} label={`Your price for ${name}`}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ul>
      </Fold>
    </section>
  );
};

export default PlanPrices;
