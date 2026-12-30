import { describe, it, expect } from 'vitest';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { PlanStep } from '../../packages/engine/src/plan.ts';
import type { ParetoResult } from '../../packages/optimizer/src/optimize.ts';
import { actionLabel, forgemarkName, mapFrontier } from './engineMap';

// A Forgemark is named as the item a player buys: the base's material at the move's grade.
const data = { mods: new Map([['A', { text: 'Life' }], ['J', { text: 'Mana' }]]) } as unknown as PatchData;

describe('Forgemark labels', () => {
  it('names each grade of each material as poe2db sells it', () => {
    expect(forgemarkName('iron', 'base')).toBe('Crimson Iron');
    expect(forgemarkName('iron', 'greater')).toBe('Sanguine Iron');
    expect(forgemarkName('hide', 'perfect')).toBe('Undying Hide');
    expect(forgemarkName('gold', 'greater')).toBe('Auric Gold');
    // A caller that does not know the base still names the grade.
    expect(forgemarkName(undefined, 'greater')).toBe('Forgemark (Greater)');
  });

  it('reads a true-cost move as the item, then "any unwanted" junk — the solver never knows which', () => {
    expect(actionLabel(data, { currency: 'forgemark', strength: 'greater', markJp: 1, markJs: 0, markBlocked: 0, material: 'iron' }))
      .toBe('Sanguine Iron · mark any unwanted prefix, reveal');
    expect(actionLabel(data, { currency: 'forgemark', strength: 'base', markJp: 0, markJs: 1, markBlocked: 0b100, material: 'hide' }))
      .toBe('Scarlet Hide · mark any unwanted suffix + the blocking mod, reveal');
    // The desecrated mod is counted among the marks, and named: which one is marked matters there.
    const des = { currency: 'forgemark', strength: 'base', material: 'iron', markFlagged: true } as const;
    expect(actionLabel(data, { ...des, markJp: 1, markJs: 0, markBlocked: 0 })).toBe('Crimson Iron · mark the desecrated mod, reveal');
    expect(actionLabel(data, { ...des, markJp: 0, markJs: 2, markBlocked: 0 }))
      .toBe('Crimson Iron · mark the desecrated mod + any unwanted suffix, reveal');
    expect(actionLabel(data, { ...des, markJp: 0, markJs: 0, markBlocked: 0b10 })).toBe('Crimson Iron · mark the desecrated mod, reveal');
    // With a Fracturing Orb between the marks and the reveal, in the order they are played.
    expect(actionLabel(data, { currency: 'forgemark', strength: 'greater', markJp: 1, markJs: 1, markBlocked: 0, material: 'hide', fracture: true }))
      .toBe('Incurable Hide · mark any unwanted prefix + any unwanted suffix, use a Fracturing Orb, reveal');
    // An orb row marks nothing.
    expect(actionLabel(data, { currency: 'forgemark', strength: 'perfect', markJp: 0, markJs: 0, markBlocked: 0, material: 'gold' }))
      .toBe('Eternal Gold');
  });

  it('names a route step by its material and says what the reveal aims for', () => {
    const step: PlanStep = { currency: 'forgemark', marks: ['J'], adds: [{ modId: 'A' }], tier: 'greater', material: 'gold' };
    const res = {
      frontier: [{ steps: [step], probability: 0.5, cost: { expected: 2, perAttempt: 1, expectedAttempts: 2 },
        result: { steps: [{ target: 'A', prob: 0.5 }], total: 0.5 } }],
      plansEvaluated: 1,
    } as unknown as ParetoResult;
    const s = mapFrontier(data, res).frontier[0]!.steps[0]!;
    expect(s.label).toBe('Auric Gold');
    expect(s.target).toBe('marks Mana · reveal aims for Life (fractured)');
  });
});
