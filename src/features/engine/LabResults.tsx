import React from 'react';
import { Card } from '../../components/ui/card';
import { priceBasis } from '../../lib/engine';
import { EFFORT_PRESETS, isTopEffort, useEffort } from '../../lib/searchEffort';
import { formatIn, pickUnit, type Rates } from '../../lib/currency';
import { parsePrice, startOptions, startSizes } from '../../lib/startingItem';
import type { EngineMarkovResult } from '../../lib/engine';
import { Fold } from '../../components/ui/fold';
import AppUpdatedNotice from './AppUpdatedNotice';
import FrontierView, { bestChance } from './FrontierView';
import AlternativesView from './AlternativesView';
import StartFromItem, { ComputeAgain } from './StartFromItem';
import PlanPrices from './PlanPrices';
import TrueCostCard from './TrueCostCard';
import CraftToSell from './CraftToSell';
import CheckMyMethod from './CheckMyMethod';
import { methodSig } from '../../lib/methodRules';
import { countUse } from '../../lib/craftCounts';
import { FOCUS_RING } from './ui';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import type { LabCraft } from './useLabCraft';
import { OutOfRoom } from './OutOfRoom';

/**
 * The sheet a starter recipe's result is planned on, as a switch: counted in what drops (the found sheet)
 * or priced on the trade market. Flipping solves the same craft again on the other sheet (`solveOn`).
 */
const BasisSwitch: React.FC<{ found: boolean; busy: boolean; onPick: (found: boolean) => void }> = ({ found, busy, onPick }) => (
  <div role="group" aria-label="How this craft is planned" className="inline-flex flex-wrap rounded-md border border-border bg-muted/40 p-0.5 text-sm">
    {([[true, 'Counted in what drops'], [false, 'Priced on the trade market']] as const).map(([value, label]) => (
      <button
        key={label}
        type="button"
        aria-pressed={found === value}
        disabled={busy}
        onClick={() => onPick(value)}
        // FOCUS_RING first: it carries a `rounded-sm` that would otherwise win the merge.
        className={cn(FOCUS_RING, 'rounded px-2.5 py-1.5 disabled:opacity-50', found === value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}
      >
        {label}
      </button>
    ))}
  </div>
);

/**
 * The line on the "Buy a head start" fold: the most an item with some of the modifiers is worth paying for
 * (crafting from scratch minus finishing from it — the panel's own "Pay at most"), or why there is no list.
 * Undefined where the panel itself would draw nothing.
 */
function headStartLine(markov: EngineMarkovResult, rates: Rates | undefined, carved: boolean): string | undefined {
  if (carved) return 'not from a fractured base';
  if (markov.stoppedEarly === true || markov.bound !== 'exact') return 'needs a settled cost';
  if (markov.restartCost === undefined) return undefined;
  const sizes = startSizes(markov.holdings);
  if (sizes.length === 0) return 'needs two modifiers';
  const scratch = markov.restartCost + markov.expectedCost;
  const rows = startOptions(markov.holdings!, scratch, sizes.includes(2) ? 2 : sizes[0]!, new Map());
  const most = Math.max(0, ...rows.map((r) => r.worthUpTo));
  return most > 0 ? `pay at most ${formatIn(pickUnit(scratch, rates), most)}` : 'not worth it';
}

/** The line on the "Sell it" fold: the profit once a price is typed against a settled cost. */
function sellLine(markov: EngineMarkovResult, rates: Rates | undefined, sale: number | undefined): string {
  if (sale === undefined || markov.bound !== 'exact') return 'what would it pay?';
  const spend = (markov.restartCost ?? 0) + markov.expectedCost;
  const profit = sale - spend;
  return `about ${formatIn(pickUnit(spend, rates), Math.abs(profit))} ${profit >= 0 ? 'profit' : 'loss'}`;
}

/** The Plan tab's answers: the true cost and its steps, the items to start from instead, the step routes. */
const LabResults: React.FC<{ lab: LabCraft }> = ({ lab }) => {
  const {
    stale, runErr, markov, result, engine, solvedFor, alongSig, markovSpare, markovRun, fractured, markovEffort,
    computing, compute, playOut, desecrationNeedsRare, normalTargets, excludedKeys, freeSlots, alts, altBudget,
    budget, sale, setSale, saleKey, trueCostAnswered, spreading,
    foundResult, starterResult, shownBasis, solveOn, solvedReq, looser,
  } = lab;
  // On the found sheet every cost is a weight, not an amount of any currency: whatever only means
  // something on a market — the step routes and their costs, the items to buy instead, the budget
  // search, the spread, Craft to sell — is not drawn (the card itself turns into "What you'll use").
  const market = !foundResult;
  // Under their own tab once the average cost has answered (`AnswerTabs`); alone on the page otherwise. An
  // empty search keeps its tab, which says "none found": inside is the hint saying WHY.
  const tabbed = trueCostAnswered && result !== null;
  const effort = useEffort();
  // "Raise Search effort" is the app's standing answer to a solve that stopped early, and it is good
  // advice at every preset but the top one — where it points at a control with nothing above it. The
  // honest thing there is to say the solver has given everything it has.
  const topped = isTopEffort(effort);
  // Name the actual top preset rather than hardcoding a word. This said "Maximum", which matched no
  // preset on the ladder at all — it was Patient, and is now Exhaustive — so the app was telling
  // people to look for a setting that did not exist.
  const topLabel = EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!.label;
  const tightenAdvice = markov?.outOfRoom ? <OutOfRoom /> : topped
    ? <>At <strong>{topLabel}</strong> this is as tight as the solver gets.</>
    : <>Raise <strong>Search effort</strong> to tighten it.</>;
  const boneAdvice = markov?.outOfRoom ? <>with it, the craft needs more memory than the browser gives a page.</> : topped
    ? <>at <strong>{topLabel}</strong> the solver cannot say how much cheaper.</>
    : <>raise <strong>Search effort</strong> to find out how much cheaper.</>;
  const finishAdvice = markov?.outOfRoom ? <OutOfRoom /> : topped
    ? <>This is <strong>{topLabel}</strong> already — the craft is beyond what the solver can settle.</>
    : <>Raise <strong>Search effort</strong> to let it finish.</>;
  // The card's chip says "at most" / "at least"; this is the one line on what to do about it.
  const boundLine = 'text-sm text-info';
  const rates = engine ? priceBasis(engine).rates : undefined;
  // What the answers on screen were solved for — not what the pickers hold now — so the note about
  // estimated weights is about the craft it sits under.
  const odds = engine && solvedFor
    ? { data: engine.data, baseId: solvedFor.baseId, modIds: solvedFor.targets.map((t) => t.modId) }
    : undefined;
  // The Budget as typed, read against the spread of what a craft costs — blank or unreadable is none.
  const budgetEx = parsePrice(budget) || undefined;
  // The average cost card, when there is one. What belongs under it goes inside; otherwise it follows.
  const carded = Boolean(markov && !runErr && markov.applicable && markov.feasible && market);
  // The figure's unit (`TrueCostCard` picks it the same way), so the lists under it read in it too.
  const unit = carded && markov ? pickUnit(markov.expectedCost, rates) : undefined;
  const headLine = markov ? headStartLine(markov, rates, fractured.size > 0) : undefined;
  const headStart = carded && markov && engine && (
    <StartFromItem
      key={markovRun} markov={markov} engine={engine} rates={priceBasis(engine).rates}
      {...(solvedFor ? { solvedFor } : {})}
      carved={fractured.size > 0} ranAt={markovEffort} computing={computing} recompute={compute}
    />
  );
  // Named once here: the card's last fold, or the page's when only the step lists have an answer.
  const priceList = engine && solvedFor && market && !runErr && ((markov?.uses?.length ?? 0) > 0 || (result?.frontier.length ?? 0) > 0) && (
    <PlanPrices engine={engine} baseId={solvedFor.baseId} markov={markov} lists={result} rates={rates} />
  );
  const frontier = result && !runErr && market && (
    <FrontierView
      result={result} odds={odds} unit={unit} saidAbove={markov && !runErr ? markov.reason : undefined}
      // The true-cost card above carries the same note; once is enough.
      oddsNoteAbove={Boolean(markov && !runErr && markov.applicable && markov.feasible)}
      priceBasis={engine ? priceBasis(engine) : undefined}
      // Ordered most specific first: a wrong-but-plausible reason is worse than none, and the
      // generic tier-gate message was being shown for a craft that simply never reaches Rare.
      emptyHint={desecrationNeedsRare ? (
            <p>
              <span>A Desecration needs a <strong>Rare</strong>: add rollable mods until there are three, or
                start from a Rare you hold. </span>
              <Chip text="possible in game" tip="Why a Rare">
                <p>
                  From scratch the item only becomes Rare after three mods (Transmutation → Augmentation →
                  Regal). This target has {normalTargets} rollable mod{normalTargets === 1 ? '' : 's'}, so the
                  planner has nothing to spend those three on.
                </p>
                <p>
                  <strong>In game you can still do this</strong>: roll three throwaway mods, annul them off (the
                  item stays Rare), then Desecrate. The planner doesn’t search that yet — every step it builds
                  adds a mod you asked for, so it can’t propose filler.
                </p>
              </Chip>
            </p>
          ) : excludedKeys.length > 0 ? (
            <p>
              <span>No plan avoids the {excludedKeys.length} currenc{excludedKeys.length === 1 ? 'y' : 'ies'} you
                excluded. Untick some under “Currency I don’t have”. </span>
              <InfoTip label="Why no plan">
                Or the target may be out of reach anyway, which this can’t tell you without re-running it
                unrestricted.
              </InfoTip>
            </p>
          ) : freeSlots > 0 ? (
            /* Not a claim that the free slot CAUSED this — a short target can come back empty
               without one, for the same underlying reason. It is a claim about where the answer
               is: every step these routes build names the mod it adds, so none of them can be
               spent on a position you left open, and the generic "try a lower tier" below would
               send the reader off adjusting something that was never the problem. */
            <p>
              <span>These lists can’t use the slot you left free. </span>
              <InfoTip label="Why no step list">
                Every step in a list names the modifier it aims for, so none can be spent on “anything”. The
                {' '}<strong>average cost</strong> above is not restricted that way: if it came back with a
                number, the craft is reachable even though no list here is.
              </InfoTip>
            </p>
          ) : undefined}
    />
  );
  const closest = alts && !runErr && market && (
    <AlternativesView alts={alts} budget={altBudget} rates={rates} unit={unit} held={solvedReq?.kind === 'lab' && 'item' in solvedReq.from} />
  );
  const lists = tabbed && frontier ? { best: bestChance(result.frontier), body: frontier } : undefined;
  return (
    <>
      {/* "Cannot craft this target" asserted about the GAME over a message that may only describe a
          restriction of this planner (some throws are real rules like ">3 prefixes"; others are not).
          Naming the planner is accurate either way, and the message underneath carries the specifics. */}
      {stale && <AppUpdatedNotice />}
      {runErr && (
        <Card className="p-4">
          <p className="text-destructive font-medium text-sm">The planner can’t build this target</p>
          <p className="text-sm text-muted-foreground mt-1">{runErr}</p>
        </Card>
      )}

      {/* Same rule as ItemActions: there are two ways to have no true cost and the card must cover
          both, or the panel loses half its content with no explanation. Keyed on the NEGATION of the
          condition below so the two are exhaustive by construction. */}
      {starterResult && markov && !runErr && (
        <BasisSwitch found={foundResult} busy={computing} onPick={solveOn} />
      )}

      {markov && !runErr && result && !(markov.applicable && markov.feasible) && markov.reason && (
        <Card className="space-y-2 p-4">
          <h3 className="text-base font-bold">{foundResult ? 'No plan from what drops for this craft' : 'No average cost for this craft'}</h3>
          <p className="text-sm first-letter:uppercase">{markov.reason}</p>
          {/* What is left to do: the lists below, when the planner found any, or a longer solve. */}
          {market && result.frontier.length > 0 && (
            <p className="text-sm text-muted-foreground">
              The step lists below still give the chance and what one run costs.
            </p>
          )}
          {market && markov.applicable && markov.stoppedEarly === true && !markov.outOfRoom && (
            <ComputeAgain ranAt={markovEffort} computing={computing} recompute={compute} />
          )}
        </Card>
      )}

      {/* The average cost + policy route, the same model the Item tab uses. From a white base the
          policy may also simply start over, which is why its number is believable here (see
          WHITE_BASE_COST in solve.ts). */}
      {markov && !runErr && markov.applicable && markov.feasible && !market && (
        <TrueCostCard
          markov={markov} rates={undefined} spare={markovSpare} basis={shownBasis} odds={odds}
          along={engine && alongSig ? { engine, tab: 'lab', sig: alongSig, plain: 'A white base' } : undefined}
        />
      )}
      {carded && markov && (
        <TrueCostCard
          markov={markov} rates={rates} spare={markovSpare} odds={odds}
          {...(engine ? { prices: priceBasis(engine) } : {})}
          along={engine && alongSig ? { engine, tab: 'lab', sig: alongSig, plain: 'A white base' } : undefined}
          playOut={{ run: playOut, busy: computing, quiet: spreading }} budget={budgetEx} sale={sale?.ex} looser={looser}
          about={<>
            <p>
              The average spend to reach this target following the best plan — it weighs orb strengths and
              side omens, recovers in place after a bad roll, and, when another base costs less than the
              repair, may also decide the cheapest move is to <strong>bin what you have and start again</strong>.
            </p>
            <p>The fixed step lists, in their own tab, are the simpler view: one set sequence, every step hitting a named modifier.</p>
          </>}
          // Which way an unfinished solve leans depends on how it was started, so the copy follows `bound`.
          // From a white base the solver seeds from a plan that never restarts — a real, if expensive, way to
          // finish — and works DOWN from it, so stopping early leaves "at most". From an item it starts at
          // zero and works up, leaving "at least".
          boundAbout={markov.withoutBones ? (
            // The solve with bones ran out even seeded from the plan without them, and this is that plan
            // (markovBoneFree.ts): one the player can follow, so a real upper limit — but a different plan.
            <>
              Even starting from the best plan <strong>without Desecration</strong>, the solver
              stopped before this craft settled with it. This is that plan’s exact cost, so the real cost is
              {' '}<strong>at most</strong> this: bones can only make the craft cheaper. The steps below use none.
            </>
          ) : markov.bound === 'upper' ? (
            <>
              The solver stopped before this number settled: the real cost is <strong>at most</strong> this, and
              usually well under it. The steps below are already the right shape.
            </>
          ) : (
            <>
              The solver stopped before this number settled: the real cost is <strong>at least</strong> this and
              may be higher.
            </>
          )}
          aboveFolds={closest}
          priceList={priceList} own={Object.keys(solvedReq?.ownPrices ?? {}).length}
          headStart={headStart && (headLine !== undefined) && (
            <Fold title="Buy a head start" line={headLine} onToggle={(o) => { if (o) countUse('headstart'); }}>{headStart}</Fold>
          )}
          sell={engine && solvedFor && saleKey !== null && (
            <Fold title="Sell it" line={sellLine(markov, rates, sale?.ex)} onToggle={(o) => { if (o) countUse('sell'); }}>
              <CraftToSell
                spreading={spreading}
                engine={engine} markov={markov} solvedFor={solvedFor} rates={rates}
                sale={sale} saleKey={saleKey} onSale={setSale}
              />
            </Fold>
          )}
          // Keyed by the craft: another craft starts from its own saved rules (CheckMyMethod.tsx).
          method={engine && solvedReq?.kind === 'lab' && solvedReq.priceBasis !== 'found' && (
            <Fold title="Check my method" line="your own rules vs the best plan" onToggle={(o) => { if (o) countUse('method'); }}>
              <CheckMyMethod
                key={methodSig(solvedReq)} engine={engine} markov={markov} req={solvedReq} run={markovRun}
                busy={computing} rates={rates} budget={budgetEx} sale={sale?.ex}
              />
            </Fold>
          )}
          lists={lists}
        >
          {markov.withoutBones ? (
            <p className={boundLine}><span>Plan without Desecration — {boneAdvice}</span></p>
          ) : markov.bound === 'upper' && (
            <p className={boundLine}>{tightenAdvice}</p>
          )}
          {markov.bound === 'lower' && <p className={boundLine}>{finishAdvice}</p>}
        </TrueCostCard>
      )}

      {!(carded && tabbed) && frontier}
      {!carded && closest}
      {!carded && priceList}
    </>
  );
};

export default LabResults;
