// What the "Reforge odds" panel reads off an item before any odds: what can be marked, which grades the game
// takes here and what each costs. The rules are the engine's (`forgemarkRefusal`), and so are the odds
// (`reforgeOdds`); this only words them.

import { forgemarkMaterialFor, forgemarkRefusal } from '../../packages/engine/src/probability.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { FORGEMARK_FLOOR, FORGEMARK_MAX_LEVEL } from '../../packages/engine/src/types.ts';
import type { AffixType, CurrencyTier, ItemState } from '../../packages/engine/src/types.ts';
import { pricesForBase, stepCost, stepIsPriced, type PricedStep } from '../../packages/optimizer/src/cost.ts';
import { buildItemState, forgemarkName } from './engineMap.ts';
import { modWords } from './modWords.ts';
import type { Engine } from './engine.ts';
import type { ExistingItem } from './engineTypes.ts';

export interface ReforgeGrade {
  readonly tier: CurrencyTier;
  /** The item the player buys: "Incurable Hide". */
  readonly name: string;
  /** For ONE mark; absent when the sheet has no price (never 0). */
  readonly price?: number;
  /** Why the game refuses this grade on this item. */
  readonly reason?: string;
}

export interface ReforgeMod {
  readonly modId: string;
  readonly side: AffixType;
  readonly text: string;
  /** Why it takes no mark. */
  readonly reason?: string;
}

export interface ReforgeSetup {
  readonly state: ItemState;
  /** Why the game takes no mark on this item at all, at any grade. */
  readonly reason?: string;
  readonly mods: readonly ReforgeMod[];
  readonly grades: readonly ReforgeGrade[];
  /** What marking `marks` modifiers costs at a grade; absent without a price. */
  readonly costOf: (tier: CurrencyTier, marks: readonly string[]) => number | undefined;
}

/** `null` where the panel has nothing to say: no modifier on the item, or a base no Forgemark fits. */
export function reforgeSetup(engine: Engine, item: ExistingItem): ReforgeSetup | null {
  const { data } = engine;
  const base = data.bases.get(item.baseId);
  const material = base && forgemarkMaterialFor(base.category);
  if (!base || !material || item.prefixes.length + item.suffixes.length === 0) return null;
  const state = buildItemState(data, item);
  const sheet = pricesForBase(engine.prices, state.base);
  const costOf = (tier: CurrencyTier, marks: readonly string[]): number | undefined => {
    const step: PricedStep = { currency: 'forgemark', marks, ...(tier === 'base' ? {} : { tier }) };
    return stepIsPriced(sheet, step) ? stepCost(sheet, step) : undefined;
  };

  // Asked with nothing marked: what is left is the item's own refusals, then a grade's item level.
  const own = forgemarkRefusal(data, state, [], 'greater');
  const reason = own === 'rarity' ? 'A Forgemark needs a Rare item'
    : own === 'fractured' ? 'Already has a fractured modifier: it can’t be reforged again'
    : undefined;

  const grades = (['base', 'greater', 'perfect'] as const).map((tier): ReforgeGrade => {
    const name = forgemarkName(material, tier);
    const price = costOf(tier, ['one']);
    const why = state.level > FORGEMARK_MAX_LEVEL[tier] ? `${name}: up to item level ${FORGEMARK_MAX_LEVEL[tier]}`
      // Under the grade's minimum modifier level nothing at all can be revealed.
      : state.level < FORGEMARK_FLOOR[tier] ? `${name}: needs item level ${FORGEMARK_FLOOR[tier]}`
      : undefined;
    return { tier, name, ...(price === undefined ? {} : { price }), ...(why ? { reason: why } : {}) };
  });

  const mods = [
    ...state.prefixes.map((p) => ({ p, side: 'prefix' as const })),
    ...state.suffixes.map((p) => ({ p, side: 'suffix' as const })),
  ].map(({ p, side }): ReforgeMod => {
    const mod = resolveMod(data, p.modId);
    return {
      modId: p.modId, side, text: modWords(mod.text ?? p.modId),
      ...(p.desecrated === true || mod.source === 'desecrated' ? { reason: 'desecrated' } : {}),
    };
  });

  return { state, ...(reason ? { reason } : {}), mods, grades, costOf };
}
