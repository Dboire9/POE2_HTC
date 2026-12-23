import React, { useState } from 'react';
import { Card } from '../../components/ui/card';
import ListSteps from './ListSteps';
import { tierWords } from '../../components/ui/tags';
import { chanceWords } from '../../lib/orbNames';
import { modWords } from '../../lib/modWords';
import { cn } from '../../lib/utils';
import type { EngineAlternative, EngineAlternatives, EngineSlot } from '../../lib/engine';
import { InfoTip } from '../../components/ui/info-tip';
import { Chip } from '../../components/ui/chip';
import { exactExalts, formatIn, pickUnit, type CostUnit, type Rates } from '../../lib/currency';

/** How a kept or swapped slot reads: "maximum Mana, best tier (150–164)". */
function slotWords(s: EngineSlot): string {
  const tier = s.tierDisplay === undefined ? '' : s.tierLabel?.includes('any') ? 'any tier' : tierWords(s.tierDisplay);
  const range = s.tierLabel?.split(' · ').find((part) => part.includes('–'));
  return [modWords(s.text), tier && `${tier}${range ? ` (${range})` : ''}`].filter(Boolean).join(', ');
}

/** What this item gives up against the one you asked for: dropped, swapped, or a lower tier of the same. */
function givenUp(alt: EngineAlternative, asked: EngineAlternative | undefined): string[] {
  return alt.slots.flatMap((s) => {
    if (s.kind === 'dropped') return [`no ${modWords(s.text)}`];
    if (s.kind === 'swapped') return [`${modWords(s.text)} instead of ${modWords(s.fromText ?? '')}`];
    const was = asked?.slots.find((a) => a.text === s.text)?.tierDisplay;
    return was !== undefined && s.tierDisplay !== undefined && s.tierDisplay > was
      ? [`${modWords(s.text)} at ${s.tierLabel?.includes('any') ? 'any tier' : tierWords(s.tierDisplay)}, not ${tierWords(was)}`]
      : [];
  });
}

const Row: React.FC<{
  alt: EngineAlternative; asked: EngineAlternative | undefined; budget: number; best: boolean; unit: CostUnit; rates: Rates | undefined;
}> = ({ alt, asked, budget, best, unit, rates }) => {
  const [open, setOpen] = useState(false);
  const lost = givenUp(alt, asked);
  // Incommensurable prices leave a bracket rather than a point: say both ends instead of picking one.
  // Both ends can round to the same words, and are then said once.
  const [low, high] = [chanceWords(alt.inBudget), chanceWords(alt.exact ? alt.inBudget : alt.inBudgetMax)];
  const odds = low === high ? low : `${low} to ${high}`;
  const run = alt.plan.perAttempt;
  const saved = asked && !alt.isTarget ? asked.plan.perAttempt - run : 0;
  return (
    <li className={cn('space-y-2 rounded-md border p-3', alt.isTarget ? 'border-primary/60' : best ? 'border-good/60' : 'border-border')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p>
          <span className="text-sm text-muted-foreground">{`chance within ${formatIn(unit, budget)} `}</span>
          <strong className="text-lg tabular-nums">{odds}</strong>
        </p>
        {alt.isTarget && <Chip text="your target" />}
        {best && !alt.isTarget && <Chip text="best fit" tone="good" />}
      </div>
      <ul aria-label="What is on it" className="space-y-0.5 text-sm">
        {alt.slots.filter((s) => s.kind !== 'dropped').map((s, i) => <li key={i}>{slotWords(s)}</li>)}
      </ul>
      {lost.length > 0 && <p className="text-sm text-bad">{`You give up: ${lost.join('; ')}`}</p>}
      <p className="text-sm text-muted-foreground">
        <span>{`One run costs ${formatIn(unit, run)}`}</span>
        {Math.abs(saved) > 1e-9 && (
          <span className={saved > 0 ? 'text-good' : undefined}>
            {` · ${formatIn(unit, Math.abs(saved))} ${saved > 0 ? 'less' : 'more'} than your target’s`}
          </span>
        )}
      </p>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="min-h-10 rounded-md border border-border px-3 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
      >
        {open ? 'Hide the steps' : 'Show the steps'}
      </button>
      {open && (
        <div className="space-y-2">
          <ListSteps steps={alt.plan.steps} rates={rates} />
          {/* No total and no attempt count, for the reason the step lists carry none (FrontierView). */}
          {alt.plan.probability > 0 && (
            <p className="text-sm text-muted-foreground">
              One clean run lands {chanceWords(alt.plan.probability)} and costs{' '}
              <span title={exactExalts(run)}>{formatIn(unit, run)}</span>.
            </p>
          )}
        </div>
      )}
    </li>
  );
};

/** How many rows show before "Show all N", besides the best fit. */
const SHOWN = 3;

/**
 * The (closeness ↔ P-in-budget) frontier: near-miss items ranked closest-first, each with the odds you
 * actually FINISH it inside the budget. Row 0 is exactly what you asked for — usually hopeless, which is
 * the whole point of the panel.
 */
const AlternativesView: React.FC<{
  alts: EngineAlternatives; budget: number; rates?: Rates;
  /** The craft starts from an item that can't be bought again: the odds are one run's (`alternativesFromItem`). */
  held?: boolean;
  /** The screen's unit, when a figure above already chose one. */
  unit?: CostUnit | undefined;
}> = ({ alts, budget, rates, held = false, unit: given }) => {
  // The budget joins the max: a row and the budget it is measured against must never disagree on units.
  //
  // It used to take the max over each row's `expected` too, which is the "one unit per QUANTITY" bug
  // FrontierView already had — a single long-shot row at 1e12 ex chose divine for the whole panel, and
  // then a budget the user had typed as "500" read back at them as "1.2 div". `expected` no longer
  // renders here, so the max is over the two costs that do: the budget, and what one run costs.
  const [all, setAll] = useState(false);
  const unit = given ?? pickUnit(
    Math.max(budget, ...alts.rows.map((a) => a.plan.perAttempt).filter(Number.isFinite)),
    rates,
  );
  // An empty frontier is NOT "nothing fits the budget". Row 0 is the exact target and enters with
  // `bestP = -Infinity`, so it survives however hopeless its odds — at a budget of 0.0001 ex you still
  // get a row, reading 0%. Rows can only run out when every variant the search tried failed to produce
  // a plan at all (`evaluate` returns no `alt`: the relaxation was illegal, or its Pareto frontier was
  // empty). That points at the base and item level, not at what you can afford — so the panel must not
  // blame the budget, and it must not vanish either, which read as a crash.
  if (alts.rows.length === 0) {
    return (
      <Card className="p-6 text-center text-sm text-muted-foreground space-y-1">
        <p className="font-medium text-foreground">No craftable alternative found.</p>
        <p>
          <span>This isn’t about the {formatIn(unit, budget)}. </span>
          <InfoTip label="Why no alternative">
            The closest item is always listed, however long the odds. Nothing in this target’s neighbourhood
            could be planned at all, which usually means a target tier gated above the item level, or a mod
            that can’t roll on this base. If neither applies, the craft may still be reachable by a route the
            planner doesn’t explore.
          </InfoTip>
        </p>
      </Card>
    );
  }
  // The frontier's odds strictly rise, so the last row is the surest thing you can afford.
  const bestIdx = alts.rows.length - 1;
  const asked = alts.rows.find((a) => a.isTarget);
  // The first few (the closest to what was asked) and the best fit, which is last; the rest on demand.
  const folds = alts.rows.length > SHOWN + 1;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 aria-label={`Closest crafts for ${formatIn(unit, budget)}`} className="flex items-center gap-1.5 text-lg font-bold">
          <span>Closest crafts for {formatIn(unit, budget)}</span>
          <InfoTip label="About the closest crafts">
            Each is an item and your chance of <strong>finishing it</strong> within {formatIn(unit, budget)}. That is not
            an average cost, which runs over about half the time. Ranked closest to what you asked for first, so the
            odds rise as you read down.{held ? '' : ' Each miss buys another base, at your Base cost.'}
          </InfoTip>
        </h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {held && (
            <Chip text="one run" tip="Why one run">
              Your fractured base can’t be bought again, so each row is the chance that a single run of its plan
              lands. A miss can often be repaired, which makes the real chance higher.
            </Chip>
          )}
          {alts.truncated && (
            <Chip text="stopped early" tip="Why the search stopped early" tone="info">
              The node cap stopped the search early — farther alternatives may exist. The ends of this list are
              solid; the middle is sampled.
            </Chip>
          )}
          <span>{`checked ${alts.nodesEvaluated.toLocaleString('en')} items`}</span>
        </div>
      </div>
      <ol className="space-y-2">
        {alts.rows.map((a, i) => (!folds || all || i < SHOWN || i === bestIdx
          ? <Row key={i} alt={a} asked={asked} budget={budget} best={i === bestIdx} unit={unit} rates={rates} />
          : null))}
      </ol>
      {folds && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          className="min-h-10 rounded-sm text-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {all ? 'Show fewer' : `Show all ${alts.rows.length}`}
        </button>
      )}
    </div>
  );
};

export default AlternativesView;
