import React, { useId } from 'react';
import type { EngineMod } from '../../lib/engine';
import { Chip } from '../../components/ui/chip';
import { SourceTag } from '../../components/ui/tags';
import { AnyModRow } from './FreeSlots';
import { FOCUS_RING } from './ui';

/** The words for the two sources `SourceTag` leaves to the picker. */
const EXTRA_SOURCE: Partial<Record<EngineMod['source'], string>> = { alloy: 'Alloy', rune: 'Rune' };
const SPOKEN: Partial<Record<EngineMod['source'], string>> = {
  ...EXTRA_SOURCE, essence: 'Essence', perfect: 'Perfect Essence', desecrated: 'Desecrated',
};

interface ModColumnProps {
  readonly side: 'prefix' | 'suffix';
  readonly list: readonly EngineMod[];
  /** Why this modifier can't be added, or null. */
  readonly blockFor: (mod: EngineMod) => string | null;
  readonly onAdd: (mod: EngineMod) => void;
  /** A reason every row shares (the side is full), already on screen under this id: not repeated per row. */
  readonly shared?: { readonly reason: string; readonly id: string } | undefined;
  /** The "Any … will do" row, last; absent to leave it out. */
  readonly spare?: { readonly block: string | null; readonly onAdd: () => void } | undefined;
  /** Modifiers whose weight nobody has published for this patch: nothing computed with one means anything. */
  readonly unknown?: { readonly ids: ReadonlySet<string>; readonly patch: string } | undefined;
  readonly onItem?: ReadonlySet<string> | undefined;
}

// Module-level (NOT defined inside a component): a component created inside render gets a fresh identity
// each render, so React would remount this whole subtree on every keystroke.
const ModColumn: React.FC<ModColumnProps> = ({ side, list, blockFor, onAdd, shared, spare, unknown, onItem }) => {
  const id = useId();
  return (
    <div className="flex-1 min-w-0 divide-y divide-border/50">
      {list.map((m) => {
        const reason = blockFor(m);
        const own = reason !== null && reason !== shared?.reason;
        const reasonId = reason === null ? undefined : own ? `${id}-${m.id}` : shared?.id;
        const noOdds = unknown !== undefined && unknown.ids.has(m.id);
        const describedBy = [reasonId, noOdds ? `${id}-${m.id}-odds` : undefined].filter(Boolean).join(' ');
        const held = onItem?.has(m.id) === true;
        const spoken = SPOKEN[m.source];
        return (
          <div key={m.id} className="px-2">
            <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onAdd(m)}
              disabled={reason !== null}
              aria-label={[`Add ${m.text}`, spoken, held ? 'on your item' : undefined].filter(Boolean).join(', ')}
              {...(describedBy ? { 'aria-describedby': describedBy } : {})}
              className={`${FOCUS_RING} flex min-h-10 w-full items-center gap-2 py-1 text-left hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent sm:min-h-8`}
            >
              {/* Wrapped, never cut: on a phone "Gain #% of Damage as Extra Cold" and "… Fire" ended the same. */}
              <span className="min-w-0 flex-1 break-words text-sm whitespace-pre-line">{m.text}</span>
              {held && <Chip text="on your item" tone="good" />}
              <SourceTag source={m.source} />
              {EXTRA_SOURCE[m.source] && (
                <span className="shrink-0 rounded bg-muted px-1.5 py-px text-xs text-muted-foreground">{EXTRA_SOURCE[m.source]}</span>
              )}
              <span aria-hidden="true" className="shrink-0 text-muted-foreground">+</span>
            </button>
            {noOdds && (
              <Chip id={`${id}-${m.id}-odds`} text="odds unknown" tone="bad" tip={`About the odds of ${m.text}`}>
                Nobody has published this modifier’s weight for {unknown.patch} yet, so a cost or a chance worked
                out with it is not meaningful.
              </Chip>
            )}
            </div>
            {own && <p id={reasonId} className="pb-1 text-xs text-muted-foreground">{reason}</p>}
          </div>
        );
      })}
      {spare && <AnyModRow side={side} block={spare.block} onAdd={spare.onAdd} />}
    </div>
  );
};

export default ModColumn;
