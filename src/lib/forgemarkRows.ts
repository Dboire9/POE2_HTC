// The Quick check's Forgemark rows: mark the mod to sacrifice, and the odds the reveal lands the mod to
// add. Its own module so engine.ts's `currencyActions` stays the list of currencies, not their rules.

import type { ItemState, Mod, PatchData } from '../../packages/engine/src/types.ts';
import type { PlanStep } from '../../packages/engine/src/plan.ts';
import { stepProbability } from '../../packages/engine/src/plan.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { FORGEMARK_MIN_MODS, forgemarkMaterialFor } from '../../packages/engine/src/probability.ts';
import { currencyKey, type Prices } from '../../packages/optimizer/src/cost.ts';
import { addBlockedReason, forgemarkName } from './engineMap.ts';

export interface ForgemarkRow {
  readonly step: PlanStep;
  readonly label: string;
  readonly detail: string;
  readonly prob: number;
  readonly reason?: string;
}

/**
 * One row per grade the sheet prices (`sheet` is base-resolved, so a base no Forgemark fits gets none):
 * mark `remove`, reveal, and the odds the reveal is `add` at any tier — the same `forgemarkProbability`
 * the routes use, through `stepProbability`. The basic row always shows, with the reason when it cannot
 * apply; a Greater or Perfect row only where it can land (as `pushStrengths` does for orbs).
 *
 * The reasons are the rules `forgemarkProbability` enforces, said in the order a player would fix them:
 * see engineering-notes "Forgemarks" for where each comes from (poe2db, or the maintainer's ruling).
 */
export function forgemarkRows(
  data: PatchData, state: ItemState, sheet: Prices, add: Mod, remove: string,
): ForgemarkRow[] {
  const material = forgemarkMaterialFor(state.base.category);
  if (material === undefined) return [];
  const text = (id: string): string => data.mods.get(id)?.text ?? id;
  const placed = [...state.prefixes, ...state.suffixes];
  const marked = placed.find((p) => p.modId === remove);
  const markedMod = data.mods.get(remove);
  const why = (): string => {
    if (state.rarity !== 'rare') return 'a Forgemark needs a Rare item';
    if (placed.length < FORGEMARK_MIN_MODS) return `a Forgemark needs at least ${FORGEMARK_MIN_MODS} mods on the item`;
    if (placed.some((p) => p.fractured === true)) return 'the item already holds a fractured mod';
    if (marked === undefined) return `${text(remove)} isn’t on the item`;
    if (marked.desecrated === true || markedMod?.source === 'desecrated') return 'a desecrated mod can’t be marked';
    if (add.source !== 'normal') return 'a reveal only rolls ordinary mods';
    if (markedMod && familiesOf(markedMod).some((f) => familiesOf(add).includes(f))) {
      return 'a reveal never rolls the family of the mod it replaces';
    }
    return addBlockedReason(data, state, add);
  };
  const detail = `marks ${text(remove)}; the reveal aims for ${text(add.id)}, fractured`;
  const rows: ForgemarkRow[] = [];
  for (const tier of ['base', 'greater', 'perfect'] as const) {
    const step: PlanStep = {
      currency: 'forgemark', marks: [remove], adds: [{ modId: add.id }], material, ...(tier === 'base' ? {} : { tier }),
    };
    // Never priced at another grade's key: an unlisted grade is unavailable, not free.
    if (sheet.currency[currencyKey(step)] === undefined) continue;
    const prob = stepProbability(data, state, step);
    const label = forgemarkName(material, tier);
    if (prob > 0) rows.push({ step, label, detail, prob });
    else if (tier === 'base') rows.push({ step, label, detail, prob, reason: why() });
  }
  return rows;
}
