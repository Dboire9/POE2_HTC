import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';
import { augmentationProbability, limitsOf, regalProbability, sideLimit, transmuteProbability, whiteItem, withAffix } from './index.ts';
import { baseNameIndex, findBase } from './baseLookup.ts';
import { changedLimits } from './item.ts';
import { withRunes } from './runes.ts';

// Bases whose own text changes how many modifiers they hold. The numbers below are the game's words on each item
// (its implicit), not the data file's: a refresh that loses one of them must turn this red.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const named = (name: string) => data.bases.get(findBase(baseNameIndex(data), name).id!)!;

describe('how many modifiers a side holds', () => {
  it('is the glossary’s two examples', () => {
    const plusOneSuffix = changedLimits({ prefixes: 0, suffixes: 1 });
    expect([sideLimit('magic', 'prefix', plusOneSuffix), sideLimit('magic', 'suffix', plusOneSuffix)]).toEqual([1, 2]);
    expect([sideLimit('rare', 'prefix', plusOneSuffix), sideLimit('rare', 'suffix', plusOneSuffix)]).toEqual([3, 4]);
    const minusBoth = changedLimits({ prefixes: -1, suffixes: -1 });
    expect([sideLimit('magic', 'prefix', minusBoth), sideLimit('magic', 'suffix', minusBoth)]).toEqual([0, 0]);
    expect([sideLimit('rare', 'prefix', minusBoth), sideLimit('rare', 'suffix', minusBoth)]).toEqual([2, 2]);
  });

  it('never goes below none, and is one and three where nothing changes it', () => {
    expect(sideLimit('magic', 'suffix', changedLimits({ prefixes: 2, suffixes: -2 }))).toBe(0);
    expect([sideLimit('normal', 'prefix'), sideLimit('magic', 'prefix'), sideLimit('rare', 'prefix')]).toEqual([0, 1, 3]);
  });

  /** Serle's Triumph prints the same words as those bases, so it counts on a Magic item too. */
  it('counts a socketed Serle’s Triumph at every rarity, on top of the base’s own change', () => {
    const limits = limitsOf(withRunes(named('Gloam Ring'), ['serles-triumph']));
    expect([limits.prefixes, limits.suffixes]).toEqual([2, 5]);
    expect([sideLimit('magic', 'prefix', limits), sideLimit('magic', 'suffix', limits)]).toEqual([0, 3]);
  });

  /** A tablet holds two a side as a Rare, which is its class and not a change: one a side when Magic, as ever. */
  it('leaves a Precursor Tablet at one a side when Magic', () => {
    expect(sideLimit('magic', 'prefix', limitsOf(named('Ritual Tablet')))).toBe(1);
  });
});

describe('the shipped bases that change it', () => {
  it.each([
    ['Penumbra Amulet', 5, 1], ['Dusk Amulet', 4, 2], ['Distorted Amulet', 3, 2], ['Portent Amulet', 3, 2], ['Absent Amulet', 2, 2],
    ['Twisted Amulet', 2, 3], ['Lament Amulet', 2, 3], ['Gloam Amulet', 2, 4], ['Tenebrous Amulet', 1, 5],
    ['Penumbra Ring', 5, 1], ['Dusk Ring', 4, 2], ['Gloam Ring', 2, 4], ['Tenebrous Ring', 1, 5],
    ['Gold Amulet', 3, 3], ['Gold Ring', 3, 3],
  ])('%s holds %i prefixes and %i suffixes', (name, prefixes, suffixes) => {
    expect(limitsOf(named(name))).toMatchObject({ prefixes, suffixes, crafted: 1 });
  });

  it('roll exactly what their class rolls', () => {
    expect(named('Dusk Amulet').pools).toBe(data.bases.get('Amulets')!.pools);
    expect(named('Dusk Ring')).toMatchObject({ category: 'Rings', id: 'Rings_p4s2' });
  });
});

describe('the first orbs on them', () => {
  const [LIFE, MANA, FIRE] = ['Amulets/IncreasedLife', 'Amulets/IncreasedMana', 'Amulets/FireResistance'] as const;
  const tier = (id: string): string => data.mods.get(id)!.tiers[0]!.name;
  const dusk = named('Dusk Amulet');

  it('a Magic Dusk Amulet takes a second prefix and never a suffix; a Regal then can', () => {
    const white = whiteItem(dusk, 82);
    expect(transmuteProbability(data, dusk, FIRE, { level: 82 })).toBe(0);
    // Its suffixes shut, a Transmutation draws from the prefixes alone: likelier than on a plain Amulet.
    expect(transmuteProbability(data, dusk, LIFE, { level: 82 })).toBeGreaterThan(1.5 * transmuteProbability(data, named('Gold Amulet'), LIFE, { level: 82 }));
    const magic = withAffix(white, 'prefix', { modId: MANA, tierName: tier(MANA) }, 'magic');
    expect(augmentationProbability(data, magic, LIFE)).toBeGreaterThan(0);
    expect(augmentationProbability(data, magic, FIRE)).toBe(0);
    expect(regalProbability(data, magic, FIRE)).toBeGreaterThan(0);
    const full = withAffix(magic, 'prefix', { modId: LIFE, tierName: tier(LIFE) }, 'magic');
    expect(augmentationProbability(data, full, 'Amulets/BaseSpirit')).toBe(0);
  });

  it('an Absent Amulet takes no Transmutation at all', () => {
    const absent = named('Absent Amulet');
    const { prefixes, suffixes } = absent.pools.normal;
    expect([...prefixes, ...suffixes].filter((id) => transmuteProbability(data, absent, id) > 0)).toEqual([]);
  });
});
