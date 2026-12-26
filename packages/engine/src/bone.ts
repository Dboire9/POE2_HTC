// What a bone offers: three modifiers, dealt together. No single draw stands for them.
//
//   1. Using the bone settles the SIDE. The omens say so: Sinistral Necromancy acts on the "Desecration attempt", Abyssal
//      Echoes on the reveal, so its fresh three are of the same side. With room on both, each is taken as even.
//   2. One of the three is desecrated wherever that side has a desecrated modifier the item can take. Each of the
//      other two is one 8% of the time (`BONE_CARVED_CHANCE`), otherwise an ordinary modifier, by weight.
//   3. No modifier is offered twice.
//
// WHERE IT COMES FROM. The 8% was read in the game's files by a player on a data-mining channel. Krakenbul, of the Prohibited
// Library Discord, then counted 200 bones on a bow of item level 65 with one prefix open (2026-12-26): 170 offers with one
// desecrated modifier, 30 with two, none with none or three; the eight desecrated ones equally often, the ordinary ones by
// their weights, never the same one twice. 40 bones on an empty helmet, which has no desecrated prefix, showed 22
// (2026-08-24): 23 with the sides even.
// NOT CONFIRMED: that the sides are even, and that every kind of bone has the 8%. docs/validation.md, "What a bone offers".
//
// A bone with a BOSS omen is not modelled here (`desecrationBossAnySideProbability`): all three are taken as that boss's.

import { excluded, itemFamilies, modTierWeight } from './pool.ts';
import { prefixesFull, suffixesFull } from './item.ts';
import type { AffixType, ItemBase, ItemState, Mod, PatchData } from './types.ts';

/** How often each of the other two offers is a desecrated modifier. */
export const BONE_CARVED_CHANCE = 0.08;

/** What a bone can deal on one side. */
export interface BonePool {
  /** Ordinary modifiers with the weight they are drawn by. */
  readonly ordinary: readonly { readonly mod: Mod; readonly weight: number }[];
  /** Desecrated modifiers, each as likely as the next. */
  readonly carved: readonly Mod[];
}

/** The two sides of a bone, those with room and something to offer. */
export type BonePools = { readonly [S in AffixType]?: BonePool };

/** What a bone can deal, given the families on the item and the sides it may land on. */
export function bonePools(
  data: PatchData, pools: ItemBase['pools'], level: number, floor: number, occupied: ReadonlySet<string>,
  open: Readonly<Record<AffixType, boolean>>,
): BonePools {
  const out: { [S in AffixType]?: BonePool } = {};
  for (const side of ['prefix', 'suffix'] as const) {
    if (!open[side]) continue;
    const at = side === 'prefix' ? 'prefixes' : 'suffixes';
    const free = (ids: readonly string[]): Mod[] => ids.flatMap((id) => {
      const mod = data.mods.get(id);
      return mod === undefined || excluded(mod, occupied) ? [] : [mod];
    });
    const ordinary = free(pools.normal[at]).map((mod) => ({ mod, weight: modTierWeight(mod, floor, level) })).filter((m) => m.weight > 0);
    // A desecrated modifier has one tier, at item level 65; the item must reach it.
    const carved = free(pools.desecrated[at]).filter((mod) => (mod.tiers[0]?.ilvl ?? Infinity) <= level);
    if (ordinary.length + carved.length > 0) out[side] = { ordinary, carved };
  }
  return out;
}

/** P(0, 1, 2, 3 of the three are desecrated), on a side with this many desecrated modifiers to offer. */
export function carvedCounts(available: number): readonly [number, number, number, number] {
  const c = BONE_CARVED_CHANCE;
  if (available === 0) return [1, 0, 0, 0];
  if (available === 1) return [0, 1, 0, 0];
  const none = (1 - c) ** 2;
  return available === 2 ? [0, none, 1 - none, 0] : [0, none, 2 * c * (1 - c), c * c];
}

/** P(the entry at `i` is among `draws` drawn by weight, none twice). */
function drawnAmong(weights: readonly number[], i: number, draws: number): number {
  const go = (left: number, total: number, out: readonly number[]): number => {
    if (left === 0 || total <= 0) return 0;
    let p = weights[i]! / total;
    if (left > 1) {
      for (let a = 0; a < weights.length; a++) {
        if (a !== i && !out.includes(a)) p += (weights[a]! / total) * go(left - 1, total - weights[a]!, [...out, a]);
      }
    }
    return p;
  };
  return Math.min(1, go(draws, weights.reduce((s, w) => s + w, 0), []));
}

export interface BoneOptions {
  /** The bone's minimum modifier level: 40 for an Ancient one. */
  readonly floor?: number;
  /** The tier wanted, or better. Default any. */
  readonly minTierIndex?: number;
  /** A Necromancy omen's one side. */
  readonly constrainTo?: AffixType;
  /** An Omen of Abyssal Echoes: the three thrown back once when `modId` is not among them. */
  readonly reroll?: boolean;
}

/** P(a bone with no boss omen offers this modifier). The caller checks that the item takes a bone at all. */
export function boneOffers(data: PatchData, item: ItemState, modId: string, opts: BoneOptions = {}): number {
  const mod = data.mods.get(modId);
  if (!mod) return 0;
  const floor = opts.floor ?? 0;
  const pools = bonePools(data, item.base.pools, item.level, floor, itemFamilies(data, item), {
    prefix: opts.constrainTo !== 'suffix' && !prefixesFull(item),
    suffix: opts.constrainTo !== 'prefix' && !suffixesFull(item),
  });
  const pool = pools[mod.type];
  if (!pool) return 0;
  const counts = carvedCounts(pool.carved.length);
  let p = 0;
  if (pool.carved.some((m) => m.id === modId)) {
    if ((opts.minTierIndex ?? 0) > 0) return 0; // it has one tier
    counts.forEach((c, k) => { p += (c * k) / pool.carved.length; });
  } else {
    const at = pool.ordinary.findIndex((m) => m.mod.id === modId);
    if (at < 0) return 0;
    const weights = pool.ordinary.map((m) => m.weight);
    counts.forEach((c, k) => { if (c > 0) p += c * drawnAmong(weights, at, 3 - k); });
    p *= modTierWeight(mod, floor, item.level, opts.minTierIndex ?? 0) / weights[at]!;
  }
  const seen = opts.reroll ? 1 - (1 - p) ** 2 : p; // the fresh three are of the same side
  return seen / (pools.prefix && pools.suffix ? 2 : 1);
}
