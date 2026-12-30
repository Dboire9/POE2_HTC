// The essence-cycle loop as STEP ROUTES (fromItem.ts): the units that bone for the last mod of a side.
//
// A "loop side" has exactly ONE loose slot — its cap less its fractured mods — and one missing target T.
// There a bone can aim for T on an empty slot, replace the junk J sitting in it (the full-side rule), or,
// when J is desecrated (no bone while it is), follow an Alloy that must take J off and be replaced in turn.
//
// Only a loop side, because the true cost (markovActions.ts `replacing`, `removerOutcomes`) plays the
// replace only where the removal has one outcome: a route must never be cheaper than that could play.

import type { AffixType, ItemState, PatchData, PlacedMod } from '../../engine/src/types.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import { excluded, familiesOf, itemFamilies, resolveMod } from '../../engine/src/pool.ts';
import { desecrationOmenForMod } from '../../engine/src/probability.ts';
import { limitsOf } from '../../engine/src/item.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { stepAvailable } from './cost.ts';
import { cheapestRemover } from './removerPick.ts';

/** One way to bone for `target`: steps that travel together through the orderings, and the junk they use up. */
export interface LoopChoice {
  readonly target: string;
  readonly junk?: string;
  readonly unit: PlanStep[];
}

export interface LoopInput {
  readonly data: PatchData;
  /** Already resolved for the base (`pricesForBase`), so the bone is this base's own. */
  readonly prices: Prices;
  readonly policy: CurrencyPolicy | undefined;
  readonly start: ItemState;
  readonly missing: readonly string[];
  readonly junk: readonly string[];
  readonly tierOf: ReadonlyMap<string, number>;
  readonly bossOk: boolean;
  /** The sides an Alloy may be the remover on (`removerSides`, shared with the true cost). */
  readonly removable: { readonly prefix: boolean; readonly suffix: boolean };
}

/** Every loop unit this craft has; empty without a loop side. Each route takes at most one (one bone). */
export function loopChoices(input: LoopInput): LoopChoice[] {
  const { data, prices, policy, start, missing, junk } = input;
  const limits = limitsOf(start.base);
  const lockedOn = (side: AffixType): number =>
    (side === 'prefix' ? start.prefixes : start.suffixes).filter((m) => m.fractured === true).length;
  const out: LoopChoice[] = [];
  for (const side of ['prefix', 'suffix'] as const) {
    if ((side === 'prefix' ? limits.prefixes : limits.suffixes) - lockedOn(side) !== 1) continue;
    const aimed = missing.filter((id) => resolveMod(data, id).type === side);
    const target = aimed[0];
    if (target === undefined || aimed.length !== 1) continue;
    const mod = resolveMod(data, target);
    if (mod.source !== 'normal' && mod.source !== 'desecrated') continue;
    // A second desecrated target would need a second bone, which the first one blocks.
    if (missing.some((id) => id !== target && resolveMod(data, id).source === 'desecrated')) continue;

    const boss = mod.source === 'desecrated' && input.bossOk ? desecrationOmenForMod(mod) : undefined;
    const bone = {
      currency: 'desecrate' as const, add: target,
      ...(boss ? { boss } : {}),
      ...(mod.source === 'normal' ? { minTierIndex: input.tierOf.get(target) ?? 0 } : {}),
    };
    const offer = (unit: PlanStep[], used?: string): void => {
      // Unpriced is unavailable, never free. A boss omen is a lever (levers.ts): the bone without it will do.
      const buyable = (step: PlanStep): boolean => {
        if (stepAvailable(prices, policy, step)) return true;
        if (step.currency !== 'desecrate' || step.boss === undefined) return false;
        const { boss: _boss, ...plain } = step;
        return stepAvailable(prices, policy, plain);
      };
      if (!unit.every(buyable)) return;
      out.push({ target, unit, ...(used === undefined ? {} : { junk: used }) });
    };

    const loose: readonly PlacedMod[] = (side === 'prefix' ? start.prefixes : start.suffixes)
      .filter((m) => m.fractured !== true);
    if (loose.length === 0) {
      // A desecrated target's own Desecration is already enumerated (with the boss's side omen as a
      // lever), so only the side-constrained spellings it lacks are added.
      if (mod.source === 'normal') offer([bone]);
      if (!boss) offer([{ ...bone, constrainTo: side }]);
      continue;
    }
    const held = loose[0]!;
    if (loose.length !== 1 || !junk.includes(held.modId)) continue;
    const carved = held.desecrated === true || resolveMod(data, held.modId).source === 'desecrated';
    if (!carved) {
      offer([{ ...bone, constrainTo: side, remove: held.modId }], held.modId);
      continue;
    }
    // The true cost offers the remover only on the side with the MOST fractured slots (`removerSide`).
    if (!input.removable[side] || lockedOn(side) <= lockedOn(side === 'prefix' ? 'suffix' : 'prefix')) continue;
    // Never of a family on the item, nor of the one the next bone aims for: it could not go on, or would block it.
    const taken = itemFamilies(data, start);
    for (const f of familiesOf(mod)) taken.add(f);
    const remover = cheapestRemover(data, prices, policy,
      start.base.pools.essence[side === 'prefix' ? 'prefixes' : 'suffixes'].filter((id) => !excluded(resolveMod(data, id), taken)),
      start.level);
    if (remover === undefined) continue;
    offer([
      { currency: 'perfect-essence', add: remover, remove: held.modId },
      { ...bone, constrainTo: side, remove: remover },
    ], held.modId);
  }
  return out;
}
