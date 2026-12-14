import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/index.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { optimizePareto, optimizePlan } from './optimize.ts';

// A Magic item holds at most one prefix and one suffix, so an Augmentation on a Magic item with one
// prefix can only add a SUFFIX. The from-white builders used to put an Augmentation second whatever the
// side, so a target with nothing on the other side (two prefixes) had no legal ordering at all: the step
// routes said "no achievable plan — every path scored 0%" under a true cost that had found one.
// Frozen 0.5.0 data and prices, so nothing here moves with the market.
const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const bows = data.bases.get('Bows')!;
const FIRE = 'Bows/LocalFireDamage';
const PHYS = 'Bows/LocalPhysicalDamagePercent';

describe('two targets on the same side, from a white base', () => {
  it('the step routes find plans, and each one Regals the second prefix rather than Augmenting it', () => {
    // The premise: both are prefixes, and nothing in the target sits on the other side.
    expect([FIRE, PHYS].every((id) => bows.pools.normal.prefixes.includes(id))).toBe(true);
    const res = optimizePareto(data, prices, bows, [
      { modId: FIRE, minTierIndex: 0 }, { modId: PHYS, minTierIndex: 0 },
    ], { level: 82 });
    expect(res.frontier.length).toBeGreaterThan(0);
    for (const plan of res.frontier) {
      const second = plan.steps.find((s, i) => i > 0 && 'add' in s && (s.add === FIRE || s.add === PHYS));
      expect(plan.steps[0]!.currency).toBe('transmute');
      expect(second?.currency).not.toBe('augment');
      expect(plan.probability).toBeGreaterThan(0);
    }
  });

  it('the plain add chain lands both prefixes with a Regal, at a chance above zero', () => {
    const [best] = optimizePlan(data, bows, [FIRE, PHYS], { level: 82 });
    expect(best!.steps.map((s) => s.currency)).toEqual(['transmute', 'regal']);
    expect(best!.result.total).toBeGreaterThan(0);
  });

  it('a prefix then a suffix still takes the Augmentation, which only draws from the free side', () => {
    const [best] = optimizePlan(data, bows, [FIRE, 'Bows/Dexterity'], { level: 82 });
    expect(best!.steps.map((s) => s.currency)).toEqual(['transmute', 'augment']);
  });
});
