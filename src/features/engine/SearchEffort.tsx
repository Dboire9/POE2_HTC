import React from 'react';
import { EFFORT_PRESETS, isTopEffort, setEffort, useEffort } from '../../lib/searchEffort';
import { InfoTip } from '../../components/ui/info-tip';

// "How hard should I look?" — the one control for the solver's three caps.
//
// It lived inline in EngineLab, inside the branch that renders the LAB tab. ItemActions called
// `useEffort()` and passed `limitsFor(effort)` to the solver, so a from-item craft obeyed a setting
// its own tab gave you no way to see or change — whatever you last picked on the other tab, or the
// default. Extracted so both tabs render the same control rather than one tab owning it.
//
// The store (src/lib/searchEffort.ts) is already shared and `useSyncExternalStore`-backed, so two
// mounted copies stay in step with no extra plumbing.
//
// What the current preset costs you is an ⓘ beside the field's name (the text rule of 2026-12-15). It
// used to be a paragraph of its own under the row (`SearchEffortHint`), on both tabs.

const selectCls =
  'h-9 rounded-md border border-input bg-background px-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring';

/** The picker, as a labelled field sized to sit in a row of other fields. */
export const SearchEffort: React.FC = () => {
  const effort = useEffort();
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Search effort
        <InfoTip label="About search effort">
          <p><strong>{EFFORT_PRESETS.find((p) => p.id === effort)?.label}:</strong> {EFFORT_PRESETS.find((p) => p.id === effort)?.hint}</p>
          <p>
            {isTopEffort(effort)
              ? 'This is the highest setting — a result that still stops early has nothing left to raise.'
              : 'Raise it if a result says the search stopped early.'}
          </p>
        </InfoTip>
      </span>
      {/* The three solver caps were hard-coded guesses about someone else's patience. They stay
          honest either way — the badges say when a cap bit — but now the user can pay for more.

          The `aria-label` leads with the VISIBLE words. It replaces the wrapping <label>'s text
          rather than adding to it, so it used to read "How hard the solver should look before giving
          up" and contained none of the "Search effort" on screen — WCAG 2.5.3 Label in Name, and a
          concrete failure for voice control, where saying "Search effort" matched nothing. */}
      <select
        className={`${selectCls} w-40`}
        value={effort}
        onChange={(e) => setEffort(e.target.value)}
        title={EFFORT_PRESETS.find((p) => p.id === effort)?.hint}
        aria-label="Search effort — how hard the solver should look before giving up"
      >
        {EFFORT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
    </label>
  );
};

/**
 * The paragraph that sat under the row. Its words are in `SearchEffort`'s ⓘ now, so it draws nothing; kept
 * only while a caller still renders it (the Item tab's `ItemFullPlan`), and to be removed with that call.
 */
export const SearchEffortHint: React.FC = () => null;

export default SearchEffort;
