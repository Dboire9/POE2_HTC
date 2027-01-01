// The Fracturing Orb on one real item: whether it takes the orb, and the chance the orb locks a given modifier.
// The rule and its source are in docs/engineering-notes.md, "The Fracturing Orb". The true cost plays the same rule on
// its own states (markovFracture.ts).

import type { ItemState, PatchData, PlacedMod } from './types.ts';
import { resolveMod } from './pool.ts';

/** The orb refuses an item with fewer modifiers it could lock. */
export const FRACTURE_MIN_MODS = 4;

/** What the orb picks among: every modifier no bone placed. */
export function fracturable(data: PatchData, item: ItemState): readonly PlacedMod[] {
  return [...item.prefixes, ...item.suffixes].filter((p) => p.desecrated !== true && resolveMod(data, p.modId).source !== 'desecrated');
}

/** Why the orb can't lock `modId`, the item's own reasons first. */
export type FractureRefusal = 'rarity' | 'fractured' | 'too-few' | 'not-held' | 'desecrated';

export function fractureRefusal(data: PatchData, item: ItemState, modId: string): FractureRefusal | undefined {
  if (item.rarity !== 'rare') return 'rarity';
  const placed = [...item.prefixes, ...item.suffixes];
  if (placed.some((p) => p.fractured === true)) return 'fractured';
  if (!placed.some((p) => p.modId === modId)) return 'not-held';
  const open = fracturable(data, item);
  if (!open.some((p) => p.modId === modId)) return 'desecrated';
  return open.length < FRACTURE_MIN_MODS ? 'too-few' : undefined;
}

/** The chance one orb locks `modId`: even among the modifiers it can lock, 0 where the game refuses it. */
export function fractureProbability(data: PatchData, item: ItemState, modId: string): number {
  return fractureRefusal(data, item, modId) === undefined ? 1 / fracturable(data, item).length : 0;
}
