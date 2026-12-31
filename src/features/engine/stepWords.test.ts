import { describe, it, expect } from 'vitest';
import { changesBetween } from '../../lib/policyPath';
import type { EnginePolicyNode, PolicyMod } from '../../lib/engineTypes';
import { describeStep, desecratedWords } from './RouteSteps';

// What a step takes off or puts in the way, on the step list and the graph: it read "moves the item on".

const mod = (text: string, type: 'prefix' | 'suffix' = 'prefix'): PolicyMod => ({ text, type });
const node = (over: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 1, visitRate: 0, expectedCost: 1, ...over,
});

describe('a step that lands nothing asked for', () => {
  it('says which modifier below its tier it clears, and what stands in the way', () => {
    const [low, inWay, clean] = [node({ blocked: [mod('+# to maximum Life')] }), node({ obstacles: [mod('+# to maximum Mana', 'suffix')] }), node({})];
    expect(describeStep(changesBetween(low, clean))).toBe('clears maximum Life below its tier');
    expect(describeStep(changesBetween(inWay, clean))).toBe('clears maximum Mana');
    expect(describeStep(changesBetween(clean, inWay))).toBe('adds maximum Mana, in the way');
  });
  it('says a modifier a bone placed was rolled again', () => {
    const life = { present: [mod('+# to maximum Life')] };
    expect(desecratedWords(node({ ...life, desecratedTarget: '+# to maximum Life' }), node(life))).toBe('rolls maximum Life again');
  });
});
