import { describe, it, expect } from 'vitest';
import { mapFrontier, mapRoute } from './engineMap.ts';
import type { EngineMarkovResult } from './engineTypes.ts';
import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import type { PlanStep } from '../../packages/engine/src/plan.ts';
import type { ParetoResult } from '../../packages/optimizer/src/optimize.ts';
import type { McAction, PolicyEdge, PolicyNode } from '../../packages/optimizer/src/markovFromItem.ts';

const mod = (id: string, name = 't1'): Mod => ({
  id, source: 'normal', type: 'prefix', family: id, tags: [], text: id, tiers: [{ name, ilvl: 1, weight: 1, ranges: [] }],
});
const data: PatchData = {
  patch: 't', bases: new Map(), mods: new Map([mod('X'), mod('Y'), mod('AL', 'Runic Alloy')].map((m) => [m.id, m])),
};

/** One route of `steps`, each landing at `prob`. */
const route = (steps: PlanStep[], prob = 1): { label: string; target: string }[] => mapFrontier(data, {
  frontier: [{
    probability: 0.5, steps, cost: { expected: 1, perAttempt: 1, expectedAttempts: 2 },
    result: { steps: steps.map((s) => ({ prob, target: 'add' in s ? s.add : '' })) },
  }],
  plansEvaluated: 1,
} as unknown as ParetoResult).frontier[0]!.steps.map((s) => ({ label: s.label, target: s.target }));

describe('route steps for a bone that replaces and the Alloy it takes off', () => {
  it('names the Necromancy omen, after a boss omen', () => {
    expect(route([{ currency: 'desecrate', add: 'X', constrainTo: 'prefix', remove: 'Y' }]))
      .toEqual([{ label: 'Desecration + Omen of Sinistral Necromancy', target: 'aims for X · replaces Y' }]);
    expect(route([{ currency: 'desecrate', add: 'X', boss: 'liege', constrainTo: 'suffix' }]))
      .toEqual([{ label: 'Desecration + Omen of the Liege + Omen of Dextral Necromancy', target: 'X' }]);
    expect(route([{ currency: 'desecrate', add: 'X' }])).toEqual([{ label: 'Desecration', target: 'X' }]);
  });

  it('names an Ancient bone and the reroll of an Omen of Abyssal Echoes, which it says when to use', () => {
    expect(route([{ currency: 'desecrate', add: 'X', ancient: true, constrainTo: 'prefix', echoes: true }])).toEqual([{
      label: 'Desecration (Ancient) + Omen of Sinistral Necromancy + Omen of Abyssal Echoes', target: 'aims for X · reroll the three if it isn’t there',
    }]);
    expect(route([{ currency: 'desecrate', add: 'X', remove: 'Y', echoes: true }])[0]!.target).toBe('aims for X · replaces Y · reroll the three if it isn’t there');
  });

  it('names the catalysts of an Exalt, its omen and its side', () => {
    expect(route([{ currency: 'exalt', add: 'X', tier: 'greater', catalyst: 'life', constrainTo: 'suffix' }])[0]!.label)
      .toBe('Exalted (Greater) + 20% quality from Flesh Catalysts + Omen of Catalysing Exaltation + Dextral');
    expect(route([{ currency: 'exalt', add: 'X', catalyst: 'life' }])[0]!.label).toBe('Exalted + 20% quality from Flesh Catalysts + Omen of Catalysing Exaltation');
  });

  it('names an Alloy whose mod the next step removes by its item, and says what it takes off', () => {
    const alloy: PlanStep = { currency: 'perfect-essence', add: 'AL', remove: 'Y' };
    const bone: PlanStep = { currency: 'desecrate', add: 'X', constrainTo: 'prefix', remove: 'AL' };
    expect(route([alloy, bone])[0]).toEqual({ label: 'Runic Alloy', target: 'removes Y' });
    expect(route([alloy, bone])[1]!.target).toBe('aims for X · replaces AL');
    expect(route([{ ...alloy, omen: 'sinistral' }, { currency: 'annul', remove: 'AL' }], 0.5)[0])
      .toEqual({ label: 'Runic Alloy + Sinistral', target: 'removes Y (random)' });
  });

  it('keeps the wording of a Perfect Essence whose mod stays', () => {
    expect(route([{ currency: 'perfect-essence', add: 'AL', remove: 'Y' }, { currency: 'annul', remove: 'X' }])[0])
      .toEqual({ label: 'Perfect Essence', target: '+AL  −Y (random)' });
  });
});

describe('a true-cost bone says when it replaces', () => {
  // Keys are present:blocked:junkPrefixes:junkSuffixes:flag:rarity.
  const node = (key: string, action?: McAction, isGoal = false): PolicyNode => ({
    key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal,
    expectedCost: 1, visitRate: 1, depth: 1, ...(action ? { action } : {}),
  });
  const bone: McAction = { currency: 'desecrate' };
  const labelAfter = (to: string, toIsGoal = false): string => {
    const edges: PolicyEdge[] = [{ from: '7:0:1:2:0:2', to, action: bone, prob: 1, regress: false }];
    const nodes = [node('7:0:1:2:0:2', bone), node(to, undefined, toIsGoal)];
    return mapRoute(data, { nodes, edges }, { nodes: [] } as unknown as EngineMarkovResult).nodes[0]!.action!;
  };

  it('names no side when no omen chose one', () => {
    expect(labelAfter('7:0:2:1:1:2')).toBe('Desecrate · replaces a mod');
  });

  it('says nothing for an add, and reads nothing off the folded goal', () => {
    expect(labelAfter('7:0:2:2:1:2')).toBe('Desecrate');
    // Four wanted and two unwanted, as many as the item before: only its being the goal keeps it unread.
    expect(labelAfter('15:0:0:2:0:2', true)).toBe('Desecrate');
  });
});
