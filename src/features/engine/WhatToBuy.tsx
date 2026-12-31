import React from 'react';
import { buyAdvice, type BuyRow } from '../../lib/startingItem';
import { formatIn, pickUnit, exactExalts, type CostUnit, type Rates } from '../../lib/currency';
import type { EngineMarkovResult, TargetInput } from '../../lib/engine';
import type { PatchData } from '../../../packages/engine/src/types';
import { GearTradeLink } from './GearTradeLink';
import { slotsOfHolding } from '../../lib/gearTrade';
import { InfoTip } from '../../components/ui/info-tip';

/**
 * "What should I already have when I buy one?"
 *
 * The question a player asks before spending on a base, and until now the app had no answer: it
 * priced the item you have and the item you want, and nothing in between. The numbers were there the
 * whole time — value iteration solves every state, including "a clean item holding these two" — so
 * this reads them out rather than solving anything.
 *
 * IT SHOWS THE BEST SET AT EACH SIZE, not a ranking of single modifiers. Which two to look for is
 * often not the best one plus the next best, because they compete for the same three slots, and a
 * list of individually-good mods would recommend a pair that is worse than a different pair.
 *
 * AND IT PRINTS THE SIZE OF THINGS RATHER THAN ADJECTIVES. A modifier already on the item takes a
 * slot the next one could have landed in, so a cheap one can leave you worse off than an empty base.
 * That happens on most crafts — but measured across seven, it is worth between +0.03% and +0.20%, so
 * it is "this is worth nothing, do not pay extra" and NOT "this is a trap". The first draft of this
 * panel said trap. The measurement said otherwise.
 *
 * The effect that IS large is the back-loading, and the table is mostly here to show it: one modifier
 * of four saved 0.1-11.6% across that campaign, three of four saved 45-50%. Paying pro-rata for
 * "4 of 6 done" overpays by a wide margin.
 */

/**
 * A percentage that never rounds a real difference away to "0%".
 *
 * The traps are worth +0.03% to +0.20%, so two decimals read "+0.00%" on the smallest of them —
 * a number that looks like a bug and undercuts the very claim beside it.
 */
const pct = (share: number): string => {
  const v = Math.abs(share) * 100;
  if (v > 0 && v < 0.01) return '<0.01%';
  return `${v < 1 ? v.toFixed(2) : v.toFixed(0)}%`;
};

/** What a row's trade search needs: the craft the table was solved for. */
interface TradeContext {
  readonly data: PatchData;
  readonly league: string | undefined;
  readonly baseId: string;
  readonly targets: readonly TargetInput[];
}

const Row: React.FC<{ row: BuyRow; unit: CostUnit; trade: TradeContext | undefined }> = ({ row, unit, trade }) => (
  // On a phone each row is a small block, the names on their own line: four columns did not fit.
  <tr className="flex flex-wrap items-center gap-x-3 border-t border-border/60 py-1 sm:table-row sm:py-0">
    <td className="basis-full align-top sm:py-1 sm:pr-3">{row.present.join(' + ')}</td>
    <td className="tabular-nums align-top before:content-['finishing_'] sm:py-1 sm:pr-3 sm:text-right sm:before:content-none" title={exactExalts(row.cost)}>
      {formatIn(unit, row.cost)}
    </td>
    <td className={`tabular-nums align-top after:content-['_vs_bare'] sm:py-1 sm:pr-3 sm:text-right sm:after:content-none ${row.saving > 0 ? '' : 'text-bad'}`}>
      {row.saving > 0 ? '−' : '+'}{pct(row.share)}
    </td>
    {trade && (
      <td className="ml-auto align-top sm:py-1 sm:text-right">
        <GearTradeLink
          data={trade.data} league={trade.league} baseId={trade.baseId}
          slots={slotsOfHolding(row.positions, trade.targets)} rarity="rare" label={`a Rare with ${row.present.join(' + ')}`}
        />
      </td>
    )}
  </tr>
);

const WhatToBuy: React.FC<{
  markov: EngineMarkovResult; rates?: Rates; trade?: TradeContext;
  /** The unit of the figure above, so one screen does not mix two. Its own, from its largest value, if absent. */
  unit?: CostUnit | undefined;
}> = ({ markov, rates, trade, unit: given }) => {
  const advice = buyAdvice(markov.holdings);
  if (!advice) return null;

  /**
   * A bound is not an answer, and a table of bounds compared against each other is worse than one
   * bound: the differences between them are not bounded by anything. Same rule as `ItemWorth`.
   *
   * SAID, NOT SILENT. Returning null here hid the panel with nothing to show it had ever existed, and
   * that is common rather than rare — a craft asking three T1 prefixes on a Wand comes back a floor at
   * the default effort. Raising it IS the answer there: measured, that craft needs ~2.3M value-
   * iteration sweeps and settles in ~262 s, which is inside Exhaustive's cap and nowhere near
   * Standard's. And the floor is not a near-miss worth reading as an estimate — 5.08e6 against a true
   * 2.33e7, out by 4.6x — which is exactly why no table is drawn from it.
   */
  if (markov.bound !== 'exact') {
    return (
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <strong className="text-foreground">What to look for when you buy one</strong>
        <span>· needs a settled cost{markov.outOfRoom ? ', and this craft is too big for one.' : <>: raise <strong>Search effort</strong> and compute again.</>}</span>
        <InfoTip label="Why no table">
          The app works this out from a settled cost, and this craft only reached
          a {markov.bound === 'lower' ? 'floor' : 'ceiling'}. Asking for a lower tier on one modifier gets there faster.
        </InfoTip>
      </p>
    );
  }

  /**
   * ONE unit for the whole table, chosen from its largest value.
   *
   * `formatCost` picks per value and is documented for "a single number with no sibling values to
   * stay comparable with" — which is the opposite of this. Using it here printed a real table as
   * "123K div / 120.6K div / 4,781 chaos", making the reader do the conversion the ladder exists to
   * remove. Exactly the mistake `pickUnit`'s own comment warns about.
   */
  const unit = given ?? pickUnit(Math.max(advice.bare, ...advice.best.map((r) => r.cost)), rates);

  return (
    <div className="rounded-md border border-border bg-muted/40 px-3 py-2 space-y-2">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <span>What to look for when you buy one</span>
          <InfoTip label="About what to look for">
            <p>
              The best modifiers to already have, and what finishing costs from there — measured against the
              same base carrying none of them.
            </p>
            <p>
              <strong>Cost is back-loaded</strong>, so read the percentages rather than counting modifiers: the
              last one is usually worth more than the first few together.
            </p>
          </InfoTip>
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          bare base <span title={exactExalts(advice.bare)}>{formatIn(unit, advice.bare)}</span>
        </span>
      </p>

      <div className="overflow-x-auto">
      <table className="block w-full text-sm sm:table">
        <thead>
          <tr className="flex text-muted-foreground text-left sm:table-row">
            <th className="font-normal pb-1">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                Already on it
                <InfoTip label="About the rows">
                  Each row assumes the <strong>rest of the item is empty</strong>. A listing that also carries
                  modifiers you do not want costs more than this to finish, because they have to come off first.
                </InfoTip>
              </span>
            </th>
            <th className="hidden font-normal pb-1 text-right sm:table-cell">Finishing costs</th>
            <th className="hidden font-normal pb-1 text-right sm:table-cell">vs bare</th>
            {trade && <th className="hidden pb-1 sm:table-cell"><span className="sr-only">Trade search</span></th>}
          </tr>
        </thead>
        <tbody>
          {advice.best.map((r) => <Row key={r.present.join('|')} row={r} unit={unit} trade={trade} />)}
        </tbody>
      </table>
      </div>

      {advice.worseThanNothing.length > 0 && (
        <p className="text-xs text-muted-foreground">
          <strong>Worth nothing on its own:</strong>{' '}
          {advice.worseThanNothing
            .map((r) => `${r.present.join(' + ')} (+${pct(r.share)})`)
            .join(', ')}
          .{' '}
          <InfoTip label="Why worth nothing">
            Each fills a slot the rest of the craft needs and is cheap enough to roll anyway, so finishing from one
            costs fractionally more than from an empty base. The amount is small — this is “don’t pay extra for
            it”, not “avoid it”.
          </InfoTip>
        </p>
      )}

    </div>
  );
};

export default WhatToBuy;
