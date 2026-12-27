import React from 'react';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { TONE_PANEL, TONE_TEXT } from '../../components/ui/tones';
import { boundedIn, exactExalts, type CostUnit } from '../../lib/currency';
import { percentCheaper } from '../../lib/saving';
import { parsePrice, unreadPrice } from '../../lib/startingItem';
import { cn } from '../../lib/utils';
import { PriceField } from './PriceField';

type Bound = 'exact' | 'upper' | 'lower';

/** The same modifiers from a white base: their cost once worked out, and the press that plans them. */
export interface StartOver {
  readonly cost?: { readonly exalts: number; readonly bound: 'exact' | 'upper' } | undefined;
  /** The cost is still being worked out; without this and without a cost, it could not be. */
  readonly working: boolean;
  /** What a white base costs, as typed; blank is free. */
  readonly baseCost: string;
  readonly setBaseCost: (text: string) => void;
  readonly onOpen?: (() => void) | undefined;
}

type Saving = ReturnType<typeof percentCheaper>;
const savingWords = (s: NonNullable<Saving>): string =>
  (s.percent === 0 ? (s.atLeast ? 'cheaper' : 'under 1% cheaper') : `${s.atLeast ? 'at least ' : ''}${s.percent}% cheaper`);

const Side: React.FC<{ name: string; saving: Saving; note?: React.ReactNode; children: React.ReactNode }> = ({ name, saving, note, children }) => (
  <div role="group" aria-label={name} className={cn('min-w-0 space-y-0.5 rounded-md border px-3 py-2', saving ? TONE_PANEL.good : TONE_PANEL.neutral)}>
    <p className="text-sm text-muted-foreground">{name}</p>
    {children}
    {/* Always there, so a saving that arrives late has its line waiting. */}
    <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-0.5">
      {saving && <p className={cn('text-sm font-medium', TONE_TEXT.good)}>{savingWords(saving)}</p>}
      {note}
    </div>
  </div>
);

/**
 * The first question about an item in hand: finish it, or start on a white base? Both costs side by side, the cheaper one
 * marked, and one press to the other craft. Of the 38 held items players asked about on 2026-12-26, 22 were cheaper from
 * a white base, and a tag among the others said so.
 *
 * Neither side is marked where the bounds leave it open (`percentCheaper`): an "at most" may still end under the other.
 * The box is there from the first moment, with its second cost to come, so nothing below it moves when that arrives.
 */
const KeepOrStart: React.FC<{
  readonly keep: { readonly exalts: number; readonly bound: Bound };
  readonly start: StartOver;
  readonly unit: CostUnit;
}> = ({ keep, start, unit }) => {
  const kept = { cost: keep.exalts, bound: keep.bound };
  const white = start.cost && { cost: start.cost.exalts, bound: start.cost.bound };
  const unread = unreadPrice(start.baseCost);
  const base = parsePrice(start.baseCost) ?? 0;
  const figure = 'text-lg font-bold leading-7 tabular-nums sm:text-xl sm:leading-7';
  return (
    <section aria-label="Start over or keep going?" className="space-y-2">
      <h3 aria-label="Start over or keep going?" className="flex items-center gap-1.5 text-base font-bold">
        Start over or keep going?
        <InfoTip label="About starting over">
          <p>
            Both are the average cost of the modifiers you asked for. Your item’s cost includes taking off what you did not
            ask for. A white base has nothing to take off.
          </p>
          {start.onOpen && <p><strong>Plan it from white</strong> opens that craft on <strong>Plan from scratch</strong>, with every step.</p>}
        </InfoTip>
      </h3>
      <div className="grid grid-cols-2 gap-2">
        <Side name="Keep this item" saving={white ? percentCheaper(white, kept) : null}>
          <p className={figure} title={exactExalts(keep.exalts)}>{boundedIn(keep.bound, unit, keep.exalts)}</p>
        </Side>
        <Side
          name="Start from white" saving={white ? percentCheaper(kept, white) : null}
          note={(start.cost || start.working) && !unread && (
            <Chip text={base > 0 ? 'incl. bases' : 'base free'} tip="About the white base" tone="info">
              {base > 0
                ? 'Every white base the plan uses, the first one included.'
                : 'White bases are counted as free. Type what one costs below: a plan can use many.'}
            </Chip>
          )}
        >
          {start.cost ? (
            <p className={figure} title={exactExalts(start.cost.exalts)}>{boundedIn(start.cost.bound, unit, start.cost.exalts)}</p>
          ) : (
            <p className="text-sm leading-7 text-muted-foreground">{unread ? 'not a price' : start.working ? 'working it out…' : 'not worked out'}</p>
          )}
        </Side>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <PriceField
          id="start-over-base" label="A white base costs" value={start.baseCost} placeholder="free" onChange={start.setBaseCost}
          tip="Each time the plan from white starts over, it uses another base. The cost beside it is worked out again when you type."
        />
        {start.onOpen && (
          <Button variant="outline" className="h-10 w-full sm:h-9 sm:w-auto" disabled={unread} onClick={start.onOpen}>Plan it from white</Button>
        )}
      </div>
    </section>
  );
};

export default KeepOrStart;
