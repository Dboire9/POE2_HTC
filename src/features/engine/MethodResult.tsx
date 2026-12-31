import React from 'react';
import type { EngineMethodResult } from '../../lib/engineTypes';
import { exactExalts, formatBoundedCost, formatCount, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { SpreadLines } from './CostSpread';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { modWords } from '../../lib/modWords';
import { orbText } from '../../lib/orbNames';

/** Below this share of the best plan's cost a gap is the solver's tolerance, not a difference. */
const SAME = 1e-6;

/** "12%", "0.4%" — a share worth one decimal only while it is small. */
const percent = (x: number): string => {
  const p = x * 100;
  return `${p < 10 ? Number(p.toFixed(1)).toString() : Math.round(p).toString()}%`;
};

/** How often a craft passes a state: "2.4", "0.31", "0.0042" — never a rounded "0.0". */
const timesWords = (v: number): string => (v >= 1 ? formatCount(v) : Number(v.toPrecision(2)).toString());

/**
 * What "Check my method" found: the method's cost beside the best plan's and the gap, its spread, and
 * where it costs the player — or, when it could not be costed, the one sentence that says where and why.
 * `first` is the base a craft from white starts from, counted into the spread as Play it out counts it.
 */
const MethodResult: React.FC<{
  result: EngineMethodResult;
  first: number;
  /** The plan is a bound for want of memory: more Search effort would not settle it. */
  outOfRoom?: true | undefined;
  rates: Rates | undefined;
  budget?: number | undefined;
  sale?: number | undefined;
  /** The method was edited after this check: the result describes the rules as they were. */
  stale: boolean;
}> = ({ result, first, outOfRoom, rates, budget, sale, stale }) => {
  const staleLine = stale && (
    <p className="text-sm font-medium text-bad">
      Rules changed since this check — check again.
    </p>
  );
  if (!result.ok) {
    return (
      <div className="space-y-1.5">
        {staleLine}
        <div className="rounded-md border border-destructive/60 bg-destructive/10 p-3 text-sm">
          <p className="font-medium">Your method could not be costed</p>
          <p className="mt-1">{result.stop.message}</p>
        </div>
      </div>
    );
  }
  const r = result;
  const pct = r.replay?.costPercentiles;
  const spread = pct && pct.length > 0 ? pct.map((c) => c + first) : undefined;
  // The plan's unit, which is the average cost's above: a dear method must not turn this into another.
  const unit = pickUnit(r.best.cost, rates);
  const fmt = (ex: number): string => formatIn(unit, ex);
  const gap = r.gap;
  const same = gap !== undefined && gap <= SAME * Math.max(1, r.best.cost);
  return (
    <div className={stale ? 'space-y-3 opacity-70' : 'space-y-3'}>
      {staleLine}
      {/* One comparison: yours, the plan's, the difference. A plan that is only a bound has no difference. */}
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1 text-base" data-compare>
        <dt>Your rules</dt>
        <dd><strong className="tabular-nums" title={exactExalts(r.cost)}>{fmt(r.cost)}</strong></dd>
        <dt>The plan</dt>
        <dd className="tabular-nums" title={exactExalts(r.best.cost)}>
          {gap !== undefined ? fmt(r.best.cost) : formatBoundedCost(r.best.bound, r.best.cost, rates)}
        </dd>
        <dt>Difference</dt>
        <dd>
          {gap === undefined ? (
            <Chip text="bound · no difference" tip="Why no difference" tone="info">
              The plan here is only a bound ({formatBoundedCost(r.best.bound, r.best.cost, rates)}), so the difference
              between the two cannot be measured.{!outOfRoom && <> Raising <strong>Search effort</strong> and computing again may
              settle the plan.</>}
            </Chip>
          ) : same ? <strong className="text-good">none: your rules cost what the plan costs</strong> : (
            <strong className="tabular-nums text-bad">
              {`${fmt(gap)} more${r.best.cost > 0 ? ` (${percent(gap / r.best.cost)})` : ''}`}
            </strong>
          )}
        </dd>
      </dl>
      <p className="text-sm text-muted-foreground">Average cost of one finished item.</p>

      <section aria-label="What a craft can cost with your method" className="space-y-2 rounded-md border border-border/60 bg-muted/30 p-3 text-sm">
        <h5 className="text-sm font-semibold">What a craft can cost with your method</h5>
        {r.replay && spread ? (
          <SpreadLines
            spread={spread} mean={first + r.cost} runs={r.replay.runs} first={first} fmt={fmt}
            budget={budget} sale={sale} following="your method"
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Not played out{r.replayReason ? `: ${r.replayReason}` : ''}.
          </p>
        )}
      </section>

      {gap !== undefined && !same && r.where.length > 0 && (
        <section aria-label="Where it costs you" className="space-y-2 text-sm">
          <h5 aria-label="Where it costs you" className="flex items-center gap-1.5 text-sm font-semibold">
            <span>Where it costs you</span>
            <InfoTip label="How these rows add up">
              Each row is how often your method reaches that item, times what your move there costs over the best
              move, both played on from there the best way. Together they make up the whole gap.
            </InfoTip>
          </h5>
          <ol className="space-y-2">
            {r.where.map((w, i) => (
              <li key={i} className="rounded-md border border-border/60 p-2">
                <p className="font-medium">{modWords(w.where)}</p>
                <p>
                  {w.rule}: you use <strong>{orbText(w.yourMove)}</strong>, the plan uses <strong>{orbText(w.bestMove)}</strong>
                </p>
                <p className="text-sm text-muted-foreground">
                  Costs you <strong className="tabular-nums text-foreground">{fmt(w.costsYou)}</strong> per finished
                  item · you get here {timesWords(w.visits)} times a craft, on average
                </p>
              </li>
            ))}
          </ol>
          {r.elsewhere && (
            <p className="text-sm">
              Elsewhere: {r.elsewhere.states} more situation{r.elsewhere.states === 1 ? '' : 's'} cost you{' '}
              <span className="tabular-nums">{fmt(r.elsewhere.costsYou)}</span> together.
            </p>
          )}
        </section>
      )}
      {r.notes.length > 0 && (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {r.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
    </div>
  );
};

export default MethodResult;
