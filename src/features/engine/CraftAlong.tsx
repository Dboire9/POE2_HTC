import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { locateItem, stepFor, type Engine, type EngineMarkovResult } from '../../lib/engine';
import type { ImportedItem } from '../../lib/engineTypes';
import type { EnginePolicyEdge, EnginePolicyNode } from '../../lib/engineTypes';
import { formatBoundedCost, formatIn, pickUnit, type Rates } from '../../lib/currency';
import { advance, holdsEverySlot, jump, movesMade, readSession, startSession, undo, writeSession, type CraftSession, type CraftTab } from '../../lib/craftAlong';
import { START_OVER, describeItem, outcomeWords } from '../../lib/stateWords';
import { FOCUS_RING } from './ui';
import { HeldItem } from './heldItem';
import { InfoTip } from '../../components/ui/info-tip';
import PasteItem from './PasteItem';
import { movesUnit, NextMove, WorstCaseChip } from './RouteSteps';
import { usePriceUnit } from '../../lib/priceUnit';
import { countUse } from '../../lib/craftCounts';
import { chanceWords, orbText } from '../../lib/orbNames';

/** One outcome as a button: what it did, and how often it happens. */
const Outcome: React.FC<{
  node: EnginePolicyNode;
  next: EnginePolicyNode | undefined;
  edge: EnginePolicyEdge;
  odds: string;
  onPick: () => void;
}> = ({ node, next, edge, odds, onPick }) => (
  <button
    type="button"
    onClick={onPick}
    className={cn(
      'flex min-h-10 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent',
      // A brick — an outcome that leaves the item further from done — reads apart at a glance.
      edge.regress ? 'border-bad/50' : next?.isGoal ? 'border-good/60' : 'border-border',
      FOCUS_RING,
    )}
  >
    <span>{outcomeWords(node, next, edge)}</span>
    <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{odds}</span>
  </button>
);

/**
 * Craft along: follow the plan with the game open, one move at a time.
 *
 * The solve already holds the next move for every state the item can be in (`markov.routes`), so this
 * solves nothing. It shows the move for where the item is; the player plays it in game and picks what
 * happened; the next move is a lookup. What was spent is added up at the plan's average price for each
 * move. Kept per browser (`craftAlong.ts`): close the tab mid-craft, solve the same craft again, and it
 * picks up where it was.
 *
 * A Desecration is the one move where the player chooses — it offers three modifiers and one is kept —
 * so there it lists what to keep, best first, and where the plan rerolls with an Omen of Abyssal
 * Echoes, the line to reroll below. The odds shown already assume both rules are followed.
 *
 * `found`: a starter recipe counted in what drops (`SolveRequest.priceBasis: 'found'`). Every cost in
 * that plan is a weight, not an amount of any currency, so none is shown — the panel counts moves — and
 * the weapon is done once it holds every modifier asked for, whatever else is on it (`holdsEverySlot`).
 */
const CraftAlong: React.FC<{
  engine: Engine;
  markov: EngineMarkovResult;
  tab: CraftTab;
  /** Which craft this is (`craftSig`): a session saved for another craft is not resumed. */
  sig: string;
  rates: Rates | undefined;
  /** What the start is called when it is a bare base: "A white base". */
  plain: string;
  found?: boolean | undefined;
}> = ({ engine, markov, tab, sig, rates, plain, found = false }) => {
  const t = markov.routes;
  const held = useContext(HeldItem);
  const [session, setSession] = useState<CraftSession | null>(null);
  const [resumed, setResumed] = useState(false);
  // What the last paste did: moved the session, or why it could not. Cleared by the next move.
  // `level`: the pasted item's level, when it differs from the one the plan was worked out for.
  const [pasted, setPasted] = useState<{ readonly ok: boolean; readonly text: string; readonly level?: number | undefined } | null>(null);
  // The button just pressed is gone once the move changes, and the keyboard's place with it: put it on the
  // move now shown (or back on the button that opened the panel), never on a first draw.
  const place = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const drawn = useRef(session);
  useEffect(() => {
    if (drawn.current === session) return;
    drawn.current = session;
    (session ? place.current : opener.current)?.focus({ preventScroll: true });
  }, [session]);
  const orbUnit = usePriceUnit();
  const step = useMemo(() => (session ? stepFor(engine, markov, session.key) : null), [engine, markov, session]);
  if (!t) return null;
  // The craft's start — read only once the panel is open, which is when the table is first needed.
  const startOf = (): string => t.keys[t.restartIdx]!;

  // Never on the found sheet: its numbers are weights, and no unit may be picked for them.
  const unit = found ? null : pickUnit(markov.expectedCost, rates);
  const fmt = (ex: number): string => (unit === null ? '' : formatIn(unit, ex));
  // What finishing costs, read from the plan's values. On a solve that stopped early those values are a
  // ceiling's (markovFromItem attaches such a plan only once it is checked to finish), so they say "≤".
  const bounded = markov.bound !== 'exact';
  const toFinish = (ex: number): string => (bounded ? formatBoundedCost(markov.bound, ex, rates) : fmt(ex));
  const save = (s: CraftSession): void => { setSession(s); writeSession(tab, s); };
  const open = (): void => {
    countUse('along');
    const saved = readSession(tab, sig);
    // A saved place in a craft whose states have since changed (new game data) cannot be found again.
    const usable = saved && t.keys.includes(saved.key as (typeof t.keys)[number]) ? saved : undefined;
    setResumed(usable !== undefined && usable.history.length > 0);
    save(usable ?? startSession(sig, startOf()));
  };

  if (!session || !step) {
    // Closed, it is the next move's box with the button under it; opened, the panel takes the box's place.
    return (
      <NextMove result={markov} priceUnit={found ? undefined : movesUnit(markov, rates, orbUnit)}>
        <Button ref={opener} variant="outline" className="h-10 border-primary/60 text-primary" onClick={open}>Craft along</Button>
      </NextMove>
    );
  }

  const node = step.nodes[0]!;
  const byKey = new Map(step.nodes.map((n) => [n.key, n]));
  const nextOf = (e: EnginePolicyEdge): EnginePolicyNode | undefined => byKey.get(e.to);
  const cost = node.actionCost ?? 0;
  const pick = (e: EnginePolicyEdge) => (): void => { setResumed(false); setPasted(null); save(advance(session, e.to, cost)); };
  /** Pick up from the item the player pasted, wherever it is in the plan. */
  const fromPaste = (item: ImportedItem): void => {
    const at = locateItem(engine, markov, item);
    if (!at.ok) { setPasted({ ok: false, text: at.reason }); return; }
    setResumed(false);
    save(jump(session, at.key));
    setPasted({ ok: true, text: 'Moved to the item you pasted.', level: at.level });
  };
  const moves = movesMade(session);
  // Undo and Start again act on anything taken back — a pasted jump included.
  const anything = session.history.length > 0;
  const startOver = node.action === START_OVER;
  // What a move costs, beside its name — never on the found sheet, whose numbers are weights.
  // Nothing for a free base either: the cost's own chip says it was counted free.
  const price = (ex: number): React.ReactNode => (found || ex === 0 ? null : <span className="text-muted-foreground"> (about {fmt(ex)})</span>);

  let body: React.ReactNode;
  if (found && (node.isGoal || holdsEverySlot(t, node.key))) {
    body = (
      <p className="rounded-md border border-good/50 bg-good/10 px-3 py-2 text-sm text-good">
        ✓ <strong>Your weapon is done.</strong> It has the modifiers you asked for; the others can be anything.
      </p>
    );
  } else if (node.isGoal) {
    body = (
      <p className="rounded-md border border-good/50 bg-good/10 px-3 py-2 text-sm text-good">
        ✓ <strong>Finished</strong> · spent about {fmt(session.spent)} · plan average {toFinish(markov.expectedCost)}
      </p>
    );
  } else if (startOver) {
    body = (
      <>
        <p className="flex flex-wrap items-center gap-x-1.5">
          <span>Next: <strong>bin this item and start again on {held ? 'another like yours' : 'a new base'}</strong>{price(cost)}</span>
          <InfoTip label="Why start over">
            {found
              ? 'With what drops, starting again is a better bet than finishing this one.'
              : 'Finishing this one would cost more than starting over.'}
          </InfoTip>
        </p>
        {step.edges[0] && (
          <Button size="sm" onClick={pick(step.edges[0])}>Done — I have {held ? 'another one' : 'a new base'}</Button>
        )}
      </>
    );
  } else if (node.keepsOne) {
    // Best first: the plan keeps whichever of the three is cheapest to finish from.
    const ranked = [...step.edges].sort((a, b) => (nextOf(a)?.expectedCost ?? node.expectedCost) - (nextOf(b)?.expectedCost ?? node.expectedCost));
    // Where the plan throws all three back: a line for three prefixes and one for three suffixes, since a bone's fresh
    // three are of the same side. Where both fall at one place it is said once.
    const below = (bar: number | undefined): number => (bar === undefined ? -1
      : ranked.findIndex((e) => (nextOf(e)?.expectedCost ?? node.expectedCost) > bar));
    const at = { prefix: below(node.rerollAbove?.prefix), suffix: below(node.rerollAbove?.suffix) };
    const throwBack = (i: number): string | undefined => (i !== at.prefix && i !== at.suffix ? undefined
      : at.prefix === at.suffix ? 'All three' : i === at.prefix ? 'Three prefixes, all' : 'Three suffixes, all');
    body = (
      <>
        <p>
          Next: <strong>{orbText(node.action!)}</strong>{price(cost)}
        </p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>Keep the <strong>first of these on offer</strong>, then pick it:</span>
          <InfoTip label="How to keep one">
            It offers three modifiers and you keep one. This list is best first, so keep the first of these that is
            on offer, then pick it here.
          </InfoTip>
        </p>
        <div className="flex flex-col gap-1.5">
          {ranked.map((e, i) => (
            <React.Fragment key={e.to}>
              {throwBack(i) !== undefined && (
                <p className="rounded-md border border-dashed border-info/60 px-3 py-1.5 text-xs text-info">
                  ↻ {throwBack(i)} below this line? Throw them back with the <strong>Omen of Abyssal Echoes</strong>, keep
                  the best new one.
                </p>
              )}
              <Outcome node={node} next={nextOf(e)} edge={e} odds={`kept ${chanceWords(e.prob)}`} onPick={pick(e)} />
            </React.Fragment>
          ))}
        </div>
      </>
    );
  } else {
    const likeliest = [...step.edges].sort((a, b) => b.prob - a.prob);
    body = (
      <>
        <p>
          Next: <strong>{orbText(node.action!)}</strong>{price(cost)}
        </p>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">Pick what happened: {node.worst && <WorstCaseChip />}</p>
        <div className="flex flex-col gap-1.5">
          {likeliest.map((e) => (
            <Outcome key={e.to} node={node} next={nextOf(e)} edge={e} odds={e.prob > 0 ? chanceWords(e.prob) : 'possible'} onPick={pick(e)} />
          ))}
        </div>
      </>
    );
  }

  return (
    <section aria-label="Craft along" className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 aria-label="Craft along" className="flex items-center gap-1.5 text-base font-semibold text-primary">
          <span>Craft along</span>
          <InfoTip label="About Craft along">
            <p>Use the move in game, then pick what happened here; the next move follows.</p>
            <p>
              Lost your place? Paste the item from the game and Craft along picks up from it. To go back to where
              the plan began, use <strong>Start again</strong>.
            </p>
            {node.levels && (
              <p>A modifier&rsquo;s level is the item level its tier needs. Paste the item and the app reads it.</p>
            )}
          </InfoTip>
        </h4>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => { setResumed(false); setPasted(null); save(undo(session)); }} disabled={!anything}>
            Undo
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setResumed(false); setPasted(null); save(startSession(sig, startOf())); }} disabled={!anything}>
            Start again
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSession(null)}>Hide</Button>
        </div>
      </div>
      {/* A plan from a solve that stopped early: a chip says what it is, the sentence is in its ⓘ. */}
      {bounded && (
        <p className="text-xs">
          <span
            data-chip="bound"
            className="inline-flex items-center gap-1 rounded border border-info/50 px-1.5 py-px text-info"
          >
            <span>{found ? 'not proven best' : markov.withoutBones ? 'without Desecration · costs: at most' : 'not proven cheapest · costs: at most'}</span>
            <InfoTip label="About this plan" className="-my-[5px]">
              {found
                ? <>The app stopped before it was sure this is the best plan. It is a plan that finishes.</>
                : markov.withoutBones
                ? <>This is the plan <strong>without Desecration</strong>: the solver ran out of time before the craft
                  settled with bones, which could only make it cheaper. The real cost to finish is at most what is shown here.</>
                : <>The solver stopped before proving this plan the cheapest. It is a plan that finishes, and every
                  cost to finish here is at most what is shown.</>}
            </InfoTip>
          </span>
        </p>
      )}
      {found ? (
        <p className="text-xs text-muted-foreground" role="status">
          {resumed && <>Picked up where you left off. </>}
          {moves} move{moves === 1 ? '' : 's'} so far.
        </p>
      ) : (
      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        <p role="status">
          {resumed && <span>Picked up where you left off. </span>}
          <span>Spent so far </span><strong className="tabular-nums text-foreground">{fmt(session.spent)}</strong>
          <span> over {moves} move{moves === 1 ? '' : 's'}</span>
          {!node.isGoal && <span> · still to spend <strong className="tabular-nums text-foreground">{toFinish(node.expectedCost)}</strong></span>}
        </p>
        <span data-chip="average" className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-px text-xs">
          <span>averages</span>
          <InfoTip label="How spend is counted" className="-my-[5px]">
            Each move is counted at the plan’s average price for it, and what is still to spend is the plan’s
            average from here.
          </InfoTip>
        </span>
      </div>
      )}
      {/* Not at the finish of a plan counted in what drops: every finished state is drawn as ONE goal (the
          fold in `routeFrom`), named after one member of each slot — an easy Bow finished with Fire read
          "increased Physical Damage". The done line says what holds instead. */}
      {!(found && node.isGoal) && <p>Your item: <strong>{describeItem(node, plain)}</strong></p>}
      {pasted && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
          <p className={pasted.ok ? 'text-muted-foreground' : 'text-bad'} role="status">
            {pasted.text}
          </p>
          {pasted.ok && !found && (
            <InfoTip label="About the pasted item">
              What happened since your last click is not in what you have spent.
            </InfoTip>
          )}
          {pasted.ok && pasted.level !== undefined && (
            <span data-chip="level" className="inline-flex items-center gap-1 rounded border border-info/50 px-1.5 py-px text-xs text-info">
              <span>item level {pasted.level}: odds may differ</span>
              <InfoTip label="About the item level" className="-my-[5px]">
                It is item level {pasted.level}; this plan was worked out for another, so its odds may differ.
              </InfoTip>
            </span>
          )}
        </div>
      )}
      <div ref={place} tabIndex={-1} className="space-y-2 focus:outline-none">{body}</div>
      {/* Lost your place — a mis-click, a break, a few orbs used without clicking: paste the item. */}
      <PasteItem
        data={engine.data} onApply={fromPaste} inputId="paste-craft-along" applyLabel="This is my item now"
        applyNote="Craft along picks up from this item." requireSettled
      />
    </section>
  );
};

export default CraftAlong;
