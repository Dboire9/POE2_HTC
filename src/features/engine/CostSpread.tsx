import React from 'react';
import { Button } from '../../components/ui/button';
import type { EngineMarkovResult } from '../../lib/engine';
import { formatIn, pickUnit, type CostUnit, type Rates } from '../../lib/currency';
import { shareWithin } from '../../lib/profit';
import { RiskChart } from '../profit/RiskChart';
import { InfoTip } from '../../components/ui/info-tip';
import { Fold } from '../../components/ui/fold';

/** "Play it out" — solve the craft on screen again and play its plan out on real items. */
export interface PlayOut {
  readonly run: () => void;
  /** A solve is running: the button waits for it. */
  readonly busy: boolean;
  /** The spread is being worked out by itself, in the background: no button, one muted line. */
  readonly quiet?: boolean;
}

/** What one craft costs at every percentile, the first base included (unless the item is `held`), when the plan was played out. */
export const spreadOf = (markov: EngineMarkovResult, held = false): readonly number[] | undefined => {
  const first = held ? 0 : markov.restartCost ?? 0;
  const pct = markov.replay?.costPercentiles;
  return pct && pct.length > 0 ? pct.map((c) => c + first) : undefined;
};

/**
 * The spread itself, read off a play-out's percentiles (`first` already added): the median, the luckiest
 * and unluckiest 1 in 10, the share of crafts a Budget covers, the curve, and how many crafts it rests on.
 * Shared by the plan's spread and Check my method's (`following` names whose moves were played).
 * `brief`: the median and the unluckiest 1 in 10 are already on screen, so only the luckiest is said.
 */
export const SpreadLines: React.FC<{
  spread: readonly number[];
  mean: number;
  runs: number;
  first: number;
  fmt: (ex: number) => string;
  budget?: number | undefined;
  sale?: number | undefined;
  following: string;
  brief?: boolean;
}> = ({ spread, mean, runs, first, fmt, budget, sale, following, brief = false }) => (
  <>
    {brief ? (
      <p>The luckiest 1 in 10 costs under <span className="tabular-nums">{fmt(spread[10]!)}</span>.</p>
    ) : (
      <p>
        Half the crafts cost less than <strong className="tabular-nums">{fmt(spread[50]!)}</strong>. The luckiest
        1 in 10 costs under <span className="tabular-nums">{fmt(spread[10]!)}</span>; the unluckiest 1 in 10
        more than <strong className="tabular-nums">{fmt(spread[90]!)}</strong>.
      </p>
    )}
    {budget !== undefined && budget > 0 && (
      <p>
        Your budget of <span className="tabular-nums">{fmt(budget)}</span> covers{' '}
        <strong className="tabular-nums">{Math.round(shareWithin(spread, budget) * 100)}%</strong> of crafts.
      </p>
    )}
    <RiskChart percentiles={spread} mean={mean} salePrice={sale} fmt={fmt} />
    <p className="text-xs text-muted-foreground">
      {runs.toLocaleString('en')} crafts played out, following {following}
      {runs < 500 ? ' — a long craft, so a rough read' : ''}
      {first > 0 ? `; each counts the ${fmt(first)} base it starts from` : ''}.
    </p>
  </>
);

/**
 * What a craft can cost — not only on average. One craft is a draw with a long tail: half of them land
 * well under the average and one in ten several times it, and the average alone cannot say which the
 * player is about to start. The plan played out on real items (markovReplay.ts) can.
 *
 * On request, because playing out runs a clock of its own — up to four seconds on top of the solve
 * (`PLAYOUT_MILLIS`, solve.ts) — and only a settled plan is played out: a bound's policy is not one
 * anybody should follow, so a bound shows nothing here and its own warning says what to do.
 */
const CostSpread: React.FC<{
  markov: EngineMarkovResult;
  rates: Rates | undefined;
  /** Absent ⇒ no button. */
  playOut: PlayOut | undefined;
  /** The Plan tab's Budget, when one is typed: how often a craft finishes within it. */
  budget?: number | undefined;
  /** What the finished item sells for, when typed: marked on the curve. */
  sale?: number | undefined;
  /** The craft starts from an item already in hand: no first base to count (`TrueCostCard`). */
  held?: boolean | undefined;
  /** The unit of the cost this sits under; without it, one suited to the spread itself. */
  unit?: CostUnit | undefined;
}> = ({ markov, rates, playOut, budget, sale, held = false, unit: given }) => {
  if (markov.bound !== 'exact') return null;
  const replay = markov.replay;
  const spread = spreadOf(markov, held);
  if (!replay && !markov.replayReason && !playOut) return null;

  // The first base is bought before the first roll, so it is part of what a craft costs; the footnote
  // says so, since the headline above leaves it out.
  const first = held ? 0 : markov.restartCost ?? 0;
  const mean = first + markov.expectedCost;
  const unit = given ?? pickUnit(Math.max(mean, spread?.[90] ?? 0), rates);
  const fmt = (ex: number): string => formatIn(unit, ex);

  return (
    // The height of the answer, held from the start, so what is under it does not move when it arrives.
    <section aria-label="What a craft can cost" className="min-h-[6.25rem] space-y-2 text-base sm:min-h-[4.75rem]">
      {replay && spread ? (
        <>
          <p>
            Half finish under about <strong className="tabular-nums">{fmt(spread[50]!)}</strong>; 1 in 10 goes over about{' '}
            <strong className="tabular-nums">{fmt(spread[90]!)}</strong>.
          </p>
          <Fold title="Show the spread">
            <div className="space-y-2 text-sm">
              <SpreadLines
                brief spread={spread} mean={mean} runs={replay.runs} first={first} fmt={fmt} budget={budget}
                sale={sale} following="the plan below"
              />
            </div>
          </Fold>
        </>
      ) : markov.replayReason ? (
        <p className="text-sm text-muted-foreground">
          Not played out: {markov.replayReason}.
        </p>
      ) : playOut?.quiet ? (
        <p className="text-sm text-muted-foreground" role="status">working out the spread…</p>
      ) : playOut && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Button variant="outline" className="h-10" onClick={playOut.run} disabled={playOut.busy}>Play it out</Button>
          <InfoTip label="About playing it out">
            The average hides how far one craft can run past it. Play this plan out on real items — a few
            seconds more — and see the spread.
          </InfoTip>
        </div>
      )}
    </section>
  );
};

export default CostSpread;
