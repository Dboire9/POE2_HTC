// Pure, I/O-free indexing of already-parsed patch JSON into a PatchData snapshot. Kept separate from
// loadPatch.ts (which touches node:fs) so the browser/worker can build a snapshot without pulling any
// Node builtins into the bundle.

import { changedLimits } from './item.ts';
import type { ItemBase, Mod, PatchData, SlotBases } from './types.ts';

export interface ModsFile { readonly patch: string; readonly mods: Mod[]; }
export interface BasesFile {
  readonly patch: string;
  /** A row can name bases that roll its modifiers but hold another number of them; each becomes a row (`slotRows`). */
  readonly items: (ItemBase & { readonly slotBases?: readonly SlotBases[] })[];
  /** Old base id -> the id that replaced it (written by `tools/refresh/refresh.mjs` from `patch.mjs`). */
  readonly renamedBases?: Readonly<Record<string, string>>;
}

/** A base row's id, from its parent's and what a Rare one holds: `Amulets_p4s2`. */
export const slotRowId = (parent: string, l: { readonly prefixes: number; readonly suffixes: number }): string =>
  `${parent}_p${l.prefixes}s${l.suffixes}`;

/**
 * The rows for the bases whose own text changes how many modifiers they hold — a Dusk Amulet, a Tenebrous Ring.
 * They roll what the parent rolls, so they SHARE its pools (the same modifier ids, nothing copied into the data).
 */
const slotRows = (parent: ItemBase, slots: readonly SlotBases[]): ItemBase[] => slots.map(({ names, change }) => {
  const limits = changedLimits(change);
  return { ...parent, id: slotRowId(parent.id, limits), name: names.join(', '), bases: names, limits };
});

/** Build a PatchData snapshot from already-parsed JSON (no I/O — usable in browser/worker too). */
export function indexPatch(modsFile: ModsFile, basesFile: BasesFile): PatchData {
  if (modsFile.patch !== basesFile.patch) {
    throw new Error(`mixed-patch data: mods=${modsFile.patch} bases=${basesFile.patch}`);
  }
  const mods = new Map<string, Mod>();
  for (const m of modsFile.mods) mods.set(m.id, m);
  const bases = new Map<string, ItemBase>();
  for (const { slotBases, ...b } of basesFile.items) for (const row of [b, ...slotRows(b, slotBases ?? [])]) bases.set(row.id, row);
  const renamed = basesFile.renamedBases;
  return {
    patch: modsFile.patch, mods, bases,
    ...(renamed && Object.keys(renamed).length > 0 ? { renamedBases: new Map(Object.entries(renamed)) } : {}),
  };
}
