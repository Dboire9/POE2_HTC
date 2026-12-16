import React from 'react';
import { Card } from '../../components/ui/card';
import type { Engine, EngineMarkovResult, EnginePriceBasis } from '../../lib/engine';
import type { CraftTab } from '../../lib/craftAlong';
import { exactExalts, formatBoundedCost, type Rates } from '../../lib/currency';
import { STOP_LINE } from '../../lib/foundUses';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import PolicyGraph from './PolicyGraph';
import CraftAlong from './CraftAlong';
import CostSpread, { type PlayOut } from './CostSpread';
import FoundUses from './FoundUses';
import PriceBasisNote from './PriceBasisNote';
import EstimatedOddsNote, { type OddsSubject } from './EstimatedOddsNote';
import { InfoTip } from '../../components/ui/info-tip';

/**
 * The true expected cost of a craft and its policy route — the card both gear tabs draw.
 *
 * Each tab puts its own lines under the figure (`children`): what it says about a bound and, on the
 * Item tab, the trade search for the finished item and what the held item is worth. Then what every
 * answer shows — what one craft can cost once played out, the Plan tab's "Craft to sell" (`sell`, which
 * carries that tab's trade search), Craft along, the Plan tab's "Check my method" (`method`), the route. One card rather than two copies, so what
 * every true-cost answer shows is added once.
 *
 * On the FOUND sheet (`basis.found`, a starter recipe counted in what drops) every cost is a weight, not
 * an amount of any currency: the card is "What you'll use" instead — the counts, the sheet's note and when
 * the weapon is done — and Craft along without costs. Nothing that reads a cost is drawn: no figure, no
 * spread, no Craft to sell, no graph (its every box and step is priced).
 */
const TrueCostCard: React.FC<{
  markov: EngineMarkovResult;
  rates: Rates | undefined;
  /** The free slots the solve RAN with — the graph's "junk to clear" is a claim about that solve. */
  spare: Spare;
  /**
   * Follow this plan move by move (`CraftAlong`). Drawn only when the solve carries the plan for every
   * state: an exact solve does, and so does a ceiling whose plan is checked to finish (`finishesFrom`).
   */
  along?: { readonly engine: Engine; readonly tab: CraftTab; readonly sig: string; readonly plain: string } | undefined;
  /** "Play it out" — the spread of what one craft costs, on request (`CostSpread`). */
  playOut?: PlayOut | undefined;
  /** The Plan tab's Budget, and what the finished item sells for: both read against the spread. */
  budget?: number | undefined;
  sale?: number | undefined;
  /** Under the spread, reading the same play-out: the Plan tab's "Craft to sell". */
  sell?: React.ReactNode;
  /** Under Craft along: the Plan tab's "Check my method" (`CheckMyMethod`), market sheet only. */
  method?: React.ReactNode;
  /** The sheet the solve ran on, when it is not the trade sheet (`SolveResult.basis`). */
  basis?: EnginePriceBasis | undefined;
  /**
   * The base and targets the solve ran on, so the card can say when its odds rest on estimated weights
   * (`EstimatedOddsNote`). Both gear tabs pass it; without it the card says nothing about weights.
   */
  odds?: OddsSubject | undefined;
  /** What the figure means, behind an ⓘ beside the heading (the Plan tab's; the text rule of 2026-12-15). */
  about?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ markov, rates, spare, along, playOut, budget, sale, sell, method, basis, odds, about, children }) => {
  const craftAlong = (found: boolean) => along && markov.routes && (
    <CraftAlong
      key={along.sig} engine={along.engine} markov={markov} tab={along.tab} sig={along.sig} rates={rates}
      plain={along.plain} found={found}
    />
  );
  if (basis?.found) {
    return (
      <Card className="p-4 space-y-3">
        {/* What the counts rest on, as chips beside the heading: the sheet, and estimated odds. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-sm font-bold">What you’ll use</h3>
          <PriceBasisNote basis={basis} />
          {odds && <EstimatedOddsNote odds={odds} what="odds" />}
        </div>
        <FoundUses markov={markov} />
        <p className="text-sm font-medium">{STOP_LINE}</p>
        {children}
        {craftAlong(true)}
      </Card>
    );
  }
  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 aria-label="True expected cost" className="mr-auto flex items-center gap-1.5 text-sm font-bold">
          True expected cost
          {about && <InfoTip label="About the true expected cost">{about}</InfoTip>}
        </h3>
        {/* The estimated-odds chip sits beside the figure it qualifies. In a <div>, so the figure stays the
            heading's first following <span> (e2e reads it that way). */}
        {odds && <div className="flex"><EstimatedOddsNote odds={odds} /></div>}
        {/* An unconverged solve is a BOUND, not an estimate, and `bound` says which way it leans — a
            floor from an item you hold, which never restarts, so value iteration starts at 0 and climbs;
            a ceiling from white. Rendering it as a bare number would be the most precise-looking wrong
            figure in the app. */}
        <span className="text-2xl font-bold tabular-nums text-primary" title={exactExalts(markov.expectedCost)}>
          {formatBoundedCost(markov.bound, markov.expectedCost, rates)}
        </span>
      </div>
      {children}
      <CostSpread markov={markov} rates={rates} playOut={playOut} budget={budget} sale={sale} />
      {sell}
      {craftAlong(false)}
      {method}
      {/* The graph's legend lives IN PolicyGraph, which is the only place that knows whether the
          picture or the route list is on screen. */}
      <PolicyGraph result={markov} rates={rates} spare={spare} />
    </Card>
  );
};

export default TrueCostCard;
