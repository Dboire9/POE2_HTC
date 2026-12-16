import React from 'react';
import { Card } from '../../components/ui/card';
import { priceBasis } from '../../lib/engine';
import { EFFORT_PRESETS, isTopEffort, useEffort } from '../../lib/searchEffort';
import { slotsOfTargets } from '../../lib/gearTrade';
import AppUpdatedNotice from './AppUpdatedNotice';
import FrontierView from './FrontierView';
import RoutesToggle from './RoutesToggle';
import PriceBasisNote from './PriceBasisNote';
import { oddsEstimated } from './EstimatedOddsNote';
import { GearTradeLink } from './GearTradeLink';
import WhatToBuy from './WhatToBuy';
import { ItemWorth } from './ItemWorth';
import TrueCostCard from './TrueCostCard';
import { InfoTip } from '../../components/ui/info-tip';
import type { ItemCraft } from './useItemCraft';

/** The Item tab's answers: the true cost of finishing your item, and the step routes behind a disclosure. */
const ItemResults: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const {
    engine, rates, stale, plan, planErr, markov, trueCostAnswered, solvedFor, alongSig, markovSpare, showRoutes,
    setShowRoutes, excludedKeys, playOut, computing,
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
    : <>Raise <strong>Search effort</strong> and compute again.</>;
  // What the answers on screen were solved for — see LabResults.
  const odds = engine && solvedFor
    ? { data: engine.data, baseId: solvedFor.baseId, modIds: solvedFor.targets.map((t) => t.modId) }
    : undefined;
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
          <p className="text-sm font-medium">No true expected cost for this craft</p>
          <p className="text-sm text-muted-foreground mt-1">{markov.reason}</p>
        </Card>
      )}
      {plan && !planErr && markov?.applicable && markov.feasible && (
        <TrueCostCard
          markov={markov} rates={rates} spare={markovSpare} odds={odds}
          along={engine && alongSig ? { engine, tab: 'item', sig: alongSig, plain: 'Your item' } : undefined}
          playOut={{ run: playOut, busy: computing }}
        >
          {markov.bound === 'lower' && (
            <p data-note="floor" className="flex flex-wrap items-center gap-x-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              {/* This used to end "which is itself the answer: on this target, it isn't close" — an
                  unsettled floor presented as informative. Measured on a four-target Wand craft with
                  three prefixes, Standard's floor is 5.08e6 against a settled 2.33e7: out by 4.6x,
                  and it settles at ~2.3M sweeps in ~262s, which Exhaustive allows and Standard does
                  not. So the floor is not the answer, and there IS something to do about it. */}
              <span>⚠ A <strong>floor</strong>, not an estimate: the cost can be several times this.</span>
              <span>{finishAdvice}</span>
              <InfoTip label="Why a floor">
                The solver stopped before this number settled, so the real cost is at least this and can be
                several times it.
              </InfoTip>
            </p>
          )}
          {engine && solvedFor && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>Or buy it already made (your tiers or better):</span>
              <GearTradeLink
                data={engine.data} league={priceBasis(engine).league} baseId={solvedFor.baseId}
                slots={slotsOfTargets(solvedFor.targets)} rarity="nonunique" label="the finished item"
              />
            </p>
          )}
          <ItemWorth markov={markov} rates={rates} />
          <WhatToBuy
            markov={markov} rates={rates}
            {...(engine && solvedFor ? { trade: { data: engine.data, league: priceBasis(engine).league, ...solvedFor } } : {})}
          />
          {/* Two paragraphs said this — one above the card, one in it. One ⓘ now, the repetition cut. */}
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>True cost vs the step routes</span>
            <InfoTip label="About the true cost">
              <p>
                <strong>True expected cost</strong> is the whole answer: the average spend to reach this target,
                playing the optimal policy. It weighs Greater/Perfect Exalts and side omens, and{' '}
                <strong>recovers in place</strong> after a bad roll, taking whatever lands, rather than restarting.
              </p>
              <p>
                The step routes below are the simpler per-plan view: each is one <em>fixed</em> sequence where
                every slam must hit a named mod, priced as though a miss handed you a free replacement item. They
                give the odds of a clean run and what it costs, but that cost is neither an upper nor a lower bound
                on this one, and on a long-shot target they look far harder, because the policy adapts and they do not.
              </p>
              <p>
                <strong>“True” describes the model, not the money</strong>: the price sheet it is multiplied by is
                still an estimate.
              </p>
            </InfoTip>
          </p>
          {engine && (
            <PriceBasisNote
              basis={priceBasis(engine)} exactOdds={!markov.assumedOdds} assumedFrom={markov.assumedFrom}
              oddsEstimated={oddsEstimated(odds)}
            />
          )}
        </TrueCostCard>
      )}
      {plan && !planErr && trueCostAnswered && (
        <RoutesToggle open={showRoutes} count={plan.frontier.length} onToggle={setShowRoutes} />
      )}
      {plan && !planErr && (!trueCostAnswered || showRoutes) && (
        <FrontierView
          odds={odds}
          // The true-cost card above carries the same note; once is enough.
          oddsNoteAbove={Boolean(markov?.applicable && markov.feasible)}
          priceBasis={engine ? priceBasis(engine) : undefined}
          result={plan}
          title="Step-by-step routes (per-plan view)"
          emptyHint={excludedKeys.length > 0 ? (
            <p>No route avoids the {excludedKeys.length} currenc{excludedKeys.length === 1 ? 'y' : 'ies'} you
              excluded. Untick some under “Currency I don’t have”.</p>
          ) : (
            <p className="flex items-center gap-1.5">
              <span>No route reaches this target from your item.</span>
              <InfoTip label="Why no route">
                Usually the target needs more mods than fit, or a tier gated above the item level.
              </InfoTip>
            </p>
          )}
        />
      )}
    </>
  );
};

export default ItemResults;
