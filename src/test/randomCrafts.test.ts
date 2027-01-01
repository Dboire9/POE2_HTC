import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';

/** What the shown cost is multiplied by, for a solver that reads low or high; 1 is the real one. */
let skew = 1;
/** Seeds the plays were asked for, in order. */
const seeds: (number | undefined)[] = [];
vi.mock('../lib/engine.ts', async (original) => {
  const real = await original<typeof import('../lib/engine.ts')>();
  const optimizeItemMarkov: typeof real.optimizeItemMarkov = (...args) => {
    seeds.push(args[3]?.replay?.seed);
    const r: EngineMarkovResult = real.optimizeItemMarkov(...args);
    return { ...r, expectedCost: r.expectedCost * skew };
  };
  return { ...real, optimizeItemMarkov };
});

const { checkCraft, describeCraft, isOff, randomCraft, REPORT } = await import('./randomCrafts.ts');
const data = loadPatch(SHIPPED_PATCH_DIR);
const eng = { data, prices: loadFrozenPrices() };
afterEach(() => { skew = 1; seeds.length = 0; });

describe('a random craft', () => {
  const crafts = Array.from({ length: 400 }, (_, i) => randomCraft(data, 20261224, i));

  it('is the same craft for the same night and number, and another for another', () => {
    expect(randomCraft(data, 20261224, 17)).toEqual(crafts[17]);
    expect(randomCraft(data, 20261225, 17)).not.toEqual(crafts[17]);
    expect(new Set(crafts.map((c) => JSON.stringify(c))).size).toBeGreaterThan(395);
  });

  it('is one a player could type: families apart, room on each side, tiers the item level rolls', () => {
    for (const c of crafts) {
      const from = c.kind === 'item' ? c.item : c.from as { baseId: string; level: number };
      const held = c.kind === 'item' ? [...c.item.prefixes, ...c.item.suffixes] : [];
      const ids = new Set([...c.targets, ...held].map((m) => m.modId));
      const mods = [...ids].map((id) => data.mods.get(id)!);
      const families = mods.flatMap((m) => m.families ?? [m.family]);
      expect(new Set(families).size, describeCraft(data, c)).toBe(families.length);
      const { prefixes, suffixes } = limitsOf(data.bases.get(from.baseId));
      expect(mods.filter((m) => m.type === 'prefix').length, describeCraft(data, c)).toBeLessThanOrEqual(prefixes);
      expect(mods.filter((m) => m.type === 'suffix').length, describeCraft(data, c)).toBeLessThanOrEqual(suffixes);
      for (const m of [...c.targets, ...held]) {
        const tiers = data.mods.get(m.modId)!.tiers;
        expect(tiers[tiers.length - m.tierDisplay]!.ilvl, describeCraft(data, c)).toBeLessThanOrEqual(from.level);
      }
      expect(c.targets.length).toBeGreaterThan(0);
      const crafted = (m: { modId: string }): boolean => /essence/.test(data.mods.get(m.modId)!.source);
      const carved = (m: { modId: string }): boolean => data.mods.get(m.modId)!.source === 'desecrated';
      for (const of of [crafted, carved]) for (const on of [c.targets, held]) expect(on.filter(of).length, describeCraft(data, c)).toBeLessThanOrEqual(1);
    }
  });

  // The first draw asked for both, and a third of its held crafts came back "no plan": nights spent comparing nothing.
  it('asks a held item for nothing its rarity or its fractured modifier rules out', () => {
    for (const c of crafts) {
      if (c.kind !== 'item') continue;
      for (const t of c.targets) expect(data.mods.get(t.modId)!.source, describeCraft(data, c)).not.toBe('essence');
      for (const side of ['prefixes', 'suffixes'] as const) for (const m of c.item[side]) {
        if (m.fractured) expect(c.targets.some((t) => t.modId === m.modId) || c.spare?.[side] === 1, describeCraft(data, c)).toBe(true);
      }
    }
  });

  it('comes in every kind the check is for', () => {
    const items = crafts.flatMap((c) => (c.kind === 'item' ? [c.item] : []));
    expect(items.length).toBeGreaterThan(100);
    expect(items.some((i) => [...i.prefixes, ...i.suffixes].some((m) => m.fractured))).toBe(true);
    expect(crafts.some((c) => c.kind === 'lab' && c.magicCounts)).toBe(true);
    expect(crafts.some((c) => c.spare)).toBe(true);
    // Everything either tab lists. From `listMods` alone a held item never asked for the last three (TODO 64).
    const asked = (kind: 'lab' | 'item') => new Set(crafts.flatMap((c) => (c.kind === kind ? c.targets : [])).map((t) => {
      const m = data.mods.get(t.modId)!;
      return m.alloy ? 'alloy' : m.source;
    }));
    expect(asked('lab')).toEqual(new Set(['normal', 'essence', 'perfect_essence', 'alloy', 'desecrated']));
    expect(asked('item')).toEqual(new Set(['normal', 'perfect_essence', 'alloy', 'desecrated']));
    const unasked = crafts.flatMap((c) => (c.kind === 'item' ? [...c.item.prefixes, ...c.item.suffixes].filter((m) => !c.targets.some((t) => t.modId === m.modId)) : []));
    expect(new Set(unasked.map((m) => data.mods.get(m.modId)!.source))).toEqual(new Set(['normal', 'desecrated']));
    // A base with another number of places is filled past three, and never past what it holds (above).
    expect(crafts.some((c) => [...c.targets, ...(c.kind === 'item' ? [...c.item.prefixes, ...c.item.suffixes] : [])]
      .filter((m, i, all) => all.findIndex((o) => o.modId === m.modId) === i && data.mods.get(m.modId)!.type === 'suffix').length > 3)).toBe(true);
    expect(new Set(crafts.map((c) => (c.kind === 'item' ? c.item.baseId : (c.from as { baseId: string }).baseId))).size).toBeGreaterThan(20);
  });
});

describe('what counts as off', () => {
  it('asks for a gap neither the dice nor the solver’s averages explain, in either direction', () => {
    expect(isOff(100, { runs: 1e4, mean: 109, stdErr: 1 }, REPORT)).toBe(true);
    expect(isOff(100, { runs: 1e4, mean: 91, stdErr: 1 }, REPORT)).toBe(true);
    expect(isOff(100, { runs: 1e4, mean: 104, stdErr: 0.1 }, REPORT)).toBe(false);
    expect(isOff(100, { runs: 64, mean: 109, stdErr: 3 }, REPORT)).toBe(false);
  });
});

describe('checking a craft', () => {
  const life = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, playOut: true, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }] } as const;
  const craft = { ...life, effort: { maxMillis: 15_000, maxNodes: 100 } };

  it('agrees with the solver as it is, on one play', () => {
    const v = checkCraft(eng, craft);
    expect(v).toMatchObject({ kind: 'agrees' });
    expect(seeds.filter((s) => s !== undefined)).toEqual([1]);
  });

  it('reports a cost shown 10% too low, after a second play on other dice', () => {
    skew = 0.9;
    const v = checkCraft(eng, craft, { again: { runs: 20_000, seed: 2 } });
    expect(v).toMatchObject({ kind: 'off' });
    if (v.kind === 'off') expect(v.gap).toBeCloseTo(1 / 0.9 - 1, 1);
    expect(seeds.filter((s) => s !== undefined)).toEqual([1, 2]);
  });
});
