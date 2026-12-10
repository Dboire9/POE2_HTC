// Tiny synthetic crafts for the ladder planner's tests: a base with only the mods a test names, one price
// sheet, and the hand-computed fixture of docs/ladder-design.md section 9. Synthetic on purpose — an exact-cost
// assertion must not move with the live price sheet, and the arithmetic has to be checkable by hand.

import type { ItemBase, ItemState, Mod, PatchData } from '../../../engine/src/types.ts';
import type { Prices } from '../cost.ts';
import type { TierTarget } from '../optimize.ts';

export interface MiniMod {
  readonly id: string;
  readonly type: 'prefix' | 'suffix';
  /** One weight per tier, worst first; every tier is rollable at any floor (ilvl 1) unless `ilvls` says otherwise. */
  readonly weights: readonly number[];
  readonly ilvls?: readonly number[];
}

export interface MiniCraft {
  readonly data: PatchData;
  readonly base: ItemBase;
  readonly prices: Prices;
  /** A held Rare carrying the named mods at the named tier index (default: the top tier). */
  readonly held: (mods?: readonly { id: string; tier?: number }[]) => ItemState;
}

export function miniCraft(
  mods: readonly MiniMod[], limits: { prefixes: number; suffixes: number }, prices: Prices,
): MiniCraft {
  const mk = (m: MiniMod): Mod => ({
    id: m.id, source: 'normal', type: m.type, family: m.id, tags: [], text: m.id,
    tiers: m.weights.map((weight, i) => ({ name: `${m.id}-t${i}`, ilvl: m.ilvls?.[i] ?? 1, weight, ranges: [] })),
  });
  const base: ItemBase = {
    id: 'MiniBase', name: 'MiniBase', category: 'Mini', limits: { ...limits, crafted: 1 },
    pools: {
      normal: {
        prefixes: mods.filter((m) => m.type === 'prefix').map((m) => m.id),
        suffixes: mods.filter((m) => m.type === 'suffix').map((m) => m.id),
      },
      desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
    },
  };
  const data: PatchData = { patch: 'mini', mods: new Map(mods.map((m) => [m.id, mk(m)])), bases: new Map([[base.id, base]]) };
  const held = (have: readonly { id: string; tier?: number }[] = []): ItemState => {
    const placed = have.map((h) => {
      const mod = data.mods.get(h.id)!;
      return { mod, placed: { modId: h.id, tierName: mod.tiers[h.tier ?? mod.tiers.length - 1]!.name } };
    });
    return {
      base, level: 100, rarity: 'rare',
      prefixes: placed.filter((p) => p.mod.type === 'prefix').map((p) => p.placed),
      suffixes: placed.filter((p) => p.mod.type === 'suffix').map((p) => p.placed),
    };
  };
  return { data, base, prices, held };
}

/** Exalt 1, Annulment 1, Chaos 2; a side Annulment costs its omen on top. */
export const sheet = (omen = 2, extra: Prices['currency'] = {}): Prices => ({
  currency: { exalt: 1, annul: 1, chaos: 2, ...extra },
  omens: { OmenofSinistralAnnulment: omen, OmenofDextralAnnulment: omen },
});

/** Design section 9.1: targets A (prefix, weight 1) and B (suffix, 1); the only junk is J (prefix, 2). */
export const workedExample = (prefixes: number, omen = 2): MiniCraft =>
  miniCraft(
    [{ id: 'A', type: 'prefix', weights: [1] }, { id: 'J', type: 'prefix', weights: [2] }, { id: 'B', type: 'suffix', weights: [1] }],
    { prefixes, suffixes: 1 }, sheet(omen),
  );

export const AB: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
