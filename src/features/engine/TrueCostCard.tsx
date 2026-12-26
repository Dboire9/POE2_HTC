import React from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import type { Engine, EngineMarkovResult, EnginePriceBasis } from '../../lib/engine';
import type { CraftTab } from '../../lib/craftAlong';
import { boundedIn, exactExalts, formatBoundedCost, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { STOP_LINE } from '../../lib/foundUses';
import { usePriceUnit } from '../../lib/priceUnit';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import PolicyGraph from './PolicyGraph';
import { OwnPricesChip } from './PlanPrices';
import RouteSteps, { movesUnit, NextMove } from './RouteSteps';
import CraftAlong from './CraftAlong';
import CostSpread, { type PlayOut } from './CostSpread';
import FoundUses from './FoundUses';
import { HeldItem } from './heldItem';
import PriceBasisNote, { alsoAssumedLine } from './PriceBasisNote';
import EstimatedOddsNote, { oddsEstimated, type OddsSubject } from './EstimatedOddsNote';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { OtherUnits } from '../../components/ui/other-units';
import AnswerTabs, { UnderTabs, type AnswerTab } from './AnswerTabs';
import { useAnswerView } from '../../lib/answerView';
import { chanceWords } from '../../lib/orbNames';

/**
 * The answer of a gear craft, as three tabs of equal weight (`AnswerTabs`): the best plan — the average cost,
 * its spread in one sentence, the next move, the steps — the fixed step lists, and every situation. Then
 * "More about this craft", one fold a line, whichever tab is on. Both gear tabs draw it.
 *
 * Each tab fills the slots: its advice about a bound (`children`), what stays unfolded above the folds
 * (`aboveFolds`), its own folds (`headStart`, `sell`, `method`) and the step lists (`lists`). The graph is
 * the card's own. One card rather than two copies, so what every true-cost answer shows is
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
  /** What each currency costs (`PlanPrices`): the last fold, under all three answers. */
  priceList?: React.ReactNode;
  /** The craft starts from the player's own item: `restartCost` is then what ANOTHER one costs, not a first base. */
  held?: boolean;
  /** What the same modifiers cost from a white base, once worked out: the player's own item may be the dearer start. */
  scratch?: { readonly exalts: number; readonly bound: 'exact' | 'upper' };
  /** What this craft costs when other modifiers may stay, once worked out, and the press that asks for it instead. */
  looser?: { readonly exalts: number; readonly bound: 'exact' | 'upper'; readonly onPick: () => void; readonly busy: boolean } | undefined;
  /** How many prices this answer was solved on are the player's own. */
  own?: number;
  headStart?: React.ReactNode;
  sell?: React.ReactNode;
  method?: React.ReactNode;
  /** The step lists, and the likeliest one's chance: `undefined` when the search found none. */
  lists?: { readonly best: number | undefined; readonly body: React.ReactNode } | undefined;
  children?: React.ReactNode;
}> = ({
  markov, rates, spare, along, playOut, budget, sale, basis, prices, odds, about, boundAbout,
  aboveFolds, priceList, held = false, scratch, looser, own = 0, headStart, sell, method, lists, children,
}) => {
  const picked = useAnswerView();
  const orbUnit = usePriceUnit();
  const move = (found: boolean) => (along && markov.routes ? (
    <CraftAlong
      key={along.sig} engine={along.engine} markov={markov} tab={along.tab} sig={along.sig} rates={rates}
      plain={along.plain} found={found}
    />
  ) : <NextMove result={markov} priceUnit={found ? undefined : movesUnit(markov, rates, orbUnit)} />);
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
  const cost = formatBoundedCost(markov.bound, markov.expectedCost, rates);
  const tabs: AnswerTab[] = [
    { view: 'plan', name: 'Best plan', line: `${cost} average` },
    ...(lists ? [{ view: 'lists', name: 'Fixed step lists', line: lists.best === undefined ? 'none found' : `${chanceWords(lists.best)} per run` } as const] : []),
    ...(situations > 0 ? [{ view: 'situations', name: 'Every situation', line: `${situations.toLocaleString('en')} situation${situations === 1 ? '' : 's'}` } as const] : []),
  ];
  // The view last picked may be one this craft does not have.
  const view = tabs.some((t) => t.view === picked) ? picked : 'plan';
  return (
    <HeldItem.Provider value={held}><Card className="p-4 space-y-4">
      {tabs.length > 1 && <AnswerTabs tabs={tabs} view={view} />}
      {/* Hidden, never unmounted: Craft along and the spread keep their place while another tab is read. */}
      <div hidden={view !== 'plan'} className={view === 'plan' ? 'space-y-4' : 'hidden'}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 aria-label="Average cost" className="flex w-full items-center gap-1.5 text-base font-bold">
            Average cost
            {about && <InfoTip label="About the average cost">{about}<p>ex = Exalted Orb, div = Divine Orb.</p></InfoTip>}
          </h3>
          {/* An unconverged solve is a BOUND, not an estimate, and `bound` says which way it leans. The figure
              stays the heading's first following <span> (e2e reads it that way). */}
          <span className="text-3xl font-bold tabular-nums text-primary" title={exactExalts(markov.expectedCost)}>
            {cost}
          </span>
          <OtherUnits unit={unit} exalts={markov.expectedCost} rates={rates} />
          <div className="flex flex-wrap items-center gap-1.5">
            {bound && (
              <Chip text={bound} tip={`Why ${bound}`} tone="info">
                {boundAbout ?? `The solver stopped before this number settled: the real cost is ${bound} this.`}
              </Chip>
            )}
            {markov.omenUntried && (
              <Chip text="Whittling not tried" tip="About the Omen of Whittling" tone="info">
                This craft is too big to also try the Omen of Whittling in the time there is. A plan that uses it could cost less.
              </Chip>
            )}
            {endsMagic && (
              <Chip text={endsMagic === 'always' ? 'ends as a Magic item' : 'can end as a Magic item'} tip="About the finished item" tone="info">
                Everything you asked for fits on a Magic item, so the plan stops when one holds it. To be left with a
                Rare, tick <strong>Must end as a Rare</strong> under Options.
              </Chip>
            )}
            {odds && <EstimatedOddsNote odds={odds} also={markov.assumedOdds ? alsoAssumedLine(markov.assumedFrom, markov.catalysed) : undefined} />}
            {held && base !== undefined && (
              <Chip text={`another costs ${formatIn(unit, base)}`} tip="About buying another" tone="info">
                Each time the plan starts over it buys another item like yours, and this figure counts it. The one you
                hold is not counted.
              </Chip>
            )}
            {scratch && (
              <Chip
                text={`${markov.bound !== 'upper' && scratch.exalts < markov.expectedCost ? 'cheaper from scratch:' : 'from scratch'} ${boundedIn(scratch.bound, unit, scratch.exalts)}`}
                tip="About crafting it from scratch" tone="info"
              >
                The same modifiers on a new white base, counted as free. Your item’s cost includes taking off what you did
                not keep. <strong>Plan from scratch</strong> shows that craft’s steps.
              </Chip>
            )}
            {!held && base !== undefined && (
              <Chip text={base > 0 ? `+ ${formatIn(unit, base)} base` : 'base free'} tip="About the base" tone="info">
                {base > 0
                  ? `The first white base, ${formatIn(unit, base)}, is not in this figure. The spread below counts it.`
                  : 'The white base is counted as free. Set Base cost if it is not.'}
              </Chip>
            )}
            {own > 0 && <OwnPricesChip count={own} />}
            {prices && (
              <PriceBasisNote
                basis={prices} exactOdds={!markov.assumedOdds} assumedFrom={markov.assumedFrom} catalysed={markov.catalysed}
                oddsEstimated={oddsEstimated(odds)} estimatedBeside={odds !== undefined}
              />
            )}
          </div>
        </div>
        {looser && (
          <Button variant="outline" size="sm" className="h-auto min-h-10 max-w-full whitespace-normal py-1 sm:min-h-8" disabled={looser.busy} onClick={looser.onPick}>
            <span><strong className="tabular-nums">{boundedIn(looser.bound, unit, looser.exalts)}</strong> if other modifiers are fine</span>
          </Button>
        )}
        {children}
        <CostSpread markov={markov} rates={rates} unit={unit} playOut={playOut} budget={budget} sale={sale} held={held} />
        {move(false)}
        <RouteSteps result={markov} priceUnit={movesUnit(markov, rates, orbUnit)} />
        {aboveFolds}
      </div>
      {lists && view === 'lists' && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Each step must hit a <em>named</em> modifier; the best plan takes whatever lands.
          </p>
          <UnderTabs.Provider value>{lists.body}</UnderTabs.Provider>
        </div>
      )}
      {/* Drawn only while on screen: it is thousands of boxes on a big craft. */}
      {view === 'situations' && <PolicyGraph graphOnly result={markov} rates={rates} unit={unit} spare={spare} />}
      {(headStart || sell || method || priceList) && (
        <div className="space-y-2">
          <h4 className="text-base font-semibold">More about this craft</h4>
          {headStart}
          {sell}
          {method}
          {priceList}
        </div>
      )}
    </Card></HeldItem.Provider>
  );
};

export default TrueCostCard;
