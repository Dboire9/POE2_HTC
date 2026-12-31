import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { decodeState, type StateKey } from './markovState.ts';
import { isWhittledMove } from './markovWhittled.ts';
import { optimizePareto } from './optimize.ts';

// Bases that hold another number of modifiers (packages/engine/src/slotBases.test.ts), and orbs too strong for the item:
// what the planners make of both. The replay plays the plan on real items with its own dice.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = loadFrozenPrices();
const at = (id: string, tier: number) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - tier });
const A = (id: string, tier: number) => at(`Amulets/${id}`, tier);
const solve = (baseId: string, targets: ReturnType<typeof at>[], opts: MarkovOptions = {}) =>
  markovFromItem(data, prices, whiteItem(data.bases.get(baseId)!, 82), targets, { restartCost: 0, tolerance: 1e-9, solver: 'policy', ...opts });

const FOUR = [A('IncreasedLife', 5), A('IncreasedMana', 6), A('BaseSpirit', 3), A('GlobalEnergyShieldPercent', 4)];

describe('a craft on a base that holds another number of modifiers', () => {
  it('finishes four prefixes on a Dusk Amulet, which a plain one refuses', () => {
    expect(solve('Amulets', FOUR).feasible).toBe(false);
    const r = solve('Amulets_p4s2', FOUR);
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    expect(r.expectedCost).toBeGreaterThan(0);
  }, 60_000);

  it('goes through Magic with two prefixes and no suffix, and costs what playing it costs', () => {
    const r = solve('Amulets_p4s2', FOUR.slice(0, 2), { replay: { runs: 6_000, seed: 5 } });
    expect(r.bound).toBe('exact');
    const magic = [...r.policy.keys()].map((k) => decodeState(k as StateKey)).filter((s) => s.rarity === 'magic');
    // Both wanted modifiers are prefixes: position 0 and 1.
    expect(magic.some((s) => s.present === 3)).toBe(true);
    expect(magic.every((s) => s.js === 0)).toBe(true);
    const rp = r.replay!;
    if (!rp.ok) throw new Error(rp.reason);
    expect(Math.abs(rp.meanCost / r.expectedCost - 1)).toBeLessThan(0.08);
    expect(r.expectedCost).toBeLessThan(solve('Amulets', FOUR.slice(0, 2)).expectedCost);
  }, 60_000);

  it('never makes an Absent Amulet Magic: an Orb of Alchemy is its only first move', () => {
    const r = solve('Amulets_p2s2', [A('IncreasedLife', 5), A('FireResistance', 5)]);
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    // The empty Magic item is a state on paper; nothing leads to it, and no Magic one can hold anything.
    expect([...r.policy.keys()].map((k) => decodeState(k as StateKey)).filter((s) => s.rarity === 'magic' && s.present + s.blocked + s.jp + s.js > 0)).toEqual([]);
    expect([...r.policy].filter(([k]) => decodeState(k as StateKey).rarity === 'normal').map(([, a]) => a.currency)).toEqual(['alchemy']);
  }, 60_000);

  /** The fixed step lists pick each orb from the ordering: a Dusk Amulet's second prefix is an Augmentation's, not a Regal's. */
  it('gives the step lists the same first orbs', () => {
    const firsts = (baseId: string): string[] => [...new Set(optimizePareto(data, prices, data.bases.get(baseId)!, FOUR.slice(0, 2), { level: 82 })
      .frontier.map((p) => p.steps.map((s) => s.currency).join(' ')))].filter((s) => s.startsWith('transmute'));
    expect(firsts('Amulets')).toEqual(['transmute regal']);
    expect(firsts('Amulets_p4s2')).toEqual(['transmute augment']);
  });
});

describe('an orb whose minimum level the item is under', () => {
  const R = (id: string, ilvl: number) => {
    const { tiers } = data.mods.get(`Rings/${id}`)!;
    const i = tiers.map((t) => t.ilvl <= ilvl).lastIndexOf(true);
    return { modId: `Rings/${id}`, minTierIndex: i, tierName: tiers[i]!.name };
  };
  const want = [R('IncreasedLife', 24), R('FireResistance', 24), R('ColdResistance', 24)];
  const ring = (level: number): ItemState => ({
    base: data.bases.get('Rings')!, level, rarity: 'rare', prefixes: [want[0]!, R('IncreasedMana', 1)], suffixes: [want[1]!, want[2]!, R('Strength', 1)],
  });
  const sheet: Prices = {
    ...prices, currency: { ...prices.currency, chaos_greater: 2, chaos_perfect: 3 }, omens: { ...prices.omens, OmenofWhittling: 5 },
  };
  const strengths = (level: number): Set<string> => {
    const r = markovFromItem(data, sheet, ring(level), want.map(({ modId, minTierIndex }) => ({ modId, minTierIndex })), {
      whittling: true, solver: 'policy', tolerance: 1e-9,
    });
    expect(r.feasible).toBe(true);
    return new Set([...r.policy.values()].filter(isWhittledMove).map((a) => (a.currency === 'chaos' ? a.strength ?? 'base' : '')));
  };

  /**
   * A Chaos Orb removes before it adds, and with no modifier high enough to add it read as a free Annulment of the lowest one:
   * a level 30 ring's "exact" plan was two Greater Chaos Orbs the game refuses (2026-12-31).
   */
  it('is in no plan, though a removal with nothing after it would be the cheapest move of all', () => {
    expect([...strengths(34)].filter((s) => s !== 'base')).toEqual([]);
    expect([...strengths(49)]).not.toContain('perfect');
  }, 60_000);
});
