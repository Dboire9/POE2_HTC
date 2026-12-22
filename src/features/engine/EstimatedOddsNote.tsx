import React from 'react';
import { InfoTip } from '../../components/ui/info-tip';
import { cn } from '../../lib/utils';
import { assumedWeightsFor, attributePickFor } from '../../../packages/engine/src/assumedWeights.ts';
import type { PatchData } from '../../../packages/engine/src/types.ts';

/** What a craft is on, for the note: the data, the base, and the modifiers it aims at. */
export interface OddsSubject {
  readonly data: PatchData;
  readonly baseId: string;
  readonly modIds: readonly string[];
}

/**
 * Whether the odds on this base rest on estimated weights — so the PriceBasisNote beside it must not call
 * them exact.
 */
export const oddsEstimated = (odds: OddsSubject | undefined): boolean =>
  odds !== undefined && (assumedWeightsFor(odds.data, odds.baseId, odds.modIds).poolAssumed
    || attributePickFor(odds.data, odds.baseId, odds.modIds) > 0);

/** A mod's text on one line ("A / B" for a hybrid). */
const oneLine = (data: PatchData, id: string): string => (data.mods.get(id)?.text ?? id).replace(/\n/g, ' / ');

/** "A", "A and B", "A, B and C". */
const listOf = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * A disclosure as a chip of one to three words beside the number it qualifies, with the full sentence in
 * its ⓘ (CLAUDE.md, the text rule of 2026-12-15: a disclosure shrinks, never disappears). `warn` is amber,
 * for a number that is not exact; `strong` is the same, bold, for one that means nothing yet.
 */
export const NoteChip: React.FC<{
  text: string;
  /** The ⓘ's accessible name: tests and screen readers find the sentence by it. */
  tip: string;
  tone?: 'muted' | 'warn' | 'strong';
  className?: string;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLSpanElement>> = ({ text, tip, tone = 'muted', className, children, ...rest }) => (
  <span
    {...rest}
    className={cn(
      'inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-normal normal-case tracking-normal tabular-nums whitespace-nowrap',
      tone === 'muted' ? 'border-border text-muted-foreground' : 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      tone === 'strong' && 'font-semibold',
      className,
    )}
  >
    <span>{text}</span>
    <InfoTip label={tip} className="-my-[5px]">{children}</InfoTip>
  </span>
);

/**
 * Says so when the odds of a craft rest on weights poe2db had not published for this patch.
 *
 * Both statements come from the data's own tags, read through `assumedWeightsFor`: `weightSource` on each
 * tier and `weightsAssumed` on the mod and the base, written by `tools/refresh/infer_weights.mjs` and gone on
 * the refresh after poe2db publishes the real number — so this note disappears by itself.
 *
 * Two levels, because they are different claims:
 * - the BASE: one estimated weight anywhere in its pool moves the odds of every add (the odds are the
 *   target's weight over the pool's total), so every craft on it is an estimate;
 * - a TARGET whose weight could not even be estimated (kept at poe2db's placeholder 1): its weight is unknown
 *   and a cost computed from it means nothing yet.
 *
 * On screen it is a chip beside the number — "odds estimated", or "cost not meaningful" in the stronger
 * voice — and the sentences are in its ⓘ ("About these odds"). The wording follows `sources`, so it never
 * names a source the base does not use. Drawn nowhere a cost or odds is not.
 */
const EstimatedOddsNote: React.FC<{ odds: OddsSubject; className?: string; what?: 'cost' | 'odds' }> = ({
  odds, className, what = 'cost',
}) => {
  const { data, baseId, modIds } = odds;
  const w = assumedWeightsFor(data, baseId, modIds);
  const attributes = attributePickFor(data, baseId, modIds);
  if (!w.poolAssumed && w.unknownTargets.length === 0 && attributes === 0) return null;

  const fromPrevious = w.sources.some((s) => s.startsWith('inferred:0.5.0'));
  const fromOthers = w.sources.some((s) => s.startsWith('inferred:other-weapons'));
  const estimatedFrom = [
    ...(fromPrevious ? ['the same modifier’s weight in 0.5.0'] : []),
    ...(fromOthers ? ['the same modifier on other weapons'] : []),
  ];
  // Never names a source the data does not tag: a base flagged with no source behind it gets the plain line.
  const poolLine = estimatedFrom.length > 0
    ? `Odds on this base are estimated: poe2db has not published every ${data.patch} weight for it yet, so some are taken from ${listOf(estimatedFrom)}.`
    : w.hasPlaceholder
      ? `Odds on this base are estimated: poe2db has not published a ${data.patch} weight for some of its modifiers yet, and the app counts those at 1.`
      : `Odds on this base are estimated: poe2db has not published every ${data.patch} weight for it yet.`;
  const unknown = w.unknownTargets.map((id) => `“${oneLine(data, id)}”`);
  const unknownLine = `${unknown.length > 1 ? 'The weights of' : 'The weight of'} ${listOf(unknown)} ${unknown.length > 1 ? 'are' : 'is'} unknown in ${data.patch}, so the ${what === 'cost' ? 'cost of this craft is' : 'odds shown here are'} not meaningful yet.`;
  const meaningless = w.unknownTargets.length > 0;

  return (
    <NoteChip
      data-note="estimated-odds"
      text={meaningless ? `${what === 'cost' ? 'cost' : 'odds'} not meaningful` : 'odds estimated'}
      tip="About these odds"
      tone={meaningless ? 'strong' : 'warn'}
      {...(className ? { className } : {})}
    >
      {meaningless && <p><strong>{unknownLine}</strong></p>}
      {w.poolAssumed && <p>{poolLine}</p>}
      {attributes > 0 && (
        <p>An Essence of the Infinite gives one of {attributes} attributes here, at random. The app counts each as equally likely.</p>
      )}
    </NoteChip>
  );
};

export default EstimatedOddsNote;
