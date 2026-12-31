// ESSENCE TWINS — a rolled target can also be met by the Essence that gives the same modifier.
//
// The data keeps an essence's modifier apart from the rolled one: `Rings/Essence_FireResistance`
// beside `Rings/FireResistance`, the same stat with tiers that ARE rolled tiers (Greater Essence of
// Insulation is exactly the rolled T3, 31–35). A target names the rolled mod, so until this existed no
// planner would ever force it with an Essence — "Fire Resistance T3" could only be rolled, even where
// a Greater Essence guarantees it for a fraction of the rolls (measured 2026-11-13: the four example
// crafts 72–94% cheaper with the essence allowed; docs/validation.md).
//
// A twin is offered as an ALTERNATIVE in the target's own slot: "this rolled mod, or its essence". That
// is the slot machinery every planner already has (slots.ts), so nothing new solves it. Two things keep
// it from being an ordinary alternative, and both live here so the planners cannot disagree on them:
//
//   - A twin is a CRAFTED modifier: it spends the item's one, and an Essence puts it there, not a roll. So it
//     is a separate position, never merged with the rolled mod, though the two share a family and an item
//     holds one or the other.
//   - A PERFECT Essence can be a twin too (`perfectTwinOf`, 2026-12-31): six modifiers, all from one Essence, and Exposure
//     Effect. It goes on a Rare, so a held one can use it as well.
//   - Nobody asked for it. A twin that does not fit the model is dropped (`fitTwins`), never a reason to
//     refuse the craft — and at most one ever lands, since a regular Essence needs a Magic item and
//     leaves it Rare.

import type { ItemBase, Mod, PatchData } from '../../engine/src/types.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { essenceRivals, isEssenceMod } from '../../engine/src/probability.ts';
import type { TierTarget } from './optimize.ts';
import { MAX_POSITIONS, resolveSiblings } from './markovSiblings.ts';
import type { ResolvedCandidate } from './markovSymmetry.ts';
import { mergeSlots } from './markovSymmetry.ts';
import { slotIndexGroups } from './slots.ts';

export { MAX_POSITIONS };

const sameRanges = (a: Mod['tiers'][number], b: Mod['tiers'][number]): boolean =>
  JSON.stringify(a.ranges) === JSON.stringify(b.ranges);

/**
 * The regular-essence mod, and the lowest essence level, that give `mod` at tier `minIndex` or better —
 * or undefined when no essence does.
 *
 * A level counts only when its ranges ARE a rolled tier's ranges at or above the one asked: the data
 * builds essence tiers out of rolled ones (Insulation's three levels are the rolled 11–15, 21–25 and
 * 31–35), so equality is exact where it holds and a near miss is not guessed at. Body Armour's Greater
 * Essence of the Body (100–119) is a rolled tier, but below a T3 of 175–189, so it is no twin there.
 * Which level to BUY at or above the one returned is `cheapestEssenceLevel`'s choice (cost.ts), as for
 * any essence target.
 */
export function essenceTwinOf(
  data: PatchData, base: ItemBase, mod: Mod, minIndex: number, itemLevel: number,
  /** Can this essence, at this level, be bought — priced and not excluded? Absent ⇒ every level can. */
  available: (modId: string, tierName: string) => boolean = () => true,
): { modId: string; minTierIndex: number } | undefined {
  if (mod.source !== 'normal' || !mod.family) return undefined;
  const pool = mod.type === 'prefix' ? base.pools.essence.prefixes : base.pools.essence.suffixes;
  for (const id of pool) {
    const e = resolveMod(data, id);
    if (e.source !== 'essence' || e.family !== mod.family || e.type !== mod.type) continue;
    for (let k = 0; k < e.tiers.length; k++) {
      const tier = e.tiers[k]!;
      const j = mod.tiers.findIndex((r) => sameRanges(r, tier));
      if (j < minIndex) continue;
      // Any level from here up gives the tier asked; offer the twin only if one of them can be bought —
      // at or under the item's level, priced, and not excluded.
      const buyable = e.tiers.slice(k).some((t) => t.ilvl <= itemLevel && available(e.id, t.name));
      return buyable ? { modId: e.id, minTierIndex: k } : undefined;
    }
  }
  return undefined;
}

/**
 * The rolled tier a Perfect Essence's modifier is worth, as an index into `rolled`: the one with its very ranges, else the best
 * whose lowest rolls it always reaches (Exposure Effect, 40-50 against a T2 of 25-40 and a T1 of 41-55, is a T2 "or better").
 * -1 where it is under them all.
 */
export function rolledTierOf(rolled: Mod, forced: Mod): number {
  const own = forced.tiers[0];
  if (!own) return -1;
  const same = rolled.tiers.findIndex((r) => sameRanges(r, own));
  if (same >= 0) return same;
  const reaches = (r: Mod['tiers'][number]): boolean => r.ranges.length > 0 && r.ranges.length === own.ranges.length
    && r.ranges.every(([least], k) => least !== undefined && (own.ranges[k]![0] ?? -Infinity) >= least);
  return rolled.tiers.reduce((best, r, k) => (reaches(r) ? k : best), -1);
}

/** The Perfect Essence's modifier that gives `mod` at tier `minIndex` or better, on an item of this level. Same words, same side. */
export function perfectTwinOf(
  data: PatchData, base: ItemBase, mod: Mod, minIndex: number, itemLevel: number, available: (modId: string) => boolean = () => true,
): { modId: string; minTierIndex: number } | undefined {
  if (mod.source !== 'normal') return undefined;
  const id = (mod.type === 'prefix' ? base.pools.essence.prefixes : base.pools.essence.suffixes).find((x) => {
    const e = resolveMod(data, x);
    return e.source === 'perfect_essence' && e.type === mod.type && e.family === mod.family && e.text === mod.text
      && rolledTierOf(mod, e) >= minIndex && (e.tiers[0]?.ilvl ?? Infinity) <= itemLevel
      // One that picks its modifier at random, or leaves it fractured, does not stand for a roll.
      && e.fractures !== true && essenceRivals(data, base.pools.essence, e).length === 0 && available(x);
  });
  return id === undefined ? undefined : { modId: id, minTierIndex: 0 };
}

/**
 * `targets` with each rolled target's essence twin added to its slot.
 *
 * Nothing is added to a craft that can spend no crafted modifier on a twin: one whose slots already
 * need as many crafted mods as the base holds (an Essence or Perfect Essence the player named), and one
 * holding a crafted mod already. A slot that names an Essence among its alternatives still gets the twins
 * of its rolled ones: refusing them made an added alternative cost MORE (a Bow's Physical Damage T4, 31.79
 * ex alone and 39.12 ex with an Essence offered beside it, 2026-12-22). Targets keep their order; twins follow, and an unslotted
 * target is given a slot id so its twin can share it.
 */
export function withEssenceTwins(
  data: PatchData, base: ItemBase, targets: readonly TierTarget[], itemLevel: number, craftedCap: number,
  available?: (modId: string, tierName: string) => boolean,
): TierTarget[] {
  return withTwins(data, targets, craftedCap, (mod, minIndex) => essenceTwinOf(data, base, mod, minIndex, itemLevel, available));
}

/** …and with each one's Perfect Essence twin: the same offer, on an item that can be Rare already. */
export function withPerfectTwins(
  data: PatchData, base: ItemBase, targets: readonly TierTarget[], itemLevel: number, craftedCap: number, available?: (modId: string) => boolean,
): TierTarget[] {
  return withTwins(data, targets, craftedCap, (mod, minIndex) => perfectTwinOf(data, base, mod, minIndex, itemLevel, available));
}

function withTwins(
  data: PatchData, targets: readonly TierTarget[], craftedCap: number,
  twinOf: (mod: Mod, minIndex: number) => { modId: string; minTierIndex: number } | undefined,
): TierTarget[] {
  const groups = slotIndexGroups(targets);
  const crafted = (i: number): boolean => isEssenceMod(resolveMod(data, targets[i]!.modId));
  const craftedOnly = groups.filter((g) => g.every(crafted)).length;
  if (craftedOnly >= craftedCap) return [...targets];
  let next = Math.max(-1, ...targets.map((t) => t.slot ?? -1)) + 1;
  const out: TierTarget[] = targets.map((t) => (t.slot === undefined ? { ...t, slot: next++ } : t));
  const twins: TierTarget[] = [];
  for (const g of groups) {
    const slot = out[g[0]!]!.slot!;
    const seen = new Set(g.map((i) => targets[i]!.modId));
    for (const i of g) {
      const t = targets[i]!;
      const twin = twinOf(resolveMod(data, t.modId), t.minTierIndex ?? 0);
      if (!twin || seen.has(twin.modId)) continue;
      seen.add(twin.modId);
      twins.push({ ...twin, slot, essenceTwin: true });
    }
  }
  return [...out, ...twins];
}

/** A slot's roll weight at its asked tiers — how often a roll lands it; the smaller, the more a twin saves. */
function rollWeight(cands: readonly ResolvedCandidate[], members: readonly number[], level: number): number {
  let w = 0;
  for (const i of members) {
    const c = cands[i]!;
    if (c.twin || c.mod.source !== 'normal') continue;
    c.mod.tiers.forEach((t, j) => { if (j >= c.minIndex && t.ilvl <= level) w += t.weight; });
  }
  return w;
}

/**
 * Keep the twins that fit the model — rarest roll first — and drop the rest.
 *
 * The named targets and their siblings take the positions they need regardless (`resolveSiblings`; a
 * twin's family is its rolled mod's, so it adds no sibling and this count does not depend on which stay). What is
 * left of `MAX_POSITIONS`, and of the candidate cap, goes to twins in order of how rare the roll they
 * replace is. A list with no twins comes back as given.
 */
export function fitTwins(
  data: PatchData, pools: ItemBase['pools'], level: number,
  targets: readonly TierTarget[], cands: readonly ResolvedCandidate[], desecratable: boolean,
): { targets: TierTarget[]; cands: ResolvedCandidate[] } {
  const isTwin = targets.map((t) => t.essenceTwin === true);
  if (!isTwin.some(Boolean)) return { targets: [...targets], cands: [...cands] };
  const named = targets.map((_, i) => i).filter((i) => !isTwin[i]);
  const namedTargets = named.map((i) => targets[i]!);
  const namedCands = named.map((i) => cands[i]!);
  const positions = resolveSiblings(
    data, pools, mergeSlots(namedCands, slotIndexGroups(namedTargets)).targets, desecratable, [], [], false,
  ).list.length;
  const room = Math.max(0, Math.min(MAX_POSITIONS - positions, MAX_POSITIONS - namedCands.length));
  const groups = slotIndexGroups(targets);
  const groupOf = new Map<number, readonly number[]>();
  for (const g of groups) for (const i of g) groupOf.set(i, g);
  const ranked = targets.map((_, i) => i).filter((i) => isTwin[i])
    .map((i) => ({ i, w: rollWeight(cands, groupOf.get(i)!, level) }))
    .sort((a, b) => a.w - b.w || a.i - b.i)
    .slice(0, room)
    .map((x) => x.i);
  const keep = new Set(ranked);
  const idx = targets.map((_, i) => i).filter((i) => !isTwin[i] || keep.has(i));
  return { targets: idx.map((i) => targets[i]!), cands: idx.map((i) => cands[i]!) };
}
