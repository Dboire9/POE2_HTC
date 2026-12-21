import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { TierTarget } from './optimize.ts';

// The essence-cycle loop (a player's video, 2026-12-21; the maintainer's rulings of that day): an Amulet with
// two fractured prefixes and three wanted suffixes, hunting Spirit at its better tier with bones.
//   1. a bone on the open prefix — the only open slot, so no omen is needed;
//   2. on a miss the bone's mod sits on a full prefix side, and the one removable prefix: an Alloy that adds a
//      prefix must take it off (the full-side rule) — the Omen of Light's work for a few exalts;
//   3. a Sinistral Necromancy bone on the full prefix side then REPLACES the Alloy's mod (the bone rule).
// Spirit is an ORDINARY prefix here, as on the shipped Amulets: a plain bone draws ordinary and desecrated
// mods together, so it can land it.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][], source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M', 'F1', 'F2'], suffixes: ['A', 'B', 'C', 'K'] },
    desecrated: { prefixes: ['D1', 'D2', 'D3'], suffixes: [] },
    essence: { prefixes: ['AL'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 500], ['s2', 400]]),
    mod('L', 'prefix', [['l1', 2000]]), mod('M', 'prefix', [['m1', 2000]]),
    mod('F1', 'prefix', [['f1', 1000]]), mod('F2', 'prefix', [['f2', 1000]]),
    mod('D1', 'prefix', [['d1', 1000]], 'desecrated'), mod('D2', 'prefix', [['d2', 1000]], 'desecrated'),
    mod('D3', 'prefix', [['d3', 1000]], 'desecrated'),
    mod('A', 'suffix', [['a1', 1000]]), mod('B', 'suffix', [['b1', 1000]]), mod('C', 'suffix', [['c1', 1000]]),
    mod('K', 'suffix', [['k1', 1000]]),
    mod('AL', 'prefix', [['al1', 1]], 'perfect_essence'),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const prices: Prices = {
  currency: {
    exalt: 500, annul: 500, chaos: 500, desecrate: 10, transmute: 1, augment: 1, regal: 2,
    'essence:perfect:AL': 3,
  },
  omens: { OmenofSinistralNecromancy: 5, OmenofDextralNecromancy: 5, OmenofLight: 3000 },
};
const noAlloy: Prices = { ...prices, currency: Object.fromEntries(Object.entries(prices.currency).filter(([k]) => !k.startsWith('essence:'))) };
const start: ItemState = {
  base, level: 100, rarity: 'rare',
  prefixes: [{ modId: 'F1', tierName: 'f1', fractured: true }, { modId: 'F2', tierName: 'f2', fractured: true }],
  suffixes: [{ modId: 'A', tierName: 'a1' }, { modId: 'B', tierName: 'b1' }, { modId: 'C', tierName: 'c1' }],
};
const targets: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
// The two fractured prefixes stay on the finished item: two prefixes asked as "any".
const opts: MarkovOptions = { spare: { prefixes: 2, suffixes: 0 }, tolerance: 1e-9 };

function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('the essence-cycle loop in the true cost', () => {
  it('plays bone → Alloy → Sinistral Necromancy bone, and never buys the Omen of Light', () => {
    const r = markovFromItem(data, prices, start, targets, opts);
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    const moves = [...r.policy.values()];
    expect(moves.some((a) => a.currency === 'perfect-essence' && a.remover === true)).toBe(true);
    expect(moves.some((a) => a.currency === 'desecrate' && a.side === 'prefix')).toBe(true);
    expect(moves.some((a) => a.currency === 'annul' && a.light === true)).toBe(false);
  });

  it('costs about what the loop costs by hand', () => {
    // A bone draws the prefix side only (the suffixes are full): SP 500 + 400, L 2000, M 2000, D 3×1000 =
    // 7,900, and SP's better tier is 400 of it. Three offers: p = 1 − (1 − 400/7900)³ per bone. The first
    // bone costs 10; every miss costs the Alloy (3) and an omened bone (10 + 5). Keeping the worse Spirit
    // tier is no better than junk (the Alloy takes either), so E ≈ 10 + (1/p − 1)·18.
    const p = 1 - (1 - 400 / 7900) ** 3;
    const byHand = 10 + (1 / p - 1) * 18;
    const r = markovFromItem(data, prices, start, targets, opts);
    expect(r.expectedCost).toBeCloseTo(byHand, 6);
  });

  it('without an Alloy priced the same craft costs far more (the Omen of Light or worse)', () => {
    const withLoop = markovFromItem(data, prices, start, targets, opts);
    const without = markovFromItem(data, noAlloy, start, targets, opts);
    expect(withLoop.expectedCost).toBeLessThan(without.expectedCost * 0.2);
  });

  it('agrees with its replay on real items', () => {
    for (const seed of [3, 4]) {
      const r = markovFromItem(data, prices, start, targets, { ...opts, replay: { runs: 6_000, seed } });
      const rp = played(r.replay);
      expect(rp.movesPerCraft['perfect-essence'] ?? 0).toBeGreaterThan(0);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
    }
  });
});
