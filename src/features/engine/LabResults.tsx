import React from 'react';
import { Card } from '../../components/ui/card';
import { priceBasis } from '../../lib/engine';
import { EFFORT_PRESETS, isTopEffort, useEffort } from '../../lib/searchEffort';
import { parsePrice } from '../../lib/startingItem';
import AppUpdatedNotice from './AppUpdatedNotice';
import FrontierView from './FrontierView';
import RoutesToggle from './RoutesToggle';
import AlternativesView from './AlternativesView';
import StartFromItem from './StartFromItem';
import TrueCostCard from './TrueCostCard';
import CraftToSell from './CraftToSell';
import CheckMyMethod from './CheckMyMethod';
import { methodSig } from '../../lib/methodRules';
import { FOCUS_RING } from './ui';
import { cn } from '../../lib/utils';
import { InfoTip } from '../../components/ui/info-tip';
import { NoteChip } from './EstimatedOddsNote';
import type { LabCraft } from './useLabCraft';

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

/** The Plan tab's answers: the true cost and its route, the items to start from instead, the step routes. */
const LabResults: React.FC<{ lab: LabCraft }> = ({ lab }) => {
  const {
    stale, runErr, markov, result, engine, solvedFor, alongSig, markovSpare, markovRun, fractured, markovEffort,
    computing, compute, playOut, desecrationNeedsRare, normalTargets, excludedKeys, freeSlots, alts, altBudget,
    budget, sale, setSale, saleKey, trueCostAnswered, showRoutes, setShowRoutes,
    foundResult, starterResult, shownBasis, solveOn, solvedReq,
  } = lab;
  // On the found sheet every cost is a weight, not an amount of any currency: whatever only means
  // something on a market — the step routes and their costs, the items to buy instead, the budget
  // search, the spread, Craft to sell — is not drawn (the card itself turns into "What you'll use").
  const market = !foundResult;
  // Folded only when there is something to fold: an empty list carries the hint saying WHY no route
  // exists, which is worth seeing beside the true cost rather than behind a button.
  const foldRoutes = trueCostAnswered && result !== null && result.frontier.length > 0;
  const effort = useEffort();
  // "Raise Search effort" is the app's standing answer to a solve that stopped early, and it is good
  // advice at every preset but the top one — where it points at a control with nothing above it. The
  // honest thing there is to say the solver has given everything it has.
  const topped = isTopEffort(effort);
  // Name the actual top preset rather than hardcoding a word. This said "Maximum", which matched no
  // preset on the ladder at all — it was Patient, and is now Exhaustive — so the app was telling
  // people to look for a setting that did not exist.
  const topLabel = EFFORT_PRESETS[EFFORT_PRESETS.length - 1]!.label;
  const tightenAdvice = topped
    ? <>At <strong>{topLabel}</strong> this is as tight as the solver gets.</>
    : <>Raise <strong>Search effort</strong> to tighten it.</>;
  const boneAdvice = topped
    ? <>at <strong>{topLabel}</strong> the solver cannot say how much cheaper.</>
    : <>raise <strong>Search effort</strong> to find out how much cheaper.</>;
  const finishAdvice = topped
    ? <>This is <strong>{topLabel}</strong> already — the craft is beyond what the solver can settle.</>
    : <>Raise <strong>Search effort</strong> to let it finish.</>;
  // A bound is a chip beside the advice that settles it; what the bound means is behind its ⓘ.
  const boundLine = 'flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-amber-700 dark:text-amber-300';
  const rates = engine ? priceBasis(engine).rates : undefined;
  // What the answers on screen were solved for — not what the pickers hold now — so the note about
  // estimated weights is about the craft it sits under.
  const odds = engine && solvedFor
    ? { data: engine.data, baseId: solvedFor.baseId, modIds: solvedFor.targets.map((t) => t.modId) }
    : undefined;
  // The Budget as typed, read against the spread of what a craft costs — blank or unreadable is none.
  const budgetEx = parsePrice(budget) || undefined;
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
        <Card className="p-4">
          <p className="text-sm font-medium">{foundResult ? 'No plan from what drops for this craft' : 'No true expected cost for this craft'}</p>
          <p className="text-sm text-muted-foreground mt-1">{markov.reason}</p>
        </Card>
      )}

      {/* The true expected cost + policy route, the same model the Item tab uses. From a white base the
          policy may also simply start over, which is why its number is believable here (see
          WHITE_BASE_COST in solve.ts). */}
      {markov && !runErr && markov.applicable && markov.feasible && !market && (
        <TrueCostCard
          markov={markov} rates={undefined} spare={markovSpare} basis={shownBasis} odds={odds}
          along={engine && alongSig ? { engine, tab: 'lab', sig: alongSig, plain: 'A white base' } : undefined}
        />
      )}
      {markov && !runErr && markov.applicable && markov.feasible && market && (
        <TrueCostCard
          markov={markov} rates={rates} spare={markovSpare} odds={odds}
          along={engine && alongSig ? { engine, tab: 'lab', sig: alongSig, plain: 'A white base' } : undefined}
          playOut={{ run: playOut, busy: computing }} budget={budgetEx} sale={sale?.ex}
          about={<>
            <p>
              The average spend to reach this target playing the optimal policy — it weighs orb strengths and
              side omens, recovers in place after a bad roll, and, when another base costs less than the
              repair, may also decide the cheapest move is to <strong>bin what you have and start again</strong>.
            </p>
            <p>The step routes below are the simpler per-plan view: one fixed sequence, every slam hitting a named mod.</p>
          </>}
          sell={engine && solvedFor && saleKey !== null && (
            <CraftToSell
              engine={engine} markov={markov} solvedFor={solvedFor} rates={rates}
              sale={sale} saleKey={saleKey} onSale={setSale}
            />
          )}
          // Keyed by the craft: another craft starts from its own saved rules (CheckMyMethod.tsx).
          method={engine && solvedReq?.kind === 'lab' && solvedReq.priceBasis !== 'found' && (
            <CheckMyMethod
              key={methodSig(solvedReq)} engine={engine} markov={markov} req={solvedReq} run={markovRun}
              busy={computing} rates={rates} budget={budgetEx} sale={sale?.ex}
            />
          )}
        >
          {/* Which way an unfinished solve leans depends on how it was started, so the copy follows
              `bound` rather than guessing. From a white base the solver seeds from a policy that never
              restarts — a real, if expensive, way to finish — and works DOWN from it, so stopping early
              leaves a ceiling. From an item it starts at zero and works up, leaving a floor. */}
          {markov.withoutBones ? (
            // The solve with bones ran out even seeded from the plan without them, and this is that plan
            // (markovBoneFree.ts): one the player can follow, so a real ceiling — but a different plan,
            // which the note has to say.
            <p className={boundLine}>
              <NoteChip text="ceiling" tip="About this ceiling" tone="warn">
                Even starting from the best plan <strong>without Desecration</strong>, the solver ran out of
                time before this craft settled with it. This is that plan’s exact cost, and a
                {' '}<strong>ceiling</strong>: bones can only make the craft cheaper. The route below uses none.
              </NoteChip>
              <span>Plan without Desecration — {boneAdvice}</span>
            </p>
          ) : markov.bound === 'upper' && (
            <p className={boundLine}>
              <NoteChip text="ceiling" tip="About this ceiling" tone="warn">
                The solver stopped before this number settled, so it is a <strong>ceiling</strong> — the real
                cost is at most this, and usually well under it. The route below is already the right shape.
              </NoteChip>
              <span>{tightenAdvice}</span>
            </p>
          )}
          {markov.bound === 'lower' && (
            <p className={boundLine}>
              <NoteChip text="floor" tip="About this floor" tone="warn">
                The solver stopped before this number settled, so it is a <strong>floor</strong> — the real
                cost is at least this and may be higher.
              </NoteChip>
              <span>{finishAdvice}</span>
            </p>
          )}
        </TrueCostCard>
      )}

      {/* Its own section on every craft from scratch, open unless the player hid it (their choice,
          2026-09-11). It reads the solve above, which may bin a bought item and start over; the Item
          tab's `WhatToBuy` asks the keep-the-item question from its own solve. See StartFromItem. */}
      {markov && !runErr && engine && market && (
        <StartFromItem
          key={markovRun} markov={markov} engine={engine} rates={priceBasis(engine).rates}
          {...(solvedFor ? { solvedFor } : {})}
          carved={fractured.size > 0} ranAt={markovEffort} computing={computing} recompute={compute}
        />
      )}

      {result && !runErr && market && foldRoutes && (
        <RoutesToggle open={showRoutes} count={result.frontier.length} onToggle={setShowRoutes} />
      )}
      {result && !runErr && market && (!foldRoutes || showRoutes) && (
        <FrontierView
          result={result} odds={odds}
          // The true-cost card above carries the same note; once is enough.
          oddsNoteAbove={Boolean(markov && !runErr && markov.applicable && markov.feasible)}
          priceBasis={engine ? priceBasis(engine) : undefined}
          // Behind the fold it is named as the button names it, as on the Item tab.
          {...(foldRoutes ? { title: 'Step-by-step routes (per-plan view)' } : {})}
          // Ordered most specific first: a wrong-but-plausible reason is worse than none, and the
          // generic tier-gate message was being shown for a craft that simply never reaches Rare.
          emptyHint={desecrationNeedsRare ? (
                <p>
                  <span>A Desecration needs a <strong>Rare</strong>: add rollable mods until there are three, or
                    start from a Rare you hold. </span>
                  <NoteChip text="possible in game" tip="Why a Rare">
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
                  </NoteChip>
                </p>
              ) : excludedKeys.length > 0 ? (
                <p>
                  <span>No plan avoids the {excludedKeys.length} currenc{excludedKeys.length === 1 ? 'y' : 'ies'} you
                    excluded — untick some under “Currency I don’t have”. </span>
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
                  <span>These routes can’t use the slot you left free. </span>
                  <InfoTip label="Why no route">
                    Every step in a route names the mod it adds, so none of them can be spent on “anything”. The
                    {' '}<strong>true expected cost</strong> above is not restricted that way: if it came back with a
                    number, the craft is reachable even though no route here is.
                  </InfoTip>
                </p>
              ) : undefined}
        />
      )}
      {alts && !runErr && market && <AlternativesView alts={alts} budget={altBudget} rates={rates} held={solvedReq?.kind === 'lab' && 'item' in solvedReq.from} />}
    </>
  );
};

export default LabResults;
