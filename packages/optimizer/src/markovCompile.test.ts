import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionDef } from './markovActions.ts';
import { createCompiler, forEachOutcome, movePool, oddsPool, redirected, renamed } from './markovCompile.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { StateKey } from './markovState.ts';

const made = vi.hoisted(() => [] as { result: () => { compiled: { def: object; prob: Float64Array }[][] } }[]);
vi.mock('./markovCompile.ts', async (original) => {
  const real = await original<typeof import('./markovCompile.ts')>();
  return {
    ...real,
    createCompiler: (idx: ReadonlyMap<StateKey, number>) => {
      const c = real.createCompiler(idx);
      made.push(c);
      return c;
    },
  };
});
beforeEach(() => { made.length = 0; });

const key = (name: string): StateKey => name as unknown as StateKey;
const numbered = (o: Record<string, number>): Map<StateKey, number> => new Map(Object.entries(o).map(([k, i]) => [key(k), i]));
const annul = (dist: [string, number][], extra: Partial<ActionDef> = {}): ActionDef =>
  ({ action: { currency: 'annul' }, cost: 2, dist: new Map(dist.map(([k, p]) => [key(k), p])), ...extra });
/** One hand of three, its cards the first outcome and the second twice. */
const HANDS = { cards: Uint8Array.from([0, 1, 1]), p: Float64Array.from([1]), sides: [{ side: 'prefix' as const, from: 0, to: 1, chance: 1 }] };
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
    c.add(0, key('a'), [annul([['b', 0.4], ['a', 0.6]], { hands: HANDS })]);
    expect(c.result().compiled[0]![0]).toMatchObject({ to: [1, 0], selfProb: 0, selfAt: -1, hands: HANDS });
    expect(c.result().widestOffer).toBe(2);
  });

  it('says so when it leads to a state there is none of', () => {
    const c = createCompiler(idx);
    expect(c.add(0, key('a'), [annul([['b', 1]], { cost: 1 })])).toBeUndefined();
    expect(c.add(1, key('b'), [annul([['a', 0.5], ['never', 0.5]])])).toContain('annul from b leads to never');
  });
});

describe('what is stored once', () => {
  it('is the same move at the same price, and no other', () => {
    const exalt = (more: object = {}) => ({ currency: 'exalt', strength: 'base', ...more }) as ActionDef['action'];
    const moves: Partial<ActionDef>[] = [
      { action: exalt() }, { action: exalt({ side: 'prefix' }) }, { action: exalt({ side: 'suffix' }) }, { action: exalt(), cost: 3 },
      { action: exalt(), reroll: { cost: 1 } }, { action: exalt(), reroll: { cost: 2 } },
      { action: exalt(), aliases: [exalt({ side: 'prefix' })] }, { action: exalt(), aliases: [exalt({ side: 'suffix' })] },
    ];
    const c = createCompiler(numbered({ a: 0, b: 1 }));
    c.add(0, key('a'), moves.map((m) => annul([['b', 1]], m)));
    c.add(1, key('b'), moves.map((m) => annul([['a', 1]], structuredClone(m))));
    const [first, second] = c.result().compiled.map((acts) => acts.map((a) => a.def));
    expect(new Set(first).size).toBe(moves.length);
    for (const [k, d] of second!.entries()) expect(d).toBe(first![k]);
    for (const [k, d] of first!.entries()) expect(d).toEqual({ cost: 2, ...moves[k] });
  });

  it('is where the moves of one state lead, when they lead to the same places in the same order', () => {
    const c = createCompiler(numbered({ a: 0, b: 1, c: 2 }));
    expect(c.add(0, key('a'), [
      annul([['b', 0.5], ['c', 0.5]]), annul([['b', 0.25], ['c', 0.75]]), annul([['c', 0.5], ['b', 0.5]]), annul([['b', 1]]),
      annul([['a', 0.5], ['b', 0.25], ['c', 0.25]]),
    ])).toBeUndefined();
    const [moves] = c.result().compiled;
    expect(moves!.map((m) => [...m.to])).toEqual([[1, 2], [1, 2], [2, 1], [1], [1, 2]]);
    expect(moves![1]!.to).toBe(moves![0]!.to);
    expect(moves![4]!.to).toBe(moves![0]!.to); // what stays put is no part of the list
    expect(moves![4]!.selfAt).toBe(0);
  });

  it('reads only the odds of the move at hand from a longer table', () => {
    const pool = oddsPool();
    const table = Float64Array.from([0.25, 0.75, 0.5, 0.5]);
    expect([...pool(table, 2)]).toEqual([0.25, 0.75]);
    expect(pool(table, 2)).toBe(pool(Float64Array.from([0.25, 0.75])));
    table[1] = 0.5;
    expect([...pool(table, 2)]).toEqual([0.25, 0.5]);
  });

  it('is the same odds in the same order, and nothing else', () => {
    const pool = oddsPool();
    const share = (p: readonly number[]) => pool(Float64Array.from(p));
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

describe('a move made from another', () => {
  const taken: number[] = [];
  const moveOf = movePool((b) => { taken.push(b); });
  const odds = Float64Array.from([0.5, 0.2]);
  const a = moveOf({ action: { currency: 'annul' }, cost: 2, reroll: { cost: 7 } } as never, [3, 4], odds, 2, 0.3, 1);

  it('counts a set of odds once, and tells two apart by their own share of "nothing changed"', () => {
    const b = moveOf(a.def, [5, 6], Float64Array.from([0.5, 0.2]), 2, 0.3, 1);
    const c = moveOf(a.def, [5, 6], Float64Array.from([0.5, 0.2]), 2, 0.1, 0);
    expect(b.prob).toBe(a.prob);
    expect([b.selfProb, c.selfProb, b.selfAt, c.selfAt]).toEqual([0.3, 0.1, 1, 0]);
    expect(taken).toHaveLength(1);
  });

  it('keeps its price, its odds and its reroll when it leads elsewhere, and says what else it could lead to', () => {
    const b = redirected(a, [8, 9], () => [1]);
    expect([b.cost, b.rerollCost, b.selfProb, b.selfAt, b.isRestart]).toEqual([2, 7, 0.3, 1, false]);
    expect([[...b.to], b.prob, b.others!()]).toEqual([[8, 9], a.prob, [1]]);
    expect(redirected(a, [8, 9]).others).toBeUndefined();
  });

  it('takes the other action’s price with its name', () => {
    const b = renamed(a, { action: { currency: 'restart', cost: 11 }, cost: 11 });
    expect([b.cost, b.rerollCost, b.isRestart, b.to, b.prob]).toEqual([11, Infinity, true, a.to, a.prob]);
  });
});

describe('a real craft with a Fracturing Orb in play', () => {
  const data = loadShippedPatch('data/patches/1.0.0');
  const prices = loadFrozenPrices();
  const base = data.bases.get('Amulets')!;
  const target = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 1 });

  it('holds no outcome table, and shares its odds and moves', () => {
    const r = markovFromItem(data, { ...prices, currency: { ...prices.currency, fracture: 50 } },
      { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] },
      [target(base.pools.normal.prefixes[0]!), target(base.pools.normal.suffixes[0]!)], { restartCost: 0, solver: 'policy' });
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    const moves = made[0]!.result().compiled.flat();
    expect(moves.length).toBeGreaterThan(1_000);
    expect(moves.some((m) => 'dist' in m.def)).toBe(false);
    expect(new Set(moves.map((m) => m.def)).size).toBeLessThan(moves.length / 10);
    expect(new Set(moves.map((m) => m.prob)).size).toBeLessThan(moves.length / 2);
  });
});
