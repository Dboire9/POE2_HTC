import React from 'react';
import { cn } from '../../lib/utils';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import type { PriceEntry, TypedPrice } from '../../lib/tabletPrices';
import type { CostUnit } from '../../lib/currency';
import { countUse } from '../../lib/craftCounts';
import { PriceBox } from '../profit/PriceBox';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * "What does this one go for?" — the search, and the answer the player brings back.
 *
 * The button opens the official trade site with the search already filled in; the app never asks the
 * site anything itself (see `tradeLink.ts`). The price comes back by hand, which is why the field sits
 * right beside the button rather than on another screen.
 */
export const TradePrice: React.FC<{
  url: string;
  /** The search also lists a near-identical modifier — said plainly rather than left to surprise. */
  loose?: boolean;
  /** One of the modifiers has no trade id we know, so the player has to add it on the site. */
  leavesOut?: boolean;
  /** The unit a new box starts in; one already priced reads back in the unit it was typed in. */
  unit: CostUnit;
  units: readonly CostUnit[];
  price: TypedPrice | undefined;
  onPrice: (price: PriceEntry | undefined) => void;
  /** Distinguishes this row's field for a screen reader: "Price of a Ritual Tablet with …". */
  label: string;
}> = ({ url, loose, leavesOut, unit, units, price, onPrice, label }) => (
  <span className="inline-flex flex-wrap items-center gap-1.5">
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => countUse('trade')}
      className={cn('inline-flex min-h-10 items-center rounded border border-border px-2 text-sm hover:border-primary/60 sm:min-h-8', FOCUS)}
      title={loose ? 'Opens the trade site. This modifier shares its wording with a similar one, so the search may list both.' : 'Opens the trade site with this search filled in'}
    >
      Search on trade{loose && <span aria-hidden="true" className="ml-1 text-info">≈</span>}
    </a>
    {/* The ≈ is a disclosure, so its sentence is one tap away, not in a hover-only title. */}
    {loose && (
      <InfoTip label="Why ≈ on this search">
        This modifier shares its wording with a similar one, so the search may list both.
      </InfoTip>
    )}
    {leavesOut && (
      <Chip data-chip="leaves-out" tone="bad" text="not every modifier" tip="What this search leaves out">
        We do not know the trade site’s id for one of these modifiers. Add it there yourself before you read a price.
      </Chip>
    )}
    <PriceBox unit={unit} units={units} price={price} onPrice={onPrice} label={label} />
  </span>
);
