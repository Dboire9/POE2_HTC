import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { EngineMod } from '../../lib/engine';
import { modUnknown } from '../../../packages/engine/src/assumedWeights.ts';
import type { PatchData } from '../../../packages/engine/src/types.ts';
import { ANY_RESISTANCE, ANY_RESISTANCE_NAMES, anyResistanceIn } from '../../lib/modGroups';
import { AnyResistanceRow } from './AnyResistance';
import ModColumn from './ModColumn';
import { bestTier, firstLevel } from './modTiers';
import { FOCUS_RING, selectCls } from './ui';

type Side = 'prefix' | 'suffix';

export interface ModPickerProps {
  /** What is on offer on each side: the caller leaves out what is already chosen. */
  readonly lists: { readonly prefixes: readonly EngineMod[]; readonly suffixes: readonly EngineMod[] };
  readonly side: Side;
  /** The item level: a modifier is added at the best tier it can roll. */
  readonly level: number;
  /** Why a modifier can't be added, or null. */
  readonly blockFor: (mod: EngineMod) => string | null;
  readonly onAdd: (mod: EngineMod, tier: number) => void;
  /** Takes several as one place, any of which will do. Absent: that is not offered (one orb adds one modifier). */
  readonly onAddAnyOf?: ((mods: readonly EngineMod[], tier: number) => void) | undefined;
  readonly onClose: () => void;
  /** The "Any … will do" row. Hidden while a search is on: it matches no words. */
  readonly spare?: { readonly block: string | null; readonly onAdd: () => void } | undefined;
  /** A line said once for the whole side, when it is full. */
  readonly full?: string | null | undefined;
  /** Picking an alternative: only this side can take it. */
  readonly oneSide?: boolean;
  /** A line above the search box. */
  readonly intro?: React.ReactNode;
  /** The game data, to mark a modifier whose own weight nobody has published. */
  readonly data?: PatchData | undefined;
  /** Modifiers already on the item held, marked so. */
  readonly onItem?: ReadonlySet<string> | undefined;
}

/** The ids with an unknown weight, read once per patch: a list redraws on every keystroke. */
const UNKNOWN = new WeakMap<PatchData, ReadonlySet<string>>();
function unknownIn(data: PatchData): ReadonlySet<string> {
  let found = UNKNOWN.get(data);
  if (!found) UNKNOWN.set(data, found = new Set([...data.mods.keys()].filter((id) => modUnknown(data, id))));
  return found;
}

const HEADING: Record<Side, string> = { prefix: 'Prefixes', suffix: 'Suffixes' };

/**
 * One side's modifiers under a search box, opened in place. The search looks on both sides, and what it
 * finds on the other one sits under its own heading.
 */
const ModPicker: React.FC<ModPickerProps> = ({
  lists, side, level, blockFor, onAdd, onAddAnyOf, onClose, spare, full, oneSide = false, intro, data, onItem,
}) => {
  const unknown = useMemo(() => (data ? { ids: unknownIn(data), patch: data.patch } : undefined), [data]);
  const [search, setSearch] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const fullId = useId();
  useEffect(() => { box.current?.focus(); }, [side]);

  const q = search.trim().toLowerCase();
  const found = (s: Side) => {
    const list = s === 'prefix' ? lists.prefixes : lists.suffixes;
    return q ? list.filter((m) => m.text.toLowerCase().includes(q)) : list;
  };
  const other: Side = side === 'prefix' ? 'suffix' : 'prefix';
  const here = found(side);
  const there = q && !oneSide ? found(other) : [];
  const reasonFor = (m: EngineMod): string | null =>
    blockFor(m) ?? (bestTier(m, level) === null ? `Needs item level ${firstLevel(m)}` : null);
  const add = (m: EngineMod) => { const t = bestTier(m, level); if (t !== null) onAdd(m, t); };
  // The three resistances as one row, above the list they are in. One tier for all: the best every one of them can roll.
  const threeOf = (s: Side) => (onAddAnyOf && (!q || `${ANY_RESISTANCE} ${ANY_RESISTANCE_NAMES}`.toLowerCase().includes(q))
    ? anyResistanceIn(s === 'prefix' ? lists.prefixes : lists.suffixes) : null);
  const threeHere = threeOf(side);
  const threeThere = q && !oneSide ? threeOf(other) : null;
  const threeRow = (three: readonly EngineMod[] | null) => {
    if (!three) return null;
    const block = three.map(reasonFor).find((r) => r !== null) ?? null;
    return (
      <AnyResistanceRow
        block={block} saidIn={block !== null && block === fullReason ? fullId : undefined}
        onAdd={() => onAddAnyOf?.(three, Math.max(...three.map((m) => bestTier(m, level) ?? 1)))}
      />
    );
  };
  const nothing = here.length + there.length === 0 && !threeHere && !threeThere;
  const fullReason = full ? here.map(blockFor).find((r) => r !== null) : undefined;

  return (
    <div
      className="space-y-2 rounded-md border border-primary/50 p-2"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
    >
      {intro}
      <div className="flex items-center gap-2">
        <input
          ref={box} type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          aria-label="Search modifiers" placeholder="Search modifiers"
          className={`${selectCls} min-h-10 min-w-0 flex-1 sm:min-h-9`}
        />
        <button
          type="button" onClick={onClose}
          className={`${FOCUS_RING} min-h-10 shrink-0 px-2 text-sm text-muted-foreground hover:text-foreground sm:min-h-9`}
        >
          Close
        </button>
      </div>
      {full && <p id={fullId} className="text-xs text-bad">{full}</p>}
      <div className="max-h-72 overflow-y-auto rounded-md border border-border">
        {nothing && <p className="px-2 py-3 text-xs text-muted-foreground">No matches</p>}
        {threeRow(threeHere)}
        <ModColumn
          side={side} list={here} blockFor={reasonFor} onAdd={add}
          shared={fullReason ? { reason: fullReason, id: fullId } : undefined}
          spare={q ? undefined : spare} unknown={unknown} onItem={onItem}
        />
        {(there.length > 0 || threeThere) && (
          <>
            <h4 className="border-y border-border bg-muted/40 px-2 py-1 text-xs font-semibold">{HEADING[other]}</h4>
            {threeRow(threeThere)}
            <ModColumn side={other} list={there} blockFor={reasonFor} onAdd={add} unknown={unknown} onItem={onItem} />
          </>
        )}
      </div>
    </div>
  );
};

export default ModPicker;
