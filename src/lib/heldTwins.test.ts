import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { asHeld, heldTierOf, isTwin, looseTwins } from './heldTwins.ts';
import { optimizeItemMarkov } from './engine.ts';
import { buildItemState, toEngineMod, toTierTargets } from './engineMap.ts';
import type { ExistingItem, ItemModInput, TargetInput } from './engineTypes.ts';
import { runSolve } from './solve.ts';
import { lockedWithoutPlace } from './targetSlots.ts';
import { standingOf } from './wantedItems.ts';
import { NO_SPARE } from '../../packages/optimizer/src/slots.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const engine = { data, prices: loadFrozenPrices() };
const H = 'Helmets_int/';
const ESS = `${H}Essence_ItemFoundRarityIncrease`;
const ROLLED = `${H}ItemFoundRarityIncrease`;
const m = (id: string, tierDisplay: number, more: Partial<ItemModInput> = {}): ItemModInput => ({ modId: H + id, tierDisplay, ...more });
const want = (id: string, tierDisplay = 1): TargetInput => ({ modId: H + id, tierDisplay });
const helmet = (suffixes: ItemModInput[], prefixes: ItemModInput[] = [m('LocalEnergyShield', 3)]): ExistingItem =>
  ({ baseId: 'Helmets_int', level: 81, rarity: 'rare', prefixes, suffixes });
const cost = (item: ExistingItem, targets: TargetInput[]) => {
  const r = runSolve(engine, { kind: 'item', item, targets });
  if (r.kind !== 'item') throw new Error('not an item solve');
  return r.markov;
};

describe('the same modifier from an Essence and rolled', () => {
  it('holds for every Essence tier in the data: a rolled tier has its exact ranges', () => {
    let tiers = 0;
    for (const e of data.mods.values()) {
      if (e.source !== 'essence') continue;
      const twin = [...data.mods.values()].find((x) => x.id.startsWith(`${e.id.split('/')[0]}/`) && isTwin(e, x));
      if (!twin) continue;
      e.tiers.forEach((t, i) => {
        const display = heldTierOf(data, [{ modId: e.id, tierDisplay: e.tiers.length - i }], twin.id)!;
        expect(twin.tiers[twin.tiers.length - display]!.ranges).toEqual(t.ranges);
        tiers++;
      });
    }
    expect(tiers).toBeGreaterThan(800);
  });

  it('is not said of two modifiers of a family with other words, nor across bases', () => {
    const rolled = data.mods.get(ROLLED)!;
    expect(isTwin(data.mods.get(ESS)!, rolled)).toBe(true);
    expect(isTwin(rolled, rolled)).toBe(false);
    expect(isTwin(data.mods.get(ESS)!, data.mods.get(`${H}ItemFoundRarityIncreasePrefix`)!)).toBe(false);
    expect(isTwin(data.mods.get(ESS)!, data.mods.get('Rings/ItemFoundRarityIncrease')!)).toBe(false);
  });
});

describe('a wanted modifier the item already has from an Essence', () => {
  // A player's Helmet, asked three times on 2026-12-30 and told each time that it can't be made.
  const locked = helmet([m('Essence_ItemFoundRarityIncrease', 1, { fractured: true }), m('FireResistance', 3)]);

  it('is there: the finished item costs nothing, fractured or not', () => {
    for (const fractured of [true, false]) {
      const it = helmet([m('Essence_ItemFoundRarityIncrease', 1, { fractured }), m('FireResistance', 3)]);
      const r = cost(it, [want('LocalEnergyShield', 3), want('ItemFoundRarityIncrease'), want('FireResistance', 3)]);
      expect(r).toMatchObject({ feasible: true, bound: 'exact' });
      expect(r.expectedCost).toBe(0);
    }
  });

  it('costs what naming the held one costs', () => {
    const rest = [want('LocalEnergyShield', 3), want('FireResistance', 3), want('IncreasedMana', 8)];
    const plain = cost(locked, [...rest, want('ItemFoundRarityIncrease')]);
    const named = cost(locked, [...rest, want('Essence_ItemFoundRarityIncrease')]);
    expect(plain.bound).toBe('exact');
    expect(plain.expectedCost).toBeGreaterThan(0);
    expect(plain.expectedCost).toBeCloseTo(named.expectedCost, 6);
  });

  it('loose, it is worth what a rolled one is, but for the Essence of the Abyss it leaves no room for', () => {
    const targets = [want('ItemFoundRarityIncrease'), want('FireResistance', 3), want('IncreasedMana', 8)];
    const at = (suffixes: ItemModInput[], abyssalMark: boolean) => optimizeItemMarkov(engine, helmet(suffixes, []), targets, { abyssalMark });
    const fire = m('FireResistance', 3);
    const loose = at([m('Essence_ItemFoundRarityIncrease', 1), fire], false);
    expect(loose.bound).toBe('exact');
    expect(loose.expectedCost).toBeCloseTo(at([m('ItemFoundRarityIncrease', 1), fire], false).expectedCost, 6);
    expect(loose.expectedCost).toBeLessThan(at([fire], false).expectedCost);
    // An item holds one crafted modifier, and the Mark is one: with the other on it, that way is closed.
    expect(at([m('Essence_ItemFoundRarityIncrease', 1), fire], true).expectedCost).toBeCloseTo(loose.expectedCost, 6);
  });

  it('loose, it is offered beside the plain one, which can be rolled where the plan loses it', () => {
    const held = helmet([m('Essence_ItemFoundRarityIncrease', 1)]);
    const targets = [want('FireResistance', 3), want('ItemFoundRarityIncrease', 1)];
    expect(asHeld(data, held, targets)).toEqual(targets);
    const tiers = toTierTargets(data, targets);
    const offered = looseTwins(data, buildItemState(data, held), tiers);
    expect(offered).toHaveLength(3);
    expect(offered[2]).toEqual({ modId: ESS, minTierIndex: 2, slot: offered[1]!.slot, essenceTwin: true });
    // Below the tier asked for it is only in the way.
    expect(looseTwins(data, buildItemState(data, helmet([m('Essence_ItemFoundRarityIncrease', 2)])), tiers)).toEqual(tiers);
  });

  it('counts the other way round: a rolled one held, the Essence one asked for', () => {
    const it = helmet([m('ItemFoundRarityIncrease', 1), m('FireResistance', 3)]);
    expect(cost(it, [want('LocalEnergyShield', 3), want('Essence_ItemFoundRarityIncrease'), want('FireResistance', 3)]).expectedCost).toBe(0);
  });

  it('fractured at a lower tier, says that and not that a modifier shares a family with itself', () => {
    const low = helmet([m('Essence_ItemFoundRarityIncrease', 2, { fractured: true })]);
    const r = cost(low, [want('ItemFoundRarityIncrease', 1)]);
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/fractured below the tier asked for/);
    // …and at the tier it has, it is what was asked for.
    expect(asHeld(data, low, [want('ItemFoundRarityIncrease', 2)])).toEqual([want('Essence_ItemFoundRarityIncrease', 2)]);
    expect(asHeld(data, low, [want('ItemFoundRarityIncrease', 1)])).toEqual([want('ItemFoundRarityIncrease', 1)]);
  });

  it('is asked at the lowest Essence level that is still good enough', () => {
    expect(asHeld(data, locked, [want('ItemFoundRarityIncrease', 2)])).toEqual([want('Essence_ItemFoundRarityIncrease', 2)]);
    expect(asHeld(data, locked, [want('ItemFoundRarityIncrease', 3)])).toEqual([want('Essence_ItemFoundRarityIncrease', 3)]);
  });

  it('needs no place of its own, and counts on a wanted item', () => {
    const mods = new Map([ESS, ROLLED, `${H}LightningResistance`].map((id) => [id, toEngineMod(data, id, 'suffix')!]));
    const limits = { prefixes: 3, suffixes: 3, crafted: 1 };
    expect(lockedWithoutPlace([mods.get(ESS)!], [want('ItemFoundRarityIncrease')], NO_SPARE, mods, limits)).toEqual([]);
    // Another fractured one with no place is still said.
    const lightning = mods.get(`${H}LightningResistance`)!;
    expect(lockedWithoutPlace([mods.get(ESS)!, lightning], [want('ItemFoundRarityIncrease')], NO_SPARE, mods, limits)).toEqual([lightning]);
    expect(lockedWithoutPlace([mods.get(ESS)!], [], NO_SPARE, mods, limits)).toHaveLength(1);
    const wanted = { baseId: 'Helmets_int', level: 81, runes: [], spare: NO_SPARE, othersOk: false, targets: [want('ItemFoundRarityIncrease', 1)] };
    expect(standingOf(wanted, locked, data).places.map((p) => p.state)).toEqual(['have']);
    expect(standingOf(wanted, helmet([m('Essence_ItemFoundRarityIncrease', 2)]), data).places.map((p) => p.state)).toEqual(['reroll']);
  });
});
