import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { alchemyProbability, loadPatch, whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { alchemyOutcomes } from './markovAlchemy.ts';
import { decodeState, encodeState } from './markovState.ts';
import type { Dist, McState } from './markovState.ts';

/**
 * The Orb of Alchemy in the average cost (2026-12-23): Normal or Magic → Rare with four new random mods, the
 * item's own lost (poe2db.tw/us/Orb_of_Alchemy). On Precursor Tablets it takes a quarter off the usual craft.
 */

const mod = (id: string, type: 'prefix' | 'suffix', weight: number): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [{ name: `${id}1`, ilvl: 1, weight, ranges: [] }],
});
/** A base whose whole pool is these mods, so a plan that names them all has no junk to average over. */
const world = (mods: Mod[]): { data: PatchData; base: ItemBase } => {
  const ids = (t: 'prefix' | 'suffix') => mods.filter((m) => m.type === t).map((m) => m.id);
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: { normal: { prefixes: ids('prefix'), suffixes: ids('suffix') }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
  };
  return { base, data: { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['B', base]]) } };
};
const MODS = [mod('P1', 'prefix', 10), mod('P2', 'prefix', 30), mod('P3', 'prefix', 60), mod('S1', 'suffix', 20), mod('S2', 'suffix', 80)];
const { data: small, base: smallBase } = world(MODS);
/** Alchemy cheap, everything else dear: the plan is Alchemy, or another base. */
const cheap: Prices = { currency: { transmute: 1000, augment: 1000, regal: 1000, exalt: 1000, annul: 1000, chaos: 1000, alchemy: 1 }, omens: {} };
const FOUR = ['P1', 'P2', 'S1', 'S2'];

describe('the Orb of Alchemy, on a base small enough to check by hand', () => {
  const solve = (start: ItemState, prices: Prices, opts: MarkovOptions = {}): MarkovResult =>
    markovFromItem(small, prices, start, FOUR.map((modId) => ({ modId })), { restartCost: 9, solver: 'policy', ...opts });

  it('costs one base and one orb per try, at the odds of the four draws', () => {
    const p = alchemyProbability(small, smallBase, FOUR, { level: 82 });
    // The four are everything but P3, so the orb lands them when P3 is the mod left over.
    expect(p).toBeGreaterThan(0.01);
    expect(p).toBeLessThan(0.5);
    const r = solve(whiteItem(smallBase, 82), cheap);
    expect(r.bound).toBe('exact');
    // (1/p) orbs at 1 and (1/p − 1) more bases at 9 — the first base is the caller's.
    expect(r.expectedCost).toBeCloseTo(1 / p + 9 * (1 / p - 1), 6);
    expect(r.nodes.find((n) => n.isStart)?.action).toEqual({ currency: 'alchemy' });
  });

  it('keeps nothing of a Magic item: it costs from there what it costs from a white one', () => {
    const held: ItemState = { ...whiteItem(smallBase, 82), rarity: 'magic', prefixes: [{ modId: 'P3', tierName: 'P31' }] };
    const white = solve(whiteItem(smallBase, 82), cheap);
    // Starting over buys the item it started from, and either one is worth one orb.
    expect(solve(held, cheap).expectedCost).toBeCloseTo(white.expectedCost, 6);
  });

  it('is not played without a price, or when the player does not have it', () => {
    const { alchemy: _a, ...rest } = cheap.currency;
    for (const r of [solve(whiteItem(smallBase, 82), { ...cheap, currency: rest }),
      solve(whiteItem(smallBase, 82), cheap, { policy: { excluded: new Set(['alchemy']) } })]) {
      expect(r.feasible).toBe(true);
      expect(r.nodes.some((n) => n.action?.currency === 'alchemy')).toBe(false);
      expect(r.expectedCost).toBeGreaterThan(1000);
    }
  });

  it('is never played on a Rare item, nor on one with a fractured modifier', () => {
    const placed = { modId: 'P3', tierName: 'P31' };
    const rare = solve({ ...whiteItem(smallBase, 82), rarity: 'rare', prefixes: [placed] }, cheap);
    expect(rare.nodes.some((n) => n.action?.currency === 'alchemy')).toBe(false);
    // A Magic item that says it is fractured cannot exist, and an orb that dropped the locked mod would be wrong.
    const locked = solve({ ...whiteItem(smallBase, 82), rarity: 'magic', prefixes: [{ modId: 'P1', tierName: 'P11', fractured: true }] }, cheap);
    expect(locked.nodes.some((n) => n.action?.currency === 'alchemy')).toBe(false);
  });

  it('draws exactly four times, and stops where nothing is left to roll', () => {
    // Each draw adds a junk prefix while there are fewer than `room`.
    const draws = (room: number): number[] => {
      const draw = (s: McState): Dist => (s.jp < room ? new Map([[encodeState(0, 0, s.jp + 1, 0, 0, 'rare'), 1]]) : new Map());
      return [...alchemyOutcomes(encodeState, draw)].map(([k, p]) => { expect(p).toBe(1); expect(decodeState(k).rarity).toBe('rare'); return decodeState(k).jp; });
    };
    expect(draws(10)).toEqual([4]);
    expect(draws(3)).toEqual([3]);
  });
});

describe('the Orb of Alchemy on a Precursor Tablet', () => {
  const data = loadPatch('data/patches/0.5.0');
  const tablet = data.bases.get('Tablets_ritual')!;
  const solve = (opts: MarkovOptions = {}): MarkovResult => markovFromItem(data, loadFrozenPrices(), whiteItem(tablet, 100),
    [{ modId: 'Tablets/RitualAdditionalReroll' }], {
      restartCost: 5, spare: { prefixes: 2, suffixes: 1 }, fillOnFinish: true, solver: 'policy', policy: { excluded: new Set(['annul']) }, ...opts,
    });

  it('makes the craft cheaper, and playing it out on real tablets costs what it says', () => {
    const without = solve({ policy: { excluded: new Set(['annul', 'alchemy']) } });
    const seeds = [1, 2, 3].map((seed) => solve({ replay: { runs: 8_000, seed } }));
    const [r] = seeds;
    expect(r!.bound).toBe('exact');
    expect(without.bound).toBe('exact');
    expect(r!.expectedCost).toBeLessThan(without.expectedCost * 0.9);
    const means = seeds.map((s) => {
      if (!s.replay?.ok) throw new Error('the play-out declined');
      expect(s.replay.movesPerCraft['alchemy']).toBeGreaterThan(0.5);
      return s.replay.meanCost;
    });
    // Within the approximation that stays: a junk mod's family out of the pool on average (TODO 23).
    const mean = means.reduce((a, b) => a + b, 0) / means.length;
    expect(Math.abs(mean / r!.expectedCost - 1)).toBeLessThan(0.05);
  }, 60_000);
});
