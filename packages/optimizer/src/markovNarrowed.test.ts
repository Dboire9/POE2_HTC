import { describe, it, expect, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { markovNarrowed, narrowings, NARROWED_TRIES } from './markovNarrowed.ts';
import type { TierTarget } from './optimize.ts';

// Real solves: a loaded machine takes minutes over what takes seconds alone.
vi.setConfig({ testTimeout: 300_000 });

const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Rings')!;
const tierOf = (id: string, display: number): number => data.mods.get(`Rings/${id}`)!.tiers.length - display;
const at = (id: string, display: number, slot?: number): TierTarget =>
  ({ modId: `Rings/${id}`, minTierIndex: tierOf(id, display), ...(slot === undefined ? {} : { slot }) });
const on = (id: string, display: number) => ({ modId: `Rings/${id}`, tierName: data.mods.get(`Rings/${id}`)!.tiers[tierOf(id, display)]!.name });
/** The frozen sheet with a Forgemark on it: it was frozen before them. */
const prices: Prices = { ...loadFrozenPrices(), forgemarks: { gold: 40, gold_greater: 40, gold_perfect: 40 } };
/** One of its kind: Life as wanted, and a suffix nobody asked for. */
const ring: ItemState = { base, level: 82, rarity: 'rare', prefixes: [on('IncreasedLife', 3)], suffixes: [on('Strength', 8)] };
const either = [at('IncreasedLife', 3), at('FireResistance', 3, 1), at('ColdResistance', 1, 1)];
/** Too much to build in a minute by the clock below, where `either` is not. */
const wide = [...either, at('IncreasedMana', 3)];
const opts: MarkovOptions = { solver: 'policy', heuristicSeed: true };
const none: MarkovResult = { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact', nodes: [], edges: [], policy: new Map() };
const ranOut: MarkovResult = { ...none, stoppedEarly: true };

describe('a held item whose craft ran out of time (markovNarrowed.ts)', () => {
  it('is given the cheapest smaller craft that finishes it, as a ceiling', () => {
    const got = markovNarrowed(data, prices, ring, either, opts, ranOut);
    const full = markovFromItem(data, prices, ring, either, opts);
    const alone = [either[1]!, either[2]!].map((t) => markovFromItem(data, prices, ring, [either[0]!, t], { ...opts, forgemarks: false, fracturing: false }).expectedCost);
    expect(full.bound).toBe('exact');
    expect(got.feasible).toBe(true);
    expect(got.bound).toBe('upper');
    expect(got.converged).toBe(false);
    expect(got.expectedCost).toBeCloseTo(Math.min(...alone), 6);
    // A ceiling: the craft as asked costs no more, and the two choices are not the same price.
    expect(got.expectedCost).toBeGreaterThanOrEqual(full.expectedCost - 1e-6);
    expect(Math.max(...alone)).toBeGreaterThan(Math.min(...alone) * 1.1);
  });

  it('keeps a lower ceiling the solve already had, and replaces a floor', () => {
    const cheap: MarkovResult = { ...none, feasible: true, expectedCost: 0.5, converged: false, bound: 'upper' };
    expect(markovNarrowed(data, prices, ring, either, opts, cheap)).toBe(cheap);
    const got = markovNarrowed(data, prices, ring, either, opts, { ...cheap, bound: 'lower' });
    expect(got.bound).toBe('upper');
    expect(got.expectedCost).toBeGreaterThan(0.5);
  });

  it('leaves a settled craft, one refused for another reason and one that can start over as they were', () => {
    const settled: MarkovResult = { ...none, feasible: true, expectedCost: 1e9 };
    const refused: MarkovResult = { ...none, reason: 'no' };
    expect(markovNarrowed(data, prices, ring, either, opts, settled)).toBe(settled);
    expect(markovNarrowed(data, prices, ring, either, opts, refused)).toBe(refused);
    expect(markovNarrowed(data, prices, ring, either, { ...opts, restartCost: 1 }, ranOut)).toBe(ranOut);
  });

  it('does not solve the very same craft again, where it has no "or" and nothing to lock', () => {
    const one = [at('IncreasedLife', 3), at('FireResistance', 3)];
    const run = (targets: readonly TierTarget[], more: MarkovOptions): boolean => {
      const seen = vi.fn();
      const r = markovNarrowed(data, prices, ring, targets, { ...opts, ...more, onProgress: seen }, ranOut);
      expect(r === ranOut).toBe(seen.mock.calls.length === 0);
      return r !== ranOut;
    };
    const bare: MarkovOptions = { forgemarks: false, fracturing: false };
    expect(run(one, bare)).toBe(false);
    // With a choice there is a smaller craft; with a lock to play, one without it.
    expect(run(either, bare)).toBe(true);
    expect(run(one, { fracturing: false })).toBe(true);
    const four: ItemState = { ...ring, prefixes: [on('IncreasedLife', 3), on('IncreasedMana', 8)], suffixes: [on('Strength', 8), on('Dexterity', 8)] };
    const orb: Prices = { ...prices, currency: { ...prices.currency, fracture: 5 } };
    const seen = vi.fn();
    markovNarrowed(data, orb, four, one, { ...opts, forgemarks: false, onProgress: seen }, ranOut);
    expect(seen).toHaveBeenCalled();
  });

  it('moves the bar on through each smaller craft, never back', () => {
    const seen: number[] = [];
    markovNarrowed(data, prices, ring, either, { ...opts, onProgress: (p) => {
      expect(p.phase).toBe('narrowed');
      seen.push(p.done / p.total);
    } }, ranOut);
    expect(seen.every((f, i) => f >= (seen[i - 1] ?? 0))).toBe(true);
    expect(seen.some((f) => f > 0 && f < 0.5)).toBe(true);
    expect(seen.at(-1)).toBe(1);
  });

  // A clock that jumps a second at every look: the building is judged hopeless long before its time is up.
  it('is turned to as soon as the building is plainly too long, and only for an item there is one of', () => {
    const run = (more: MarkovOptions, step: number): { early: boolean; spent: number } => {
      const from = Date.now();
      let now = from;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += step));
      try {
        const r = markovFromItem(data, prices, ring, wide, { ...opts, buildMillis: 60_000, ...more });
        return { early: r.stoppedEarly === true, spent: now - from };
      } finally { clock.mockRestore(); }
    };
    const only = run({}, 1000);
    expect(only.early).toBe(true);
    expect(only.spent).toBeLessThan(30_000);
    const again = run({ restartCost: 1 }, 1000);
    expect(again.early).toBe(true);
    expect(again.spent).toBeGreaterThan(60_000);
    // In good time, it is built whole.
    expect(run({}, 1).early).toBe(false);
  });

  it('takes one modifier per slot, what the item holds first, and only so many', () => {
    const cold: ItemState = { ...ring, suffixes: [on('ColdResistance', 5)] };
    const names = (l: readonly (readonly TierTarget[])[]): string[] => l.map((t) => t.map((x) => x.modId.replace('Rings/', '')).join('+'));
    expect(names(narrowings(ring, either))).toEqual(['IncreasedLife+FireResistance', 'IncreasedLife+ColdResistance']);
    expect(names(narrowings(cold, either))).toEqual(['IncreasedLife+ColdResistance', 'IncreasedLife+FireResistance']);
    const many = ['Fire', 'Cold', 'Lightning', 'Chaos'].map((e) => at(`${e}Resistance`, 3, 1));
    expect(narrowings(ring, many)).toHaveLength(NARROWED_TRIES);
  });
});
