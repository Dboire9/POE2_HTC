// Catalysts: quality on a Ring or an Amulet that an Omen of Catalysing Exaltation spends, all of it, to make the modifiers
// carrying the catalyst's tag likelier on the next Exalted Orb (the omen's own text).
//
// HOW MUCH LIKELIER IS PUBLISHED NOWHERE (`CATALYST_TIMES`), so every plan that plays one is marked as an estimate.

import type { PatchData } from './types.ts';
import { resolveMod } from './pool.ts';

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

/** The catalysts that make this modifier likelier: one for each tag it carries. */
export const catalystsFor = (tags: readonly string[]): CatalystTag[] => CATALYST_TAGS.filter((t) => tags.includes(t));

/** A pool's modifiers that carry each tag. A pool is one array for the life of its data, so each is read once. */
const taggedIn = new WeakMap<readonly string[], Map<CatalystTag, readonly string[]>>();

export function taggedOf(data: PatchData, pool: readonly string[], tag: CatalystTag): readonly string[] {
  let byTag = taggedIn.get(pool);
  if (byTag === undefined) taggedIn.set(pool, byTag = new Map<CatalystTag, readonly string[]>());
  let ids = byTag.get(tag);
  if (ids === undefined) byTag.set(tag, ids = pool.filter((id) => resolveMod(data, id).tags.includes(tag)));
  return ids;
}
