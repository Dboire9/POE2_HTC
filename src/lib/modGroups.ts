// "Any elemental resistance" as one choice (TODO 53): a shortcut for the three modifiers, asked for as alternatives of one place.
//
// Nothing below the picker knows of it. The craft names Fire, Cold and Lightning in one slot at one tier, as a player could by
// hand, so the planners, a saved craft and a share link read it as they always did. Chaos Resistance is left out on purpose:
// its tiers roll other values, so "tier 3 or better" would not ask the same of it.
//
// "Any two" is the same choice in two slots (`placesOf`, targetSlots.ts): the solver knows one modifier cannot fill both.

import type { EngineMod, TargetInput } from './engineTypes.ts';
import { modFamilies } from './engineTypes.ts';
import type { Place, Slot } from './targetSlots.ts';

export const ANY_RESISTANCE = 'Any elemental resistance';
export const TWO_RESISTANCES = 'Any two elemental resistances';
export const ANY_RESISTANCE_NAMES = 'Fire, Cold or Lightning';
const FAMILIES = ['FireResistance', 'ColdResistance', 'LightningResistance'];

/** The three rolled resistances of a list, in the order the label names them — or null where one is missing. */
export function anyResistanceIn(list: readonly EngineMod[]): readonly EngineMod[] | null {
  const found = FAMILIES.map((f) => list.find((m) => m.source === 'normal' && modFamilies(m).join() === f));
  return found.every((m) => m !== undefined) ? found : null;
}

/** Whether these modifiers are the three, Essences of them included. */
export const areElementalResistances = (mods: readonly { readonly family: string }[]): boolean =>
  FAMILIES.every((f) => mods.some((m) => m.family === f)) && mods.every((m) => FAMILIES.includes(m.family));

/** The tiers one choice for the three can ask for: a tier's item level is the highest of the three, its values said where they agree. */
export function sharedTiers(mods: readonly EngineMod[]): { readonly display: number; readonly ilvl: number; readonly values: string }[] {
  return mods[0]!.tiers.flatMap((t) => {
    const same = mods.map((m) => m.tiers.find((x) => x.display === t.display));
    if (!same.every((x) => x !== undefined)) return [];
    const words = same.map((x) => x.values.join(', ') || x.range || '');
    return [{ display: t.display, ilvl: Math.max(...same.map((x) => x.ilvl)), values: words.every((w) => w === words[0]) ? words[0]! : '' }];
  });
}

/** The three as one place of the target, when a slot is exactly them at one tier — or null. */
export function anyResistanceSlot(
  slot: Slot, targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>,
): { readonly mods: readonly EngineMod[]; readonly tier: number } | null {
  if (slot.members.length !== FAMILIES.length) return null;
  const asked = slot.members.map((i) => targets[i]!);
  const mods = anyResistanceIn(asked.flatMap((t) => modById.get(t.modId) ?? []));
  const tier = asked[0]!.tierDisplay;
  return mods && asked.every((t) => t.tierDisplay === tier) ? { mods, tier } : null;
}

/** Whether "any two" is on offer for a place: the resistances, which every item that rolls one can hold two of, and wherever it is asked already. */
export const canAskTwo = (place: Place, targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>): boolean =>
  place.id !== undefined && (place.need > 1 || areElementalResistances(place.members.flatMap((i) => modById.get(targets[i]!.modId) ?? [])));

/** What a place of the target is called when another modifier is being picked beside it. */
export const placeName = (slot: Slot, targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>): string | undefined =>
  (anyResistanceSlot(slot, targets, modById) ? ANY_RESISTANCE : modById.get(targets[slot.members[0]!]!.modId)?.text);
