import React from 'react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { priceBasis } from '../../lib/engine';
import { EFFORT_PRESETS, isTopEffort, useEffort } from '../../lib/searchEffort';
import { slotsOfTargets } from '../../lib/gearTrade';
import { buyAdvice } from '../../lib/startingItem';
import { countUse } from '../../lib/craftCounts';
import { formatIn, pickUnit } from '../../lib/currency';
import { Fold } from '../../components/ui/fold';
import AppUpdatedNotice from './AppUpdatedNotice';
import FrontierView, { bestChance } from './FrontierView';
import { GearTradeLink } from './GearTradeLink';
import WhatToBuy from './WhatToBuy';
import { ItemWorth, itemWorth, shareWords } from './ItemWorth';
import PlanPrices from './PlanPrices';
import TrueCostCard from './TrueCostCard';
import { InfoTip } from '../../components/ui/info-tip';
import KeepOrStart from './KeepOrStart';
import type { ItemCraft } from './useItemCraft';
import type { WhiteCraft } from './useLabCraft';
import { OutOfRoom } from './OutOfRoom';

/** The Item tab's answers: the average cost of finishing your item and the step lists, as tabs. */
const ItemResults: React.FC<{ it: ItemCraft; onStartOver?: ((craft: WhiteCraft) => void) | undefined }> = ({ it, onStartOver }) => {
  const {
    engine, rates, stale, plan, planErr, markov, trueCostAnswered, solvedFor, alongSig, markovSpare, excludedKeys, playOut, computing, spreading, ownCount, startOver, white, looser,
    stuck, keepStuck, outdated,
  } = it;
  const effort = useEffort();
  /**
   * What to tell someone whose solve did not settle — and NOT to tell them at the top rung, where it
   * would point at a control with nothing above it. Same pair the Lab tab uses; this tab had neither,
   * and told the reader the floor was "itself the answer" instead.
   */
  const topped = isTopEffort(effort);
  const finishAdvice = topped
    ? <>Already at <strong>{EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!.label}</strong>: beyond what the solver can settle.</>
    : <>Raise <strong>Search effort</strong> under Options and try again.</>;
  // What the answers on screen were solved for — see LabResults.
  const odds = engine && solvedFor
    ? { data: engine.data, baseId: solvedFor.baseId, modIds: solvedFor.targets.map((t) => t.modId) }
    : undefined;
  const carded = Boolean(plan && !planErr && markov?.applicable && markov.feasible);
  const unit = markov ? pickUnit(markov.expectedCost, rates) : undefined;
  const worth = markov ? itemWorth(markov) : null;
  // An item that costs more to finish than a clean base is the one thing here worth a line of its own.
  const behind = worth !== null && worth.worth <= 0;
  const advice = markov ? buyAdvice(markov.holdings) : null;
  const priceList = engine && solvedFor && plan && !planErr && ((markov?.uses?.length ?? 0) > 0 || plan.frontier.length > 0) && (
    <PlanPrices engine={engine} baseId={solvedFor.baseId} markov={markov} lists={plan} rates={rates} />
  );
  const frontier = plan && !planErr && (
    <FrontierView
      odds={odds}
      // The true-cost card above carries the same note; once is enough.
      oddsNoteAbove={Boolean(markov?.applicable && markov.feasible)}
      priceBasis={engine ? priceBasis(engine) : undefined}
      result={plan} saidAbove={markov?.reason}
      emptyHint={excludedKeys.length > 0 ? (
        <p>No step list avoids the {excludedKeys.length} currenc{excludedKeys.length === 1 ? 'y' : 'ies'} you
          excluded. Untick some under “Currency I don’t have” in Options.</p>
      ) : (
        <p className="flex items-center gap-1.5">
          <span>No step list reaches this target from your item.</span>
          <InfoTip label="Why no step list">
            Usually the target needs more modifiers than fit, or a tier gated above the item level.
          </InfoTip>
        </p>
      )}
    />
  );
  return (
    <>
      {stale && <AppUpdatedNotice />}
      {planErr && (
        <Card className="p-4">
          {/* Says "plan", not "craft" — the failure is this planner's, and some of the messages
              underneath are its own restrictions rather than game rules. See docs/copy-audit.md. */}
          <p className="text-destructive font-medium text-sm">The planner can’t plan this craft</p>
          <p className="text-sm text-muted-foreground mt-1">{planErr}</p>
        </Card>
      )}
      {/* When the MDP doesn't model this craft the true-cost card simply wasn't rendered, so the
          panel lost half its content with no explanation — and its `reason`, which says exactly
          why, was carried across the worker boundary and then never shown to anyone.
          The condition is the NEGATION of the true-cost card's below, deliberately: there are two
          ways to have no figure. `applicable: false` is set by the facade before the model runs
          (a regular-essence target), while the model's own refusals come back through `mapMarkov`,
          which hardcodes `applicable: true` and reports `feasible: false`. Keying this card on
          `!applicable` alone caught the first and missed the second, so a Magic item — the case it
          was written for — still showed nothing at all. */}
      {plan && !planErr && markov && !trueCostAnswered && markov.reason && (
        <Card className="p-4">
          <p className="text-sm font-medium">No average cost for this craft</p>
          <p className="text-sm text-muted-foreground mt-1">{markov.reason}</p>
          {stuck.length > 0 && !outdated && (
            <Button variant="outline" size="sm" className="mt-2 min-h-10" disabled={computing} onClick={keepStuck}>
              {stuck.length === 1 ? 'Keep it and solve again' : 'Keep them and solve again'}
            </Button>
          )}
        </Card>
      )}
      {carded && markov && (
        <TrueCostCard
          markov={markov} rates={rates} spare={markovSpare} odds={odds}
          {...(engine ? { prices: priceBasis(engine) } : {})}
          along={engine && alongSig ? { engine, tab: 'item', sig: alongSig, plain: 'Your item' } : undefined}
          playOut={{ run: playOut, busy: computing, quiet: spreading }}
          about={<>
            <p>
              <strong>Average cost</strong> is the whole answer: the average spend to reach this target,
              following the best plan. It weighs Greater and Perfect Exalted Orbs and side omens, and{' '}
              {markov.restartCost === undefined
                ? <><strong>recovers in place</strong> after a bad roll, taking whatever lands, rather than restarting.</>
                : <><strong>buys another item</strong> where that is cheaper than fixing the one in hand.</>}
            </p>
            <p>
              The fixed step lists are the simpler view: each is one <em>set</em> sequence where
              every step must hit a named modifier, priced as though a miss handed you a free replacement item. They
              give the odds of a clean run and what it costs, but that cost is neither an upper nor a lower bound
              on this one, and on a long-shot target they look far harder, because the plan adapts and they do not.
            </p>
            <p>
              The figure is exact for the model, not for the money: the price sheet it is multiplied by is
              still an estimate.
            </p>
          </>}
          // An item there is only one of ends at "at most" once a whole plan was costed (`surePlan`, markovSure.ts), and at
          // "at least" where none was. That one is not an estimate. Measured on a four-target Wand craft with three
          // prefixes, Standard's was 5.08e6 against a settled 2.33e7: out by 4.6x, and it settles at ~2.3M
          // sweeps in ~262s, which Exhaustive allows and Standard does not. So there IS something to do.
          boundAbout={markov.bound === 'lower'
            ? 'The solver stopped before this number settled, so the real cost is at least this and can be several times it.' : undefined}
          priceList={priceList} own={ownCount} held looser={looser}
          // Not for a finished item: there is nothing left to compare.
          top={unit && markov.expectedCost > 0 && (
            <KeepOrStart
              keep={{ exalts: markov.expectedCost, bound: markov.bound }} unit={unit}
              start={{
                cost: startOver.cost, working: startOver.working, baseCost: startOver.baseCost, setBaseCost: startOver.setBaseCost,
                onOpen: onStartOver && white ? () => onStartOver(white) : undefined,
              }}
            />
          )}
          aboveFolds={behind && <ItemWorth markov={markov} rates={rates} />}
          headStart={<>
            {(advice || (engine && solvedFor)) && (
              <Fold
                title="What to buy instead"
                onToggle={(o) => { if (o) countUse('headstart'); }}
                line={advice && unit
                  ? markov.bound !== 'exact' ? 'needs a settled cost' : `from a bare base ${formatIn(unit, advice.bare)}`
                  : 'trade search'}
              >
                <div className="space-y-3">
                  {engine && solvedFor && (
                    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span>Or buy it already made (your tiers or better):</span>
                      <GearTradeLink
                        data={engine.data} league={priceBasis(engine).league} baseId={solvedFor.baseId}
                        slots={slotsOfTargets(solvedFor.targets)} rarity="nonunique" label="the finished item"
                      />
                    </p>
                  )}
                  <WhatToBuy
                    markov={markov} rates={rates} unit={unit}
                    {...(engine && solvedFor ? { trade: { data: engine.data, league: priceBasis(engine).league, ...solvedFor } } : {})}
                  />
                </div>
              </Fold>
            )}
            {worth !== null && !behind && (
              <Fold title="How far along your item is" line={`${shareWords(worth.share)} of the craft done`}>
                <ItemWorth markov={markov} rates={rates} />
              </Fold>
            )}
          </>}
          lists={plan && trueCostAnswered ? { best: bestChance(plan.frontier), body: frontier } : undefined}
        >
          {markov.bound !== 'exact' && (
            <p data-note={markov.bound === 'lower' ? 'floor' : 'ceiling'} className="text-sm text-info">
              {markov.bound === 'lower' && <span>The cost can be several times this. </span>}
              <span>{markov.outOfRoom ? <OutOfRoom /> : finishAdvice}</span>
            </p>
          )}
        </TrueCostCard>
      )}
      {!(carded && trueCostAnswered) && frontier}
      {!carded && priceList}
    </>
  );
};

export default ItemResults;
