// A bone on a FULL side replaces (the maintainer's ruling, 2026-12-21): under a Necromancy side omen and
// with that side full, it removes a random non-fractured mod of that side and then adds; with no omen on
// a full item, it removes one from either side. The essence-cycle loop rests on it. Hand-computed on a
// tiny synthetic Amulet: every expectation is written out as the arithmetic it comes from.

import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './index.ts';
import { evaluatePlanFrom, planStates } from './plan.ts';
import { DESECRATION_OFFER_COUNT } from './probability.ts';

const tier = (weight: number) => ({ name: 't1', ilvl: 1, weight, ranges: [] });
const mod = (id: string, type: 'prefix' | 'suffix', weight: number, source: Mod['source'] = 'normal'): Mod =>
  ({ id, source, type, family: `fam_${id}`, tags: [], text: id, tiers: [tier(weight)] });
const MODS = [
  mod('P1', 'prefix', 1000), mod('P2', 'prefix', 1000), mod('P3', 'prefix', 1000), mod('Q', 'prefix', 2000),
  mod('A', 'prefix', 1000), // stands in for the Alloy's crafted prefix: on the item, outside the draw
  mod('S1', 'suffix', 1000), mod('S2', 'suffix', 1000), mod('S3', 'suffix', 1000), mod('S4', 'suffix', 1000),
  mod('D1', 'prefix', 1000, 'desecrated'), mod('D2', 'prefix', 1000, 'desecrated'),
  mod('E1', 'suffix', 1000, 'desecrated'),
];
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['P1', 'P2', 'P3', 'Q'], suffixes: ['S1', 'S2', 'S3', 'S4'] },
    desecrated: { prefixes: ['D1', 'D2'], suffixes: ['E1'] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(MODS.map((m) => [m.id, m])), bases: new Map([['Am', base]]) };
const pm = (modId: string, extra: Partial<PlacedMod> = {}): PlacedMod => ({ modId, tierName: 't1', ...extra });
const rare = (prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({ base, level: 100, rarity: 'rare', prefixes, suffixes });
const offered = (p: number) => 1 - (1 - p) ** DESECRATION_OFFER_COUNT;

// The video's item: two fractured prefixes, the Alloy's prefix, three suffixes.
const loop = rare([pm('P1', { fractured: true }), pm('P2', { fractured: true }), pm('A')], [pm('S1'), pm('S2'), pm('S3')]);

describe('a bone with a Necromancy omen on a full side replaces', () => {
  it('two fractured prefixes: the third goes for certain, then the draw runs on the freed slot', () => {
    // Removal: A is the one removable prefix, so 1. Draw (prefix only), held P1 P2 excluded:
    // P3 1000 + Q 2000 + D1 1000 + D2 1000 = 5000, so one draw lands D1 at 1000/5000.
    const r = evaluatePlanFrom(data, loop, [{ currency: 'desecrate', add: 'D1', constrainTo: 'prefix', remove: 'A' }]);
    expect(r.steps[0]!.prob).toBeCloseTo(offered(1000 / 5000), 12);
  });

  it('two removable mods on the side split the removal evenly', () => {
    const two = rare([pm('P1', { fractured: true }), pm('P2'), pm('A')], [pm('S1'), pm('S2'), pm('S3')]);
    // Removal of A: 1/2. Draw, held P1 P2 excluded: same 5000 pool, D1 at 1000/5000.
    const r = evaluatePlanFrom(data, two, [{ currency: 'desecrate', add: 'D1', constrainTo: 'prefix', remove: 'A' }]);
    expect(r.steps[0]!.prob).toBeCloseTo((1 / 2) * offered(1000 / 5000), 12);
  });

  it('never removes a fractured mod, nor one off the omen’s side', () => {
    const steps = (remove: string) => [{ currency: 'desecrate' as const, add: 'D1', constrainTo: 'prefix' as const, remove }];
    expect(evaluatePlanFrom(data, loop, steps('P1')).steps[0]!.prob).toBe(0);
    expect(evaluatePlanFrom(data, loop, steps('S1')).steps[0]!.prob).toBe(0);
  });

  it('a side with room adds without removing: the replace is refused there', () => {
    const room = rare([pm('P1', { fractured: true }), pm('A')], [pm('S1'), pm('S2'), pm('S3')]);
    expect(evaluatePlanFrom(data, room, [{ currency: 'desecrate', add: 'D1', constrainTo: 'prefix', remove: 'A' }]).steps[0]!.prob).toBe(0);
  });

  it('no bone while the item already holds a desecrated mod — the Alloy has to take it off first', () => {
    const carved = rare([pm('P1', { fractured: true }), pm('P2', { fractured: true }), pm('D2')], [pm('S1'), pm('S2'), pm('S3')]);
    expect(evaluatePlanFrom(data, carved, [{ currency: 'desecrate', add: 'D1', constrainTo: 'prefix', remove: 'D2' }]).steps[0]!.prob).toBe(0);
  });

  it('the walked item has lost the removed mod and gained the desecrated one', () => {
    // planStates gives the state BEFORE each step, so a trailing step exposes the one after the bone.
    const after = planStates(data, loop, [
      { currency: 'desecrate', add: 'D1', constrainTo: 'prefix', remove: 'A' }, { currency: 'annul', remove: 'S1' },
    ])[1]!;
    expect(after.prefixes.map((p) => p.modId)).toEqual(['P1', 'P2', 'D1']);
  });
});

describe('a bone with no omen on a full item replaces from either side', () => {
  it('removal is uniform over every non-fractured mod; the draw then has room only where it freed', () => {
    // Removable: A, S1, S2, S3 → 1/4 for A. After it, only the prefix side has room: the draw is the
    // prefix pool minus P1 P2 = 5000, D1 at 1000/5000.
    const r = evaluatePlanFrom(data, loop, [{ currency: 'desecrate', add: 'D1', remove: 'A' }]);
    expect(r.steps[0]!.prob).toBeCloseTo((1 / 4) * offered(1000 / 5000), 12);
  });

  it('a target on the other side from the removal cannot land', () => {
    // Removing S1 frees a suffix; D1 is a prefix and the prefix side is still full.
    expect(evaluatePlanFrom(data, loop, [{ currency: 'desecrate', add: 'D1', remove: 'S1' }]).steps[0]!.prob).toBe(0);
  });

  it('an item with room somewhere is not full: no replace without an omen', () => {
    const roomy = rare([pm('P1', { fractured: true }), pm('P2', { fractured: true }), pm('A')], [pm('S1'), pm('S2')]);
    expect(evaluatePlanFrom(data, roomy, [{ currency: 'desecrate', add: 'D1', remove: 'A' }]).steps[0]!.prob).toBe(0);
  });
});
