import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';

// An Essence's modifier and a rolled one of its family exclude each other (`familiesOf`, 2026-12-25). Pools
// small enough that nothing is approximated, so each plan's cost must be what real dice make it — the replay
// (markovReplay.ts) places every modifier and reads the family rule off the item, not off the plan's states.

const mod = (id: string, type: 'prefix' | 'suffix', family: string, weight = 1, source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family, tags: [], text: id,
  tiers: [{ name: source === 'normal' ? `${id}1` : source === 'essence' ? `Essence of ${id}` : `Perfect Essence of ${id}`, ilvl: 1, weight, ranges: [] }],
});
const patch = (mods: Mod[]): { data: PatchData; base: ItemBase } => {
  const ids = (type: 'prefix' | 'suffix', rolled: boolean) =>
    mods.filter((m) => m.type === type && (m.source === 'normal') === rolled).map((m) => m.id);
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: ids('prefix', true), suffixes: ids('suffix', true) },
      desecrated: { prefixes: [], suffixes: [] },
      essence: { prefixes: ids('prefix', false), suffixes: ids('suffix', false) },
    },
  };
  return { base, data: { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['B', base]]) } };
};
const prices: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, essence: 2, perfect_essence: 6 }, omens: {},
};
const opts = (seed: number, extra: MarkovOptions = {}): MarkovOptions =>
  ({ restartCost: 0.5, tolerance: 1e-12, replay: { runs: 40_000, seed }, ...extra });
const expectPlayedAsShown = (r: MarkovResult): void => {
  if (!r.replay?.ok) throw new Error(`no replay: ${r.replay && !r.replay.ok ? r.replay.reason : 'absent'}`);
  expect(r.bound).toBe('exact');
  expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(3 * r.replay.stdErr);
};
const rare = (base: ItemBase, prefixes: string[], suffixes: string[] = []): ItemState => {
  const at = (m: string) => ({ modId: m, tierName: m === 'E' ? 'Essence of E' : m === 'P' ? 'Perfect Essence of P' : `${m}1` });
  return { base, level: 100, rarity: 'rare', prefixes: prefixes.map(at), suffixes: suffixes.map(at) };
};

describe('an Essence’s modifier against the rolled ones of its family', () => {
  const T = mod('T', 'prefix', 'F', 1);
  const S = mod('S', 'prefix', 'F', 3);
  const E = mod('E', 'prefix', 'F', 0, 'essence');
  const P = mod('P', 'prefix', 'F', 0, 'perfect_essence');
  const others = [mod('A', 'prefix', 'G', 2), mod('B', 'suffix', 'H', 1), mod('C', 'suffix', 'K', 2)];

  it('wanting the Essence’s: a rolled one of the family is in its way, and the cost is what real dice make it', () => {
    const { data, base } = patch([S, E, ...others]);
    const r = markovFromItem(data, prices, whiteItem(base, 100), [{ modId: 'E' }, { modId: 'B' }], opts(1, { restartCost: 50 }));
    expect(r.nodes.some((n) => n.blocked.some((ids) => ids.includes('E')))).toBe(true);
    expectPlayedAsShown(r);
    // A new base is dear here, so the way out is an Annulment. With the rolled one in a family of its own,
    // nothing is in the way and the craft is cheaper.
    const free = patch([mod('S', 'prefix', 'Z', 3), E, ...others]);
    const clear = markovFromItem(free.data, prices, whiteItem(free.base, 100), [{ modId: 'E' }, { modId: 'B' }], opts(1, { restartCost: 50 }));
    expect(r.expectedCost).toBeGreaterThan(clear.expectedCost);
  });

  it('wanting either, in one slot: played as shown, and the two are never on one item', () => {
    const { data, base } = patch([T, S, E, ...others]);
    const r = markovFromItem(data, prices, whiteItem(base, 100), [
      { modId: 'T', slot: 0 }, { modId: 'E', slot: 0, essenceTwin: true }, { modId: 'B', slot: 1 },
    ], opts(2));
    for (const n of r.nodes) {
      const ids = n.present.flat();
      expect(ids.includes('T') && ids.includes('E'), n.key).toBe(false);
      expect(n.blocked.flat(), n.key).not.toContain('E'); // written on the rolled one
    }
    expectPlayedAsShown(r);
  });

  it('an item holding the Essence’s cannot roll the family: it starts blocked, and has to lose it first', () => {
    const { data, base } = patch([T, E, ...others]);
    const r = markovFromItem(data, prices, rare(base, ['E']), [{ modId: 'T' }, { modId: 'B' }], opts(3, { restartCost: Infinity }));
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.blocked).toEqual([['T']]);
    expect(start.junkPrefixes).toBe(0);
    expect(['annul', 'chaos']).toContain(start.action?.currency);
    expectPlayedAsShown(r);
  });

  it('a Perfect Essence is not used while a rolled one of its family is on the item', () => {
    const { data, base } = patch([S, P, ...others]);
    const r = markovFromItem(data, prices, rare(base, ['S'], ['B']), [{ modId: 'P' }, { modId: 'B' }], opts(4));
    for (const n of r.nodes) {
      if (n.blocked.some((ids) => ids.includes('P'))) expect(n.action?.currency, n.key).not.toBe('perfect-essence');
    }
    expect(r.nodes.some((n) => n.action?.currency === 'perfect-essence')).toBe(true);
    expectPlayedAsShown(r);
  });

  it('nor while one of its family is on the OTHER side', () => {
    const { data, base } = patch([P, mod('U', 'suffix', 'F', 3), ...others]);
    const r = markovFromItem(data, prices, rare(base, ['A'], ['U']), [{ modId: 'P' }, { modId: 'B' }], opts(8));
    const withU = r.nodes.filter((n) => n.obstacles?.some((ids) => ids.includes('U')));
    expect(withU.length).toBeGreaterThan(0);
    for (const n of withU) expect(n.action?.currency, n.key).not.toBe('perfect-essence');
    expect(r.nodes.some((n) => n.action?.currency === 'perfect-essence')).toBe(true);
    expectPlayedAsShown(r);
  });
});

describe('an Essence that gives one of several attributes, on an item with a rolled attribute', () => {
  // One name on several modifiers is what says "one of these, at random" (`essenceRivals`).
  const named = (id: string, family: string, source: 'essence' | 'perfect_essence'): Mod => ({
    ...mod(id, 'suffix', family, 0, source),
    tiers: [{ name: `${source === 'essence' ? '' : 'Perfect '}Essence of the Infinite`, ilvl: 1, weight: 0, ranges: [] }],
  });
  const rolled = [
    mod('RS', 'suffix', 'Str', 6), mod('RD', 'suffix', 'Dex', 1), mod('X', 'suffix', 'X', 1), mod('B', 'prefix', 'G', 1), mod('A', 'prefix', 'K', 1),
  ];

  it('an Essence on a Magic item: never the attribute rolled on it, and the plan is played as shown', () => {
    const { data, base } = patch([...rolled, named('ES', 'Str', 'essence'), named('ED', 'Dex', 'essence'), named('EI', 'Int', 'essence')]);
    // A dear base and a dearer Annulment, so that the Essence is tried on items that carry an unwanted suffix too.
    const dear: Prices = { ...prices, currency: { ...prices.currency, annul: 500 } };
    const r = markovFromItem(data, dear, whiteItem(base, 100), [{ modId: 'EI' }, { modId: 'B' }], opts(7, { restartCost: 60 }));
    expect(r.nodes.some((n) => n.rarity === 'magic' && n.junkSuffixes > 0 && n.action?.currency === 'essence')).toBe(true);
    expectPlayedAsShown(r);
  });

  it('a Perfect one on a Rare: never the attribute the item holds, and the plan is played as shown', () => {
    const { data, base } = patch([...rolled, named('PS', 'Str', 'perfect_essence'), named('PD', 'Dex', 'perfect_essence'), named('PI', 'Int', 'perfect_essence')]);
    const r = markovFromItem(data, prices, rare(base, ['B'], ['RS', 'RD']), [{ modId: 'PI' }, { modId: 'B' }], opts(5));
    expectPlayedAsShown(r);
    const w = markovFromItem(data, prices, whiteItem(base, 100), [{ modId: 'PI' }, { modId: 'B' }], opts(6));
    expectPlayedAsShown(w);
  });
});
