import { describe, it, expect } from 'vitest';
import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes';
import { describeItem, levelWords, outcomeWords } from './stateWords';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { actionLabel } from './engineMap';
import { orbName } from './orbNames';
import { changesBetween } from './policyPath';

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

  // Two outcomes of one Annulment read alike otherwise, and the plan goes on differently from each.
  it('names the modifier the item came with that went, beside whatever else landed', () => {
    const three = node({ junkPrefixes: 2, junkSuffixes: 1, desecratedJunk: 'prefix' });
    const off = { text: '+# to maximum Mana', type: 'prefix' } as const;
    const went = (over: Partial<EnginePolicyNode>) => outcomeWords(three, node({ key: 'n', junkSuffixes: 1, ...over }), { ...edge('n'), off });
    expect(went({ junkPrefixes: 1, desecratedJunk: 'prefix' })).toBe('Maximum Mana is removed');
    expect(went({ junkPrefixes: 2, desecratedJunk: 'prefix' })).toBe('Maximum Mana is removed · a prefix you did not ask for lands');
    expect(went({ junkPrefixes: 1, junkSuffixes: 2, desecratedJunk: 'prefix' })).toBe('Maximum Mana is removed · a suffix you did not ask for lands');
    // The one a bone put there, swapped for another: said by its name, not twice.
    expect(went({ junkPrefixes: 2 })).toBe('Maximum Mana is removed · a prefix you did not ask for lands');
    expect(outcomeWords(three, node({ key: 'n', junkPrefixes: 1, junkSuffixes: 1, desecratedJunk: 'prefix' }), edge('n'))).toBe('A prefix you did not want is removed');
  });
});

describe('levels, where the plan tells them apart (the Omen of Whittling)', () => {
  const none = { prefix: [], suffix: [], present: [], blocked: [], obstacles: [] };
  const low = { count: 1, to: 73 };
  const high = { count: 1, from: 83 };
  const top = { count: 1, from: 74, to: 82 };

  it('says a range the way a player reads one', () => {
    expect([low, high, top, { count: 1, from: 75, to: 75 }].map(levelWords)).toEqual(['level 73 or lower', 'level 83 or higher', 'level 74 to 82', 'level 75']);
  });

  it('names the level of what is unwanted, side by side with how many', () => {
    const n = node({ present: [mod('Spell Damage')], blocked: [mod('Mana')], junkPrefixes: 2, junkSuffixes: 1,
      levels: { ...none, prefix: [low, high], suffix: [top], present: [undefined], blocked: [low] } });
    expect(describeItem(n, 'x')).toBe('Rare · Spell Damage, and one prefix (level 73 or lower) + one prefix (level 83 or higher) + '
      + 'one suffix (level 74 to 82) you did not ask for; Mana (level 73 or lower) is below the tier you asked');
  });

  it('tells apart two outcomes that differ only by level, and a swap from nothing at all', () => {
    const here = node({ junkPrefixes: 1, levels: { ...none, prefix: [low] } });
    const swapped = node({ key: 'n', junkPrefixes: 1, levels: { ...none, prefix: [high] } });
    expect(outcomeWords(here, swapped, edge('n')))
      .toBe('A prefix you did not ask for (level 83 or higher) lands · a prefix you did not want (level 73 or lower) is removed');
    // From an item with nothing unwanted, whose state remembers no level.
    expect(outcomeWords(node(), here, edge('k2'))).toBe('Nothing that helps — the item counts the same as before'); // the same key
    expect(outcomeWords(node({ key: 'clean' }), here, edge('k'))).toBe('A prefix you did not ask for (level 73 or lower) lands');
    const wanted = (r: typeof high) => ({ present: [mod('Life')], levels: { ...none, present: [r] } });
    expect(outcomeWords(node(wanted(top)), node({ key: 'n', ...wanted(high) }), edge('n'))).toBe('Life lands again (level 83 or higher)');
  });
});

// Craft along goes on from the button picked, so two outcomes in the same words are a wrong turn (TODO 69).
describe('what came off, where the counts alone would not say', () => {
  const next = (over: Partial<EnginePolicyNode>) => node({ key: 'n', ...over });
  const [life, spirit] = [mod('Life'), mod('Spirit')];
  it('a wanted modifier below its tier, which read "nothing that helps"', () => {
    const low = node({ present: [spirit], blocked: [life] });
    expect(outcomeWords(low, next({ present: [spirit] }), edge('n'))).toBe('Life below the tier you asked is removed');
    // Rolled again at the tier asked, it lands: nothing more to say.
    expect(outcomeWords(low, next({ present: [spirit, life] }), edge('n'))).toBe('Life lands');
    // A finished item is drawn clean, whatever it keeps.
    expect(outcomeWords(low, next({ isGoal: true, present: [spirit] }), edge('n'))).toBe('Finished');
  });
  it('a modifier in the way of a wanted one, landing and going', () => {
    const inWay = node({ obstacles: [mod('Mana', 'suffix')] });
    expect(outcomeWords(node(), { ...inWay, key: 'n' }, edge('n'))).toBe('Mana lands, in the way of a modifier you want');
    expect(outcomeWords(inWay, next({}), edge('n'))).toBe('Mana is removed');
  });
  it('the desecrated one of two unwanted, from the plain one beside it', () => {
    const two = node({ junkPrefixes: 2, desecratedJunk: 'prefix' });
    expect(outcomeWords(two, next({ junkPrefixes: 1 }), edge('n'))).toBe('The desecrated prefix is removed');
    expect(outcomeWords(two, next({ junkPrefixes: 1, desecratedJunk: 'prefix' }), edge('n'))).toBe('A prefix you did not want is removed');
    expect(outcomeWords(two, next({ junkPrefixes: 2 }), edge('n'))).toBe('The desecrated prefix is removed · a prefix you did not ask for lands');
    expect(outcomeWords(two, next({ junkPrefixes: 1, junkSuffixes: 1 }), edge('n'))).toBe('The desecrated prefix is removed · a suffix you did not ask for lands');
  });
  it('a wanted one a bone placed, gone and landed again by a roll', () => {
    const carved = node({ present: [spirit], desecratedTarget: 'Spirit', junkSuffixes: 1 });
    expect(outcomeWords(carved, next({ present: [spirit], junkSuffixes: 1 }), edge('n'))).toBe('Spirit is removed and lands again');
    expect(outcomeWords(node({ present: [spirit] }), next({ present: [spirit], desecratedTarget: 'Spirit' }), edge('n'))).toBe('Spirit is removed and lands again');
    const low = node({ blocked: [life], desecratedTarget: 'Life' });
    expect(outcomeWords(low, next({ blocked: [life] }), edge('n'))).toBe('Life is removed and lands again');
    expect(outcomeWords(low, next({}), edge('n'))).toBe('Life below the tier you asked is removed');
  });
  it('another state that reads alike is not called nothing', () => {
    expect(outcomeWords(node({ present: [life] }), next({ present: [life] }), edge('n'))).toBe('The same modifiers, one of them landed again');
  });
  it('the level of what landed where the desecrated one was', () => {
    const none = { prefix: [], suffix: [], present: [], blocked: [], obstacles: [] };
    const [low, high] = [{ count: 1, to: 71 }, { count: 1, from: 72 }];
    const here = node({ junkPrefixes: 1, desecratedJunk: 'prefix', levels: { ...none, prefix: [low] } });
    expect(outcomeWords(here, next({ junkPrefixes: 1, levels: { ...none, prefix: [high] } }), edge('n')))
      .toBe('The desecrated prefix is removed · a prefix you did not ask for (level 72 or higher) lands');
    // At the desecrated one's own level the two lists read the same: it landed all the same.
    expect(outcomeWords(here, next({ junkPrefixes: 1, levels: { ...none, prefix: [low] } }), edge('n')))
      .toBe('The desecrated prefix is removed · a prefix you did not ask for lands');
  });
});

describe('a desecrated mod the junk counts already speak for', () => {
  const next = (over: Partial<EnginePolicyNode>) => node({ key: 'n', ...over });
  it('keeps the plain sentence for an add and a named loss, and names the bone’s own when it goes', () => {
    // A bone adding to an open side.
    expect(outcomeWords(node(), next({ junkPrefixes: 1, desecratedJunk: 'prefix' }), edge('n')))
      .toBe('A prefix you did not ask for lands');
    // An Annulment taking the desecrated junk off.
    expect(outcomeWords(node({ junkPrefixes: 1, desecratedJunk: 'prefix' }), next({}), edge('n')))
      .toBe('The desecrated prefix is removed');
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

describe('a Fracturing Orb on a marked item, in words', () => {
  const action = actionLabel({ mods: new Map() } as unknown as PatchData,
    { currency: 'forgemark', strength: 'base', material: 'iron', markJp: 1, markJs: 1, markBlocked: 0, fracture: true });
  const here = node({ present: [mod('Spell Damage')], junkPrefixes: 1, junkSuffixes: 2 });
  const after = (fractured: NonNullable<EnginePolicyNode['fractured']>, over: Partial<EnginePolicyNode> = {}) =>
    node({ key: 'n', present: [mod('Spell Damage')], junkPrefixes: 0, junkSuffixes: 1, fractured, ...over });
  const says = (n: EnginePolicyNode) => outcomeWords(here, n, { ...edge('n'), action });

  it('says what the orb locked apart from what the reveal landed', () => {
    expect(says(after({ mods: ['Spell Damage'], junkPrefixes: 1, junkSuffixes: 1 }))).toBe('Spell Damage is fractured: nothing can remove it · '
      + 'a prefix you did not ask for is fractured · a suffix you did not ask for is fractured');
    expect(says(after({ mods: ['Spell Damage', 'Mana'], junkPrefixes: 0, junkSuffixes: 1 }, { present: [mod('Spell Damage'), mod('Mana')] })))
      .toBe('Spell Damage is fractured: nothing can remove it · Mana lands fractured · a suffix you did not ask for is fractured');
    // The orb took an unwanted one: which of the two it was, nobody can tell, so none "lands".
    expect(says(after({ mods: [], junkPrefixes: 1, junkSuffixes: 2 }, { junkSuffixes: 0 })))
      .toBe('A prefix you did not ask for is fractured · two suffixes you did not ask for are fractured');
    expect(says(after({ mods: [], junkPrefixes: 0, junkSuffixes: 0, brick: true }))).toBe('A modifier in the way of a wanted one is fractured — start over');
  });

  it('counts a fractured unwanted modifier as still on the item, and names what the step is for', () => {
    expect(changesBetween(here, after({ mods: ['Spell Damage'], junkPrefixes: 1, junkSuffixes: 1 })))
      .toMatchObject({ gained: [], lost: [], locked: ['Spell Damage'], junk: { prefixes: 0, suffixes: 0 } });
    // Fractured already: no later step is said to do it.
    const on = after({ mods: ['Spell Damage'], junkPrefixes: 1, junkSuffixes: 1 });
    expect(changesBetween(on, { ...on, key: 'm', junkSuffixes: 0 })).toEqual({ gained: [], lost: [], blocked: [], junk: { prefixes: 0, suffixes: -1 } });
  });
});

describe('the Mark of the Abyssal Lord, in words', () => {
  const next = (over: Partial<EnginePolicyNode>) => node({ key: 'n', ...over });
  const marked = node({ junkPrefixes: 1, abyssalMark: 'prefix' });
  it('names it on the item', () => {
    expect(describeItem(marked, 'x')).toBe('Rare · one prefix you did not ask for; the unwanted prefix is the Mark of the Abyssal Lord');
  });

  it('says it lands, and what the essence took off for it', () => {
    // On the same side the counts alone read as no change.
    expect(outcomeWords(node({ junkPrefixes: 1 }), next({ junkPrefixes: 1, abyssalMark: 'prefix' }), edge('n')))
      .toBe('A prefix you did not want is removed · the Mark of the Abyssal Lord lands as a prefix');
    expect(outcomeWords(node({ present: [mod('Life')] }), next({ junkSuffixes: 1, abyssalMark: 'suffix' }), edge('n')))
      .toBe('Life is removed · the Mark of the Abyssal Lord lands as a suffix');
  });

  it('says what a bone put in its place', () => {
    expect(outcomeWords(marked, next({ present: [mod('Spirit')], desecratedTarget: 'Spirit' }), edge('n'))).toBe('The Mark is replaced · Spirit lands');
    // One unwanted modifier for another: once, not again as "a desecrated prefix".
    expect(outcomeWords(marked, next({ junkPrefixes: 1, desecratedJunk: 'prefix' }), edge('n')))
      .toBe('The Mark is replaced · a prefix you did not ask for lands');
    expect(outcomeWords(marked, next({ isGoal: true, present: [mod('Spirit')] }), edge('n'))).toBe('The Mark is replaced · Spirit lands — finished');
  });

  it('keeps the level of what was removed, and never the Mark’s own', () => {
    const none = { prefix: [], suffix: [], present: [], blocked: [], obstacles: [] };
    const [low, high] = [{ count: 1, to: 71 }, { count: 1, from: 72 }];
    const on = next({ junkPrefixes: 1, abyssalMark: 'prefix', levels: { ...none, prefix: [high] } });
    expect(outcomeWords(node({ junkPrefixes: 1, levels: { ...none, prefix: [low] } }), on, edge('n')))
      .toBe('A prefix you did not want (level 71 or lower) is removed · the Mark of the Abyssal Lord lands as a prefix');
    // Of one level with the Mark, the two cancel out in the lists: the removal is still said.
    expect(outcomeWords(node({ junkPrefixes: 1, levels: { ...none, prefix: [high] } }), on, edge('n')))
      .toBe('A prefix you did not want is removed · the Mark of the Abyssal Lord lands as a prefix');
  });
});
