import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionDef } from './markovActions.ts';
import { createCompiler, forEachOutcome, oddsPool } from './markovCompile.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { forgeSuffixOf, type StateKey } from './markovState.ts';

/** Every move handed to the compiler for real, with whether a state it leads to had no number yet. */
const adds = vi.hoisted(() => [] as { from: StateKey; early: boolean }[]);
const made = vi.hoisted(() => [] as { result: () => { compiled: { def: object; prob: Float64Array }[][] } }[]);
vi.mock('./markovCompile.ts', async (original) => {
  const real = await original<typeof import('./markovCompile.ts')>();
  return {
    ...real,
    createCompiler: (idx: ReadonlyMap<StateKey, number>) => {
      const c = real.createCompiler(idx);
      made.push(c);
      return { ...c, add: (i: number, from: StateKey, defs: readonly ActionDef[]) => {
        for (const d of defs) adds.push({ from, early: [...d.dist.keys()].some((k) => !idx.has(k)) });
        c.add(i, from, defs);
      } };
    },
  };
});
beforeEach(() => { adds.length = 0; made.length = 0; });

const key = (name: string): StateKey => name as unknown as StateKey;
const numbered = (o: Record<string, number>): Map<StateKey, number> => new Map(Object.entries(o).map(([k, i]) => [key(k), i]));
const annul = (dist: [string, number][], extra: Partial<ActionDef> = {}): ActionDef =>
  ({ action: { currency: 'annul' }, cost: 2, dist: new Map(dist.map(([k, p]) => [key(k), p])), ...extra });
const read = (c: ReturnType<typeof createCompiler>, i: number, k = 0): [number, number][] => {
  const out: [number, number][] = [];
  forEachOutcome(c.result().compiled[i]![k]!, i, (to, p) => out.push([to, p]));
  return out;
};

describe('a move compiled', () => {
  const idx = numbered({ a: 0, b: 1, c: 2 });

  it('reads back in the order it was built, wherever staying put stood', () => {
    for (const dist of [
      [['a', 0.5], ['b', 0.2], ['c', 0.3]], [['b', 0.2], ['a', 0.5], ['c', 0.3]], [['b', 0.2], ['c', 0.3], ['a', 0.5]], [['b', 0.2], ['c', 0.8]], [['a', 1]],
    ] as [string, number][][]) {
      const c = createCompiler(idx);
      c.add(0, key('a'), [annul(dist)]);
      expect(read(c, 0)).toEqual(dist.map(([k, p]) => [idx.get(key(k)), p]));
      expect(c.result().compiled[0]![0]!.selfProb).toBe(dist.find(([k]) => k === 'a')?.[1] ?? 0);
    }
  });

  it('keeps staying put among the outcomes of an offer, where the player may not choose it', () => {
    const c = createCompiler(idx);
    c.add(0, key('a'), [annul([['b', 0.4], ['a', 0.6]], { offer: 3 })]);
    expect(c.result().compiled[0]![0]).toMatchObject({ to: [1, 0], selfProb: 0, selfAt: -1, offer: 3 });
    expect(c.result().widestOffer).toBe(2);
  });

  it('waits for a state numbered later, in its own place, and says so when there is none', () => {
    const grows = numbered({ a: 0 });
    const c = createCompiler(grows);
    c.add(0, key('a'), [annul([['late', 1]]), annul([['a', 1]], { cost: 1 })]);
    c.add(0, key('a'), [annul([['never', 1]], { cost: 3 })]);
    grows.set(key('late'), 1);
    expect(c.finish(0, key('a'))).toContain('annul from a leads to never');
    grows.set(key('never'), 2);
    expect(c.finish(0, key('a'))).toBeUndefined();
    expect(c.result().compiled[0]!.map((a) => [a.cost, [...a.to]])).toEqual([[2, [1]], [1, []], [3, [2]]]);
    expect(c.result().cheapestAction).toBe(1);
  });
});

describe('what is stored once', () => {
  it('is the same odds in the same order, and nothing else', () => {
    const share = oddsPool();
    const first = share([0.25, 0.75]);
    expect(share([0.25, 0.75])).toBe(first);
    for (const other of [[0.75, 0.25], [0.25], [0.25, 0.75, 0], [0.25, 0.75 + 2 ** -52]]) {
      const got = share(other);
      expect(got).not.toBe(first);
      expect([...got]).toEqual(other);
    }
    // Enough of them that the hash must collide: a wrong match would be a wrong probability.
    const many = Array.from({ length: 150_000 }, (_, i) => [i / 150_000, 1 - i / 150_000]);
    const kept = many.map((p) => share(p));
    expect(kept.every((k, i) => k[0] === many[i]![0] && k[1] === many[i]![1])).toBe(true);
  });
});

describe('a real craft with a Fracturing Orb in play', () => {
  const data = loadShippedPatch('data/patches/1.0.0');
  const prices = loadFrozenPrices();
  const base = data.bases.get('Amulets')!;
  const target = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 1 });

  it('holds no outcome table, shares its odds and moves, and makes no move of a forged item wait', () => {
    const r = markovFromItem(data, { ...prices, currency: { ...prices.currency, fracture: 50 } },
      { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] },
      [target(base.pools.normal.prefixes[0]!), target(base.pools.normal.suffixes[0]!)], { restartCost: 0, solver: 'policy' });
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    const moves = made[0]!.result().compiled.flat();
    expect(moves.length).toBeGreaterThan(1_000);
    expect(moves.some((m) => 'dist' in m.def)).toBe(false);
    expect(new Set(moves.map((m) => m.def)).size).toBeLessThan(moves.length / 10);
    expect(new Set(moves.map((m) => m.prob)).size).toBeLessThan(moves.length / 2);
    // Waiting keeps the table: every move of a forged item once did, and that was 1 GB of the six-modifier Amulet.
    const forged = adds.filter((a) => forgeSuffixOf(a.from) !== '');
    expect(forged.length).toBeGreaterThan(100);
    expect(forged.some((a) => a.early)).toBe(false);
    expect(adds.some((a) => a.early)).toBe(true); // the Fracturing Orb itself, from a plain item
  });
});
