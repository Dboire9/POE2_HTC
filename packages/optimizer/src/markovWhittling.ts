// The OMEN OF WHITTLING's removal: "your next Chaos Orb will remove the lowest level modifier" — fractured mods never, ties
// uniform (a ruling, validation.md), a target as readily as junk.
//
// Where the levels are known the answer is certain. Where only a spread of levels is (inside one band of markovLevels.ts),
// "which is lowest" is an order statistic: mod m is removed with probability
//
//   Σ_v P(L_m = v) · E[ 1 / (1 + T) ; every other mod ≥ v ],   T = how many others sit exactly at v,
//
// the 1/(1+T) being the uniform tie. With each other mod j contributing (P(L_j > v) + P(L_j = v)·x) to a product polynomial,
// the expectation is that polynomial's integral over x ∈ [0, 1] — one product per level, a handful of mods each.
//
// Until 2026-12-26 this file also played the whole omen as such an average, with no level remembered. It failed its replay
// (validation.md, 2026-11-22) and is gone: markovWhittled.ts plays it over states that remember bands of levels.

import type { Mod } from '../../engine/src/types.ts';
import { CURRENCY_FLOOR } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { stepIsPriced } from './cost.ts';
import type { McAction } from './markovActionTypes.ts';
import { actionCostOf, allowsAction, pricedStepOf } from './markovActionTypes.ts';
import type { FlagCode, McState, McTarget, StateEncoder, StateKey } from './markovState.ts';
import { FLAG_NONE, bit, flagAlloySide, flagJunkSide, flaggedTarget, has, markSideOf, representative } from './markovState.ts';

/** One mod's level as a distribution: distinct levels ascending, and the chance of each (summing to 1). */
export interface LevelDist {
  readonly levels: readonly number[];
  readonly probs: readonly number[];
}

/** A distribution from (level, weight) pairs — duplicates summed, non-positive weights dropped. Empty input ⇒ undefined. */
export function levelDistOf(pairs: Iterable<readonly [number, number]>): LevelDist | undefined {
  const byLevel = new Map<number, number>();
  for (const [v, w] of pairs) if (w > 0) byLevel.set(v, (byLevel.get(v) ?? 0) + w);
  if (byLevel.size === 0) return undefined;
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  let total = 0;
  for (const w of byLevel.values()) total += w;
  return { levels, probs: levels.map((v) => byLevel.get(v)! / total) };
}

/** A group of `count` mods sharing one level distribution — junk on a side is the common case. */
export interface LevelGroup {
  readonly dist: LevelDist;
  readonly count: number;
}

/**
 * The chance that ONE member of each group is the mod an Omen of Whittling removes — the order statistic
 * in the header, ties split evenly. A group's members are interchangeable, so the group as a whole is
 * removed with `count` times its entry. With at least one mod the entries, so weighted, sum to 1.
 */
export function lowestOdds(groups: readonly LevelGroup[]): number[] {
  const live = groups.map((g) => g.count > 0);
  const levels = [...new Set(groups.flatMap((g, k) => (live[k] ? g.dist.levels : [])))].sort((a, b) => a - b);
  // Per group and level: P(L = v) and P(L > v).
  const at = groups.map((g) => {
    const eq = new Float64Array(levels.length);
    const above = new Float64Array(levels.length);
    let j = 0;
    for (let li = 0; li < levels.length; li++) {
      while (j < g.dist.levels.length && g.dist.levels[j]! < levels[li]!) j++;
      if (j < g.dist.levels.length && g.dist.levels[j] === levels[li]) eq[li] = g.dist.probs[j]!;
      let tail = 0;
      for (let t = g.dist.levels[j] === levels[li] ? j + 1 : j; t < g.dist.levels.length; t++) tail += g.dist.probs[t]!;
      above[li] = tail;
    }
    return { eq, above };
  });
  const out = groups.map(() => 0);
  const poly = new Float64Array(groups.reduce((n, g) => n + Math.max(0, g.count), 0) + 1);
  for (let li = 0; li < levels.length; li++) {
    for (let k = 0; k < groups.length; k++) {
      if (!live[k]) continue;
      const pk = at[k]!.eq[li]!;
      if (pk <= 0) continue;
      // Every other mod: the k-th group less the one being asked about.
      poly.fill(0);
      poly[0] = 1;
      let deg = 0;
      let dead = false;
      for (let h = 0; h < groups.length; h++) {
        const times = groups[h]!.count - (h === k ? 1 : 0);
        if (times <= 0) continue;
        const a = at[h]!.eq[li]!;
        const b = at[h]!.above[li]!;
        if (a + b <= 0) { dead = true; break; } // that mod sits below v for certain: v is never lowest
        for (let r = 0; r < times; r++) {
          for (let t = deg + 1; t >= 1; t--) poly[t] = poly[t]! * b + poly[t - 1]! * a;
          poly[0] = poly[0] * b;
          deg++;
        }
      }
      if (dead) continue;
      let integral = 0;
      for (let t = 0; t <= deg; t++) integral += poly[t]! / (t + 1);
      out[k] = out[k]! + pk * integral;
    }
  }
  return out;
}

/** (level, weight) of a mod's tiers from index `from` up to (not including) `to`, inside [0, item level]. */
function* tiersOf(mod: Mod, level: number, from: number, to: number = mod.tiers.length): Generator<readonly [number, number]> {
  for (let k = Math.max(0, from); k < Math.min(to, mod.tiers.length); k++) {
    const t = mod.tiers[k]!;
    if (t.ilvl <= level) yield [t.ilvl, t.weight];
  }
}

/**
 * A present position's level: its members' tiers at or above the one asked, by weight. A mod that carries
 * no roll weight (an Essence's, a Perfect Essence's) is forced rather than rolled, so it sits at the tier it
 * is forced at — or, with none named, evenly at any tier that satisfies it.
 *
 * Exported because the interchangeability test in markovSymmetry.ts must ask the same question: two
 * positions are swappable only if Whittling cannot tell them apart either.
 */
export function presentLevels(t: McTarget, level: number, forced?: number): LevelDist | undefined {
  const weighted = levelDistOf(t.mods.flatMap((m) => [...tiersOf(m.mod, level, m.minIndex)]));
  if (weighted) return weighted;
  if (forced !== undefined) {
    const tier = representative(t).tiers[forced];
    if (tier) return { levels: [tier.ilvl], probs: [1] };
  }
  return levelDistOf(t.mods.flatMap((m) => [...tiersOf(m.mod, level, m.minIndex)].map(([v]) => [v, 1] as const)))
    ?? levelDistOf(t.mods.map((m) => [m.mod.tiers[Math.min(m.minIndex, m.mod.tiers.length - 1)]?.ilvl ?? 0, 1] as const));
}

/**
 * A blocked position's level: one of its members below the tier asked, or one of its same-side siblings,
 * weighed as `addOutcomes` weighs a blocking roll (any − succ + the normal-pool siblings). A position only
 * a bone can block falls back on its carved siblings, then on its own tiers below the one asked, evenly.
 */
export function blockedLevels(t: McTarget, level: number, siblings: readonly Mod[] = []): LevelDist | undefined {
  const own = t.mods.flatMap((m) => [...tiersOf(m.mod, level, 0, m.minIndex)]);
  const sib = (src: (m: Mod) => boolean) => siblings.filter(src).flatMap((m) => [...tiersOf(m, level, 0)]);
  return levelDistOf([...own, ...sib((m) => m.source === 'normal')])
    ?? levelDistOf(sib((m) => m.source !== 'normal'))
    ?? levelDistOf(own.map(([v]) => [v, 1] as const))
    ?? levelDistOf(t.mods.map((m) => [m.mod.tiers[0]?.ilvl ?? 0, 1] as const));
}

/**
 * What the best-case omen removes, named by the player (`bestCase`, markovWhittled.ts): one junk mod
 * of a side (the bone's flagged one, or another), or one position — blocked, or a present obstacle. Never
 * a present target. No plan plays it: it only bounds what the real omen could save.
 */
export type WhittlingChoice =
  | { readonly junk: 'prefix' | 'suffix'; readonly flagged?: true }
  | { readonly position: number };

/**
 * The best case's choices from a state (docs/validation.md 2026-11-13), each with the mid-state
 * its removal leaves — the flag cleared exactly where `removeOutcomes` clears it: removing the flagged
 * junk or a flagged position frees the item, removing another junk mod does not. `bestCase` then adds as
 * a Chaos Orb does. The real omen removes by level with no choice and can take a target,
 * so no plan with it beats the best plan with these: what they save bounds what the omen could.
 */
export function ceilingChoices(
  s: McState, list: readonly McTarget[], encode: StateEncoder,
): { choice: WhittlingChoice; mid: StateKey }[] {
  const out: { choice: WhittlingChoice; mid: StateKey }[] = [];
  if (markSideOf(s) !== undefined) return out; // its next move is the bone (markovActions.ts)
  const flaggedIdx = flaggedTarget(s.flagged);
  const after = (i: number): FlagCode => (flaggedIdx === i ? FLAG_NONE : s.flagged);
  for (const side of ['prefix', 'suffix'] as const) {
    const count = side === 'prefix' ? s.jp : s.js;
    if (count <= 0) continue;
    const jp = side === 'prefix' ? s.jp - 1 : s.jp;
    const js = side === 'suffix' ? s.js - 1 : s.js;
    const flagged = s.flagged === flagJunkSide(side);
    if (flagged) out.push({ choice: { junk: side, flagged: true }, mid: encode(s.present, s.blocked, jp, js, FLAG_NONE, s.rarity) });
    if (!flagged || count > 1) out.push({ choice: { junk: side }, mid: encode(s.present, s.blocked, jp, js, s.flagged === flagAlloySide(side) ? FLAG_NONE : s.flagged, s.rarity) });
  }
  for (let i = 0; i < list.length; i++) {
    if (has(s.blocked, i)) {
      out.push({ choice: { position: i }, mid: encode(s.present, s.blocked & ~bit(i), s.jp, s.js, after(i), s.rarity) });
    } else if (has(s.present, i) && list[i]!.obstacle && !list[i]!.fractured) {
      out.push({ choice: { position: i }, mid: encode(s.present & ~bit(i), s.blocked, s.jp, s.js, after(i), s.rarity) });
    }
  }
  return out;
}

/**
 * The Chaos Orbs with the omen this player can play, cheapest strength first. Empty: the omen is no part of the craft.
 * A Greater or Perfect one needs an item of its minimum level: below it the game refuses the orb (the glossary, "Minimum
 * Modifier Level"). An added modifier is refused by itself there, but this orb REMOVES first, and a removal with nothing
 * to add after it read as a sure way to take the lowest modifier off (a level 30 ring's "exact" plan, 2026-12-31).
 * `side`: with an Omen of Erasure as well, which takes the lowest of that side (a ruling: `ChaosOmen`, probability.ts).
 */
export function whittles(prices: Prices, policy: CurrencyPolicy | undefined, level: number, side?: 'prefix' | 'suffix'): { readonly action: McAction; readonly cost: number; readonly floor: number }[] {
  return (['base', 'greater', 'perfect'] as const).flatMap((strength) => {
    const action: McAction = { currency: 'chaos', whittling: true, ...(side ? { side } : {}), ...(strength === 'base' ? {} : { strength }) };
    // The Exalted Orb's ladder: poe2db gives a Chaos Orb the same minimum levels (`chaosProbability` reads it too).
    const floor = CURRENCY_FLOOR.exalt[strength];
    return floor <= level && stepIsPriced(prices, pricedStepOf(action)) && allowsAction(policy, action)
      ? [{ action, cost: actionCostOf(prices, action), floor }] : [];
  });
}
