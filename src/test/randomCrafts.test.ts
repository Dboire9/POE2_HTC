import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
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
const data = loadPatch('data/patches/0.5.0');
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
      for (const side of ['prefix', 'suffix']) expect(mods.filter((m) => m.type === side).length).toBeLessThanOrEqual(3);
      for (const m of [...c.targets, ...held]) {
        const tiers = data.mods.get(m.modId)!.tiers;
        expect(tiers[tiers.length - m.tierDisplay]!.ilvl, describeCraft(data, c)).toBeLessThanOrEqual(from.level);
      }
      expect(c.targets.length).toBeGreaterThan(0);
      expect(c.targets.filter((t) => data.mods.get(t.modId)!.source !== 'normal').length).toBeLessThanOrEqual(1);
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
    expect(crafts.some((c) => c.targets.some((t) => data.mods.get(t.modId)!.source !== 'normal'))).toBe(true);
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
    const v = checkCraft(eng, craft, { runs: 20_000, seed: 2 });
    expect(v).toMatchObject({ kind: 'off' });
    if (v.kind === 'off') expect(v.gap).toBeCloseTo(1 / 0.9 - 1, 1);
    expect(seeds.filter((s) => s !== undefined)).toEqual([1, 2]);
  });
});
