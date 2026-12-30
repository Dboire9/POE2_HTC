import { describe, expect, it } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { markovFromItem, type MarkovResult } from './markovFromItem.ts';

// The Omens of Erasure in the average cost: "your next Chaos Orb will remove only prefix / suffix modifiers". Worked by hand.
const mod = (id: string, type: 'prefix' | 'suffix', ilvl = 1): Mod =>
  ({ id, source: 'normal', type, family: id, tags: [], text: id, tiers: [{ name: `${id}1`, ilvl, weight: 1, ranges: [] }] });
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: { normal: { prefixes: ['A', 'X'], suffixes: ['B', 'J'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data: PatchData = { patch: 't', bases: new Map([['B', base]]), mods: new Map([mod('A', 'prefix'), mod('X', 'prefix'), mod('B', 'suffix', 50), mod('J', 'suffix', 20)].map((m) => [m.id, m])) };
const at = (id: string) => ({ modId: id, tierName: `${id}1` });
const held: ItemState = { base, level: 100, rarity: 'rare', prefixes: [at('A'), at('X')], suffixes: [at('J')] };
const solve = (omens: Record<string, number>) => markovFromItem(data, { currency: { chaos: 10 }, omens } satisfies Prices, held,
  [{ modId: 'A' }, { modId: 'X' }, { modId: 'B' }], { tolerance: 1e-12, keepRoutes: true, replay: { runs: 20_000, seed: 5 } });

/** The plan's first move. */
const opening = (r: MarkovResult) => r.routes!.actions[r.routes!.act[r.routes!.restartIdx]!];
/** Played out on real items, the plan costs what it says. */
const agrees = (r: MarkovResult, cost: number): void => {
  const played = r.replay!;
  if (!played.ok) throw new Error(played.reason);
  expect(Math.abs(played.meanCost - cost)).toBeLessThan(3 * played.stdErr);
};

describe('a Chaos Orb with an Omen of Erasure', () => {
  it('spares the other side: A and X stay, J goes, and B comes back half the time', () => {
    // Both prefixes are on the item, so only B or J can roll: (10 + 2) / ½ = 24. Without the omen two removals in three take a wanted one.
    const r = solve({ OmenofDextralErasure: 2 });
    expect(r.expectedCost).toBeCloseTo(24, 9);
    expect(opening(r)).toMatchObject({ currency: 'chaos', side: 'suffix' });
    expect(solve({}).expectedCost).toBeGreaterThan(24);
    // The other side's omen would only ever take what is wanted.
    expect(solve({ OmenofSinistralErasure: 0.001 }).expectedCost).toBeGreaterThan(24);
    agrees(r, 24);
  });

  it('beside the Omen of Whittling takes the lowest of its side, where the item’s lowest is wanted', () => {
    // [A X | J K], levels 1, 1, 20 and 60, wanting B for J. Whittling alone takes A or X. With both omens J goes every time, and
    // B or J is all that can roll beside two whole prefixes: (10 + 1 + 1) / ½ = 24. Erasure alone takes K as often as J.
    const pools = { ...base.pools, normal: { prefixes: ['A', 'X'], suffixes: ['B', 'J', 'K'] } };
    const more: PatchData = { ...data, mods: new Map([...data.mods, ['K', mod('K', 'suffix', 60)]]), bases: new Map([['B', { ...base, pools }]]) };
    const start: ItemState = { ...held, base: more.bases.get('B')!, suffixes: [at('J'), at('K')] };
    const on = (omens: Record<string, number>) => markovFromItem(more, { currency: { chaos: 10 }, omens }, start,
      ['A', 'X', 'B', 'K'].map((modId) => ({ modId })), { tolerance: 1e-12, solver: 'policy', whittling: true, keepRoutes: true, replay: { runs: 20_000, seed: 5 } });
    const r = on({ OmenofWhittling: 1, OmenofDextralErasure: 1 });
    expect(r.expectedCost).toBeCloseTo(24, 9);
    expect(opening(r)).toMatchObject({ currency: 'chaos', whittling: true, side: 'suffix' });
    expect(on({ OmenofDextralErasure: 1 }).expectedCost).toBeGreaterThan(24);
    expect(on({ OmenofWhittling: 1 }).expectedCost).toBeGreaterThan(24);
    agrees(r, 24);
  });
});
