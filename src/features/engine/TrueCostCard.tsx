import React, { useState } from 'react';
import { Card } from '../../components/ui/card';
import type { Engine, EngineMarkovResult, EnginePriceBasis } from '../../lib/engine';
import type { CraftTab } from '../../lib/craftAlong';
import { exactExalts, formatBoundedCost, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { STOP_LINE } from '../../lib/foundUses';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import PolicyGraph from './PolicyGraph';
import RouteSteps, { NextMove } from './RouteSteps';
import CraftAlong from './CraftAlong';
import CostSpread, { type PlayOut } from './CostSpread';
import FoundUses from './FoundUses';
import PriceBasisNote, { alsoAssumedLine } from './PriceBasisNote';
import EstimatedOddsNote, { oddsEstimated, type OddsSubject } from './EstimatedOddsNote';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { Fold } from '../../components/ui/fold';

/**
 * The answer of a gear craft, top to bottom: the average cost, its spread in one sentence, the next move,
 * the steps, then "More about this craft" — one fold a line. Both gear tabs draw it.
 *
 * Each tab fills the slots: its advice about a bound (`children`), what stays unfolded above the folds
 * (`aboveFolds`), and its own folds (`headStart`, `sell`, `method`, `lists`). The "Every situation" fold,
 * the graph, is the card's own. One card rather than two copies, so what every true-cost answer shows is
 * added once.
 *
 * On the FOUND sheet (`basis.found`, a starter recipe counted in what drops) every cost is a weight, not
 * an amount of any currency: the card is "What you'll use" instead — the next move, the counts, when the
 * weapon is done, and the steps. Nothing that reads a cost is drawn: no figure, no spread, no folds, no
 * graph (its every box is priced).
 */
const TrueCostCard: React.FC<{
  markov: EngineMarkovResult;
  rates: Rates | undefined;
  /** The free slots the solve RAN with — the graph's "unwanted to clear" is a claim about that solve. */
  spare: Spare;
  /**
   * Follow this plan move by move (`CraftAlong`). Drawn only when the solve carries the plan for every
   * state: an exact solve does, and so does a ceiling whose plan is checked to finish (`finishesFrom`).
   */
  along?: { readonly engine: Engine; readonly tab: CraftTab; readonly sig: string; readonly plain: string } | undefined;
  /** "Play it out" — the spread of what one craft costs (`CostSpread`). */
  playOut?: PlayOut | undefined;
  /** The Plan tab's Budget, and what the finished item sells for: both read against the spread. */
  budget?: number | undefined;
  sale?: number | undefined;
  /** The sheet the solve ran on, when it is not the trade sheet (`SolveResult.basis`). */
  basis?: EnginePriceBasis | undefined;
  /** The trade sheet's prices, for the chip that says where the figure's prices come from. */
  prices?: EnginePriceBasis | undefined;
  /**
   * The base and targets the solve ran on, so the card can say when its odds rest on estimated weights
   * (`EstimatedOddsNote`). Both gear tabs pass it; without it the card says nothing about weights.
   */
  odds?: OddsSubject | undefined;
  /** What the figure means, behind an ⓘ beside the heading. */
  about?: React.ReactNode;
  /** What the "at most" / "at least" chip's ⓘ says, when the tab knows more than the card does. */
  boundAbout?: React.ReactNode;
  aboveFolds?: React.ReactNode;
  headStart?: React.ReactNode;
  sell?: React.ReactNode;
  method?: React.ReactNode;
  lists?: React.ReactNode;
  children?: React.ReactNode;
}> = ({
  markov, rates, spare, along, playOut, budget, sale, basis, prices, odds, about, boundAbout,
  aboveFolds, headStart, sell, method, lists, children,
}) => {
  const [graphOpen, setGraphOpen] = useState(false);
  const move = (found: boolean) => (along && markov.routes ? (
    <CraftAlong
      key={along.sig} engine={along.engine} markov={markov} tab={along.tab} sig={along.sig} rates={rates}
      plain={along.plain} found={found}
    />
  ) : <NextMove result={markov} />);
  if (basis?.found) {
    return (
      <Card className="p-4 space-y-4">
        {/* What the counts rest on, as chips beside the heading: the sheet, and estimated odds. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-base font-bold">What you’ll use</h3>
          <PriceBasisNote basis={basis} />
          {odds && <EstimatedOddsNote odds={odds} what="odds" />}
        </div>
        {move(true)}
        <FoundUses markov={markov} />
        <p className="text-sm font-medium">{STOP_LINE}</p>
        {children}
        <RouteSteps result={markov} />
      </Card>
    );
  }
  // ONE unit for the figure, its spread and the graph: the figure's own (`formatBoundedCost` picks it the
  // same way). The spread picking its own put 471 chaos under 7,340 ex.
  const unit = pickUnit(markov.expectedCost, rates);
  const bound = markov.bound === 'exact' ? null : markov.bound === 'upper' ? 'at most' : 'at least';
  const base = markov.restartCost;
  const situations = markov.nodes.length;
  const finished = markov.nodes.filter((n) => n.isGoal);
  const endsMagic = !finished.some((n) => n.rarity === 'magic') ? null : finished.every((n) => n.rarity === 'magic') ? 'always' : 'sometimes';
  const rareIn = along?.tab === 'item' ? '' : ' in Options';
  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 aria-label="Average cost" className="flex w-full items-center gap-1.5 text-base font-bold">
          Average cost
          {about && <InfoTip label="About the average cost">{about}</InfoTip>}
        </h3>
        {/* An unconverged solve is a BOUND, not an estimate, and `bound` says which way it leans. The figure
            stays the heading's first following <span> (e2e reads it that way). */}
        <span className="text-3xl font-bold tabular-nums text-primary" title={exactExalts(markov.expectedCost)}>
          {formatBoundedCost(markov.bound, markov.expectedCost, rates)}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {bound && (
            <Chip text={bound} tip={`Why ${bound}`} tone="info">
              {boundAbout ?? `The solver stopped before this number settled: the real cost is ${bound} this.`}
            </Chip>
          )}
          {endsMagic && (
            <Chip text={endsMagic === 'always' ? 'ends as a Magic item' : 'can end as a Magic item'} tip="About the finished item" tone="info">
              Everything you asked for fits on a Magic item, so the plan stops when one holds it. To be left with a
              Rare, tick <strong>Must end as a Rare</strong>{rareIn}.
            </Chip>
          )}
          {odds && <EstimatedOddsNote odds={odds} also={markov.assumedOdds ? alsoAssumedLine(markov.assumedFrom) : undefined} />}
          {base !== undefined && (
            <Chip text={base > 0 ? `+ ${formatIn(unit, base)} base` : 'base free'} tip="About the base" tone="info">
              {base > 0
                ? `The first white base, ${formatIn(unit, base)}, is not in this figure. The spread below counts it.`
                : 'The white base is counted as free. Set Base cost if it is not.'}
            </Chip>
          )}
          {prices && (
            <PriceBasisNote
              basis={prices} exactOdds={!markov.assumedOdds} assumedFrom={markov.assumedFrom}
              oddsEstimated={oddsEstimated(odds)} estimatedBeside={odds !== undefined}
            />
          )}
        </div>
      </div>
      {children}
      <CostSpread markov={markov} rates={rates} unit={unit} playOut={playOut} budget={budget} sale={sale} />
      {move(false)}
      <RouteSteps result={markov} />
      {aboveFolds}
      {(headStart || sell || method || lists || situations > 0) && (
        <div className="space-y-2">
          <h4 className="text-base font-semibold">More about this craft</h4>
          {headStart}
          {sell}
          {method}
          {situations > 0 && (
            <Fold
              title="Every situation" open={graphOpen} onToggle={setGraphOpen}
              line={`${situations.toLocaleString('en')} situation${situations === 1 ? '' : 's'}`}
            >
              {/* Drawn only while open: it is thousands of boxes on a big craft. */}
              {graphOpen && <PolicyGraph graphOnly result={markov} rates={rates} unit={unit} spare={spare} />}
            </Fold>
          )}
          {lists}
        </div>
      )}
    </Card>
  );
};

export default TrueCostCard;
