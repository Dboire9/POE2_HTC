import React, { useRef, useState } from 'react';
import { Card } from '../../components/ui/card';
import { RunButton, RunSpot } from '../../components/ui/workbench';
import { unreadPrice } from '../../lib/startingItem';
import SolveProgress from './SolveProgress';
import { CancelledNote } from './CancelledNote';
import BaseSelect, { BaseOddsHint, baseWords } from './BaseSelect';
import LevelInput from './LevelInput';
import LabTargets from './LabTargets';
import LabOptions from './LabOptions';
import { placeName } from '../../lib/modGroups';
import ModPicker from './ModPicker';
import { TooManyChip } from './TooManyChip';
import { SaveWanted } from './WantedItems';
import { FOCUS_RING } from './ui';
import type { LabCraft } from './useLabCraft';

type Side = 'prefix' | 'suffix';
const SIDES: readonly { readonly side: Side; readonly label: string }[] = [
  { side: 'prefix', label: 'Prefix' }, { side: 'suffix', label: 'Suffix' },
];

/** Why the main button waits, in one line; null when it does not. */
function waitsFor(lab: LabCraft): string | null {
  if (lab.canCompute || lab.computing) return null;
  if (lab.targets.length === 0) return 'Add a modifier first.';
  if (lab.essenceFractureConflict) return 'An essence and a fractured modifier can’t both be in the craft.';
  if (unreadPrice(lab.budget)) return 'Budget under Options is not a price.';
  return 'Base cost under Options is not a price.';
}

/** The Plan tab's left half: the base, the modifiers wanted, the options and the main button. */
const LabSetup: React.FC<{ lab: LabCraft }> = ({ lab }) => {
  const {
    bases, baseId, changeBase, level, setLevel, targets, freeSlots, compute, canCompute, computing, progress,
    startedAt, cancel, runErr, outcome, offered, counts, spare, othersOk, limits, spareBlock, addSpare, blockFor,
    addTarget, addAnyOf, addingTo, setAddingTo, slots, modById, engine,
  } = lab;
  // Open while the craft has no modifier, until the player says otherwise.
  const [baseOpen, setBaseOpen] = useState<boolean | null>(null);
  const showBase = baseOpen ?? (targets.length === 0 && freeSlots === 0);
  const [picking, setPicking] = useState<Side | null>(null);
  const toggles = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const close = (side: Side) => {
    setPicking(null);
    setAddingTo(null);
    toggles.current[side]?.focus();
  };

  const joining = addingTo === null ? undefined : slots.find((s) => s.id === addingTo);
  const joinedName = joining && placeName(joining, targets, modById);
  const alternativePicker = joining && (
    <ModPicker
      key={`${baseId}-${joining.id}`} lists={offered} side={joining.type} level={level} blockFor={blockFor} oneSide
      onAdd={addTarget} onAddAnyOf={addAnyOf} onClose={() => setAddingTo(null)} data={engine?.data}
      intro={<p className="text-xs text-info">Pick one that would do as well as {joinedName}.</p>}
    />
  );
  const why = waitsFor(lab);
  return (
    <Card className="space-y-3 p-3 sm:p-4">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-base font-semibold">
              <span>{`${baseWords(bases, baseId)}, item level ${level}`}</span>
            </p>
            <BaseOddsHint bases={bases} value={baseId} inline />
          </div>
          <button
            type="button" aria-expanded={showBase} aria-label="Change the base or item level"
            onClick={() => setBaseOpen(!showBase)}
            className={`${FOCUS_RING} min-h-10 shrink-0 px-1 text-sm underline underline-offset-4 sm:min-h-8`}
          >
            Change
          </button>
        </div>
        {showBase && (
          <div className="flex flex-wrap items-end gap-3">
            <BaseSelect bases={bases} value={baseId} onChange={changeBase} />
            <LevelInput level={level} onLevel={setLevel} />
          </div>
        )}
      </div>

      <LabTargets lab={lab} alternativePicker={alternativePicker} />

      <div className="grid grid-cols-2 gap-2">
        {SIDES.map(({ side, label }) => (
          <button
            key={side} type="button" ref={(el) => { toggles.current[side] = el; }}
            aria-expanded={picking === side && addingTo === null}
            onClick={() => { setPicking(picking === side && addingTo === null ? null : side); setAddingTo(null); }}
            className={`flex min-h-10 flex-wrap items-center justify-center gap-x-2 rounded-md border px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              picking === side && addingTo === null ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/50'}`}
          >
            <span aria-hidden="true">+</span>
            <span>{label}</span>{' '}
            <span className="font-normal text-muted-foreground">
              {`${counts[side] + (side === 'prefix' ? spare.prefixes : spare.suffixes)} of ${side === 'prefix' ? limits.prefixes : limits.suffixes}`}
            </span>
          </button>
        ))}
      </div>
      {picking !== null && addingTo === null && (
        <ModPicker
          key={`${baseId}-${picking}`} data={engine?.data} lists={offered} side={picking} level={level} blockFor={blockFor}
          onAdd={(mod, tier) => { addTarget(mod, tier); close(picking); }}
          onAddAnyOf={(mods, tier) => { addAnyOf(mods, tier); close(picking); }}
          onClose={() => close(picking)}
          spare={othersOk ? undefined : { block: spareBlock(picking), onAdd: () => { addSpare(picking); close(picking); } }}
          full={spareBlock(picking) === null ? null
            : `${picking === 'prefix' ? 'Prefixes' : 'Suffixes'} are full: remove one to pick another.`}
        />
      )}

      <div className="space-y-2">
        <TooManyChip named={new Set(targets.map((t) => t.modId)).size} />
        <RunSpot>
          <RunButton onRun={() => compute()} blocked={!canCompute} running={computing}>Find the cheapest craft</RunButton>
        </RunSpot>
        {why !== null && <p className="text-center text-xs text-muted-foreground">{why}</p>}
        {computing && <SolveProgress progress={progress} startedAt={startedAt} onCancel={cancel} />}
        {!computing && lab.cancelled && <CancelledNote {...lab.cancelled} />}
        {targets.length > 0 && (
          <SaveWanted wanted={{ baseId, level, targets, runes: lab.runes, spare, othersOk }} className="w-full" />
        )}
      </div>

      {/* Below the button: open from the start, it would push the one press that matters off the screen. */}
      <LabOptions lab={lab} />

      {/* The one place a finished solve is announced. `polite` so it waits for a pause rather than
          interrupting, and it lives outside any conditional so the region exists before the text lands —
          a live region inserted together with its content is often not announced. */}
      <p className="sr-only" role="status" aria-live="polite">
        {computing ? '' : runErr ? `Could not compute: ${runErr}` : outcome}
      </p>
    </Card>
  );
};

export default LabSetup;
