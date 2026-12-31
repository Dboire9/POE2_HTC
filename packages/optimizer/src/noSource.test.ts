// A wanted modifier with nothing left to give it is refused by name, before any solve (TODO 49).

import { describe, expect, it } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import type { ItemState, Mod } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import { pricesForBase } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { noSourceLeft } from './noSource.ts';

const data = loadPatch(SHIPPED_PATCH_DIR);
const frozen = loadFrozenPrices();
// The frozen sheet is older than Ancient bones.
const sheet: Prices = { ...frozen, bones: { ...frozen.bones, rib_ancient: 40 } };
const on = (baseId: string, more: Partial<ItemState> = {}): ItemState =>
  ({ base: data.bases.get(baseId)!, level: 82, rarity: 'normal', prefixes: [], suffixes: [], ...more });
const gloves = on('Gloves_int');
const pool = (s: ItemState): Mod[] => [...s.base.pools.essence.prefixes, ...s.base.pools.essence.suffixes].map((id) => resolveMod(data, id));
const life = { modId: 'Gloves_int/IncreasedLife', minTierIndex: 0 };
const rarity = data.mods.get('Gloves_int/Essence_ItemFoundRarityIncrease')!;
const perfect = pool(gloves).find((m) => m.source === 'perfect_essence' && !m.alloy)!;
const carved = gloves.base.pools.desecrated.suffixes[0]!;
const without = (...keys: string[]) => ({ excluded: new Set(keys) });
const why = (item: ItemState, targets: Parameters<typeof noSourceLeft>[3], policy = without(), prices: Prices = sheet) =>
  noSourceLeft(data, pricesForBase(prices, item.base), item, targets, policy);
const OUT = 'which you ruled out under “Currency I don’t have”';

describe('a wanted modifier with nothing left to give it', () => {
  it('names the Essence levels that would do at the tier asked, and only refuses when all are out', () => {
    const best = rarity.tiers.length - 1;
    expect(why(gloves, [life, { modId: rarity.id, minTierIndex: best }], without('essence_greater')))
      .toBe(`${rarity.id} at this tier only comes from a Greater Essence, ${OUT}`);
    expect(why(gloves, [life, { modId: rarity.id, minTierIndex: 0 }], without('essence_greater'))).toBeUndefined();
    expect(why(gloves, [life, { modId: rarity.id, minTierIndex: 0 }], without('essence_lesser', 'essence', 'essence_greater')))
      .toBe(`${rarity.id} only comes from a Lesser, Normal or Greater Essence, ${OUT}`);
  });

  it('names a Perfect Essence, an Alloy and Desecration, from white and on a Rare', () => {
    const rare = on('Gloves_int', { rarity: 'rare' });
    for (const item of [gloves, rare]) {
      expect(why(item, [{ modId: perfect.id }], without('perfect_essence'))).toBe(`${perfect.id} only comes from a Perfect Essence, ${OUT}`);
      expect(why(item, [{ modId: carved }], without('desecrate', 'desecrate_ancient'))).toBe(`${carved} only comes from Desecration, ${OUT}`);
      expect(why(item, [{ modId: carved }], without('desecrate'))).toBeUndefined();
      expect(why(item, [{ modId: carved }], without('desecrate_ancient'))).toBeUndefined();
    }
    const sceptre = on([...data.bases.values()].find((b) => pool(on(b.id)).some((m) => m.alloy))!.id);
    const alloy = pool(sceptre).find((m) => m.alloy)!;
    expect(why(sceptre, [{ modId: alloy.id }], without('perfect_essence')))
      .toBe(`${alloy.id} only comes from an Alloy, which you ruled out with Perfect Essences under “Currency I don’t have”`);
  });

  it('says no price where the sheet has none, and does not blame the player', () => {
    const currency = Object.fromEntries(Object.entries(sheet.currency).filter(([k]) => k !== 'perfect_essence' && !k.startsWith('essence:perfect')));
    expect(why(gloves, [{ modId: perfect.id }], without('perfect_essence'), { ...sheet, currency }))
      .toBe(`${perfect.id} only comes from a Perfect Essence, which has no price here`);
  });

  it('leaves alone what rolls, what an alternative can fill, and what the item already holds', () => {
    const none = without('perfect_essence', 'desecrate', 'desecrate_ancient');
    expect(why(gloves, [life], none)).toBeUndefined();
    expect(why(gloves, [{ ...life, slot: 0 }, { modId: perfect.id, slot: 0 }], none)).toBeUndefined();
    expect(why(gloves, [{ modId: perfect.id, slot: 0 }, { ...life, slot: 0 }], none)).toBeUndefined();
    expect(why(gloves, [{ modId: perfect.id, slot: 0 }, { modId: carved, slot: 0 }], none)).toContain('; ');
    const placed = [{ modId: perfect.id, tierName: perfect.tiers[0]!.name }];
    const holding = on('Gloves_int', { rarity: 'rare', ...(perfect.type === 'prefix' ? { prefixes: placed } : { suffixes: placed }) });
    expect(why(holding, [{ modId: perfect.id }, life], none)).toBeUndefined();
  });

  it('looks at the tier the item holds: an Essence modifier under the one asked is not there yet', () => {
    const at = (k: number) => {
      const placed = [{ modId: rarity.id, tierName: rarity.tiers[k]!.name }];
      return on('Gloves_int', { rarity: 'magic', ...(rarity.type === 'prefix' ? { prefixes: placed } : { suffixes: placed }) });
    };
    const target = [{ modId: rarity.id, minTierIndex: rarity.tiers.length - 1 }];
    expect(why(at(0), target, without('essence_greater'))).toContain('Greater Essence');
    expect(why(at(rarity.tiers.length - 1), target, without('essence_greater'))).toBeUndefined();
  });

  it('is what the average cost answers, before it builds anything', () => {
    let steps = 0;
    const res = markovFromItem(data, sheet, gloves, [life, { modId: perfect.id }], {
      restartCost: 0, policy: without('perfect_essence'), onProgress: () => { steps += 1; },
    });
    expect(res.feasible).toBe(false);
    expect(res.reason).toBe(`${perfect.id} only comes from a Perfect Essence, ${OUT}`);
    expect(steps).toBe(0);
  });

  it('still says a regular Essence needs a Magic item, on a Rare', () => {
    const rare = on('Gloves_int', { rarity: 'rare' });
    const all = without('essence_lesser', 'essence', 'essence_greater');
    expect(why(rare, [{ modId: rarity.id }], all)).toBeUndefined();
    expect(markovFromItem(data, sheet, rare, [{ modId: rarity.id }], { policy: all }).reason).toContain('needs a Magic item');
  });
});
