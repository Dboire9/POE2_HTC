import { describe, it, expect } from 'vitest';
import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes';
import { describeItem, outcomeWords } from './stateWords';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { actionLabel } from './engineMap';
import { orbName } from './orbNames';

const mod = (text: string, type: 'prefix' | 'suffix' = 'prefix'): PolicyMod => ({ text, type });
const node = (over: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 1, visitRate: 0, expectedCost: 10, ...over,
});
const edge = (to: string): EnginePolicyEdge => ({ from: 'k', to, action: 'Exalted Orb', prob: 0.5, regress: false });

describe('what the item is, in words', () => {
  it('names a bare start, and otherwise its rarity, the mods wanted and the ones not', () => {
    expect(describeItem(node({ isStart: true, rarity: 'normal' }), 'A white base')).toBe('A white base');
    expect(describeItem(node({ present: [mod('Spell Damage')], junkSuffixes: 1 }), 'x'))
      .toBe('Rare · Spell Damage, and one suffix you did not ask for');
    expect(describeItem(node({ rarity: 'magic', junkPrefixes: 1 }), 'x')).toBe('Magic · one prefix you did not ask for');
  });

  it('says what has to come off first — unless asked not to, as the Tablets tab does', () => {
    const stuck = node({ blocked: [mod('Cast Speed', 'suffix')], desecratedJunk: 'prefix', junkPrefixes: 1 });
    expect(describeItem(stuck, 'x')).toBe(
      'Rare · one prefix you did not ask for; Cast Speed is below the tier you asked; the unwanted prefix came from a Desecration');
    expect(describeItem(stuck, 'x', false)).toBe('Rare · one prefix you did not ask for');
    // Finished: it does not have to come off, it sits in a free slot.
    expect(describeItem(node({ isGoal: true, present: [mod('Strength', 'suffix')], blocked: [mod('Dexterity', 'suffix')] }), 'x'))
      .toBe('Rare · Strength; Dexterity is below the tier you asked, in a free slot');
  });
});

describe('what an outcome did, in words', () => {
  const here = node({ present: [mod('Spell Damage')] });
  it('says what landed, what was removed and what landed too low', () => {
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage'), mod('Cast Speed', 'suffix')] }), edge('n')))
      .toBe('Cast Speed lands');
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1 }), edge('n')))
      .toBe('A suffix you did not ask for lands');
    expect(outcomeWords(here, node({ key: 'n', present: [] }), edge('n'))).toBe('Spell Damage is removed');
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], blocked: [mod('Cast Speed', 'suffix')] }), edge('n')))
      .toBe('Cast Speed lands below the tier you asked');
    const junky = node({ present: [mod('Spell Damage')], junkPrefixes: 1 });
    expect(outcomeWords(junky, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1 }), edge('n')))
      .toBe('A prefix you did not want is removed · a suffix you did not ask for lands');
  });

  it('calls the goal finished, and an outcome that changes nothing the plan counts what it is', () => {
    expect(outcomeWords(here, node({ key: 'g', isGoal: true, present: [mod('Spell Damage'), mod('Cast Speed')] }), edge('g')))
      .toBe('Cast Speed lands — finished');
    expect(outcomeWords(here, here, edge('k'))).toBe('Nothing that helps — the item counts the same as before');
  });
});

describe('a desecrated mod the junk counts already speak for', () => {
  const next = (over: Partial<EnginePolicyNode>) => node({ key: 'n', ...over });
  it('keeps the plain sentence for an add, a removal that shortens the side, and a named loss', () => {
    // A bone adding to an open side.
    expect(outcomeWords(node(), next({ junkPrefixes: 1, desecratedJunk: 'prefix' }), edge('n')))
      .toBe('A prefix you did not ask for lands');
    // An Annulment taking the desecrated junk off.
    expect(outcomeWords(node({ junkPrefixes: 1, desecratedJunk: 'prefix' }), next({}), edge('n')))
      .toBe('A prefix you did not want is removed');
    // A wanted mod a bone placed, taken off.
    const kept = node({ present: [mod('Spirit')], desecratedTarget: 'Spirit' });
    expect(outcomeWords(kept, next({}), edge('n'))).toBe('Spirit is removed');
    // A move that leaves the desecrated mod where it is.
    expect(outcomeWords(node({ junkPrefixes: 1, desecratedJunk: 'prefix' }),
      next({ junkPrefixes: 1, desecratedJunk: 'prefix', junkSuffixes: 1 }), edge('n')))
      .toBe('A suffix you did not ask for lands');
  });
});

describe('a Fracturing Orb, in words', () => {
  const orb = (to: string): EnginePolicyEdge => ({ ...edge(to), action: actionLabel({ mods: new Map() } as unknown as PatchData, { currency: 'fracture' }) });
  const here = node({ present: [mod('Spell Damage')], junkPrefixes: 1, junkSuffixes: 2 });
  const after = (fractured: NonNullable<EnginePolicyNode['fractured']>, over: Partial<EnginePolicyNode> = {}) =>
    outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], junkPrefixes: 1, junkSuffixes: 2, fractured, ...over }), orb('n'));
  it('says which modifier it locked, never that one landed or left', () => {
    expect(orb('n').action).toBe('Fracturing Orb');
    expect(orbName(orb('n').action)).toEqual({ name: 'Fracturing Orb', omens: [] });
    expect(after({ mods: ['Spell Damage'], junkPrefixes: 0, junkSuffixes: 0 })).toBe('Spell Damage is fractured: nothing can remove it');
    // The locked one leaves the count of unwanted modifiers a removal can take.
    expect(after({ mods: [], junkPrefixes: 0, junkSuffixes: 1 }, { junkSuffixes: 1 }))
      .toBe('A suffix you did not ask for is fractured: nothing can remove it');
    expect(after({ mods: [], junkPrefixes: 0, junkSuffixes: 0, brick: true }))
      .toBe('A modifier in the way of a wanted one is fractured — start over');
  });
});
