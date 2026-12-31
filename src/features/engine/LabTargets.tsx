import React, { useState } from 'react';
import { priceBasis, type EngineMod, type TargetInput } from '../../lib/engine';
import { MIXED_TIER_NOTE, mixedTierAlternatives, placesOf } from '../../lib/targetSlots';
import { anyResistanceSlot, canAskTwo } from '../../lib/modGroups';
import { modTextAtTier } from '../../lib/engineMap';
import { slotsOfTargets } from '../../lib/gearTrade';
import { AnyResistanceTarget, HowMany } from './AnyResistance';
import { FreeSlotNote, FreeSlotRows, OtherModsBox, withSpare } from './FreeSlots';
import { GearTradeLink } from './GearTradeLink';
import RuneHint from './RuneHint';
import { Chip } from '../../components/ui/chip';
import { InfoTip } from '../../components/ui/info-tip';
import { SideTag, SourceTag, tierWords } from '../../components/ui/tags';
import { FOCUS_RING, selectCls } from './ui';
import type { LabCraft } from './useLabCraft';

const ICON = 'grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent sm:h-8 sm:w-8';
const CHOICE = 'flex min-h-10 items-center gap-2 text-sm sm:min-h-8';

/** A tier as the row's select words it, with the values it rolls. */
function tierOption(mod: EngineMod, t: EngineMod['tiers'][number]): string {
  const essence = /^(Lesser|Greater) Essence of/.exec(t.name)?.[1];
  const head = mod.source === 'essence' ? `${essence ?? 'Normal'} Essence` : tierWords(t.display);
  const values = t.values.join(', ') || t.range;
  return values ? `${head} · ${values}` : head;
}

/** What a mark on a row means, once, on the first row that carries it. */
const SourceHelp: React.FC<{ source: 'essence' | 'desecrated'; bossTargetable: boolean }> = ({ source, bossTargetable }) =>
  source === 'essence' ? (
    <InfoTip label="About essence-only mods">
      Essence-only modifiers can only be applied by an essence (on a Magic item, turning it Rare). The level you
      pick fixes the value, its item-level gate, and the essence’s price — so the target must also include at
      least one rollable modifier for the essence to land on.
    </InfoTip>
  ) : (
    <>
      <InfoTip label="About desecrated mods">
        <p>
          Desecrated modifiers are added by a Desecration. A bone offers <strong>three</strong> modifiers and you
          keep one — you can’t decline, so if all three are bad you still take one.
        </p>
        {bossTargetable ? (
          <p>With the boss omen that targets this modifier, all three are that boss’s and all different. Each is taken
            as equally likely, because their weights are unknown.</p>
        ) : (
          <p>The boss omens are <strong>Weapon or Jewellery only</strong>, so on this base the draw can’t be
            narrowed — and it isn’t over desecrated modifiers alone, since <strong>ordinary modifiers sit in the
            same pool</strong>. On a Body Armour the desecrated modifier you asked for turns up in the offer about
            {' '}<strong>1 time in 45</strong>; you are only stuck with a desecrated modifier you didn’t want when
            all three are, about 1 in 3,300.</p>
        )}
      </InfoTip>
      {/* The omen's odds are an approximation: a disclosure, so a chip, not only the ⓘ. */}
      {bossTargetable && (
        <Chip text="approximate" tip="Why approximate" tone="info">
          With the boss omen, each of that boss’s modifiers is taken as equally likely to be offered; the weights
          are unknown, so this is an approximation.
        </Chip>
      )}
    </>
  );

/** One chosen modifier: its words, what it is, the tier asked for, and ⋯ for the rest. */
const TargetRow: React.FC<{
  lab: LabCraft; target: TargetInput; mod: EngineMod; index: number; help: boolean;
}> = ({ lab, target, mod, index, help }) => {
  const {
    level, fractured, pinned, pinEffect, budget, craftFound, regularEssenceUsed, bossTargetable,
    patchTarget, toggleFractured, togglePinned, removeTarget, startAlternative,
  } = lab;
  const [open, setOpen] = useState(false);
  const menu = `choices-${target.modId}`;
  const isFractured = fractured.has(mod.id);
  const isPinned = pinned.has(mod.id);
  // Only a rollable modifier can be pre-carved on the base. Locking a new one is blocked while an essence
  // is in the craft (incompatible starts); an already-locked one can still be unlocked.
  const canFracture = mod.source === 'normal';
  const lockBlocked = !isFractured && regularEssenceUsed;
  // "Must have" only bites in the budget search: offered with a Budget, and while it is on.
  const mustOffered = isPinned || (budget.trim() !== '' && !craftFound);
  const chosen = mod.tiers.find((t) => t.display === target.tierDisplay);
  const outOfReach = chosen !== undefined && chosen.ilvl > level;
  return (
    <div className={`rounded-md border px-2 py-1 ${isFractured ? 'border-good/50 bg-good/5' : 'border-border/60'}`}>
      <div className="flex items-start gap-1">
        <span className="min-w-0 flex-1 break-words py-1 text-base whitespace-pre-line">{modTextAtTier(mod, target.tierDisplay)}</span>
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={menu}
          aria-label={`More choices for ${mod.text}`} className={`${ICON} ${FOCUS_RING}`}
        >
          <span aria-hidden="true">⋯</span>
        </button>
        <button
          type="button" onClick={() => removeTarget(mod.id)}
          aria-label={`Remove ${mod.text} from the target`} className={`${ICON} ${FOCUS_RING}`}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
        <SideTag side={mod.type} />
        <SourceTag source={mod.source} />
        {help && (mod.source === 'essence' || mod.source === 'desecrated') && (
          <SourceHelp source={mod.source} bossTargetable={bossTargetable} />
        )}
        <select
          className={`${selectCls} h-10 max-w-full min-w-0 sm:h-8`}
          value={target.tierDisplay}
          disabled={isFractured}
          onChange={(e) => patchTarget(mod.id, { tierDisplay: Number(e.target.value) })}
          aria-label={`${mod.source === 'essence' ? 'Essence level' : 'Target tier'} for ${mod.text}`}
        >
          {/* What the item level cannot roll is not offered; the one already chosen stays, and is marked. */}
          {mod.tiers.filter((t) => t.ilvl <= level || t.display === target.tierDisplay).map((t) => (
            <option key={t.display} value={t.display}>{tierOption(mod, t)}</option>
          ))}
        </select>
        {isFractured && <Chip text="fractured" tone="good" />}
        {isPinned && !isFractured && <Chip text="must have" />}
        {outOfReach && <Chip text={`needs item level ${chosen.ilvl}`} tone="bad" />}
      </div>
      <div id={menu} hidden={!open} className={open ? 'mt-1 border-t border-border pt-1' : 'hidden'}>
        {open && (
          <>
            {(canFracture || isFractured) && (
              <div>
                <span className="flex items-center gap-1.5">
                  <label className={CHOICE}>
                    <input
                      type="checkbox" checked={isFractured} disabled={lockBlocked}
                      onChange={() => toggleFractured(mod.id)} className="h-4 w-4 accent-primary"
                      aria-label={`Already fractured on my base: ${mod.text}`}
                      {...(lockBlocked ? { 'aria-describedby': `why-fracture-${mod.id}` } : {})}
                    />
                    <span>Already fractured on my base</span>
                  </label>
                  <InfoTip label="About fractured mods">
                    Fractured modifiers are already carved on the base: the plan starts from a Rare holding them
                    and rolls the rest around them. They’re never rerolled, and an Annulment or Chaos can’t hit
                    them.
                  </InfoTip>
                </span>
                {lockBlocked && (
                  <p id={`why-fracture-${mod.id}`} className="pb-1 text-xs text-muted-foreground">
                    Can’t fracture with an essence in the craft — an essence needs a Magic start, a fracture
                    forces a Rare
                  </p>
                )}
              </div>
            )}
            {mustOffered && (
              <div>
                <span className="flex items-center gap-1.5">
                  <label className={CHOICE}>
                    <input
                      type="checkbox" checked={isPinned || isFractured} disabled={isFractured}
                      onChange={() => togglePinned(mod.id)} className="h-4 w-4 accent-primary"
                      aria-label={`Must have (for the budget): ${mod.text}`}
                    />
                    <span>Must have (for the budget)</span>
                  </label>
                  {/* The TRADE-OFF, not just the mechanic: pinning everything leaves the budget search
                      nothing to try. */}
                  <InfoTip label="About must have">
                    <p>Must have: {pinEffect}.</p>
                    <p>Given a budget, the search relaxes, swaps or drops the other modifiers to find something
                      you can afford — so mark only what you’d never trade away. Mark them all and there’s
                      nothing left for it to search.</p>
                  </InfoTip>
                </span>
                {isFractured && (
                  <p className="pb-1 text-xs text-muted-foreground">A fractured modifier is already locked, so it’s never relaxed</p>
                )}
              </div>
            )}
            <button
              type="button" onClick={() => { setOpen(false); startAlternative(index); }}
              className={`${FOCUS_RING} ${CHOICE} underline underline-offset-4`}
            >
              Or another modifier…
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/** The item being aimed at, one row per modifier, a slot of alternatives grouped as "any one of". */
const LabTargets: React.FC<{ lab: LabCraft; alternativePicker?: React.ReactNode }> = ({ lab, alternativePicker }) => {
  const {
    targets, slots, engine, baseId, addingTo, modById, fractured, spare, setSpare, essenceFractureConflict,
    desecratedUsed, normalTargets, craftFound, othersOk, allowOthers, canAllowOthers,
    level, pinned, patchTarget, removeTarget, startAlternative, askTimes, spareBlock,
  } = lab;
  // The first row of each kind carries the explanation: the same ⓘ twice is two buttons with one name.
  const firstOf = (source: EngineMod['source']) => targets.find((t) => modById.get(t.modId)?.source === source)?.modId;
  const helped = new Set([firstOf('essence'), firstOf('desecrated')]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-semibold">Modifiers you want</h3>
          {/* Only before the first pick: after it the player has used both words. */}
          {targets.length === 0 && (
            <InfoTip label="What prefix and suffix mean">
              Every modifier is one or the other, and an item has a set number of places for each. These two lists
              keep them apart.
            </InfoTip>
          )}
        </div>
        {/* The item as it stands in the list, before any solve: what it goes for, ready made. Not for a
            craft counted in what drops — a starter recipe is the weapon a player makes without trading. */}
        {engine && targets.length > 0 && !craftFound && (
          <GearTradeLink
            data={engine.data} league={priceBasis(engine).league} baseId={baseId}
            slots={slotsOfTargets(targets)} rarity="nonunique" label="the target item"
          />
        )}
      </div>
      {/* Two "gain as extra" targets are already legal — different families — so this unlocks
          nothing; it says what a rune would make of them, which nobody would otherwise think of. */}
      {engine && targets.length > 0 && (
        <RuneHint
          data={engine.data} baseId={baseId} targets={targets}
          prices={engine.prices.currency} rates={priceBasis(engine).rates}
        />
      )}
      {/* Rendered by SLOT, not by target: a slot with alternatives is one position on the item and has to
          read as one, or a three-way choice looks like three modifiers you must all get. */}
      {placesOf(slots, targets).map((slot) => {
        const key = slot.id === undefined ? `solo-${targets[slot.members[0]!]!.modId}` : `slot-${slot.id}`;
        const rows = slot.members.map((i) => {
          const t = targets[i]!;
          const mod = modById.get(t.modId);
          return mod ? <TargetRow key={t.modId} lab={lab} target={t} mod={mod} index={i} help={helped.has(t.modId)} /> : null;
        });
        const picker = slot.id !== undefined && slot.id === addingTo ? alternativePicker : null;
        if (slot.members.length === 1) return <div key={key} className="space-y-1.5">{rows}{picker}</div>;
        const box = (
          <div key={key} className="space-y-1.5 rounded-md border border-info/40 bg-info/5 p-1.5">
            <span className="flex items-center gap-1.5 px-0.5 text-xs font-semibold text-info">
              {canAskTwo(slot, targets, modById)
                ? <HowMany need={slot.need} full={spareBlock(slot.type) !== null} words={['Any one of', 'Any two of']} onChange={(need) => askTimes(slot.id!, need)} className={`${selectCls} h-10 sm:h-8`} />
                : <span>Any one of</span>}
              {/* Answered honestly: an alternative eases ONE slot, so a target with six of them gains far
                  less than a small one (a three-way slot took a 4-slot Wand 62% cheaper, a 6-slot one 23%). */}
              <InfoTip label="About alternatives">
                An alternative slot is filled by whichever of its modifiers lands, so it never costs you a
                choice. It eases <strong>one</strong> slot, though — expect a bigger saving on a short target than
                on a full six-modifier one.
              </InfoTip>
            </span>
            {rows}
            {mixedTierAlternatives(slot, targets, modById) && (
              /* A PLANNER note, not a game rule: the craft is legal and the answer identical. */
              <p className="px-0.5">
                <Chip text="mixed tiers: slower" tip="About mixed tiers">{MIXED_TIER_NOTE}</Chip>
              </p>
            )}
            {picker}
          </div>
        );
        // One row for the three resistances, unless one of them carries a mark of its own.
        const three = anyResistanceSlot(slot, targets, modById);
        if (!three || three.mods.some((m) => fractured.has(m.id) || pinned.has(m.id))) return box;
        const ids = three.mods.map((m) => m.id);
        return (
          <AnyResistanceTarget
            key={key} mods={three.mods} tier={three.tier} level={level} picker={picker}
            need={slot.need} full={spareBlock(slot.type) !== null} onNeed={(need) => askTimes(slot.id!, need)}
            onTier={(tierDisplay) => { for (const id of ids) patchTarget(id, { tierDisplay }); }} onRemove={() => removeTarget(...ids)}
            onAlternative={() => startAlternative(slot.members[0]!)}
          >
            {box}
          </AnyResistanceTarget>
        );
      })}
      {/* Last, because a free slot is what you have NOT decided. */}
      <FreeSlotRows spare={spare} onRemove={(side) => setSpare(withSpare(spare, side, -1))} />
      {/* Its second half compares the step-by-step plans with the average cost: neither is drawn
          for a craft counted in what drops, so it says only what a free slot is. */}
      <FreeSlotNote spare={spare} fromWhite={fractured.size === 0 && !craftFound} />
      {canAllowOthers && <OtherModsBox checked={othersOk} onChange={allowOthers} fromWhite={fractured.size === 0} />}
      {essenceFractureConflict && (
        <p className="rounded-md border border-bad/50 bg-bad/10 px-2 py-1.5 text-xs text-bad">
          <span>
            ⚠ Can’t be planned: a regular <strong>essence</strong> needs a <strong>Magic</strong> item, a
            {' '}<strong>fractured</strong> modifier makes it start <strong>Rare</strong>. Untick “Already fractured
            on my base” under ⋯, or remove the essence-only modifier.{' '}
          </span>
          <InfoTip label="How to end up fractured">
            To end up with a fractured modifier, craft the item from white first, then fracture it — that last step
            doesn’t change this plan’s odds.
          </InfoTip>
        </p>
      )}
      {desecratedUsed && normalTargets < 3 && fractured.size === 0 && (
        // Said on screen because the search comes back empty without it: the player acts on it now.
        <p className="text-xs text-muted-foreground">
          <span>
            Include <strong>3 rollable modifiers</strong> (or start from an item): from scratch, a Desecration needs
            a Rare first.{' '}
          </span>
          <InfoTip label="Why three rollable mods">
            Otherwise this search comes back empty. (In game you could instead roll three throwaway modifiers and
            annul them off; the planner doesn’t look for that.)
          </InfoTip>
        </p>
      )}
    </div>
  );
};

export default LabTargets;
