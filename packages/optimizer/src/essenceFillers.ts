// Which regular Essence a craft spends just to fill a free position (TODO 40): it makes a Magic item Rare and
// lands one certain modifier on the side it names, where a Regal lands one at random on either side.

import type { AffixType, Mod, PatchData } from '../../engine/src/types.ts';
import { familiesOf } from '../../engine/src/pool.ts';
import { essenceRivals } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices, PricedStep } from './cost.ts';
import { cheapestEssenceLevel, essenceLevelOf, stepAvailable, stepCost } from './cost.ts';
import type { McState } from './markovState.ts';
import type { Spare } from './slots.ts';

/** One side's filler: the mod its Essence gives, and the level bought. */
export interface EssenceFiller { readonly target: string; readonly tierIndex: number; readonly level: string }

export interface EssenceFillers {
  readonly prefix?: EssenceFiller;
  readonly suffix?: EssenceFiller;
  /** The free positions it may fill. */
  readonly spare: Spare;
  /**
   * Nothing else in this craft can land a crafted mod, so one may sit among the junk for the rest of it.
   * Otherwise a filler is played only where it finishes the item: junk counts do not remember that one of
   * them is crafted, and an item holds one crafted mod at a time.
   */
  readonly anywhere: boolean;
  readonly isGoal: (s: McState) => boolean;
}

/**
 * The cheapest priced and allowed Essence per side with a free position. Never one whose family a target
 * needs (it would block the target, or be refused by it), and never one that picks its mod at random.
 */
export function essenceFillers(o: {
  data: PatchData; prices: Prices; policy: CurrencyPolicy | undefined; level: number;
  pool: { readonly prefixes: readonly string[]; readonly suffixes: readonly string[] };
  spare: Spare; targets: readonly Mod[]; anywhere: boolean; isGoal: (s: McState) => boolean;
}): EssenceFillers | undefined {
  const wanted = new Set(o.targets.flatMap((m) => [...familiesOf(m)]));
  const pick = (side: AffixType): EssenceFiller | undefined => {
    if ((side === 'prefix' ? o.spare.prefixes : o.spare.suffixes) <= 0) return undefined;
    let best: { filler: EssenceFiller; cost: number } | undefined;
    for (const id of side === 'prefix' ? o.pool.prefixes : o.pool.suffixes) {
      const m = o.data.mods.get(id);
      if (!m || m.source !== 'essence' || familiesOf(m).some((f) => wanted.has(f))) continue;
      if (essenceRivals(o.data, o.pool, m).length > 0) continue;
      const tierIndex = cheapestEssenceLevel(o.prices, m, 0, o.level, o.policy);
      const tier = m.tiers[tierIndex];
      if (tier === undefined || tier.ilvl > o.level) continue;
      const level = essenceLevelOf(tier.name);
      const step: PricedStep = { currency: 'essence', add: id, essenceLevel: level };
      if (!stepAvailable(o.prices, o.policy, step)) continue;
      const cost = stepCost(o.prices, step);
      if (!best || cost < best.cost) best = { filler: { target: id, tierIndex, level }, cost };
    }
    return best?.filler;
  };
  const prefix = pick('prefix');
  const suffix = pick('suffix');
  if (!prefix && !suffix) return undefined;
  return { ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}), spare: o.spare, anywhere: o.anywhere, isGoal: o.isGoal };
}
