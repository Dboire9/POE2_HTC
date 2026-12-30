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
// With a BOSS omen the side is settled the same way, among the sides where that boss has a modifier the item can take, and
// all three are that boss's, each as likely, none twice: a player filmed eight reveals under an Omen of the Blackblooded,
// 24 offers, all Kurgal's, no hand with a repeat (2026-12-28). Fewer than three left: those are what it shows.

import { excluded, itemFamilies, modTierWeight } from './pool.ts';
import { prefixesFull, suffixesFull } from './item.ts';
import { carvedInReach, desecrationOmenForMod, type DesecrationBossOmen } from './probability.ts';
import type { AffixType, ItemBase, ItemState, Mod, PatchData } from './types.ts';

/**
 * THE MARK OF THE ABYSSAL LORD (Perfect Essence of the Abyss, prefix or suffix). "Desecrating an item with the Mark of the
 * Abyssal Lord modifier always removes that modifier, replacing it with an Unrevealed Desecrated modifier of a higher tier"
 * (poe2db). What "higher" means is published nowhere: the maintainer's rule (2026-12-28) is that modifiers under 40% of the
 * item level are left out, on five reveals at item level 78 to 80 (15 offers, none lower, 32 to 79; TODO 52).
 * NOT CONFIRMED: the rule at a low item level. Taken as read: "replacing it" puts the three on the Mark's own side.
 */
export const isAbyssalMark = (mod: Mod): boolean => mod.family === 'EssenceAbyss';
export const MARK_FLOOR_SHARE = 0.4;
/** The lowest modifier level a bone on the Mark offers. */
export const markBoneFloor = (level: number): number => MARK_FLOOR_SHARE * level;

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

/** What a bone can deal, given the families on the item and the sides it may land on. A boss omen leaves only that boss's. */
export function bonePools(
  data: PatchData, pools: ItemBase['pools'], level: number, floor: number, occupied: ReadonlySet<string>,
  open: Readonly<Record<AffixType, boolean>>, boss?: DesecrationBossOmen,
): BonePools {
  const out: { [S in AffixType]?: BonePool } = {};
  for (const side of ['prefix', 'suffix'] as const) {
    if (!open[side]) continue;
    const at = side === 'prefix' ? 'prefixes' : 'suffixes';
    const free = (ids: readonly string[]): Mod[] => ids.flatMap((id) => {
      const mod = data.mods.get(id);
      return mod === undefined || excluded(mod, occupied) ? [] : [mod];
    });
    const ordinary = boss !== undefined ? [] : free(pools.normal[at]).map((mod) => ({ mod, weight: modTierWeight(mod, floor, level) })).filter((m) => m.weight > 0);
    const carved = free(pools.desecrated[at])
      .filter((mod) => carvedInReach(mod, level) && (boss === undefined || desecrationOmenForMod(mod) === boss));
    if (ordinary.length + carved.length > 0) out[side] = { ordinary, carved };
  }
  return out;
}

/** P(0, 1, 2, 3 of the three are desecrated), on a side with this many desecrated modifiers to offer. All of them with a boss omen. */
export function carvedCounts(available: number, boss = false): readonly [number, number, number, number] {
  if (boss) return available === 0 ? [1, 0, 0, 0] : available === 1 ? [0, 1, 0, 0] : available === 2 ? [0, 0, 1, 0] : [0, 0, 0, 1];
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
  /** A boss omen: only that boss's modifiers. The caller checks that the base takes one (`bossOmenAllowed`). */
  readonly boss?: DesecrationBossOmen;
  /** An Omen of Abyssal Echoes: the three thrown back once when `modId` is not among them. */
  readonly reroll?: boolean;
}

/** What an item's open sides offer, built once per item: a list tries every omen and both bones on the same one. */
const built = new WeakMap<PatchData, WeakMap<ItemState, Map<string, BonePools>>>();
function poolsOn(data: PatchData, item: ItemState, floor: number, boss: DesecrationBossOmen | undefined): BonePools {
  let items = built.get(data);
  if (items === undefined) built.set(data, items = new WeakMap());
  let byBone = items.get(item);
  if (byBone === undefined) items.set(item, byBone = new Map<string, BonePools>());
  const key = `${floor}${boss ?? ''}`;
  let pools = byBone.get(key);
  if (pools === undefined) {
    byBone.set(key, pools = bonePools(data, item.base.pools, item.level, floor, itemFamilies(data, item),
      { prefix: !prefixesFull(item), suffix: !suffixesFull(item) }, boss));
  }
  return pools;
}

/** P(a bone offers this modifier). The caller checks that the item takes a bone at all. */
export function boneOffers(data: PatchData, item: ItemState, modId: string, opts: BoneOptions = {}): number {
  const mod = data.mods.get(modId);
  if (!mod) return 0;
  const floor = opts.floor ?? 0;
  if (opts.constrainTo !== undefined && opts.constrainTo !== mod.type) return 0;
  const pools = poolsOn(data, item, floor, opts.boss);
  const pool = pools[mod.type];
  if (!pool) return 0;
  const counts = carvedCounts(pool.carved.length, opts.boss !== undefined);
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
  return seen / (opts.constrainTo === undefined && pools.prefix && pools.suffix ? 2 : 1);
}
