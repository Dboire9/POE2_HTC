import { describe, expect, it, vi } from 'vitest';
import type { ItemState } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { BONE_KEYS, markovFromItem, type MarkovOptions } from './markovFromItem.ts';

/**
 * `exact` means no plan is cheaper, wherever the solve started from (TODO 29). Two starts that share nothing, the guessed plan
 * and phase A's values, must land on one cost. `scripts/exact-check.mts` asks the same of random crafts.
 */
vi.setConfig({ testTimeout: 60_000 });

const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const empty = (baseId: string, rarity: ItemState['rarity']): ItemState => ({ base: data.bases.get(baseId)!, level: 82, rarity, prefixes: [], suffixes: [] });
/** "This tier or better", counted from the best as the site counts them. */
const wanting = (...asked: readonly (readonly [string, number])[]) =>
  asked.map(([modId, tier]) => ({ modId, minTierIndex: data.mods.get(modId)!.tiers.length - tier }));

const costs = (start: ItemState, targets: ReturnType<typeof wanting>, opts: MarkovOptions) =>
  [true, false].map((heuristicSeed) => {
    const m = markovFromItem(data, prices, start, targets, { solver: 'policy', heuristicSeed, ...opts });
    expect(m.bound).toBe('exact');
    return m.expectedCost;
  });

describe('two starts, one exact cost', () => {
  it('goes on while only which of a bone’s three offers is kept still changes', () => {
    // Stopping once no MOVE changed called 1,651.34 exact from phase A's values, 0.6% over the plan the guess reached.
    const [guessed, climbed] = costs(empty('Foci', 'normal'),
      wanting(['Foci/PhysicalSpellDamageWeaponPrefix', 6], ['Foci/WeaponSpellDamage', 3], ['Foci/SpellCriticalStrikeChance', 3]), { restartCost: 0 });
    expect(climbed! / guessed!).toBeCloseTo(1, 9);
  });

  it('costs the plan of an item there is only one of outright, not to a tolerance', () => {
    // Climbing from below to a thousandth of the cheapest move stops up to 5e-5 short, and was called exact.
    const [guessed, climbed] = costs(empty('Belts', 'rare'), wanting(['Belts/BeltIncreasedFlaskChargesGained', 5], ['Belts/LifeRegeneration', 1]), {});
    expect(climbed! / guessed!).toBeCloseTo(1, 9);
  });

  it('is one cost for four modifiers, from white and from an item that can be bought again', () => {
    // Such crafts were built up from smaller ones until 2026-12-31 (TODO 70), when the guess had become as quick a start.
    const wand = data.bases.get('Wands')!.pools.normal;
    const four = [...wand.prefixes.slice(0, 3), wand.suffixes[0]!].map((id) => [id, 4] as const);
    const other = data.mods.get(wand.suffixes[2]!)!;
    const held = { ...empty('Wands', 'rare'), suffixes: [{ modId: other.id, tierName: other.tiers[0]!.name }] };
    const opts: MarkovOptions = { policy: { excluded: new Set(BONE_KEYS) } };
    for (const [start, restartCost] of [[empty('Wands', 'normal'), 0], [held, 5]] as const) {
      const [guessed, climbed] = costs(start, wanting(...four), { ...opts, restartCost });
      expect(climbed! / guessed!).toBeCloseTo(1, 9);
    }
  });
});
