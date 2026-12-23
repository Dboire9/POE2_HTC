// A minimum modifier level never removes a modifier entirely: with no tier that high, its best rollable tier stays
// (`floorFor`, pool.ts). The engine's odds are pinned by hand in probability.test.ts; this plays the rule out.

import { describe, expect, it } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import { transmuteProbability } from '../../engine/src/probability.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';

const data = loadPatch('data/patches/0.5.0');
const boots = data.bases.get('Boots_int')!;
const SPEED = 'Boots_int/MovementVelocity';
const LEVEL = 64;

describe('a Greater Transmutation (55) on item level 64 boots', () => {
  const tiers = data.mods.get(SPEED)!.tiers;
  const best = tiers.filter((t) => t.ilvl <= LEVEL).length - 1; // tiers ascend by level

  it('lands Movement Speed at the best tier the item can roll, and at no other', () => {
    expect(tiers[best]!.ilvl).toBeLessThan(55); // the case this file is about
    const odds = (minTierIndex: number) => transmuteProbability(data, boots, SPEED, { level: LEVEL, currencyTier: 'greater', minTierIndex });
    expect(odds(best)).toBeGreaterThan(0);
    expect(odds(best)).toBe(odds(0));
  });

  it('is what the cheapest craft uses, and the craft played with real dice costs what the solver says', () => {
    const value = tiers[best]!.ranges[0]![0]!;
    const r = markovFromItem(data, loadFrozenPrices(), whiteItem(boots, LEVEL), [{ modId: SPEED, minTierIndex: best }],
      { restartCost: 1, solver: 'policy', replay: { runs: 20_000, seed: 1, watch: [[{ id: SPEED, min: value }]] } });
    expect(r.bound).toBe('exact');
    expect(JSON.stringify(r.nodes)).toContain('"currency":"transmute","strength":"greater"');
    const played = r.replay;
    if (!played?.ok) throw new Error(`no replay: ${played?.reason ?? 'absent'}`);
    expect(Math.abs(played.meanCost - r.expectedCost)).toBeLessThan(4 * played.stdErr);
    expect(played.seen).toEqual([1]); // every finished pair rolled that tier's value
  });
});
