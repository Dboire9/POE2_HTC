// The Odds of one orb rows for an orb WITH its omens. Its own module so engine.ts's `currencyActions` stays the list of
// currencies. The omens are the planners' own (`leverOptions`), so an omen the step lists learn to play shows up here too.

import type { ItemState, PatchData } from '../../packages/engine/src/types.ts';
import type { PlanStep } from '../../packages/engine/src/plan.ts';
import { stepOmenIds, type Prices } from '../../packages/optimizer/src/cost.ts';
import { usable } from '../../packages/optimizer/src/leverDp.ts';
import { leverOptions, type StepLever } from '../../packages/optimizer/src/levers.ts';
import type { ActionRow } from './desecrationRows.ts';
import { omenLabel } from './engineMap.ts';

/** What an orb's omens make it do, in the words of the game. */
function does(ids: readonly string[]): string {
  const side = ids.some((id) => id.includes('Sinistral')) ? 'prefix' : ids.some((id) => id.includes('Dextral')) ? 'suffix' : undefined;
  if (ids.includes('OmenofWhittling')) return `it takes the lowest-level ${side ?? 'modifier'}`;
  if (ids.some((id) => id.endsWith('Exaltation'))) return `it can only add a ${side}`;
  return ids.some((id) => id.endsWith('Necromancy')) ? `it only offers ${side}es` : `it can only take a ${side}`;
}

/**
 * `step` with each choice of omens worth buying: surer than the same orb without them, and not beaten on both odds and price
 * by another way to play the step. An omen that changes nothing here, and one the sheet does not price, is no row.
 */
export function omenRows(data: PatchData, state: ItemState, sheet: Prices, step: PlanStep, name: string, detail: string): ActionRow[] {
  // The Ancient and Echoes rows are `desecrationRows`' own. Catalysts have none: their boost is an estimate, and this tool's odds are exact.
  const ways = leverOptions(data, sheet, state, step).filter(({ step: s }) => (s.currency === 'desecrate' ? !s.ancient && !s.echoes : s.currency !== 'exalt' || !s.catalyst));
  const tier = (w: StepLever): string => ('tier' in w.step ? w.step.tier : undefined) ?? 'base';
  const bare = new Map(ways.filter((w) => stepOmenIds(w.step).length === stepOmenIds(step).length).map((w) => [tier(w), w.prob]));
  return usable(ways).flatMap((w): ActionRow[] => {
    const ids = stepOmenIds(w.step);
    // The Omen of Light keeps the row it has always had (`currencyActions`).
    if (ids.length === stepOmenIds(step).length || ids.includes('OmenofLight') || !(w.prob > (bare.get(tier(w)) ?? 0) * (1 + 1e-9))) return [];
    const grade = tier(w) === 'base' ? '' : tier(w) === 'greater' ? 'Greater ' : 'Perfect ';
    return [{ step: w.step, label: `${grade}${name} + ${ids.map(omenLabel).join(' + ')}`, detail: `${detail} — ${does(ids)}`, prob: w.prob }];
  });
}
