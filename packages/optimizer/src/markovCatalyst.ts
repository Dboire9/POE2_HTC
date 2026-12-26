// The true-cost solve's CATALYSED EXALT: fill a Ring's or an Amulet's quality with one kind of catalyst, then use an
// Exalted Orb under an Omen of Catalysing Exaltation, which spends all of that quality to make modifiers with the
// catalyst's tag likelier (the omen's own text).
//
// HOW MUCH LIKELIER IS PUBLISHED NOWHERE (`CATALYST_TIMES`), so every plan that plays one is marked as an estimate.
//
// One move, not two: the omen spends all the quality on the next Exalt, so catalysts are put on just before it.
//
// NEVER BESIDE ANOTHER EXALTATION OMEN: nothing read says two of them work on one Exalt (TODO 42), so a Sinistral or
// Dextral Exaltation is a move of its own.

import type { Mod, PatchData } from '../../engine/src/types.ts';
import { modTierWeight, poolTotalWeight, resolveMod } from '../../engine/src/pool.ts';
import type { McTarget } from './markovState.ts';
import { has } from './markovState.ts';

/** A catalyst's tag, as a modifier's `tags` spells it. The Refined ones are for Jewels and in no plan. */
export const CATALYST_TAGS = [
  'life', 'mana', 'defences', 'physical', 'fire', 'cold', 'lightning', 'chaos', 'attack', 'caster', 'speed', 'attribute', 'minion',
] as const;
export type CatalystTag = typeof CATALYST_TAGS[number];

/**
 * How many times likelier 20% quality makes a modifier with the catalyst's tag: a JUDGEMENT, not data. A player's video
 * counted ×4 over a few hundred rings; Craft of Exile's calculator is reported to use ×5. The lower of the two, so a plan
 * never looks cheaper than either says.
 */
export const CATALYST_TIMES = 4;

/** The bases a catalyst goes on ("modifiers on a ring or amulet", each catalyst's own text). */
export const takesCatalysts = (category: string): boolean => category === 'Rings' || category === 'Amulets';

export interface CatalystWeights {
  /** What `tag` adds to one position's weight at `floor`: filling it, and occupying it at any tier. */
  readonly extraOf: (t: McTarget, floor: number) => { readonly succ: number; readonly any: number };
  /** …to a position's siblings, those an Exalt can roll (markovSiblings.ts). */
  readonly extraOfSiblings: (siblings: readonly Mod[] | undefined, floor: number) => number;
  /** …and to a whole pool's. */
  readonly extraOfPool: (ids: readonly string[], floor: number, occ: ReadonlySet<string>) => number;
}

export function catalystWeights(data: PatchData, level: number, tag: CatalystTag, times: number): CatalystWeights {
  const tagged = (m: Mod): boolean => m.tags.includes(tag);
  const more = times - 1;
  const taggedOf = new Map<readonly string[], readonly string[]>();
  return {
    extraOf: (t, floor) => {
      let succ = 0;
      let any = 0;
      for (const m of t.mods) if (tagged(m.mod)) {
        succ += modTierWeight(m.mod, floor, level, m.minIndex);
        any += modTierWeight(m.mod, floor, level);
      }
      return { succ: more * succ, any: more * any };
    },
    extraOfSiblings: (siblings, floor) => more * (siblings ?? [])
      .reduce((w, m) => (m.source === 'normal' && tagged(m) ? w + modTierWeight(m, floor, level) : w), 0),
    extraOfPool: (ids, floor, occ) => {
      let own = taggedOf.get(ids);
      if (own === undefined) taggedOf.set(ids, own = ids.filter((id) => tagged(resolveMod(data, id))));
      return more * poolTotalWeight(data, own, floor, level, occ);
    },
  };
}

/**
 * The tags worth a catalyst from here: one carried by a modifier that is still wanted and has room to land. Not one whose
 * slot another choice already fills, nor one on a full side: there the tag only makes something unwanted likelier.
 */
export function usefulTags(
  offered: readonly CatalystTag[], list: readonly McTarget[], slotMasks: readonly number[], present: number, blocked: number,
  room: { readonly prefix: boolean; readonly suffix: boolean },
): CatalystTag[] {
  if (offered.length === 0) return [];
  let wanted = 0;
  for (const slot of slotMasks) if ((slot & present) === 0) wanted |= slot;
  wanted &= ~blocked;
  return offered.filter((tag) => list.some((t, i) => has(wanted, i) && room[t.type]
    && t.mods.some((m) => m.mod.source === 'normal' && m.mod.tags.includes(tag))));
}
