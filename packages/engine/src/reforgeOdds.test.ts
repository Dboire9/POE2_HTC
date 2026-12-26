// The whole reveal distribution (reforgeOdds.ts). The rules it shares with `forgemarkProbability` are held to
// that function's answers, on the shipped pools, and the exactness claims to sums written out by hand.

import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './types.ts';
import { forgemarkProbability } from './probability.ts';
import { reforgeOdds, type ReforgeWant } from './reforgeOdds.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';

const W: Record<string, number> = { P1: 300, P2: 200, P3: 500, P4: 250, S1: 100, S2: 400, S3: 150, S4: 350 };
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const ALL: Mod[] = Object.keys(W).map((id) => ({
  id, source: 'normal', type: id.startsWith('P') ? 'prefix' : 'suffix', family: `fam_${id}`, tags: [], text: id,
  tiers: [tier('t1', 1, W[id]!)],
}));
const base: ItemBase = {
  id: 'B', name: 'B', category: 'Rings',
  pools: {
    normal: { prefixes: ['P1', 'P2', 'P3', 'P4'], suffixes: ['S1', 'S2', 'S3', 'S4'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(ALL.map((m) => [m.id, m])), bases: new Map([['B', base]]) };
const placed = (modId: string): PlacedMod => ({ modId, tierName: 't1' });
const item = (prefixes: string[], suffixes: string[], level = 64): ItemState => ({
  base, level, rarity: 'rare', prefixes: prefixes.map(placed), suffixes: suffixes.map(placed),
});
const ok = (...args: Parameters<typeof reforgeOdds>) => {
  const r = reforgeOdds(...args);
  if (r.refusal !== undefined) throw new Error(r.refusal);
  return r;
};
const chanceOf = (r: ReturnType<typeof ok>, id: string) => r.landing.find((o) => o.modId === id)?.chance ?? 0;

describe('reforge odds — by hand', () => {
  it('two marks draw one after another, without repeating a family', () => {
    // P1 P2 P3 | S1 S2 S3, mark P3 and S3: each side has one slot, so whichever side draws first, the other
    // side draws second. Pools: P3 500 + P4 250 = 750, S3 150 + S4 350 = 500, together 1250.
    const r = ok(data, item(['P1', 'P2', 'P3'], ['S1', 'S2', 'S3']), ['P3', 'S3'], [{ modId: 'P4' }, { modId: 'S4' }]);
    expect(r.all).toBeCloseTo((250 / 750) * (350 / 500), 12);
    expect(r.distribution[0]).toBeCloseTo((500 / 750) * (150 / 500), 12);
    expect(r.atLeastOne).toBeCloseTo(1 - (500 / 750) * (150 / 500), 12);
    expect(chanceOf(r, 'P4')).toBeCloseTo(1 / 3, 12);
  });

  it('keeping a modifier as a blocker raises the wanted one’s odds', () => {
    const held = ok(data, item(['P1', 'P2'], ['S1', 'S2']), ['S2'], [{ modId: 'P4' }]);
    const bare = ok(data, item(['P1'], ['S1', 'S2']), ['S2'], [{ modId: 'P4' }]);
    expect(held.all).toBeGreaterThan(bare.all);
  });

  it('the marked modifier’s own family can come back', () => {
    expect(chanceOf(ok(data, item(['P1', 'P2'], ['S1', 'S2']), ['P1'], []), 'P1')).toBeCloseTo(300 / 1550, 12);
  });

  it('a Magic item holds one modifier a side, so a full other side leaves the reveal only its own', () => {
    const magic = (p: string[], s: string[]): ItemState => ({ ...item(p, s), rarity: 'magic' });
    // P1 kept: the reveal is a suffix for certain, S4 at 350 of 1000.
    const r = ok(data, magic(['P1'], ['S1']), ['S1'], [{ modId: 'S4' }]);
    expect(r.all).toBeCloseTo(350 / 1000, 12);
    expect(chanceOf(r, 'P2')).toBe(0);
    // Alone, it can come back on either side. Both marked, one lands on each, whichever is drawn first.
    expect(chanceOf(ok(data, magic(['P1'], []), ['P1'], []), 'S4')).toBeCloseTo(350 / 2250, 12);
    expect(ok(data, magic(['P1'], ['S1']), ['P1', 'S1'], [{ modId: 'P4' }, { modId: 'S4' }]).all).toBeCloseTo((250 / 1250) * (350 / 1000), 12);
  });

  it('refuses what the game refuses', () => {
    const four = item(['P1', 'P2'], ['S1', 'S2']);
    const why = (i: ItemState, marks = ['P1']) => reforgeOdds(data, i, marks, []).refusal;
    expect(why({ ...item([], []), rarity: 'normal' })).toBe('rarity');
    expect(why({ ...four, prefixes: [{ ...placed('P1'), fractured: true }, placed('P2')] }, ['P2'])).toBe('fractured');
    expect(why({ ...four, prefixes: [{ ...placed('P1'), desecrated: true }, placed('P2')] })).toBeUndefined();
    expect(why(item(['P1'], [], 65))).toBe('item-level');
    // Under Greater's minimum modifier level nothing is revealed; above it a mod with low tiers only keeps its best.
    expect(reforgeOdds(data, item(['P1'], [], 30), ['P1'], [], 'greater').refusal).toBe('nothing-rolls');
    expect(reforgeOdds(data, item(['P1'], [], 65), ['P1'], [], 'greater').refusal).toBeUndefined();
    expect(reforgeOdds(data, item(['P1'], [], 65), ['P1'], [], 'base').refusal).toBe('item-level');
  });
});

describe('reforge odds — against forgemarkProbability, on the shipped boots', () => {
  const shipped = loadShippedPatch(SHIPPED_PATCH_DIR);
  const boots = shipped.bases.get('Boots_int')!;
  const id = (m: string) => `Boots_int/${m}`;
  const on = (m: string): PlacedMod => ({ modId: id(m), tierName: shipped.mods.get(id(m))!.tiers[0]!.name });
  const held: ItemState = {
    base: boots, level: 82, rarity: 'rare',
    prefixes: ['IncreasedLife', 'IncreasedMana'].map(on), suffixes: ['StunThreshold', 'ReducedShockDuration'].map(on),
  };
  const wanted: ReforgeWant[] = [
    { modId: id('MovementVelocity'), minTierIndex: 4 }, { modId: id('LocalEnergyShield') },
    { modId: id('FireResistance'), minTierIndex: 5 }, { modId: id('ColdResistance') },
  ];
  // Both sides open after the marks, and three marks: order and side caps both matter.
  const marks = [id('IncreasedMana'), id('StunThreshold'), id('ReducedShockDuration')];

  it.each(['greater', 'perfect'] as const)('one modifier landing is the same number (%s)', (grade) => {
    const r = ok(shipped, held, marks, [], grade);
    expect(r.landing.length).toBeGreaterThan(10);
    for (const o of r.landing) {
      expect(o.chance).toBeCloseTo(forgemarkProbability(shipped, held, marks, [{ modId: o.modId }], { currencyTier: grade }), 12);
      for (const t of o.tiers) expect(t.chance).toBeGreaterThan(0);
      expect(o.tiers.reduce((s, t) => s + t.chance, 0)).toBeCloseTo(o.chance, 12);
    }
  });

  it('every mark on a wanted one is the sum over which of them, at their tiers', () => {
    const r = ok(shipped, held, marks, wanted, 'greater');
    let sum = 0;
    for (let a = 0; a < wanted.length; a++) {
      for (let b = a + 1; b < wanted.length; b++) {
        for (let c = b + 1; c < wanted.length; c++) {
          sum += forgemarkProbability(shipped, held, marks, [wanted[a]!, wanted[b]!, wanted[c]!], { currencyTier: 'greater' });
        }
      }
    }
    expect(sum).toBeGreaterThan(0);
    expect(r.all).toBeCloseTo(sum, 12);
    expect(r.distribution.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 12);
    // Each mark that lands on a wanted one is counted once.
    const mean = r.distribution.reduce((s, p, k) => s + p * k, 0);
    const marginals = wanted.reduce((s, w) => s + forgemarkProbability(shipped, held, marks, [w], { currencyTier: 'greater' }), 0);
    expect(mean).toBeCloseTo(marginals, 12);
  });
});
