import React, { useId, useState } from 'react';
import type { EngineMod } from '../../lib/engine';
import { ANY_RESISTANCE, ANY_RESISTANCE_NAMES, TWO_RESISTANCES, sharedTiers } from '../../lib/modGroups';
import { Chip } from '../../components/ui/chip';
import { SideTag, tierWords } from '../../components/ui/tags';
import { FOCUS_RING, selectCls } from './ui';

const ICON = 'grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8';
const CHOICE = `${FOCUS_RING} flex min-h-10 items-center text-sm underline underline-offset-4 sm:min-h-8`;

/** The picker's row for the three at once. */
export const AnyResistanceRow: React.FC<{
  block: string | null;
  /** Where that reason is already on screen, so it is not said twice. */
  saidIn?: string | undefined;
  onAdd: () => void;
}> = ({ block, saidIn, onAdd }) => {
  const own = useId();
  const id = saidIn ?? own;
  return (
    <div className="border-b border-border/50 bg-info/5 px-2">
      <button
        type="button" onClick={onAdd} disabled={block !== null} {...(block === null ? {} : { 'aria-describedby': id })}
        className={`${FOCUS_RING} flex min-h-10 w-full items-center gap-2 py-1 text-left text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8`}
      >
        <span className="min-w-0 flex-1 break-words">
          {ANY_RESISTANCE} <span className="font-normal text-muted-foreground">{ANY_RESISTANCE_NAMES}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-muted-foreground">+</span>
      </button>
      {block !== null && saidIn === undefined && <p id={id} className="pb-1 text-xs text-muted-foreground">{block}</p>}
    </div>
  );
};

/** One of them, or two (`placesOf`, targetSlots.ts). "Two" cannot be picked where the side has no place left for it. */
export const HowMany: React.FC<{
  need: number; full: boolean; words: readonly [one: string, two: string]; onChange: (need: number) => void; className: string;
}> = ({ need, full, words, onChange, className }) => (
  <select className={className} value={Math.min(need, 2)} onChange={(e) => onChange(Number(e.target.value))} aria-label="How many of them">
    <option value={1}>{words[0]}</option>
    <option value={2} disabled={full && need < 2}>{full && need < 2 ? `${words[1]}: this side is full` : words[1]}</option>
  </select>
);

/**
 * The three as one row of the target, with one tier for all. `children` is the slot drawn one modifier at a time, which
 * "Set each on its own" goes to: a tier, a fracture or a "must have" of one of them is set there.
 */
export const AnyResistanceTarget: React.FC<{
  mods: readonly EngineMod[]; tier: number; level: number; need: number; full: boolean; onNeed: (need: number) => void;
  onTier: (tier: number) => void; onRemove: () => void; onAlternative: () => void;
  picker?: React.ReactNode; children: React.ReactNode;
}> = ({ mods, tier, level, need, full, onNeed, onTier, onRemove, onAlternative, picker, children }) => {
  const [open, setOpen] = useState(false);
  const [apart, setApart] = useState(false);
  const menu = useId();
  if (apart) return <>{children}</>;
  const tiers = sharedTiers(mods);
  const name = need > 1 ? TWO_RESISTANCES : ANY_RESISTANCE;
  const needs = tiers.find((t) => t.display === tier)?.ilvl ?? 0;
  return (
    <div className="space-y-1.5">
      <div className="rounded-md border border-border/60 px-2 py-1">
        <div className="flex items-start gap-1">
          <span className="min-w-0 flex-1 break-words py-1 text-base">
            {name} <span className="text-sm text-muted-foreground">{ANY_RESISTANCE_NAMES}</span>
          </span>
          <button
            type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={menu}
            aria-label={`More choices for ${name}`} className={`${ICON} ${FOCUS_RING}`}
          >
            <span aria-hidden="true">⋯</span>
          </button>
          <button
            type="button" onClick={onRemove} aria-label={`Remove ${name} from the target`}
            className={`${ICON} ${FOCUS_RING}`}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
          <SideTag side={mods[0]!.type} />
          <HowMany need={need} full={full} words={['any one', 'any two']} onChange={onNeed} className={`${selectCls} h-10 sm:h-8`} />
          <select
            className={`${selectCls} h-10 max-w-full min-w-0 sm:h-8`} value={tier}
            onChange={(e) => onTier(Number(e.target.value))} aria-label={`Target tier for ${name}`}
          >
            {/* What the item level cannot roll is not offered; the one already chosen stays, and is marked. */}
            {tiers.filter((t) => t.ilvl <= level || t.display === tier).map((t) => (
              <option key={t.display} value={t.display}>{t.values ? `${tierWords(t.display)} · ${t.values}` : tierWords(t.display)}</option>
            ))}
          </select>
          {needs > level && <Chip text={`needs item level ${needs}`} tone="bad" />}
        </div>
        <div id={menu} hidden={!open} className={open ? 'mt-1 border-t border-border pt-1' : 'hidden'}>
          {open && (
            <>
              <button type="button" onClick={() => setApart(true)} className={CHOICE}>Set each on its own</button>
              <button type="button" onClick={() => { setOpen(false); onAlternative(); }} className={CHOICE}>Or another modifier…</button>
            </>
          )}
        </div>
      </div>
      {picker}
    </div>
  );
};
