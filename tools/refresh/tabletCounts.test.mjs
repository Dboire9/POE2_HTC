import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './patch.mjs';
import { fitOwnWeights, holds, ownListedMore } from './tabletCounts.mjs';

const load = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const own = (...f) => new Set(f);

describe('the chance a tablet holds each suffix', () => {
  // a and b share a family; weights 1, 2, 3. First a (1/6): only c is left. First b (2/6): only c. First c (3/6): a 1/3, b 2/3.
  const weights = { a: 1, b: 2, c: 3 };
  const families = { a: own('x'), b: own('x'), c: own('y') };

  it('draws two, never two of one family', () => {
    const p = holds(weights, families);
    expect(p.a).toBeCloseTo(1 / 6 + 3 / 6 / 3, 12);
    expect(p.b).toBeCloseTo(2 / 6 + (3 / 6) * (2 / 3), 12);
    expect(p.c).toBeCloseTo(1, 12);
  });

  it('leaves out what the prefix of the search rules out', () => {
    expect(holds({ ...weights, d: 5 }, { ...families, d: own('z') }, own('z'))).toEqual(holds(weights, families));
  });
});

describe('reading weights off totals', () => {
  const families = Object.fromEntries(['s1', 's2', 's3', 'o1', 'o2', 'o3'].map((id) => [id, own(id)]));
  const weights = { s1: 750, s2: 500, s3: 250, o1: 1360, o2: 380, o3: 130 };
  const shared = ['s1', 's2', 's3'];
  /** Totals of a market that lists own suffixes `more` times too often. */
  const market = (w, more, size) => Object.fromEntries(Object.entries(holds(w, families)).map(([id, p]) => [id, p * size * (id[0] === 'o' ? more : 1)]));

  it('finds the weights a made-up market was made from, at any size', () => {
    for (const size of [900, 40_000]) {
      const got = fitOwnWeights({
        matched: market(weights, 1.3, size), shared, own: ['o1', 'o2', 'o3'], known: { s1: 750, s2: 500, s3: 250 }, families, listedMore: 1.3,
      });
      expect(got).toEqual({ o1: 1360, o2: 380, o3: 130 });
    }
  });

  it('reads how much more often own suffixes are listed', () => {
    expect(ownListedMore({ matched: market(weights, 1.3, 5000), shared, own: ['o1', 'o3'], weights, families })).toBeCloseTo(1.3, 9);
  });
});

describe('the shipped tablet weights against the totals they were read from', () => {
  const { patch } = load('data/shipped-patch.json');
  const mods = new Map(load(`data/patches/${patch}/mods.json`).mods.filter((m) => m.id.startsWith('Tablets/')).map((m) => [m.id, m]));
  const bases = new Map(load(`data/patches/${patch}/base_items.json`).items.map((b) => [b.id, b]));
  const morce = load('data/tablets/morce-faster.json').weights;
  const listed = load('data/tablets/trade-counts.json');
  const familiesOf = (id) => new Set(mods.get(id).families ?? [mods.get(id).family]);
  /** Every total over what the shipped weights predict, on the scale of the shared suffixes. */
  const readings = (baseId) => {
    const { matched, narrowedBy } = listed.tablets[baseId];
    const ids = bases.get(baseId).pools.normal.suffixes;
    const p = holds(Object.fromEntries(ids.map((id) => [id, mods.get(id).tiers[0].weight])), Object.fromEntries(ids.map((id) => [id, familiesOf(id)])), familiesOf(narrowedBy));
    const scale = listed.scaleFrom.reduce((n, id) => n + matched[id], 0) / listed.scaleFrom.reduce((n, id) => n + p[id], 0);
    return Object.fromEntries(Object.entries(matched).map(([id, n]) => [id, n / (p[id] * scale)]));
  };

  it('has a total for every suffix with no recorded roll, and for no other but the shared ones', () => {
    for (const [baseId, t] of Object.entries(listed.tablets)) {
      if (baseId === listed.ownFrom.tablet) continue;
      const unrolled = bases.get(baseId).pools.normal.suffixes.filter((id) => !morce[id]);
      expect(Object.keys(t.matched).filter((id) => !morce[id]).sort(), baseId).toEqual(unrolled.sort());
    }
  });

  it('gives back every total: own suffixes listed 1.22 times as often as shared ones', () => {
    const ritual = readings('Tablets_ritual');
    const more = listed.ownFrom.suffixes.map((id) => ritual[id]);
    for (const r of more) expect(Math.abs(r / 1.224 - 1)).toBeLessThan(0.15); // how far one reading strays
    for (const baseId of Object.keys(listed.tablets).filter((b) => b !== listed.ownFrom.tablet)) {
      for (const [id, r] of Object.entries(readings(baseId))) {
        if (!morce[id]) expect(Math.abs(r / 1.224 - 1), id).toBeLessThan(0.025); // the rounding to 10, on weights from 130 up
      }
    }
  });

  it('rests on shared suffixes that agree with each other, Delirium’s small totals the least', () => {
    for (const baseId of Object.keys(listed.tablets)) {
      const { matched } = listed.tablets[baseId];
      const r = readings(baseId);
      // Chi-square of the three against one scale, 2 degrees of freedom: 13.8 is the 99.9% point.
      const chi = listed.scaleFrom.reduce((n, id) => n + (matched[id] * (1 - 1 / r[id]) ** 2) * r[id], 0);
      expect(chi, baseId).toBeLessThan(13.8);
    }
  });
});
