import React, { useContext, useState } from 'react';
import ListSteps from './ListSteps';
import { UnderTabs } from './AnswerTabs';
import PriceBasisNote from './PriceBasisNote';
import EstimatedOddsNote, { oddsEstimated, type OddsSubject } from './EstimatedOddsNote';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import type { EnginePriceBasis } from '../../lib/engine';
import { Card } from '../../components/ui/card';
import type { EngineResult } from '../../lib/engine';
import { exactExalts, formatIn, pickUnit, type CostUnit } from '../../lib/currency';
import { chanceWords } from '../../lib/orbNames';

/** How many lists show before "Show all N". */
const SHOWN = 3;

/** The likeliest list's chance, for the tab that opens them. */
export const bestChance = (frontier: EngineResult['frontier']): number | undefined =>
  (frontier.length > 0 ? Math.max(...frontier.map((p) => p.probability)) : undefined);

/** The fixed step lists: one card per plan no other beats on both chance and cost, likeliest first. */
const FrontierView: React.FC<{
  result: EngineResult; title?: string; emptyHint?: React.ReactNode; priceBasis?: EnginePriceBasis;
  /** The base and targets the routes were planned for: says when their odds rest on estimated weights. */
  odds?: OddsSubject;
  /**
   * The true-cost card above already shows the estimated-odds note for this same craft. The note is then
   * not drawn twice on one page; the price line below still says the odds are estimates and points at it.
   */
  oddsNoteAbove?: boolean;
  /** The screen's unit, when a figure above already chose one. */
  unit?: CostUnit | undefined;
  /** Why the average cost above has no number: the same reason is not said twice. */
  saidAbove?: string | undefined;
}> = ({ result, title, emptyHint, priceBasis, odds, oddsNoteAbove = false, unit, saidAbove }) => {
  const underTabs = useContext(UnderTabs);
  const [all, setAll] = useState(false);
  // ONE unit down the column, so the cards can be read by comparing the same figure — which is what a
  // shared unit buys. It was once shared across DIFFERENT quantities too, and on a long-shot craft
  // (expected 1e14 ex, per-attempt 357 ex) that rendered 357 ex as "0.98 div".
  const rates = priceBasis?.rates;
  const unitPerAttempt = unit ?? pickUnit(Math.max(0, ...result.frontier.map((p) => p.perAttempt).filter(Number.isFinite)), rates);
  // Likeliest first: the frontier is built cheapest-run → surest-run, and the route a player reaches
  // for is the one that lands, not the one that is cheap to fail at.
  const ordered = [...result.frontier].reverse();
  const heading = title ?? (ordered.length > 0 ? 'Step lists, likeliest first' : 'Step lists');
  const shown = all ? ordered : ordered.slice(0, SHOWN);

  return (
  <div className="space-y-3">
    {(!underTabs || result.truncated) && (
      <div className="flex flex-wrap items-center gap-2">
        {!underTabs && <h2 className="text-lg font-bold">{heading}</h2>}
        {result.truncated && (
          <Chip text="stopped early" tip="Why the search stopped early" tone="info">
            A search cap stopped it before it tried every plan, so there may be more. Raise <strong>Search
            effort</strong> for more.
          </Chip>
        )}
      </div>
    )}

    {/* What the figures below rest on, as chips: estimated odds, the prices, an assumed weight. */}
    {(priceBasis || (odds && !oddsNoteAbove && oddsEstimated(odds))) && (
      <div className="flex flex-wrap items-center gap-1.5">
        {odds && !oddsNoteAbove && <EstimatedOddsNote odds={odds} />}
        {priceBasis && (
          <PriceBasisNote
            basis={priceBasis} exactOdds={!result.assumedOdds} assumedFrom={result.assumedFrom} catalysed={result.catalysed}
            oddsEstimated={oddsEstimated(odds)} estimatedBeside={Boolean(odds && !oddsNoteAbove)}
          />
        )}
      </div>
    )}

    {result.frontier.length === 0 ? (
      <Card className="p-6 text-center text-sm text-muted-foreground space-y-1">
        {/* Two different empty states, told apart by `result.reason`.

            A reason means the planner DECLINED the craft's shape before searching at all. It outranks
            the caller's `emptyHint` as well as the generic text, because every caller hint explains a
            search that RAN and found nothing — the Item tab passes one on every render, so while the
            hint came first, its "needs more mods than fit, or a tier gated above the item level" was
            shown over the planner's own sentence and a declined craft could never say why. A player
            reported exactly that: two Alloys on a Magic Sceptre, 1,733 div of average cost
            above, and below it a heading claiming every path had scored 0% when none had been scored.

            So the declined state gets its own heading, and points at the average cost — which
            is solved a different way, is not limited to fixed routes, and on that craft had already
            answered. "If it shows a number" keeps the pointer true on a craft the model refused too. */}
        {result.reason && result.reason === saidAbove ? (
          <p className="font-medium text-foreground">No fixed step list for this craft.</p>
        ) : result.reason ? (
          <>
            <p className="font-medium text-foreground">No fixed step list for this craft.</p>
            <p>{result.reason}</p>
            <p>
              <span>If the <strong>average cost</strong> above shows a number, the craft is reachable. </span>
              <InfoTip label="Why the average cost can differ">
                It is worked out a different way and isn’t limited to fixed lists.
              </InfoTip>
            </p>
          </>
        ) : (
          <>
            <p className="font-medium text-foreground">No step list found.</p>
            {/* The FALLBACK reason, used only when the caller has nothing more specific. It must not
                assert that the target is impossible: an empty frontier means THIS SEARCH found
                nothing, which also happens when the craft is legal but outside what the planner
                explores (the desecration filler route, for one). Naming the likely cause and
                admitting it is a guess beats a confident wrong diagnosis that sends the player off
                adjusting a tier. */}
            {emptyHint ?? (
              <p>
                <span>Try a lower target tier or a higher item level. </span>
                <InfoTip label="Why no plan">
                  Nothing this search tried worked. The usual cause is a target tier gated above the item
                  level, or a modifier that can’t roll on this base. If neither applies, the craft may still be
                  possible in a way this search doesn’t try.
                </InfoTip>
              </p>
            )}
          </>
        )}
        <p>
          {`checked ${result.plansEvaluated.toLocaleString('en')} plan${result.plansEvaluated === 1 ? '' : 's'}`}
          {result.plansEvaluated > 0 && ' · every orb strength'}
        </p>
      </Card>
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">One miss on any step and the run is over.</p>
        {shown.map((plan, i) => (
          <Card key={i} className="space-y-3 p-3" data-list={i + 1}>
            {/* No total here, on purpose (decided): one run's price divided by its chance prices buying a
                fresh item after every miss, which no player does; on a six-modifier Wand it came to 6.1
                billion divine. The average cost above answers that question. Nor an attempt count: it is
                1 / chance, the same fact twice. */}
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              {i === 0 && <Chip text="likeliest" />}
              <p>
                <span className="text-sm text-muted-foreground">chance per run </span>
                <strong className="text-2xl tabular-nums">{chanceWords(plan.probability)}</strong>
              </p>
              <p>
                <span className="text-sm text-muted-foreground">what one run costs </span>
                <strong className="text-base tabular-nums" title={exactExalts(plan.perAttempt)}>{formatIn(unitPerAttempt, plan.perAttempt)}</strong>
              </p>
            </div>
            {plan.steps.length > 0 ? <ListSteps steps={plan.steps} rates={rates} /> : (
              <p className="text-sm text-muted-foreground">Your item already matches the target: no currency needed.</p>
            )}
          </Card>
        ))}
        {ordered.length > SHOWN && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((a) => !a)}
            className="min-h-10 rounded-sm text-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {all ? `Show the first ${SHOWN} lists` : `Show all ${ordered.length} lists`}
          </button>
        )}
        <p className="text-sm text-muted-foreground">
          {`checked ${result.plansEvaluated.toLocaleString('en')} plan${result.plansEvaluated === 1 ? '' : 's'}`}
          {result.plansEvaluated > 0 && ' · every orb strength'}
        </p>
      </div>
    )}
  </div>
  );
};

export default FrontierView;
