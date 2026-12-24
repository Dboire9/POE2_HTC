// WHICH ODDS ARE ESTIMATES. poe2db had not published every weight for the game's 1.0.0 data, so
// tools/refresh/infer_weights.mjs fills the gaps (from Craft of Exile, the patch notes, 0.5.0, other weapon
// classes) and marks them:
// `Tier.weightSource` on each tier, `Mod.weightsAssumed` on the mod, `ItemBase.weightsAssumed` on the base.
// A real poe2db weight carries none of these, and replaces an inferred one on the next data refresh.
//
// WHAT THE APP NEEDS TO KNOW. Not only "is my target inferred": an add's odds are
// weight(target) / total(pool), and the total counts EVERY mod the base can roll. One inferred weight
// anywhere in the pool therefore moves every target's odds, which is why the answer is per base, with the
// targets named separately so the screen can say which ones are the estimates themselves.
//
// Pure: reads the snapshot the engine already holds, no I/O.

import { essenceRivals } from './probability.ts';
import type { Mod, PatchData } from './types.ts';

export interface AssumedWeights {
  /**
   * The base's pools include at least one inferred weight, so EVERY add's odds on it are estimates.
   * False for a base whose weights are all poe2db's.
   */
  readonly poolAssumed: boolean;
  /** The given targets whose weight is an INFERENCE (a number with a source), in the order given. */
  readonly assumedTargets: readonly string[];
  /**
   * The given targets kept at poe2db's placeholder 1 because nothing could be inferred
   * (`placeholder:no-counterpart`): their weight is UNKNOWN, so a cost computed from it is not meaningful.
   * Disjoint from `assumedTargets`.
   */
  readonly unknownTargets: readonly string[];
  /** Every distinct `weightSource` in the base's pools, sorted: why the odds are estimates. */
  readonly sources: readonly string[];
  /** How many mods in the base's pools carry an inferred weight. */
  readonly assumedMods: number;
  /** True when a tier was kept at poe2db's placeholder 1 because nothing could be inferred. */
  readonly hasPlaceholder: boolean;
}

const NONE: AssumedWeights = Object.freeze({
  poolAssumed: false, assumedTargets: [], unknownTargets: [], sources: [], assumedMods: 0, hasPlaceholder: false,
});

/** Tier-level tags of one mod. */
function sourcesOf(mod: Mod): string[] {
  const out: string[] = [];
  for (const t of mod.tiers) if (t.weightSource && !out.includes(t.weightSource)) out.push(t.weightSource);
  return out;
}

/**
 * How many attributes an Essence chooses between, where one of these targets can come from an Essence that picks
 * at random (Essence of the Infinite) — named itself, or as the Essence of the same rolled attribute. 0 when none
 * can. The game publishes no weights for the pick, so the app counts each as equally likely and says so.
 */
export function attributePickFor(data: PatchData, baseId: string, targetModIds: readonly string[]): number {
  const pool = data.bases.get(baseId)?.pools.essence;
  if (!pool) return 0;
  const families = new Set(targetModIds.map((id) => data.mods.get(id)?.family).filter(Boolean));
  let most = 0;
  for (const id of [...pool.prefixes, ...pool.suffixes]) {
    const mod = data.mods.get(id);
    if (!mod?.family || !families.has(mod.family)) continue;
    const rivals = essenceRivals(data, pool, mod).length;
    if (rivals > 0) most = Math.max(most, rivals + 1);
  }
  return most;
}

/** A mod with a tier kept at the placeholder: its weight is unknown, not estimated. */
export function modUnknown(data: PatchData, modId: string): boolean {
  return data.mods.get(modId)?.tiers.some((t) => t.weightSource?.startsWith('placeholder:')) === true;
}

/** Whether one mod's weights are (partly) not poe2db's. */
export function modAssumed(data: PatchData, modId: string): boolean {
  const mod = data.mods.get(modId);
  return mod != null && (mod.weightsAssumed === true || mod.tiers.some((t) => t.weightSource != null));
}

/**
 * Whether the odds of a craft on `baseId` rest on inferred weights.
 *
 * Reads the mods (the base's own `weightsAssumed` flag is honoured too, so a snapshot carrying only the
 * flag still answers true). Looks at the normal, desecrated and essence pools — what a craft rolls from;
 * rune-granted pools are merged into `normal` by `withRunes` before the planners see them.
 * An unknown base answers "nothing assumed".
 */
export function assumedWeightsFor(data: PatchData, baseId: string, targetModIds: readonly string[] = []): AssumedWeights {
  const base = data.bases.get(baseId);
  if (!base) return NONE;
  const sources = new Set<string>();
  let assumedMods = 0;
  for (const pool of [base.pools.normal, base.pools.desecrated, base.pools.essence]) {
    for (const id of [...pool.prefixes, ...pool.suffixes]) {
      const mod = data.mods.get(id);
      if (!mod) continue;
      const s = sourcesOf(mod);
      if (s.length > 0 || mod.weightsAssumed === true) {
        assumedMods++;
        for (const x of s) sources.add(x);
      }
    }
  }
  const sorted = [...sources].sort();
  return {
    poolAssumed: base.weightsAssumed === true || assumedMods > 0,
    assumedTargets: targetModIds.filter((id) => modAssumed(data, id) && !modUnknown(data, id)),
    unknownTargets: targetModIds.filter((id) => modUnknown(data, id)),
    sources: sorted,
    assumedMods,
    hasPlaceholder: sorted.some((x) => x.startsWith('placeholder:')),
  };
}
