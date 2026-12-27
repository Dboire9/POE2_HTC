import React from 'react';
import { priceUnits, type CostUnit, type Rates } from '../../lib/currency';
import { shareWithin } from '../../lib/profit';
import { FINISH_SHARES, setFinishShare, setPurse, useRisk } from '../../lib/riskChoice';
import { parsePrice } from '../../lib/startingItem';
import { PriceInput } from '../profit/PriceInput';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { Segmented } from '../../components/ui/segmented';

/** A share of the crafts played, in words: they are a sample, so none of them is not "never" and all not "always". */
const often = (share: number): string =>
  share <= 0 ? 'less than 1%' : share >= 1 ? 'more than 99%' : `about ${Math.round(share * 100)}%`;

/**
 * The risk, asked both ways: how often the player wants to finish → what to have ready, and what they have →
 * how often they finish. Read off the crafts already played out, so neither question solves anything again,
 * and the plan is the same whatever is picked: the one with the lowest average cost.
 */
export const RiskLines: React.FC<{
  /** What one craft costs at every percentile, the first base included (`spreadOf`). */
  spread: readonly number[];
  runs: number;
  rates: Rates | undefined;
  /** The unit of the cost above: a new money box starts in it. */
  unit: CostUnit;
  fmt: (ex: number) => string;
  /** The Plan tab's Budget, in exalts: what the money box holds until something is typed into it. */
  budget: number | undefined;
}> = ({ spread, runs, rates, unit, fmt, budget }) => {
  const { share, purse } = useRisk();
  const units = priceUnits(rates);
  const typed = purse !== undefined && purse.over === budget ? purse : undefined;
  const text = typed?.text ?? (budget === undefined ? '' : String(budget));
  const boxUnit = units.find((u) => u.key === (typed?.unit ?? (budget === undefined ? unit.key : 'exalt'))) ?? units[0]!;
  const number = parsePrice(text);
  const unreadable = text.trim() !== '' && number === undefined;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>To finish</span>
        <Segmented
          label="How often you want to finish" value={share} onChange={setFinishShare}
          options={FINISH_SHARES.map((s) => ({ value: s, label: `${s}%` }))}
        />
        <span>of the time, have about <strong className="tabular-nums">{fmt(spread[Number(share)]!)}</strong> ready.</span>
        {runs < 500 && (
          <Chip text="rough" tip="Why this is rough" tone="info">
            A long craft: only {runs.toLocaleString('en')} were played out, so these figures can be some way off.
          </Chip>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>With</span>
        <PriceInput
          text={text} unit={boxUnit} units={units} label="What you have to spend" placeholder="budget" size="md" invalid={unreadable}
          onText={(t) => setPurse({ text: t, unit: boxUnit.key, over: budget })}
          onUnit={(u) => setPurse({ text, unit: u.key, over: budget })}
        />
        {unreadable ? <span className="text-sm text-bad">not a number</span> : (
          <span>you finish {number === undefined ? '…' : (
            <strong className="tabular-nums">{often(shareWithin(spread, number * boxUnit.perExalt))}</strong>
          )} of the time.</span>
        )}
        <InfoTip label="About these odds">
          Out of {runs.toLocaleString('en')} crafts played out with this plan, start overs included. The plan stays the
          same: it is the one that costs least on average.
        </InfoTip>
      </div>
    </>
  );
};
