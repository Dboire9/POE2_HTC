import { describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { ItemState } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { markovNarrowed } from './markovNarrowed.ts';
import { OUT_OF_ROOM, overRoom } from './markovRoom.ts';
import type { TierTarget } from './optimize.ts';

vi.setConfig({ testTimeout: 300_000 });

// A craft too big for the browser has to stop by itself: past its limit the browser closes the tab, and nothing can catch that.
const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Rings')!;
const prices: Prices = { ...loadFrozenPrices(), forgemarks: { gold: 40, gold_greater: 40, gold_perfect: 40 } };
const tierOf = (id: string, display: number): number => data.mods.get(`Rings/${id}`)!.tiers.length - display;
const at = (id: string, display: number, slot?: number): TierTarget =>
  ({ modId: `Rings/${id}`, minTierIndex: tierOf(id, display), ...(slot === undefined ? {} : { slot }) });
const on = (id: string, display: number) => ({ modId: `Rings/${id}`, tierName: data.mods.get(`Rings/${id}`)!.tiers[tierOf(id, display)]!.name });
const ring: ItemState = { base, level: 82, rarity: 'rare', prefixes: [on('IncreasedLife', 3)], suffixes: [on('Strength', 8)] };
const either = [at('IncreasedLife', 3), at('FireResistance', 3, 1), at('ColdResistance', 1, 1)];
const opts: MarkovOptions = { solver: 'policy', heuristicSeed: true };
const solve = (room?: number, item = ring, more: MarkovOptions = {}) =>
  markovFromItem(data, prices, item, either, { ...opts, ...more, ...(room === undefined ? {} : { room }) });

describe('counting what a craft takes', () => {
  it('is over once the count is, and early only where what is built says it plainly', () => {
    expect(overRoom(undefined, 1e12)).toBe(false);
    expect([overRoom(100, 100), overRoom(100, 101)]).toEqual([false, true]);
    // A twentieth built says nothing yet; half built, 80 makes 160 and 60 only 120.
    expect(overRoom(100, 20, 1, 20)).toBe(false);
    expect([overRoom(100, 80, 1, 2), overRoom(100, 60, 1, 2)]).toEqual([true, false]);
  });
});

describe('a craft with less room than it needs', () => {
  it('stops without a number and says it is memory, not time', () => {
    expect(solve(1e4)).toMatchObject({ feasible: false, stoppedEarly: true, outOfRoom: true, reason: OUT_OF_ROOM });
  });

  it('answers the same as ever where there is room', () => {
    const [free, wide] = [solve(), solve(1e12)];
    expect(free.bound).toBe('exact');
    expect(wide.expectedCost).toBe(free.expectedCost);
    expect(wide.outOfRoom).toBeUndefined();
  });

  it('is given a smaller one that fits, still marked', () => {
    const full = solve();
    const got = markovNarrowed(data, prices, ring, either, { ...opts, room: 1e12 }, solve(1e4));
    expect(got).toMatchObject({ feasible: true, bound: 'upper', outOfRoom: true });
    expect(got.expectedCost).toBeGreaterThanOrEqual(full.expectedCost - 1e-9);
  });

  it('never gives a number under the true cost, whatever the room', () => {
    const full = solve().expectedCost;
    const white = whiteItem(base, 82);
    const fullWhite = solve(undefined, white, { restartCost: 1 }).expectedCost;
    const seen = new Set<string>();
    for (const room of [3e4, 1e5, 3e5, 1e6, 3e6, 1e7, 3e7, 1e8]) {
      for (const [r, least] of [[solve(room), full], [solve(room, white, { restartCost: 1 }), fullWhite]] as const) {
        seen.add(r.feasible ? r.bound : 'none');
        if (r.feasible && r.bound !== 'lower') expect(r.expectedCost).toBeGreaterThanOrEqual(least * (1 - 1e-6));
        if (!r.feasible) expect(r.outOfRoom).toBe(true);
      }
    }
    // Both ends were met: rooms too small for anything, and rooms enough for all of it.
    expect(seen.has('none') && seen.has('exact')).toBe(true);
  });
});
