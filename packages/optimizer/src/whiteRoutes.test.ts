import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { withEssenceTwins } from './essenceTwins.ts';
import { optimizePareto, type TierTarget } from './optimize.ts';

// Crafts from a white base that lost every step route while the true cost beside them found a plan.
// Frozen 0.5.0 data and prices, so nothing here moves with the market.
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const base = (id: string) => data.bases.get(id)!;
const top = (modId: string): TierTarget => ({ modId, minTierIndex: resolveMod(data, modId).tiers.length - 1 });

describe('a target whose Essence twin cannot open the craft', () => {
  const rings = base('Rings');
  const fire: TierTarget = { modId: 'Rings/FireResistance', minTierIndex: 0 };
  const plain = optimizePareto(data, prices, rings, [fire], { level: 82 });

  it('one rolled target keeps its routes: the Essence alternative has no Magic item to land on', () => {
    const twinned = withEssenceTwins(data, rings, [fire], 82, 1);
    expect(twinned.length).toBe(2); // the premise: the twin is really offered
    const res = optimizePareto(data, prices, rings, twinned, { level: 82 });
    expect(plain.frontier.length).toBeGreaterThan(0);
    expect(res.frontier.map((p) => p.cost.expected)).toEqual(plain.frontier.map((p) => p.cost.expected));
  });

  it('a target that is only an Essence mod still says why it has no route', () => {
    expect(() => optimizePareto(data, prices, rings, [{ modId: 'Rings/Essence_FireResistance' }], { level: 82 }))
      .toThrow(/needs a Magic item first/);
  });
});

describe('a prefix, a suffix and a desecrated mod', () => {
  it('Regals the second mod, so the bone finds a Rare item', () => {
    const rings = base('Rings');
    const carved = [...rings.pools.desecrated.prefixes, ...rings.pools.desecrated.suffixes]
      .find((id) => (resolveMod(data, id).tags ?? []).some((t) => t.endsWith('_mod')))!;
    const res = optimizePareto(data, prices, rings,
      [top('Rings/IncreasedLife'), top('Rings/FireResistance'), { modId: carved }], { level: 82 });
    expect(res.frontier.length).toBeGreaterThan(0);
    for (const plan of res.frontier) {
      expect(plan.steps.map((s) => s.currency)).toEqual(['transmute', 'regal', 'desecrate']);
      expect(plan.probability).toBeGreaterThan(0);
    }
  });
});
