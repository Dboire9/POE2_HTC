import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from './index.ts';
import {
  addNormalAffixProbability, essenceForcedProbability, familiesOf, familyAvailable, itemFamilies,
} from './index.ts';

// A CRAFTED modifier — Essence, Perfect Essence or Alloy — is of its family like any other: it cannot sit
// beside a rolled or a desecrated modifier of that family, whichever is there first. The maintainer's call
// (2026-12-25), from trade-site searches of the 1.0 league that found no item with both. It undoes the rule
// of 2026-09-16, which gave crafted modifiers groups of their own on the strength of three items recorded the
// day before. No official source settles it (docs/copy-audit.md).
const mk = (id: string, source: Mod['source'], family = 'FireResistance'): Mod => ({
  id, source, type: 'suffix', family, tags: [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight: 100, ranges: [] }],
});
const ROLLED = mk('ROLLED', 'normal');
const TWIN = mk('TWIN', 'normal'); // ROLLED's own family
const FILLER = mk('FILLER', 'normal', 'ColdResistance'); // another family, so it never blocks ROLLED
const ESSENCE = mk('ESSENCE', 'essence');
const PERFECT = mk('PERFECT', 'perfect_essence'); // an Alloy is this source too
const CARVED = mk('CARVED', 'desecrated');
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: [], suffixes: ['ROLLED', 'TWIN', 'FILLER'] },
    desecrated: { prefixes: [], suffixes: ['CARVED'] },
    essence: { prefixes: [], suffixes: ['ESSENCE', 'PERFECT'] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([ROLLED, TWIN, FILLER, ESSENCE, PERFECT, CARVED].map((m) => [m.id, m])),
  bases: new Map([['B', base]]),
};
const holding = (rarity: ItemState['rarity'], ...ids: string[]): ItemState => ({
  base, level: 100, rarity, prefixes: [], suffixes: ids.map((modId) => ({ modId, tierName: 't1' })),
});

describe('a family is one group, whatever put the modifier there', () => {
  it('reads the plain family off every source', () => {
    for (const m of [ROLLED, ESSENCE, PERFECT, CARVED]) expect(familiesOf(m), m.id).toEqual(['FireResistance']);
    expect([...itemFamilies(data, holding('rare', 'ESSENCE'))]).toEqual(['FireResistance']);
  });

  it('makes a crafted modifier and a rolled, crafted or desecrated one exclude each other, both ways', () => {
    for (const [a, b] of [[ROLLED, ESSENCE], [ROLLED, PERFECT], [CARVED, ESSENCE], [ESSENCE, PERFECT], [ROLLED, CARVED]] as const) {
      expect(familyAvailable(data, holding('rare', a.id), b), `${b.id} beside ${a.id}`).toBe(false);
      expect(familyAvailable(data, holding('rare', b.id), a), `${a.id} beside ${b.id}`).toBe(false);
    }
  });
});

// The half that matters: a rule the probability math does not read is a rule the app does not have.
describe('the rule reaches the numbers', () => {
  it('an Exalt cannot roll the family a crafted modifier holds, and the rest share its weight', () => {
    for (const held of ['ESSENCE', 'PERFECT']) {
      expect(addNormalAffixProbability(data, holding('rare', held), 'exalt', 'ROLLED')).toBe(0);
      expect(addNormalAffixProbability(data, holding('rare', held), 'exalt', 'FILLER')).toBe(1);
    }
  });

  it('an Essence cannot force its modifier onto an item holding that family, rolled or carved', () => {
    expect(essenceForcedProbability(data, holding('magic', 'ROLLED'), 'ESSENCE')).toBe(0);
    expect(essenceForcedProbability(data, holding('magic', 'CARVED'), 'ESSENCE')).toBe(0);
    expect(essenceForcedProbability(data, holding('magic', 'FILLER'), 'ESSENCE')).toBe(1);
  });
});
