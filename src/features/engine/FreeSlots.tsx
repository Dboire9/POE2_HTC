import React, { useId } from 'react';
import type { Spare } from '../../../packages/optimizer/src/slots.ts';
import { InfoTip } from '../../components/ui/info-tip';
import { SideTag } from '../../components/ui/tags';

/**
 * "Any prefix / any suffix" — a position on the finished item whose contents the player doesn't care
 * about.
 *
 * It is offered as a row in the MOD PICKER, beside the mods, because that is where a player goes to
 * say what they want the item to have and this is one of the things they can want. Internally it is
 * nothing like a mod — no id, no tier, no family, just a count per side (`Spare`) — but that is the
 * engine's business, and a control that lived somewhere else would make the player learn the
 * difference in order to use it.
 *
 * Both tabs render these, from one definition, for the reason the shared `whyNotAdd` exists: a free
 * slot that counted toward the side cap on one tab and not the other would be two different rules
 * wearing one name.
 */

const SIDE_WORD: Readonly<Record<'prefix' | 'suffix', string>> = { prefix: 'prefix', suffix: 'suffix' };

/** Read a side out of a `Spare` without either caller spelling the plural mapping again. */
export const spareOn = (spare: Spare, side: 'prefix' | 'suffix'): number =>
  (side === 'prefix' ? spare.prefixes : spare.suffixes);

/** `spare` with one more (or one fewer) free slot on `side`, floored at zero. */
export const withSpare = (spare: Spare, side: 'prefix' | 'suffix', delta: number): Spare =>
  (side === 'prefix'
    ? { ...spare, prefixes: Math.max(0, spare.prefixes + delta) }
    : { ...spare, suffixes: Math.max(0, spare.suffixes + delta) });

/**
 * The picker's "Any … will do" row, last on its side's list: it is not a modifier (no name to search for,
 * no family, no tier), so it sits after them.
 */
export const AnyModRow: React.FC<{
  readonly side: 'prefix' | 'suffix';
  /** Why another can't be added, or null. From `roomOnSide`, so it agrees with the mod rows above it. */
  readonly block: string | null;
  readonly onAdd: () => void;
}> = ({ side, block, onAdd }) => {
  const reasonId = block ? `why-any-${side}` : undefined;
  return (
    <div className="border-t border-border/50 bg-info/5 px-2">
      <button
        type="button"
        onClick={onAdd}
        disabled={block !== null}
        {...(reasonId ? { 'aria-describedby': reasonId } : {})}
        className="flex min-h-10 w-full items-center gap-2 rounded-sm py-1 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8"
      >
        <span className="min-w-0 flex-1 break-words">Any {SIDE_WORD[side]} will do</span>
        <span aria-hidden="true" className="shrink-0 text-muted-foreground">+</span>
      </button>
      {reasonId && <p id={reasonId} className="pb-1 text-xs text-muted-foreground">{block}</p>}
    </div>
  );
};

/**
 * The free slots already on the target, one row each, rendered with the named slots.
 *
 * One row per slot rather than "Any suffix ×2", because each one is a separate position on the item
 * and the list above it is a list of positions. A count would also make removal ambiguous in a way a
 * row with its own ✕ is not.
 */
export const FreeSlotRows: React.FC<{
  readonly spare: Spare;
  readonly onRemove: (side: 'prefix' | 'suffix') => void;
}> = ({ spare, onRemove }) => (
  <>
    {(['prefix', 'suffix'] as const).flatMap((side) =>
      Array.from({ length: spareOn(spare, side) }, (_, i) => (
        <div
          key={`free-${side}-${i}`}
          className="flex items-center gap-2 rounded-md border border-dashed border-info/50 bg-info/5 px-2 py-1"
        >
          <SideTag side={side} />
          <span className="min-w-0 flex-1 text-sm text-muted-foreground">
            <strong className="text-foreground">Any {SIDE_WORD[side]}</strong> — anything, or empty
          </span>
          <button
            type="button"
            onClick={() => onRemove(side)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-sm text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:w-8"
            aria-label={`Stop leaving a ${side} free`}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )))}
  </>
);

/** A planner limit, so a chip that stays on screen with the reason in its ⓘ. */
const StepListsChip: React.FC = () => (
  <span data-chip="free-slot-routes" className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-px text-xs text-muted-foreground">
    <span>fixed step lists don’t use it</span>
    <InfoTip label="Why the fixed step lists don’t use it" className="-my-[5px]">
      The <strong>fixed step lists</strong> below don’t use it: every step in a list has to name the
      modifier it’s aiming at, so a list can’t decide after the fact which roll was the spare. The{' '}
      <strong>average cost</strong> can, and does.
    </InfoTip>
  </span>
);

/**
 * "Other modifiers are fine": every place the target leaves unnamed is a free slot, in one tick. Off, a finished
 * item holds nothing but what was asked for, and taking the rest off is often most of the cost of a short target.
 */
export const OtherModsBox: React.FC<{
  readonly checked: boolean; readonly onChange: (on: boolean) => void; readonly fromWhite: boolean;
}> = ({ checked, onChange, fromWhite }) => {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <label htmlFor={id} className="flex min-h-10 items-center gap-2 sm:min-h-8">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-primary" />
        <span>Other modifiers are fine</span>
      </label>
      <InfoTip label="About other modifiers">
        <p>
          Ticked, the craft is done as soon as the item holds everything you picked, whatever else is on it. The
          other places may also end empty.
        </p>
        <p>Unticked, every other modifier has to come off, which often costs more.</p>
      </InfoTip>
      {checked && fromWhite && <StepListsChip />}
    </div>
  );
};

/**
 * What a free slot does to the answer, said once beneath the target list.
 *
 * Two things a reader would otherwise have to infer, and would infer wrongly. That the slot need not be
 * FILLED — "I don't care" includes not having one at all, so the craft can finish a mod short and the
 * player is told what to do about it. And that the fixed step lists ignore it: a fixed sequence
 * names a mod at every step, so it cannot spend one on "anything", and only the average cost
 * beside it takes the slot into account.
 */
export const FreeSlotNote: React.FC<{ readonly spare: Spare; readonly fromWhite: boolean }> = ({ spare, fromWhite }) => {
  const n = spare.prefixes + spare.suffixes;
  if (n === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span>✦ A free slot may finish empty — <strong>Exalt</strong> to fill it after</span>
        <InfoTip label="About free slots">
          A <strong>free slot</strong> is one the craft may finish with anything in — or with nothing: you can
          always <strong>Exalt</strong> (or <strong>Desecrate</strong>) afterwards to fill it, and whatever
          lands counts.
        </InfoTip>
      </span>
      {fromWhite && <StepListsChip />}
    </p>
  );
};
