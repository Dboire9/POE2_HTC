import React, { useContext, useId, useMemo, useState } from 'react';
import type { EngineMarkovResult, EnginePolicyNode } from '../../lib/engine';
import { mainLine, missesOf, type JunkChange, type MainLineStep, type Miss, type StepChanges } from '../../lib/policyPath';
import { formatIn, type CostUnit, type Rates } from '../../lib/currency';
import { unitFor, type PriceUnitKey } from '../../lib/priceUnit';
import { chanceWords, orbName, orbText } from '../../lib/orbNames';
import { modWords } from '../../lib/modWords';
import { ABYSSAL_MARK, desecratedChange } from '../../lib/stateWords';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { HeldItem } from './heldItem';
import { OutOfRoom } from './OutOfRoom';
import { TONE_PANEL } from '../../components/ui/tones';
import { cn } from '../../lib/utils';

// The plan's main line in words: the next move in its box, then the numbered steps. Both read the same
// walk (`mainLine`) and the same miss grouping (`missesOf`), so they can only say what the plan plays.
// Beside an orb is what playing it once costs. What finishing costs from a state is in the graph
// (`PolicyGraph`), and a step list never carries a total.

/** How many steps show before "Show all N steps". */
const SHOWN = 5;

/** A change in unwanted modifiers, per side: "clears an unwanted suffix · adds an unwanted prefix". */
function unwantedWords(j: JunkChange): string {
  const some = (n: number, side: 'prefix' | 'suffix'): string =>
    (n === 1 ? `an unwanted ${side}` : `${n} unwanted ${side}es`);
  const sides = [[j.prefixes, 'prefix'], [j.suffixes, 'suffix']] as const;
  return [
    ...sides.filter(([n]) => n < 0).map(([n, side]) => `clears ${some(-n, side)}`),
    ...sides.filter(([n]) => n > 0).map(([n, side]) => `adds ${some(n, side)}`),
  ].join(' · ');
}

/**
 * What a step does, in words.
 *
 * "AIMS FOR X", never "add X". The policy picks the orb, not the outcome — an Exalt's result is random, and
 * the mod named here is the one on the edge the steps follow: the way most crafts that FINISH go, which is
 * often not the step's likeliest outcome. It read "most likely lands X" until 2026-11-10, beside odds that
 * contradicted it. An imperative would tell the player to do something the game gives them no way to do,
 * which is the exact failure `CLAUDE.md`'s critical rule is about. The odds render right beside this.
 */
export function describeStep(c: StepChanges): string {
  const parts: string[] = [];
  if (c.finishes) {
    // Finishes on more than one kind of item: "adds an unwanted suffix (about 5 in 10) or …".
    const each = c.finishes.map((f) => ({ words: unwantedWords(f.junk), share: f.share }));
    const verb = each[0]!.words.split(' ')[0]!;
    const shared = each.every((e) => e.words.startsWith(`${verb} `) && !e.words.includes(' · '));
    parts.push(each.map((e, i) =>
      `${shared && i > 0 ? e.words.slice(verb.length + 1) : e.words || 'nothing else'} (${chanceWords(e.share)})`).join(' or '));
  } else {
    const words = unwantedWords(c.junk);
    if (words) parts.push(words);
  }
  if (c.cleared) parts.push(`clears ${c.cleared.map((m) => `${modWords(m.text)}${m.low ? ' below its tier' : ''}`).join(', ')}`);
  if (c.mark) parts.push(c.mark === 'on' ? `puts ${ABYSSAL_MARK} on` : 'replaces the Mark');
  if (c.locked) parts.push(`aims to fracture ${c.locked.map(modWords).join(', ')}`);
  if (c.lost.length > 0) parts.push(`loses ${c.lost.map(modWords).join(', ')}`);
  if (c.gained.length > 0) parts.push(`aims for ${c.gained.map(modWords).join(', ')}`);
  if (c.blocked.length > 0) parts.push(`blocks ${c.blocked.map(modWords).join(', ')}`);
  if (c.inTheWay) parts.push(`adds ${c.inTheWay.map(modWords).join(', ')}, in the way`);
  return parts.join(' · ');
}

/** An outcome the unwanted counts read as no change, where the desecrated mod came off or went on. */
export function desecratedWords(node: EnginePolicyNode, to: EnginePolicyNode): string {
  const c = desecratedChange(node, to);
  if (!c) return '';
  if (c.kind === 'again') return `rolls ${modWords(c.text)} again`;
  return c.kind === 'removed' ? `clears the desecrated ${c.side}` : `replaces an unwanted ${c.side} with a desecrated one`;
}

/**
 * A step that lands nothing asked for usually moves the item up a rarity, which is what it is there for:
 * said first, read from the two states' own rarity.
 */
const stepWords = (s: MainLineStep): string => {
  const up = s.changes.gained.length === 0 && s.node.rarity !== s.next.rarity && s.next.rarity !== 'normal'
    ? `makes the item ${s.next.rarity === 'magic' ? 'Magic' : 'Rare'}` : '';
  // An Essence played to fill a place left free says so beside its name (`actionLabel`): not "unwanted" then.
  const rest = up && s.action.includes('fills the free') ? ''
    : describeStep(s.changes) || desecratedWords(s.node, s.next);
  return [up, rest].filter(Boolean).join(' · ') || (s.action.includes('Omen of Whittling') ? 'swaps the lowest-level modifier for a new one' : 'moves the item on');
};

/**
 * What to do when a step does not land what it aims for: the likeliest thing the plan plays next, with
 * "usually" where other outcomes lead elsewhere. Nothing for a step whose other outcomes all finish the item.
 */
export function missLine(misses: readonly Miss[], held = false): string | null {
  const real = misses.filter((m) => m.kind !== 'done');
  const top = real[0];
  if (!top) return null;
  const words = top.kind === 'again' ? 'play it again'
    : top.kind === 'restart' ? `start over ${held ? 'with another item like yours' : 'on a new base'}` : `use ${orbText(top.action!)}`;
  return `On a miss: ${real.length > 1 ? 'usually ' : ''}${words}`;
}

/** One unit for the price of every move on the plan's line, so the rows compare: the player's, once picked. */
export const movesUnit = (result: EngineMarkovResult, rates: Rates | undefined, picked: PriceUnitKey | null = null): CostUnit =>
  unitFor(picked, Math.max(0, ...mainLine(result).steps.map((s) => s.node.actionCost ?? 0).filter(Number.isFinite)), rates);

/** What playing a move once costs, its omens included. Nothing for a free one: that is a new base, counted free. */
const movePrice = (node: EnginePolicyNode, unit: CostUnit | undefined): string | null =>
  (unit === undefined || !node.actionCost ? null : formatIn(unit, node.actionCost));

/** The omens to have active, on their own line; "with X active". */
const omenLine = (omens: readonly string[]): string => `with ${omens.join(' and ')} active`;

/** Beside odds that are the worst they could be: the omen takes the lowest level, which the plan does not always know. */
export const WorstCaseChip: React.FC = () => (
  <Chip text="worst case" tip="About these chances" tone="info">
    The omen takes the modifier with the lowest level. Where the plan can’t tell which one that is, it counts the worst it could
    be. On average this goes no worse than shown.
  </Chip>
);

/**
 * The next move, in its own box: the orb by the game's name, its omens, what it aims for. `children` is
 * the button under it (Craft along). Without a walkable plan there is no move to name — only the button.
 */
export const NextMove: React.FC<{ result: EngineMarkovResult; priceUnit?: CostUnit | undefined; children?: React.ReactNode }> = ({ result, priceUnit, children }) => {
  const step = useMemo(() => mainLine(result).steps[0], [result]);
  if (!step) return children ? <>{children}</> : null;
  const { name, omens, note } = orbName(step.action);
  const white = step.node.rarity === 'normal' && step.node.present.length === 0;
  const aims = step.changes.gained.length > 0 && !step.changes.locked
    ? `aims for ${step.changes.gained.map(modWords).join(', ')}` : stepWords(step);
  return (
    <div role="group" aria-label="Next move" className={cn('space-y-1 rounded-md border p-3', TONE_PANEL.gold)}>
      <p className="text-sm text-muted-foreground">{white ? 'Next move, on a white base' : 'Next move, on your item'}</p>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-lg font-bold leading-snug">{name}</span>
        {movePrice(step.node, priceUnit) !== null && <span className="tabular-nums">{movePrice(step.node, priceUnit)}</span>}
      </p>
      {omens.length > 0 && <p className="text-sm">{omenLine(omens)}</p>}
      {note !== undefined && <p className="text-sm">{note}</p>}
      <p className="text-base">{aims}</p>
      {children && <div className="pt-1">{children}</div>}
    </div>
  );
};

/**
 * The steps, one row each: the orb, the chance it does what it is played for, what that is, and what the
 * plan plays when it does not. Where no line can be walked it says so instead of drawing one that stops.
 */
const RouteSteps: React.FC<{
  result: EngineMarkovResult;
  /** What the steps start from: "Your item", or "The item you buy". */
  startLabel?: string;
  /** What a move costs is shown in this unit (`movesUnit`); without it no price is — the found sheet has none. */
  priceUnit?: CostUnit | undefined;
}> = ({ result, startLabel = 'Your item', priceUnit }) => {
  const [all, setAll] = useState(false);
  const held = useContext(HeldItem);
  const list = useId();
  const { steps, goal, misses } = useMemo(() => {
    const line = mainLine(result);
    return { ...line, misses: missesOf(result, line.steps) };
  }, [result]);
  if (!result.applicable || !result.feasible || result.nodes.length === 0) return null;

  // The target is not in the graph AT ALL: the solve stopped before its plan settled, and what it had
  // does not reach the target. Measured on a long-shot craft at Standard: 14 states, the goal absent.
  if (!result.nodes.some((n) => n.isGoal)) {
    return (
      <p className="flex flex-wrap items-center gap-x-1.5 rounded-md border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-bad">
        <span>{result.outOfRoom ? <><strong>No steps to show.</strong> <OutOfRoom /></> : <><strong>No steps to show yet.</strong> Raise <strong>Search effort</strong> and run it again.</>}</span>
        <InfoTip label="Why no steps">
          The solver stopped before its plan settled, and what it had worked out does not reach your target:
          every situation it looked at still needs more modifiers than it found a way to add. Those
          situations are real, but they are a dead end, not a plan.
        </InfoTip>
      </p>
    );
  }
  if (!goal) {
    return <p className="text-sm text-muted-foreground">No step list for this craft — see every situation.</p>;
  }
  const shown = all ? steps : steps.slice(0, SHOWN);
  return (
    <div className="space-y-2">
      <h4 className="text-base font-semibold">The steps</h4>
      {/* Which line this is, for a screen reader: the ⓘ beside the graph's switch says it to the eye. */}
      <p className="sr-only">
        {`The way most crafts that finish go, from ${startLabel.toLowerCase()} to the target, ${steps.length} step${steps.length === 1 ? '' : 's'}.`}
      </p>
      <ol id={list} aria-label="The steps" className="divide-y divide-border rounded-md border border-border">
        {shown.map((s, i) => {
          const { name, omens, note } = orbName(s.action);
          const miss = missLine(misses[i] ?? [], held);
          return (
            <li key={s.node.key} className="flex gap-3 px-3 py-2 text-base">
              <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{`${i + 1}.`}</span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <strong>{name}</strong>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {[movePrice(s.node, priceUnit), chanceWords(s.advance)].filter((x) => x !== null).join(' · ')}
                    {s.node.worst && <> <WorstCaseChip /></>}
                  </span>
                </p>
                {omens.length > 0 && <p className="text-sm">{omenLine(omens)}</p>}
                {note !== undefined && <p className="text-sm">{note}</p>}
                <p className="text-sm">{stepWords(s)}</p>
                {s.lands > 0 && <p className="text-sm text-good">can finish the item outright</p>}
                {miss !== null && <p className="text-sm text-muted-foreground">{miss}</p>}
              </div>
            </li>
          );
        })}
        {shown.length === steps.length && <li className="px-3 py-2 font-semibold text-good">{goal.rarity === 'magic' ? '✓ Done, on a Magic item' : '✓ Done'}</li>}
      </ol>
      {steps.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={list}
          onClick={() => setAll((a) => !a)}
          className="min-h-10 rounded-sm text-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {all ? `Show the first ${SHOWN} steps` : `Show all ${steps.length} steps`}
        </button>
      )}
    </div>
  );
};

export default RouteSteps;
