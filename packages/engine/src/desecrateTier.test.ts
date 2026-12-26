// A route aims a bone at "this tier or better" (`minTierIndex` on a desecrate step), and what a bone places
// is the item's one desecrated mod. Hand-computed on a tiny synthetic Amulet.

import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './index.ts';
import type { PlanStep } from './plan.ts';
import { evaluatePlanFrom, planStates } from './plan.ts';

const mod = (id: string, weights: number[], source: Mod['source'] = 'normal', tags: string[] = []): Mod => ({
  id, source, type: 'prefix', family: id, tags, text: id,
  tiers: weights.map((weight, i) => ({ name: `t${i}`, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'Q'], suffixes: [] },
    desecrated: { prefixes: ['D'], suffixes: [] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([['Am', base]]),
  mods: new Map([mod('SP', [500, 400]), mod('Q', [1100]), mod('D', [1000], 'desecrated', ['kurgal_mod'])].map((m) => [m.id, m])),
};
const rare = (prefixes: PlacedMod[]): ItemState => ({ base, level: 100, rarity: 'rare', prefixes, suffixes: [] });
const prob = (state: ItemState, step: PlanStep) => evaluatePlanFrom(data, state, [step]).steps[0]!.prob;

describe('a bone aimed at a tier', () => {
  // D is the one desecrated modifier, so it is one of the three offers; SP and Q are the other two, for certain.
  // SP's better tier is 400 of its 900.
  it('counts only that tier or better; without one, any tier', () => {
    expect(prob(rare([]), { currency: 'desecrate', add: 'SP' })).toBeCloseTo(1, 12);
    expect(prob(rare([]), { currency: 'desecrate', add: 'SP', minTierIndex: 1 })).toBeCloseTo(400 / 900, 12);
  });

  it('keeps the tier through a replace', () => {
    // Full side of three; Q is the one removable mod. Offered on what is left: D, SP and Q.
    const full: ItemState = rare([{ modId: 'X', tierName: '', fractured: true }, { modId: 'Y', tierName: '', fractured: true },
      { modId: 'Q', tierName: 't0' }]);
    const held: PatchData = { ...data, mods: new Map([...data.mods, ['X', mod('X', [1])], ['Y', mod('Y', [1])]]) };
    const r = evaluatePlanFrom(held, full, [{ currency: 'desecrate', add: 'SP', minTierIndex: 1, constrainTo: 'prefix', remove: 'Q' }]);
    expect(r.total).toBeCloseTo(400 / 900, 12);
  });

  it('places the mod at that tier, flagged as the desecrated one', () => {
    const after = planStates(data, rare([]), [
      { currency: 'desecrate', add: 'SP', minTierIndex: 1 }, { currency: 'annul', remove: 'SP' },
    ])[1]!;
    expect(after.prefixes).toEqual([{ modId: 'SP', tierName: 't1', desecrated: true }]);
  });

  it('is never claimed by a boss draw, which weighs no tiers', () => {
    const step = { currency: 'desecrate', add: 'D', boss: 'blackblooded' } as const;
    expect(prob(rare([]), step)).toBeCloseTo(1, 12);
    expect(prob(rare([]), { ...step, minTierIndex: 1 })).toBe(0);
  });
});

describe('one desecrated mod at a time, on a side with room too', () => {
  it('refuses a bone on an item holding a desecrated mod', () => {
    expect(prob(rare([{ modId: 'D', tierName: 't0' }]), { currency: 'desecrate', add: 'SP' })).toBe(0);
  });

  it('takes a bone again once the desecrated mod is off', () => {
    const r = evaluatePlanFrom(data, rare([{ modId: 'D', tierName: 't0' }]), [
      { currency: 'annul', remove: 'D' }, { currency: 'desecrate', add: 'SP' },
    ]);
    expect(r.steps[1]!.prob).toBeGreaterThan(0);
  });

  it('counts an ordinary mod a bone placed as the one the Omen of Light takes', () => {
    const r = evaluatePlanFrom(data, rare([{ modId: 'Q', tierName: 't0' }]), [
      { currency: 'desecrate', add: 'SP' }, { currency: 'annul', remove: 'SP', omen: 'light' },
    ]);
    expect(r.steps[1]!.prob).toBe(1);
    // …and not a mod no bone placed.
    expect(prob(rare([{ modId: 'Q', tierName: 't0' }]), { currency: 'annul', remove: 'Q', omen: 'light' })).toBe(0);
  });

  it('refuses a second bone after one that landed an ordinary mod', () => {
    const r = evaluatePlanFrom(data, rare([]), [{ currency: 'desecrate', add: 'SP' }, { currency: 'desecrate', add: 'Q' }]);
    expect(r.steps[1]!.prob).toBe(0);
  });
});

describe('a Forgemark on what a bone placed', () => {
  it('takes the mark, and the item can take a bone again', () => {
    const names = ['H1', 'H2', 'H3', 'N', 'T'];
    const four: PatchData = {
      ...data,
      mods: new Map([...data.mods, ...names.map((id) => [id, { ...mod(id, [1000]), type: id === 'H3' ? 'suffix' : 'prefix' }] as const)]),
      bases: new Map([['Am', { ...base, pools: { ...base.pools, normal: { prefixes: ['N', 'T', 'H1'], suffixes: [] } } }]]),
    };
    const start: ItemState = {
      ...rare([{ modId: 'H1', tierName: 't0' }, { modId: 'H2', tierName: 't0' }]),
      level: 64, base: four.bases.get('Am')!, suffixes: [{ modId: 'H3', tierName: 't0' }],
    };
    const mark = (id: string) => evaluatePlanFrom(four, start, [
      { currency: 'desecrate', add: 'N' }, { currency: 'forgemark', marks: [id], adds: [{ modId: 'T' }] },
      { currency: 'annul', remove: id === 'N' ? 'H1' : 'H2' }, { currency: 'desecrate', add: 'H1' },
    ]).steps.map((s) => s.prob);
    expect(mark('N')[1]).toBeGreaterThan(0);
    expect(mark('H1')[1]).toBeGreaterThan(0);
    // Marked, the bone's modifier is gone and a second bone works; left on the item, it still refuses one.
    expect(mark('N')[3]).toBeGreaterThan(0);
    expect(mark('H1')[3]).toBe(0);
  });
});
