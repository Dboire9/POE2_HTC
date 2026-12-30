import { describe, it, expect, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { BONE_KEYS, markovBoneFreeFirst } from './markovBoneFree.ts';
import { markovLocksLast } from './markovLockFree.ts';
import { methodCraft, sameLattice } from './markovMethod.ts';
import { forgeSuffixOf, type StateKey } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// Real solves: a loaded machine takes minutes over what takes seconds alone.
vi.setConfig({ testTimeout: 300_000 });

const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Rings')!;
const white: ItemState = { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
const at = (id: string, up: number): TierTarget => ({ modId: `Rings/${id}`, minTierIndex: data.mods.get(`Rings/${id}`)!.tiers.length - up });
const opts: MarkovOptions = { restartCost: 1, solver: 'policy', heuristicSeed: true, keepRoutes: true, spare: { prefixes: 1, suffixes: 1 } };
/** The frozen sheet with every lock at the price a test asks for: it was frozen before Forgemarks. */
const locksAt = (price: number): Prices => {
  const sheet = loadFrozenPrices();
  return { ...sheet, currency: { ...sheet.currency, fracture: price }, forgemarks: { gold: price, gold_greater: price, gold_perfect: price } };
};
const targets = [at('IncreasedLife', 3), at('FireResistance', 3)];
/** `lockCeiling: Infinity` leaves no lock out: the craft solved at once, as it was before. */
const both = (prices: Prices, t: readonly TierTarget[] = targets) => [
  markovBoneFreeFirst(data, prices, white, t, opts),
  markovBoneFreeFirst(data, prices, white, t, { ...opts, lockCeiling: Infinity }),
] as const;
const locked = (keys: readonly StateKey[]): number => keys.filter((k) => forgeSuffixOf(k) !== '').length;
const locks = (r: { readonly policy: ReadonlyMap<string, { readonly currency: string }> }): boolean =>
  [...r.policy.values()].some((a) => a.currency === 'forgemark' || a.currency === 'fracture');

describe('locks that cannot pay are never built (markovLockFree.ts)', () => {
  it('leaves out every lock dearer than the craft, at the same exact cost', () => {
    const [last, once] = both(locksAt(1e6));
    expect(once.bound).toBe('exact');
    expect(last.bound).toBe('exact');
    expect(last.expectedCost).toBeCloseTo(once.expectedCost, 6);
    // The point of it: those states are gone, and they were most of the craft.
    expect(locked(last.routes!.keys)).toBe(0);
    expect(locked(once.routes!.keys)).toBeGreaterThan(once.routes!.keys.length / 2);
  });

  it('keeps the locks that can pay, and plays them where they do', () => {
    const [last, once] = both(locksAt(0.05));
    expect(last.bound).toBe('exact');
    expect(locks(once)).toBe(true);
    expect(locks(last)).toBe(true);
    expect(last.expectedCost / once.expectedCost).toBeCloseTo(1, 4);
    // …and they do pay here, so an answer without them would be a dearer one.
    expect(last.expectedCost).toBeLessThan(0.99 * both(locksAt(1e6))[0].expectedCost);
  });

  // The solve with bones plays the locks again, so what this one leaves out only shows on its own.
  it('plays them in the plan without bones too, which is the answer when the one with them runs out', () => {
    const noBones = { ...opts, policy: { excluded: new Set(BONE_KEYS) } };
    const last = markovLocksLast(data, locksAt(0.05), white, targets, noBones);
    const once = markovLocksLast(data, locksAt(0.05), white, targets, { ...noBones, lockCeiling: Infinity });
    expect(locks(last)).toBe(true);
    expect(last.expectedCost / once.expectedCost).toBeCloseTo(1, 4);
  });

  it('says no ceiling for a craft with a desecrated target: its plan without bones is of a smaller craft', () => {
    const carved = { modId: base.pools.desecrated.suffixes[0]!, minTierIndex: 0 };
    // Dearer than the smaller craft, cheaper than the whole one: the locks have to stay.
    const small = markovBoneFreeFirst(data, locksAt(1e6), white, [targets[0]!], opts).expectedCost;
    const [last, once] = both(locksAt(small * 1.5), [targets[0]!, carved]);
    expect(once.expectedCost).toBeGreaterThan(small * 1.5);
    expect(last.routes!.locate.lockCeiling).toBeUndefined();
    expect(locked(last.routes!.keys)).toBeGreaterThan(0);
    expect(last.expectedCost / once.expectedCost).toBeCloseTo(1, 4);
  });

  it('writes the ceiling on the plan, so the craft rebuilt from it is the one solved', () => {
    const prices = locksAt(1e6);
    const { routes } = both(prices)[0];
    const ceiling = routes!.locate.lockCeiling;
    expect(ceiling).toBeGreaterThan(0);
    const rebuilt = (o: MarkovOptions) => {
      const c = methodCraft(data, prices, white, targets, o);
      if ('refused' in c) throw new Error(c.refused);
      return c.lattice;
    };
    expect(sameLattice(routes!, rebuilt({ ...opts, lockCeiling: ceiling! }))).toBe(true);
    expect(sameLattice(routes!, rebuilt(opts))).toBe(false);
  });
});
