import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from '../../engine/src/index.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import type { Prices } from './cost.ts';
import { optimizeFromItem } from './fromItem.ts';
import { leverOptions } from './levers.ts';
import { loopChoices } from './loopUnits.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { TierTarget } from './optimize.ts';

// The essence-cycle loop as step routes (loopUnits.ts): an Amulet with two fractured prefixes and one loose
// prefix slot, aiming for Spirit (SP) at its better tier. Every figure below is worked out by hand.
//
// A bone on the prefix side offers one of D1 D2 D3 for certain, F1 and F2 being held. SP 500 + 400, L 2000 and M 2000
// (4,900) share the other two offers, each of which is a second desecrated one 8% of the time. SP is among two of them
// 900/4900 + 2·(2000/4900)·(900/2900) of the time, in one 900/4900; its better tier is 400 of the 900.
const mod = (
  id: string, type: 'prefix' | 'suffix', tiers: [string, number][], source: Mod['source'] = 'normal',
  tags: string[] = [],
): Mod => ({ id, source, type, family: id, tags, text: id, tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })) });
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M', 'F1', 'F2'], suffixes: ['A', 'B', 'C', 'K'] },
    desecrated: { prefixes: ['D1', 'D2', 'D3'], suffixes: [] },
    essence: { prefixes: ['AL2', 'AL'], suffixes: ['ALS'] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 500], ['s2', 400]]),
    mod('L', 'prefix', [['l1', 2000]]), mod('M', 'prefix', [['m1', 2000]]),
    mod('F1', 'prefix', [['f1', 1000]]), mod('F2', 'prefix', [['f2', 1000]]),
    mod('D1', 'prefix', [['d1', 1000]], 'desecrated', ['kurgal_mod']), mod('D2', 'prefix', [['d2', 1000]], 'desecrated'),
    mod('D3', 'prefix', [['d3', 1000]], 'desecrated'),
    // In no pool: only the second-bone rule reads it.
    mod('DS', 'suffix', [['ds', 1]], 'desecrated'),
    mod('A', 'suffix', [['a1', 1000]]), mod('B', 'suffix', [['b1', 1000]]), mod('C', 'suffix', [['c1', 1000]]),
    mod('K', 'suffix', [['k1', 1000]]),
    mod('AL', 'prefix', [['al1', 1]], 'perfect_essence'), mod('AL2', 'prefix', [['al2', 1]], 'perfect_essence'),
    mod('ALS', 'suffix', [['als', 1]], 'perfect_essence'),
  ].map((m) => [m.id, m])),
};
const prices: Prices = {
  currency: {
    exalt: 500, annul: 500, chaos: 500, desecrate: 10, transmute: 1, augment: 1, regal: 2,
    'essence:perfect:AL': 3, 'essence:perfect:AL2': 4, 'essence:perfect:ALS': 50,
  },
  omens: {
    OmenofSinistralNecromancy: 5, OmenofDextralNecromancy: 5, OmenofLight: 3000, OmenoftheBlackblooded: 20,
  },
};
const without = (...keys: string[]): Prices => ({
  ...prices, currency: Object.fromEntries(Object.entries(prices.currency).filter(([k]) => !keys.includes(k))),
});

const locked = (modId: string): PlacedMod => ({ modId, tierName: '', fractured: true });
const held = (modId: string): PlacedMod => ({ modId, tierName: '' });
const item = (loose: string[], suffixes: PlacedMod[] = ['A', 'B', 'C'].map(held)): ItemState => ({
  base, level: 100, rarity: 'rare', prefixes: [locked('F1'), locked('F2'), ...loose.map(held)], suffixes,
});
const targets: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
const p = (400 / 900) * (0.92 ** 2 * (900 / 4900 + 2 * (2000 / 4900) * (900 / 2900)) + 2 * 0.92 * 0.08 * (900 / 4900));
const spare = { spare: { prefixes: 2, suffixes: 0 } };

const bone = { currency: 'desecrate', add: 'SP', minTierIndex: 1 } as const;
const frontier = (start: ItemState, t = targets, sheet = prices) => optimizeFromItem(data, sheet, start, t).frontier;
const allSteps = (start: ItemState, t = targets, sheet = prices): PlanStep[] =>
  frontier(start, t, sheet).flatMap((plan) => plan.steps);
const loops = (start: ItemState, sheet = prices) => loopChoices({
  data, prices: sheet, policy: undefined, start,
  missing: ['SP'], junk: start.prefixes.filter((m) => !m.fractured).map((m) => m.modId),
  tierOf: new Map([['SP', 1]]), bossOk: true, removable: { prefix: true, suffix: true },
});

describe('a: the loose slot is empty', () => {
  it('aims a bone at it: one attempt costs the bone, 10, and lands at p', () => {
    const [plan, ...rest] = frontier(item([]));
    expect(rest).toHaveLength(0);
    expect(plan!.steps).toEqual([bone]);
    expect(plan!.probability).toBeCloseTo(p, 12);
    expect(plan!.cost.expected).toBeCloseTo(10 / p, 9);
  });

  it('with a suffix also free, offers the plain bone and the Sinistral one', () => {
    // Targets SP A B with two suffixes held: a plain bone goes to the suffixes half the time, so p/2 for 10; the
    // omen, at 15 here (at its usual 5 the plain bone is simply worse), brings it back to p for 25.
    const two = item([], ['A', 'B'].map(held));
    const plans = frontier(two, targets.slice(0, 3), { ...prices, omens: { ...prices.omens, OmenofSinistralNecromancy: 15 } });
    expect(plans.map((x) => x.steps)).toEqual([[bone], [{ ...bone, constrainTo: 'prefix' }]]);
    expect(plans[0]!.probability).toBeCloseTo(p / 2, 12);
    expect(plans[0]!.cost.expected).toBeCloseTo(20 / p, 9);
    expect(plans[1]!.probability).toBeCloseTo(p, 12);
    expect(plans[1]!.cost.expected).toBeCloseTo(25 / p, 9);
  });
});

describe('b: the loose slot holds junk', () => {
  it('replaces it: a Sinistral Necromancy bone, 10 + 5, lands at p', () => {
    // The one removable prefix goes for certain, which puts L back in the draw: the same p.
    const [plan, ...rest] = frontier(item(['L']));
    expect(rest).toHaveLength(0);
    expect(plan!.steps).toEqual([{ ...bone, constrainTo: 'prefix', remove: 'L' }]);
    expect(plan!.probability).toBeCloseTo(p, 12);
    expect(plan!.cost.expected).toBeCloseTo(15 / p, 9);
  });

  it('carries the boss omen of a desecrated target, and buys the side omen once', () => {
    // D1 is the one Blackblooded prefix, so 1/1. 10 + Blackblooded 20 + Sinistral 5.
    const start = item(['L']);
    const t: TierTarget[] = [{ modId: 'D1' }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
    const step: PlanStep = { currency: 'desecrate', add: 'D1', boss: 'blackblooded', constrainTo: 'prefix', remove: 'L' };
    const [plan] = frontier(start, t);
    expect(plan!.steps).toEqual([step]);
    expect(plan!.probability).toBeCloseTo(1, 12);
    expect(plan!.cost.expected).toBeCloseTo(35, 9);
    // The side is the route's own; the boss omen may be left out, for less and less surely.
    const [omened, bare, ...rest] = leverOptions(data, prices, start, step);
    expect(rest).toHaveLength(0);
    expect(omened).toMatchObject({ prob: 1, cost: 35 });
    expect(bare!.step).not.toHaveProperty('boss');
    expect(bare!.cost).toBe(15);
    expect(bare!.prob).toBeLessThan(1);
  });
});

describe('c: the loose slot holds a desecrated mod', () => {
  it('takes it off with the cheapest Alloy, then replaces that', () => {
    // The Alloy (3) removes the one removable prefix for certain; the omened bone (15) follows: (3 + 15)/p.
    const [plan, ...rest] = frontier(item(['D2']));
    expect(rest).toHaveLength(0);
    expect(plan!.steps).toEqual([
      { currency: 'perfect-essence', add: 'AL', remove: 'D2' },
      { ...bone, constrainTo: 'prefix', remove: 'AL' },
    ]);
    expect(plan!.probability).toBeCloseTo(p, 12);
    expect(plan!.cost.expected).toBeCloseTo(18 / p, 9);
  });

  const usesAlloy = (steps: PlanStep[]) =>
    steps.some((s) => s.currency === 'perfect-essence' && (s.add === 'AL' || s.add === 'AL2'));

  it('not when a crafted mod is a target', () => {
    const t: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }, { modId: 'B' }, { modId: 'ALS' }];
    expect(usesAlloy(allSteps(item(['D2']), t))).toBe(false);
  });

  it('not when a crafted mod is held, wanted or not', () => {
    const junkCrafted = item(['D2'], ['A', 'B', 'ALS'].map(held));
    expect(usesAlloy(allSteps(junkCrafted, targets.slice(0, 3)))).toBe(false);
  });

  it('only on the side with the most fractured slots, as the true cost plays it', () => {
    const even = item(['D2'], [locked('A'), locked('B'), held('C')]);
    expect(usesAlloy(allSteps(even))).toBe(false);
  });
});

describe('a missing price means no unit', () => {
  it('no bone priced', () => {
    for (const start of [item([]), item(['L']), item(['D2'])]) {
      expect(loops(start, without('desecrate'))).toEqual([]);
      expect(allSteps(start, targets, without('desecrate')).some((s) => s.currency === 'desecrate')).toBe(false);
    }
  });

  it('an unpriced Alloy is not the free one: the next priced one is used, and with none there is no unit', () => {
    expect(allSteps(item(['D2']), targets, without('essence:perfect:AL'))[0])
      .toEqual({ currency: 'perfect-essence', add: 'AL2', remove: 'D2' });
    expect(loops(item(['D2']), without('essence:perfect:AL', 'essence:perfect:AL2'))).toEqual([]);
  });
});

describe('where no unit is offered', () => {
  it('a side with two loose slots is no loop side', () => {
    const one: ItemState = { ...item([]), prefixes: [locked('F1')] };
    expect(loops(one)).toEqual([]);
  });

  it('a second desecrated target would need a second bone', () => {
    expect(loopChoices({
      data, prices, policy: undefined, start: item([]),
      missing: ['SP', 'DS'], junk: [], tierOf: new Map(), bossOk: true, removable: { prefix: true, suffix: true },
    }).some((c) => c.target === 'SP')).toBe(false);
  });
});

describe('a route is never cheaper than the true cost', () => {
  // `restartCost: 0` is the step routes' own model: a miss goes back to the held item for nothing.
  for (const [name, loose] of [['a', []], ['b', ['L']], ['c', ['D2']]] as const) {
    it(`${name}: the true cost is at or under the cheapest route`, () => {
      const start = item([...loose]);
      const truth = markovFromItem(data, prices, start, targets, { ...spare, restartCost: 0, tolerance: 1e-9 });
      expect(truth.feasible).toBe(true);
      expect(truth.bound).toBe('exact');
      const cheapest = Math.min(...frontier(start).map((x) => x.cost.expected));
      expect(truth.expectedCost).toBeLessThanOrEqual(cheapest + 1e-6);
    });
  }
});

// A route used to bone first and take the old desecrated mod off afterwards, which the game refuses.
describe('no bone while a desecrated mod is still on the item', () => {
  for (const [name, junk] of [
    ['a desecrated-pool mod', held('D2')], ['an ordinary mod a bone placed', { ...held('L'), desecrated: true }],
  ] as const) {
    it(`takes ${name} off before the bone`, () => {
      const start: ItemState = { base, level: 100, rarity: 'rare', desecrated: true, prefixes: [junk], suffixes: [held('A')] };
      const boned = frontier(start, [{ modId: 'D1' }, { modId: 'A' }]).filter((x) => x.steps.some((s) => s.currency === 'desecrate'));
      expect(boned.length).toBeGreaterThan(0);
      for (const plan of boned) {
        expect(plan.probability).toBeGreaterThan(0);
        const off = plan.steps.findIndex((s) => 'remove' in s && s.remove === junk.modId);
        expect(off).toBeGreaterThanOrEqual(0);
        expect(off).toBeLessThan(plan.steps.findIndex((s) => s.currency === 'desecrate'));
      }
    });
  }
});
