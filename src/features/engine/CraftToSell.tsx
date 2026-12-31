import React from 'react';
import { priceBasis, type Engine, type EngineMarkovResult, type TargetInput } from '../../lib/engine';
import { formatIn, pickUnit, priceUnits, type Rates } from '../../lib/currency';
import { planRuns, shareWithin, type CostLine } from '../../lib/profit';
import type { PriceEntry, TypedPrice } from '../../lib/typedPrices';
import { slotsOfTargets } from '../../lib/gearTrade';
import { PriceBox } from '../profit/PriceBox';
import { RunPlanView } from '../profit/RunPlan';
import { ProfitBreakdown } from '../profit/ProfitBreakdown';
import { orbText } from '../../lib/orbNames';
import { GearTradeLink } from './GearTradeLink';
import { spreadOf } from './CostSpread';
import { cn } from '../../lib/utils';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';

/**
 * What one played-out craft spends, line by line: the white base it starts from, then every move the
 * plan played — strength and omens named, as the plan priced it — how often a craft plays it and what
 * that comes to. The moves add up to the replay's own average; nothing is estimated to fill a gap.
 */
export function spendLines(markov: EngineMarkovResult): CostLine[] | undefined {
  const replay = markov.replay;
  if (!replay) return undefined;
  const lines: CostLine[] = replay.spendByMove.map((m) => ({ name: m.label, count: m.count, each: m.spent / m.count, total: m.spent }));
  if (markov.restartCost !== undefined) {
    lines.push({ name: 'The white base you start from', count: 1, each: markov.restartCost, total: markov.restartCost });
  }
  return lines.sort((a, b) => b.total - a.total);
}

/**
 * Crafting to sell: whether it pays. The price the player brings back from the finished item's trade search,
 * and against it what a craft costs — profit or loss in one line at once; folded under it, once the plan is
 * played out, how often one craft pays, how many to craft, and the arithmetic line by line. The run plan and
 * the breakdown are the Tablets tab's (`features/profit`), with an item where they say a tablet.
 *
 * The first base is part of the spend, as a tablet craft counts its first tablet: the solver prices the
 * start overs (`restartCost`), not the base bought before the first roll.
 */
const CraftToSell: React.FC<{
  engine: Engine;
  markov: EngineMarkovResult;
  /** The craft the result on screen was solved for — its trade search names that item. */
  solvedFor: { readonly baseId: string; readonly targets: readonly TargetInput[] };
  rates: Rates | undefined;
  sale: TypedPrice | undefined;
  /** What the sale is kept under: the box is keyed by it, so text typed for one item never lands on another. */
  saleKey: string;
  onSale: (price: PriceEntry | undefined) => void;
  /** The spread is being worked out by itself: there is no button to press yet. */
  spreading?: boolean;
}> = ({ engine, markov, solvedFor, rates, sale, saleKey, onSale, spreading = false }) => {
  const saleEx = sale?.ex;
  const [detail, setDetail] = React.useState(false);
  // Keyed on the numbers, not on arrays rebuilt every render: a plan is a million draws.
  const plan = React.useMemo(() => {
    const spread = spreadOf(markov);
    if (saleEx === undefined || !markov.replay || !spread) return undefined;
    const meanCost = (markov.restartCost ?? 0) + markov.replay.meanCost;
    return { plan: planRuns(spread, meanCost, saleEx), perCraft: saleEx - meanCost };
  }, [markov, saleEx]);

  const fromWhite = markov.restartCost !== undefined;
  const spend = (markov.restartCost ?? 0) + markov.expectedCost;
  // The cost's own unit, as the figure above reads it: a high price must not turn this panel into another.
  const unit = pickUnit(spend, rates);
  const fmt = (ex: number): string => formatIn(unit, ex);
  const replay = markov.replay;
  const spread = spreadOf(markov);
  const lines = spendLines(markov);

  const profit = saleEx === undefined ? undefined : saleEx - spend;
  const settled = profit !== undefined && markov.bound === 'exact';
  const share = saleEx !== undefined && spread ? Math.round(shareWithin(spread, saleEx) * 100) : undefined;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-base">
        <p className="flex flex-wrap items-center gap-2">
          <span>Sells for</span>
          <PriceBox key={saleKey} unit={pickUnit(spend, rates)} units={priceUnits(rates)} price={sale} onPrice={onSale} label="What the finished item sells for" />
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Or buy it ready-made:</span>
          <GearTradeLink
            data={engine.data} league={priceBasis(engine).league} baseId={solvedFor.baseId}
            slots={slotsOfTargets(solvedFor.targets)} rarity="nonunique" label="the finished item"
          />
        </p>
      </div>
      {saleEx !== undefined && markov.bound !== 'exact' && (
        // A bound is not a cost to subtract: against a floor a loss can read as a profit, and against a
        // ceiling a profit as a loss.
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <Chip text="bound" tip="Why no verdict" tone="info">
            The cost above is only a bound, so this cannot say yet whether crafting it pays.
          </Chip>
          <span>{markov.outOfRoom ? 'No verdict for a craft this big.' : 'No verdict yet — raise Search effort to settle it.'}</span>
        </p>
      )}
      {settled && (
        <>
          <div>
            <p className={cn('text-lg font-bold tabular-nums', profit >= 0 ? 'text-good' : 'text-bad')}>
              {profit >= 0
                ? `▲ Profit per item: about ${fmt(profit)} on average`
                : `▼ Loss per item: about ${fmt(-profit)} on average. Buying one is cheaper`}
            </p>
            <p className="text-sm text-muted-foreground tabular-nums">{`You spend ${fmt(spend)} a craft, it sells for ${fmt(saleEx!)}`}</p>
            {!fromWhite && (
              <p className="text-sm text-muted-foreground">Carved base not counted — add what it cost you.</p>
            )}
          </div>
          {replay && spread && lines && share !== undefined ? (
            <div className="space-y-3">
              {/* A plain line that opens, not a fold: a box inside the "Sell it" box would cut the table on a phone. */}
              <button
                type="button"
                aria-expanded={detail}
                onClick={() => setDetail((d) => !d)}
                className="flex min-h-10 w-full items-center gap-2 rounded-sm text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden="true" className="text-muted-foreground">{detail ? '▾' : '▸'}</span>
                <span className="font-medium">Will one craft pay?</span>{' '}
                <span className="ml-auto text-muted-foreground tabular-nums">{`${share}% of the time`}</span>
              </button>
              {detail && (
              <div className="space-y-3">
                <p className="text-sm">
                  <span>
                    One craft pays for itself <strong className="tabular-nums">{share}%</strong> of the time{' '}
                  </span>
                  <InfoTip label="How often one craft pays">
                    How often a craft costs less than the {fmt(saleEx!)} it sells for.
                  </InfoTip>
                </p>
                {plan && <RunPlanView plan={plan.plan} perCraft={plan.perCraft} fmt={fmt} noun={['item', 'items']} />}
                <ProfitBreakdown
                  spend={lines.map((l) => ({ ...l, name: orbText(l.name) }))} get={[{ name: 'The item you asked for', count: 1, each: saleEx!, total: saleEx! }]}
                  exactSpend={spend} runs={replay.runs} stdErr={replay.stdErr} fmt={fmt} noun="an item"
                  about={fromWhite
                    ? 'starting from a white base and ending on the item you asked for.'
                    : 'starting from the carved base and ending on the item you asked for.'}
                />
              </div>
              )}
            </div>
          ) : !markov.replayReason && !spreading && (
            <p className="text-sm text-muted-foreground">
              Press Play it out, above, to see how often it pays.
            </p>
          )}
        </>
      )}
    </div>
  );
};

export default CraftToSell;
