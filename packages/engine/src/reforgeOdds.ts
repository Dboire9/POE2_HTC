// What a Forgemark reveal can put on an item, and how often it lands what a player wants — the whole
// distribution, where `forgemarkProbability` (probability.ts) answers for named targets. Same rules, same pool
// functions: a reveal is one draw per mark onto the item without the marked modifiers, from the normal pool at
// the grade's floor, never repeating a family, on whichever side still has room.
//
// EXACT, not independent draws: the draws are walked one mark at a time, and branches that reach the same state
// are merged. Only the families taken, the side counts and the number of wanted landings decide what follows, so
// that is the whole state — six marks on the widest pool stay quick enough to answer as the player ticks.

import { forgemarkRefusal, revealedOnto, type ForgemarkRefusal } from './probability.ts';
import { familiesOf, itemFamilies, modTierWeight, resolveMod } from './pool.ts';
import { prefixCount, slotLimitsOf, suffixCount } from './item.ts';
import { FORGEMARK_FLOOR } from './types.ts';
import type { AffixType, CurrencyTier, ItemState, PatchData } from './types.ts';

/** A modifier the player would keep, at tier index `minTierIndex` or better (0 or absent: any tier). */
export interface ReforgeWant {
  readonly modId: string;
  readonly minTierIndex?: number;
}

export interface ReforgeOutcome {
  readonly modId: string;
  readonly side: AffixType;
  /** The chance this modifier is on the finished item, revealed by one of the marks. */
  readonly chance: number;
  /** Each tier that can land, worst first, with its share of `chance`. */
  readonly tiers: readonly { readonly index: number; readonly chance: number }[];
}

export type ReforgeOdds =
  | { readonly refusal: ForgemarkRefusal | 'nothing-rolls' }
  | {
    readonly refusal?: undefined;
    /** Every modifier that can be revealed, likeliest first. */
    readonly landing: readonly ReforgeOutcome[];
    /** Every mark lands on a wanted modifier at its tier. */
    readonly all: number;
    readonly atLeastOne: number;
    /** `distribution[k]`: the chance exactly `k` marks land on wanted ones (length: marks + 1). */
    readonly distribution: readonly number[];
  };

/** Families are bits of one number, in two halves so the bit tests stay inside 32 bits. */
const HALF = 26;

export function reforgeOdds(
  data: PatchData, item: ItemState, marks: readonly string[], wanted: readonly ReforgeWant[],
  tier: CurrencyTier = 'base',
): ReforgeOdds {
  const refusal = forgemarkRefusal(data, item, marks, tier);
  if (refusal !== undefined) return { refusal };

  const from = revealedOnto(item, marks);
  const held = itemFamilies(data, from);
  const floor = FORGEMARK_FLOOR[tier];
  const cap = item.level;
  const limits = slotLimitsOf(item);
  const want = new Map(wanted.map((w) => [w.modId, w.minTierIndex ?? 0]));
  const bits = new Map<string, number>();

  const side = (ids: readonly string[], sd: AffixType) => ids.flatMap((id) => {
    const mod = resolveMod(data, id);
    const w = modTierWeight(mod, floor, cap);
    const families = familiesOf(mod);
    if (w <= 0 || families.some((f) => held.has(f))) return [];
    let lo = 0;
    let hi = 0;
    for (const f of families) {
      let k = bits.get(f);
      if (k === undefined) { k = bits.size; bits.set(f, k); }
      if (k < HALF) lo |= 1 << k;
      else hi |= 1 << (k - HALF);
    }
    const min = want.get(id);
    const good = min === undefined ? 0 : modTierWeight(mod, floor, cap, min);
    return [{ mod, side: sd, lo, hi, w, good }];
  });
  const pool = [
    ...side(item.base.pools.normal.prefixes, 'prefix'),
    ...side(item.base.pools.normal.suffixes, 'suffix'),
  ];
  if (pool.length === 0) return { refusal: 'nothing-rolls' };
  if (bits.size > 2 * HALF) throw new Error(`reforgeOdds: ${bits.size} families, more than the state holds`);

  // state: (prefixes drawn, wanted landed) → families taken → probability
  let layer = new Map<number, Map<number, number>>([[0, new Map([[0, 1]])]]);
  const landed = new Float64Array(pool.length);
  const distribution = new Array<number>(marks.length + 1).fill(0);
  const SPLIT = 1 << HALF;
  for (let drawn = 0; drawn < marks.length; drawn++) {
    const next = new Map<number, Map<number, number>>();
    const push = (slot: number, mask: number, p: number): void => {
      let m = next.get(slot);
      if (!m) { m = new Map(); next.set(slot, m); }
      m.set(mask, (m.get(mask) ?? 0) + p);
    };
    for (const [slot, states] of layer) {
      const added = slot >> 4;
      const hits = slot & 15;
      const prefixOpen = prefixCount(from) + added < limits.prefixes;
      const suffixOpen = suffixCount(from) + (drawn - added) < limits.suffixes;
      for (const [mask, p] of states) {
        const lo = mask % SPLIT;
        const hi = (mask - lo) / SPLIT;
        let total = 0;
        for (const x of pool) {
          if ((x.side === 'prefix' ? prefixOpen : suffixOpen) && (x.lo & lo) === 0 && (x.hi & hi) === 0) total += x.w;
        }
        // Nothing left to draw: the branch ends here with what it has.
        if (total === 0) { distribution[hits]! += p; continue; }
        for (let i = 0; i < pool.length; i++) {
          const x = pool[i]!;
          if (!(x.side === 'prefix' ? prefixOpen : suffixOpen) || (x.lo & lo) !== 0 || (x.hi & hi) !== 0) continue;
          const q = (p * x.w) / total;
          landed[i]! += q;
          const after = (added + (x.side === 'prefix' ? 1 : 0)) * 16;
          const taken = (lo | x.lo) + (hi | x.hi) * SPLIT;
          // A wanted modifier counts on its at-or-above-tier weight; the rest of it takes the family all the same.
          if (x.good > 0) push(after + hits + 1, taken, q * (x.good / x.w));
          if (x.good < x.w) push(after + hits, taken, q * (1 - x.good / x.w));
        }
      }
    }
    layer = next;
  }
  for (const [slot, states] of layer) for (const p of states.values()) distribution[slot & 15]! += p;

  const landing = pool.map((x, i): ReforgeOutcome => {
    const chance = landed[i]!;
    const tiers = x.mod.tiers.flatMap((_, index) => {
      const w = modTierWeight(x.mod, floor, cap, index) - modTierWeight(x.mod, floor, cap, index + 1);
      return w > 0 ? [{ index, chance: (chance * w) / x.w }] : [];
    });
    return { modId: x.mod.id, side: x.side, chance, tiers };
  }).filter((o) => o.chance > 0).sort((a, b) => b.chance - a.chance);

  return {
    landing, distribution,
    all: distribution[marks.length]!,
    atLeastOne: distribution.slice(1).reduce((a, b) => a + b, 0),
  };
}
