// What a bone offers (bone.ts): the rule worked by hand on a tiny pool, and against the 200 bones it was drawn from.
import { describe, expect, it } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './index.ts';
import { boneOffers, carvedCounts, loadPatch } from './index.ts';

const mod = (id: string, type: 'prefix' | 'suffix', weights: number[], source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: `f${id}`, tags: [], text: id,
  // A desecrated modifier needs item level 65 (the maintainer's ruling); its weight must count for nothing.
  tiers: weights.map((weight, i) => ({ name: `t${i}`, ilvl: source === 'desecrated' ? 65 : 1 + 40 * i, weight, ranges: [] })),
});
// Prefixes: X 1, Y 2, Z 1 + 2 by weight, and three desecrated. Suffixes: S and T, none desecrated.
const MODS = [
  mod('X', 'prefix', [1]), mod('Y', 'prefix', [2]), mod('Z', 'prefix', [1, 2]), mod('S', 'suffix', [1]), mod('T', 'suffix', [3]),
  mod('A', 'prefix', [10], 'desecrated'), mod('B', 'prefix', [500], 'desecrated'), mod('C', 'prefix', [9000], 'desecrated'),
];
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['X', 'Y', 'Z'], suffixes: ['S', 'T'] },
    desecrated: { prefixes: ['A', 'B', 'C'], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(MODS.map((m) => [m.id, m])), bases: new Map([['B', base]]) };
const item = (prefixes: string[] = [], level = 82): ItemState => ({
  base, level, rarity: 'rare', suffixes: [], prefixes: prefixes.map((modId): PlacedMod => ({ modId, tierName: 't0' })),
});
const onPrefix = { constrainTo: 'prefix' } as const;

describe('what a bone offers, by hand', () => {
  // Two ordinary of X 1, Y 2, Z 3: X is first 1/6, after Y 2/6·1/4, after Z 3/6·1/3 = 5/12. One: 1/6.
  const xInTwo = 5 / 12;
  const x = 0.92 ** 2 * xInTwo + 2 * 0.92 * 0.08 * (1 / 6);

  it('one of the three is desecrated for certain, the other two 8% of the time, each as likely as the next', () => {
    const each = (0.92 ** 2 + 2 * 2 * 0.92 * 0.08 + 3 * 0.08 ** 2) / 3;
    for (const id of ['A', 'B', 'C']) expect(boneOffers(data, item(), id, onPrefix)).toBeCloseTo(each, 12);
    expect(boneOffers(data, item(), 'X', onPrefix)).toBeCloseTo(x, 12);
  });

  it('settles the side first: with both open, each half the time', () => {
    expect(boneOffers(data, item(), 'X')).toBeCloseTo(x / 2, 12);
    // Three offers and only two suffixes: both are shown.
    expect(boneOffers(data, item(), 'S')).toBeCloseTo(1 / 2, 12);
    expect(boneOffers(data, item(), 'S', onPrefix)).toBe(0);
  });

  it('throws all three back onto the same side', () => {
    expect(boneOffers(data, item(), 'X', { reroll: true })).toBeCloseTo((1 - (1 - x) ** 2) / 2, 12);
  });

  it('shares an ordinary modifier among its tiers, and leaves out those under the bone’s minimum', () => {
    const z = boneOffers(data, item(), 'Z', onPrefix);
    expect(boneOffers(data, item(), 'Z', { ...onPrefix, minTierIndex: 1 })).toBeCloseTo((z * 2) / 3, 12);
    expect(boneOffers(data, item(), 'Z', { ...onPrefix, minTierIndex: 1, floor: 40 }))
      .toBeCloseTo(boneOffers(data, item(), 'Z', { ...onPrefix, floor: 40 }), 12);
  });

  it('offers no family the item holds, nothing on a full side, and no desecrated modifier below item level 65', () => {
    expect(boneOffers(data, item(['A']), 'A', onPrefix)).toBe(0);
    expect(boneOffers(data, item(['A', 'B']), 'C', onPrefix)).toBe(1); // the one left is the one for certain
    expect(boneOffers(data, item(['A', 'B', 'X']), 'C')).toBe(0);
    expect(boneOffers(data, item([], 64), 'A', onPrefix)).toBe(0);
    for (const id of ['X', 'Y', 'Z']) expect(boneOffers(data, item([], 64), id, onPrefix)).toBeCloseTo(1, 12);
    expect(boneOffers(data, item(), 'nope')).toBe(0);
  });

  it('shows one, two or three desecrated ones, never none where the side has any', () => {
    expect(carvedCounts(0)).toEqual([1, 0, 0, 0]);
    expect(carvedCounts(1)).toEqual([0, 1, 0, 0]);
    for (const n of [2, 3, 8]) expect(carvedCounts(n).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(carvedCounts(8)[1]).toBeCloseTo(0.8464, 12);
    expect(carvedCounts(2)[3]).toBe(0);
  });
});

// 200 bones on a bow of item level 65 with one prefix open, the Lightning and Physical damage ones fractured, counted by
// Krakenbul of the Prohibited Library Discord (2026-12-26). The bones had a minimum modifier level of 26.
describe('200 counted bones', () => {
  const real = loadPatch('data/patches/0.5.0');
  const bow = real.bases.get('Bows')!;
  const locked = (id: string): PlacedMod => ({ modId: id, tierName: real.mods.get(id)!.tiers[0]!.name, fractured: true });
  const held: ItemState = {
    base: bow, level: 65, rarity: 'rare', suffixes: [],
    prefixes: [locked('Bows/LocalLightningDamage'), locked('Bows/LocalPhysicalDamage')],
  };
  const seen: Record<string, number> = {
    LocalColdDamage: 91, LocalFireDamage: 74, LocalAccuracyRating: 74, IncreasedWeaponElementalDamagePercent: 61,
    LocalIncreasedPhysicalDamagePercentAndAccuracyRating: 51, LocalPhysicalDamagePercent: 19,
    Desecrated_CompanionDamage: 35, Desecrated_ProjectileDamage: 33, Desecrated_ColdResistancePenetration: 31,
    Desecrated_IncreasedAttackAreaOfEffect: 31, Desecrated_FireResistancePenetration: 31, Desecrated_EquipmentModifierEffect: 29,
    Desecrated_ChainFromTerrain: 22, Desecrated_LightningResistancePenetration: 18,
  };
  const odds = (id: string): number => boneOffers(real, held, `Bows/${id}`, { floor: 26, constrainTo: 'prefix' });

  it('are 600 offers of the modifiers the rule says can come, and no others', () => {
    const could = [...bow.pools.normal.prefixes, ...bow.pools.desecrated.prefixes].map((id) => id.slice(5)).filter((id) => odds(id) > 0);
    expect(could.sort()).toEqual(Object.keys(seen).sort());
    expect(Object.values(seen).reduce((a, b) => a + b, 0)).toBe(600);
    expect(could.reduce((s, id) => s + odds(id), 0)).toBeCloseTo(3, 9);
  });

  it('come as often as the rule says', () => {
    const chi2 = Object.entries(seen).reduce((s, [id, n]) => s + (n - 200 * odds(id)) ** 2 / (200 * odds(id) * (1 - odds(id))), 0);
    expect(chi2).toBeLessThan(26.1); // 13 degrees of freedom, 1.6 in 100
    // 170 showed one desecrated modifier, 30 two, none three or none.
    const [, one, two] = carvedCounts(8);
    expect(Math.abs(170 - 200 * one)).toBeLessThan(2 * Math.sqrt(200 * one * (1 - one)));
    expect(Math.abs(30 - 200 * two)).toBeLessThan(2 * Math.sqrt(200 * two * (1 - two)));
  });
});
