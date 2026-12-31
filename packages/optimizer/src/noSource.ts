// A WANTED MODIFIER WITH NOTHING LEFT TO GIVE IT (TODO 49). An Essence's modifier, a Perfect Essence's, an Alloy's and a desecrated
// one each come from one kind of currency and no roll. With that kind ruled out, or missing from the price sheet, no route can
// finish, and which modifier and which currency are known before any solve. Said by name, for the average cost and the step lists.

import type { ItemState, Mod, PatchData } from '../../engine/src/types.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import type { CurrencyPolicy, PricedStep, Prices } from './cost.ts';
import { essenceLevelOf, stepAvailable, stepIsPriced } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import { slotIndexGroups } from './slots.ts';

type Holding = Pick<ItemState, 'level' | 'rarity' | 'prefixes' | 'suffixes'>;

interface Source { readonly named: string; readonly step: PricedStep }

const LEVELS: Record<string, string> = { lesser: 'Lesser', normal: 'Normal', greater: 'Greater' };

/** Everything that gives `mod` at tier `least` or better on this item; empty where it rolls, or where some other rule keeps it off. */
function onlySources(mod: Mod, least: number, item: Holding): Source[] {
  if (mod.source === 'desecrated') {
    return [{ named: 'Desecration', step: { currency: 'desecrate' } }, { named: 'Desecration', step: { currency: 'desecrate', ancient: true } }];
  }
  const tiers = mod.tiers.slice(least).filter((t) => t.ilvl <= item.level);
  if (mod.source === 'perfect_essence') {
    return tiers.slice(0, 1).map(() => ({ named: mod.alloy ? 'an Alloy' : 'a Perfect Essence', step: { currency: 'perfect-essence', add: mod.id } }));
  }
  // On a Rare no level of it can be used at all, which is said elsewhere.
  if (mod.source !== 'essence' || item.rarity === 'rare') return [];
  return tiers.map((t) => {
    const essenceLevel = essenceLevelOf(t.name);
    return { named: LEVELS[essenceLevel]!, step: { currency: 'essence', add: mod.id, essenceLevel } };
  });
}

/** "a Greater Essence", "a Normal or Greater Essence", "Desecration". */
function listed(mod: Mod, sources: readonly Source[]): string {
  const names = [...new Set(sources.map((s) => s.named))];
  if (mod.source !== 'essence') return names[0]!;
  const last = names.pop()!;
  return `a ${names.length > 0 ? `${names.join(', ')} or ${last}` : last} Essence`;
}

/**
 * Why no route can finish, where a wanted place has nothing left to fill it: every modifier it takes comes only from a currency that
 * is ruled out or not priced, and the item holds none of them. Undefined where that is not so. `prices` is the base's own sheet.
 */
export function noSourceLeft(
  data: PatchData, prices: Prices, item: Holding, targets: readonly TierTarget[], policy: CurrencyPolicy | undefined,
): string | undefined {
  const held = [...item.prefixes, ...item.suffixes];
  for (const group of slotIndexGroups(targets)) {
    const whys: string[] = [];
    for (const i of group) {
      const { modId, minTierIndex: least = 0 } = targets[i]!;
      const mod = resolveMod(data, modId);
      const sources = onlySources(mod, least, item);
      const there = held.some((m) => m.modId === modId && mod.tiers.findIndex((t) => t.name === m.tierName) >= least);
      if (there || sources.length === 0 || sources.some((s) => stepAvailable(prices, policy, s.step))) break;
      const priced = sources.some((s) => stepIsPriced(prices, s.step));
      whys.push(`${modId}${mod.source === 'essence' && least > 0 ? ' at this tier' : ''} only comes from ${listed(mod, sources)}, `
        + (!priced ? 'which has no price here' : `which you ruled out ${mod.alloy ? 'with Perfect Essences ' : ''}under “Currency I don’t have”`));
    }
    if (whys.length === group.length) return whys.join('; ');
  }
  return undefined;
}
