import React, { useRef, useState } from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { SideTag, SourceTag, tierWords } from '../../components/ui/tags';
import { RunButton, RunSpot } from '../../components/ui/workbench';
import { priceBasis, type EngineMod, type TargetInput } from '../../lib/engine';
import { modTextAtTier } from '../../lib/engineMap';
import { isTwin } from '../../lib/heldTwins';
import { MIXED_TIER_NOTE, mixedTierAlternatives, nthState, placesOf } from '../../lib/targetSlots';
import { anyResistanceSlot, canAskTwo, placeName } from '../../lib/modGroups';
import { slotsOfTargets } from '../../lib/gearTrade';
import SolveProgress from './SolveProgress';
import { CancelledNote } from './CancelledNote';
import { AnyResistanceTarget, HowMany } from './AnyResistance';
import { FreeSlotNote, FreeSlotRows, OtherModsBox, withSpare } from './FreeSlots';
import { GearTradeLink } from './GearTradeLink';
import ItemOptions from './ItemOptions';
import ModPicker from './ModPicker';
import { PriceField } from './PriceField';
import RuneHint from './RuneHint';
import { TooManyChip } from './TooManyChip';
import { SaveWanted } from './WantedItems';
import { FOCUS_RING, selectCls } from './ui';
import type { ItemCraft } from './useItemCraft';

type Side = 'prefix' | 'suffix';
const SIDES: readonly { readonly side: Side; readonly label: string }[] = [
  { side: 'prefix', label: 'Prefix' }, { side: 'suffix', label: 'Suffix' },
];
const ICON = 'grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8';

const tierOption = (t: EngineMod['tiers'][number]): string => {
  const values = t.values.join(', ') || t.range;
  return values ? `${tierWords(t.display)} · ${values}` : tierWords(t.display);
};

/** One modifier asked for: its words, whether the item has it, the tier wanted, and ⋯ for an alternative. */
const TargetRow: React.FC<{ it: ItemCraft; target: TargetInput; mod: EngineMod; index: number }> = ({ it, target, mod, index }) => {
  const { level, heldTier, targetState, patchTarget, removeTargetMod, startAlternative } = it;
  const [open, setOpen] = useState(false);
  const menu = `target-choices-${target.modId}`;
  // Three states, not two. A modifier held below the tier asked for is worse than one that is not there:
  // the slot and family are taken and the roll has to come off first.
  const state = targetState(target);
  const held = heldTier.get(target.modId);
  const heldWords = held === undefined ? '' : held === 1 ? 'the best tier' : `tier ${held}`;
  const chosen = mod.tiers.find((t) => t.display === target.tierDisplay);
  const tone = state === 'have' ? 'border-good/50 bg-good/5' : state === 'reroll' ? 'border-bad/50 bg-bad/5' : 'border-border/60';
  return (
    <div data-state={state} className={`rounded-md border px-2 py-1 ${tone}`}>
      <div className="flex items-start gap-1">
        <span className="min-w-0 flex-1 break-words py-1 text-base whitespace-pre-line">{modTextAtTier(mod, target.tierDisplay)}</span>
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={menu}
          aria-label={`More choices for ${mod.text}`} className={`${ICON} ${FOCUS_RING}`}
        >
          <span aria-hidden="true">⋯</span>
        </button>
        <button
          type="button" onClick={() => removeTargetMod(target.modId)}
          aria-label={`Remove ${mod.text} from the target`} className={`${ICON} ${FOCUS_RING}`}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
        <SideTag side={mod.type} />
        <SourceTag source={mod.source} />
        {mod.source === 'alloy' && <Chip text="Alloy" />}
        <select
          className={`${selectCls} h-10 max-w-full min-w-0 sm:h-8`}
          value={target.tierDisplay}
          onChange={(e) => patchTarget(target.modId, Number(e.target.value))}
          aria-label={`Target tier for ${mod.text}`}
        >
          {/* What the item level cannot roll is not offered; the one already chosen stays, and is marked. */}
          {mod.tiers.filter((t) => t.ilvl <= level || t.display === target.tierDisplay).map((t) => (
            <option key={t.display} value={t.display}>{tierOption(t)}</option>
          ))}
        </select>
        {state === 'have' && <Chip text="on your item" tone="good" />}
        {state === 'reroll' && (
          <Chip text={`needs a better tier than yours`} tone="bad" tip={`Why a better tier for ${mod.text}`}>
            Your item has this at {heldWords}, below the tier you want. The plan has to take it off and roll the
            slot again, which costs more than an empty slot would.
          </Chip>
        )}
        {chosen !== undefined && chosen.ilvl > level && state !== 'have' && (
          <Chip text={`needs item level ${chosen.ilvl}`} tone="bad" />
        )}
      </div>
      <div id={menu} hidden={!open} className={open ? 'mt-1 border-t border-border pt-1' : 'hidden'}>
        {open && (
          <button
            type="button" onClick={() => { setOpen(false); startAlternative(index); }}
            className={`${FOCUS_RING} flex min-h-10 items-center text-sm underline underline-offset-4 sm:min-h-8`}
          >
            Or another modifier…
          </button>
        )}
      </div>
    </div>
  );
};

/** What is on the item and not yet asked for: one press keeps it, at the tier it is rolled. */
const Keep: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { itemMods, target, heldTier, blockFor, addTarget, copyItemToTarget, addingTo } = it;
  const named = target.flatMap((t) => it.modById.get(t.modId) ?? []);
  const left = itemMods.filter((m) => !named.some((n) => n.id === m.id || isTwin(n, m)));
  // While an alternative is being picked, a press here would join that slot without saying so.
  if (left.length === 0 || addingTo !== null) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">On your item</p>
        {target.length === 0 && left.length > 1 && (
          <Button variant="outline" size="sm" className="min-h-10 sm:min-h-8" onClick={copyItemToTarget}>Keep all</Button>
        )}
      </div>
      {left.map((m) => {
        const why = blockFor(m);
        const tier = heldTier.get(m.id) ?? 1;
        return (
          <div key={m.id}>
            <button
              type="button" disabled={why !== null} onClick={() => addTarget(m, tier)}
              aria-label={`Keep ${modTextAtTier(m, tier)}`}
              {...(why !== null ? { 'aria-describedby': `why-keep-${m.id}` } : {})}
              className={`${FOCUS_RING} flex min-h-10 w-full items-center gap-2 rounded-md border border-dashed border-border px-2 py-1 text-left text-sm hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <span className="shrink-0 font-semibold">Keep</span>
              <span className="min-w-0 flex-1 break-words whitespace-pre-line">{modTextAtTier(m, tier)}</span>
            </button>
            {why !== null && <p id={`why-keep-${m.id}`} className="text-xs text-muted-foreground">{why}</p>}
          </div>
        );
      })}
    </div>
  );
};

/** How the positions asked for stand against the item. A slot of alternatives is one position. */
const Tally: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const { targetSlots, target, targetState, spare } = it;
  // Only the places picked one by one: "Other modifiers are fine" speaks for itself.
  const freeSlots = spare.prefixes + spare.suffixes;
  const total = targetSlots.length + freeSlots;
  if (total === 0) return null;
  const per = placesOf(targetSlots, target).flatMap((place) => {
    const states = place.members.map((i) => targetState(target[i]!));
    return Array.from({ length: place.need }, (_, nth) => nthState(states, nth));
  });
  const n = (k: string): number => per.filter((x) => x === k).length;
  const parts = [
    n('have') > 0 ? `${n('have')} already on your item` : null,
    n('reroll') > 0 ? `${n('reroll')} to roll again` : null,
    n('add') > 0 ? `${n('add')} to add` : null,
    // A free slot is in none of the three: nothing has to be there.
    freeSlots > 0 ? `${freeSlots} free` : null,
  ].filter((x): x is string => x !== null);
  return (
    <p className="text-sm text-muted-foreground" data-tally="">
      <span>{`${total} modifier${total === 1 ? '' : 's'}: ${parts.join(' · ')}`}</span>
    </p>
  );
};

/** What the item should become, the options and the main button. */
const ItemFullPlan: React.FC<{ it: ItemCraft }> = ({ it }) => {
  const {
    engine, rates, baseId, level, freeSlots, addSpare, modById, addTarget, addAnyOf, addingTo, setAddingTo, spareBlock,
    targetable, perfect, desecratedTargets, blockFor, onItem, targetSlots, target, spare, setSpare, computing, heldTier, patchTarget, removeTargetMod, startAlternative, askTimes,
    another, setAnother, othersOk, allowOthers, canAllowOthers, progress, cancel, compute, blockedBy, tookMs, startedAt, capOf,
  } = it;
  const [picking, setPicking] = useState<Side | null>(null);
  const toggles = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const close = (side: Side) => { setPicking(null); toggles.current[side]?.focus(); };
  const offered = (() => {
    const all = [...targetable, ...perfect, ...desecratedTargets].filter((m) => !target.some((t) => t.modId === m.id));
    return { prefixes: all.filter((m) => m.type === 'prefix'), suffixes: all.filter((m) => m.type === 'suffix') };
  })();
  const slotsUsed = (side: Side): number =>
    targetSlots.filter((s) => s.type === side).length + (side === 'prefix' ? spare.prefixes : spare.suffixes);
  const joining = addingTo === null ? undefined : targetSlots.find((s) => s.id === addingTo);
  const joinedName = joining && placeName(joining, target, modById);

  return (
    <Card className="space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 aria-label="What it should become" className="flex items-center gap-1.5 text-base font-semibold">
          <span>What it should become</span>
          <InfoTip label="About the target">
            The <strong>final</strong> modifiers you want. {othersOk
              ? 'Anything else on your item may stay or go, whichever is cheaper.'
              : `Anything on your item that is not listed here counts as unwanted and is removed${freeSlots > 0 ? ', except for the free slots, which may keep one' : ''}.`}{' '}
            The plan keeps what you already have that is listed.
          </InfoTip>
        </h3>
        {/* The item as it stands in the list, before any solve: what it goes for, ready made. */}
        {engine && target.length > 0 && (
          <GearTradeLink
            data={engine.data} league={priceBasis(engine).league} baseId={baseId}
            slots={slotsOfTargets(target)} rarity="nonunique" label="the target item"
          />
        )}
      </div>
      <Tally it={it} />
      <Keep it={it} />
      {engine && target.length > 0 && (
        <RuneHint data={engine.data} baseId={baseId} targets={target} prices={engine.prices.currency} rates={rates} />
      )}
      {/* By SLOT: a slot with alternatives is one position on the item and has to read as one. */}
      {placesOf(targetSlots, target).map((slot) => {
        const key = slot.id === undefined ? `solo-${target[slot.members[0]!]!.modId}` : `slot-${slot.id}`;
        const rows = slot.members.map((i) => {
          const t = target[i]!;
          const mod = modById.get(t.modId);
          return mod ? <TargetRow key={t.modId} it={it} target={t} mod={mod} index={i} /> : null;
        });
        const picker = joining && slot.id === joining.id ? (
          <ModPicker
            key={`${baseId}-${joining.id}`} data={engine?.data} lists={offered} side={joining.type} level={level}
            blockFor={blockFor} onItem={onItem} oneSide onAdd={addTarget} onAddAnyOf={addAnyOf} onClose={() => setAddingTo(null)}
            intro={<p className="text-xs text-info">Pick one that would do as well as {joinedName}.</p>}
          />
        ) : null;
        if (slot.members.length === 1) return <div key={key} className="space-y-1.5">{rows}{picker}</div>;
        const box = (
          <div key={key} className="space-y-1.5 rounded-md border border-info/40 bg-info/5 p-1.5">
            <span className="flex items-center gap-1.5 px-0.5 text-xs font-semibold text-info">
              {canAskTwo(slot, target, modById)
                ? <HowMany need={slot.need} full={spareBlock(slot.type) !== null} words={['Any one of', 'Any two of']} onChange={(need) => askTimes(slot.id!, need)} className={`${selectCls} h-10 sm:h-8`} />
                : <span>Any one of</span>}
              <InfoTip label="About alternatives">
                An alternative slot is filled by whichever of its modifiers lands, so it never costs you a choice.
                It eases <strong>one</strong> slot, though: expect a bigger saving on a short target than on a full
                six-modifier one.
              </InfoTip>
            </span>
            {rows}
            {mixedTierAlternatives(slot, target, modById) && (
              /* A PLANNER note, not a game rule: the craft is legal and the answer identical. */
              <p className="px-0.5">
                <Chip text="mixed tiers: slower" tip="About mixed tiers">{MIXED_TIER_NOTE}</Chip>
              </p>
            )}
            {picker}
          </div>
        );
        // One row for the three resistances, unless the item holds one: which it is, and at what tier, is said on its own row.
        const three = anyResistanceSlot(slot, target, modById);
        if (!three || three.mods.some((m) => heldTier.has(m.id))) return box;
        const ids = three.mods.map((m) => m.id);
        return (
          <AnyResistanceTarget
            key={key} mods={three.mods} tier={three.tier} level={level} picker={picker}
            need={slot.need} full={spareBlock(slot.type) !== null} onNeed={(need) => askTimes(slot.id!, need)}
            onTier={(tier) => { for (const id of ids) patchTarget(id, tier); }} onRemove={() => removeTargetMod(...ids)}
            onAlternative={() => startAlternative(slot.members[0]!)}
          >
            {box}
          </AnyResistanceTarget>
        );
      })}
      <FreeSlotRows spare={spare} onRemove={(side) => setSpare(withSpare(spare, side, -1))} />
      {/* `fromWhite` is false: this tab plans from an item you hold, and its step planner can use a free slot. */}
      <FreeSlotNote spare={spare} fromWhite={false} />
      {canAllowOthers && <OtherModsBox checked={othersOk} onChange={allowOthers} fromWhite={false} />}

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
            <span className="font-normal text-muted-foreground">{`${slotsUsed(side)} of ${capOf(side)}`}</span>
          </button>
        ))}
      </div>
      {picking !== null && addingTo === null && (
        <ModPicker
          key={`${baseId}-${picking}`} data={engine?.data} lists={offered} side={picking} level={level}
          blockFor={blockFor} onItem={onItem}
          onAdd={(mod, tier) => { addTarget(mod, tier); close(picking); }}
          onAddAnyOf={(mods, tier) => { addAnyOf(mods, tier); close(picking); }}
          onClose={() => close(picking)}
          spare={othersOk ? undefined : { block: spareBlock(picking), onAdd: () => { addSpare(picking); close(picking); } }}
          full={spareBlock(picking) === null ? null
            : `${picking === 'prefix' ? 'Prefixes' : 'Suffixes'} are full: remove one to pick another.`}
        />
      )}

      <PriceField
        id="item-another" label="Another like it costs" value={another} placeholder="can’t buy one" onChange={setAnother}
        tip={<>
          <p>
            Type a price if you can buy more items like this one. The plan may then give this one up and start over on
            the next, and take risks an only item never should: a reforge that can lock in the wrong modifier.
          </p>
          <p>A plain white base can be cheaper still: the answer says what that costs too.</p>
        </>}
      />
      <ItemOptions it={it} />

      <div className="space-y-2">
        <TooManyChip named={new Set(target.map((t) => t.modId)).size} />
        <RunSpot className="flex flex-col gap-1">
          <RunButton onRun={compute} blocked={blockedBy !== null} running={computing}>Find the cheapest craft</RunButton>
          {blockedBy && <span className="text-center text-xs text-muted-foreground">{blockedBy}</span>}
        </RunSpot>
        {computing && <SolveProgress progress={progress} startedAt={startedAt} onCancel={cancel} />}
        {!computing && it.cancelled && <CancelledNote {...it.cancelled} />}
        {target.length > 0 && <SaveWanted wanted={it.wanted} className="w-full" />}
        {!computing && !it.cancelled && tookMs !== null && (
          <p className="text-center text-xs text-muted-foreground" role="status">
            <span>{`Last solve took ${(tookMs / 1000).toFixed(1)}s.`}</span>
          </p>
        )}
      </div>
    </Card>
  );
};

export default ItemFullPlan;
