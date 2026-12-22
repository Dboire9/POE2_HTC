import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { MarkovOptions } from './markovFromItem.ts';

/**
 * `magicCounts` (2026-12-22): a Magic item holding every wanted modifier is a finished craft. Without it a craft of
 * one prefix and one suffix goes on through a Regal and pays to clear what the Regal added.
 */
const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const wands = data.bases.get('Wands')!;
const top = (id: string, k = 1): { modId: string; minTierIndex: number } => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - k });
const PRE = 'Wands/WeaponSpellDamage';
const SUF = 'Wands/IncreasedCastSpeed';
const solve = (start: ItemState, targets: { modId: string; minTierIndex: number }[], opts: MarkovOptions = {}) =>
  markovFromItem(data, prices, start, targets, { restartCost: 30, solver: 'policy', ...opts });
const white = whiteItem(wands, 82);
const placed = (id: string) => ({ modId: id, tierName: data.mods.get(id)!.tiers.at(-1)!.name });
const magic: ItemState = { base: wands, level: 82, rarity: 'magic', prefixes: [placed(PRE)], suffixes: [placed(SUF)] };

describe('a Magic item can be the finished one', () => {
  it('costs less than going on to a Rare, and stops on the Magic item', () => {
    const rare = solve(white, [top(PRE, 2), top(SUF, 2)]);
    const either = solve(white, [top(PRE, 2), top(SUF, 2)], { magicCounts: true });
    expect(rare.bound).toBe('exact');
    expect(either.bound).toBe('exact');
    expect(either.expectedCost).toBeLessThan(rare.expectedCost * 0.9);
    expect(either.nodes.filter((n) => n.isGoal).map((n) => n.rarity)).toContain('magic');
    expect(rare.nodes.some((n) => n.isGoal && n.rarity === 'magic')).toBe(false);
  });

  it('draws a finished Rare as a Rare: an Essence leaves the item Rare, so no plan with one ends on a Magic item', () => {
    const r = solve(white, [{ modId: wands.pools.essence.suffixes.find((id) => data.mods.get(id)!.source === 'essence')!, minTierIndex: 0 }],
      { magicCounts: true });
    expect(r.bound).toBe('exact');
    expect(r.nodes.filter((n) => n.isGoal).map((n) => n.rarity)).toEqual(['rare']);
  });

  it('is what the plan really costs, played on real items', () => {
    const r = solve(white, [top(PRE, 2), top(SUF, 2)], { magicCounts: true, replay: { runs: 4_000, seed: 1, watch: [] } });
    if (!r.replay?.ok) throw new Error('no replay');
    expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.replay.stdErr).toBeLessThan(3);
  });

  it('asks nothing more of a Magic item that already holds them', () => {
    expect(solve(magic, [top(PRE), top(SUF)], { magicCounts: true }).expectedCost).toBe(0);
    expect(solve(magic, [top(PRE), top(SUF)]).expectedCost).toBeGreaterThan(0);
  });

  it('changes nothing where a Magic item cannot hold them: two prefixes', () => {
    const targets = [top(PRE, 3), top('Wands/IncreasedMana', 3)];
    expect(solve(white, targets, { magicCounts: true }).expectedCost).toBe(solve(white, targets).expectedCost);
  });
});
