import { describe, it, expect } from 'vitest';
import { currencyActions, optimizeItem, type CurrencyAction, type ExistingItem } from './engine.ts';
import type { ItemBase, Mod, PatchData } from '../../packages/engine/src/types.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';

// Quick odds: a row with no price on the sheet shows none, and a blocked row gives the real reason.
// A synthetic Amulet, so each rule is the only one in play.
const mod = (id: string, type: 'prefix' | 'suffix', source: Mod['source'] = 'normal', ilvl = 1): Mod => ({
  id, source, type, family: `fam_${id}`, tags: source === 'desecrated' ? ['amanamu_mod'] : [], text: id,
  tiers: [{ name: source === 'essence' ? 'Greater Essence' : 't1', ilvl, weight: 1000, ranges: [] }],
});
/** One attribute of an Essence of the Infinite: the mods of one Essence share its name. */
const named = (id: string, source: 'essence' | 'perfect_essence'): Mod => ({
  ...mod(id, 'suffix', source), tiers: [{ name: `${source} of the Infinite`, ilvl: 1, weight: 0, ranges: [] }],
});
const MODS = [
  mod('P1', 'prefix'), mod('P2', 'prefix'), mod('P3', 'prefix'), mod('P4', 'prefix'),
  mod('S1', 'suffix'), mod('S2', 'suffix'), mod('High', 'suffix', 'normal', 75),
  mod('D', 'prefix', 'desecrated'), mod('PE', 'prefix', 'perfect_essence', 72), mod('E', 'suffix', 'essence'),
  named('InfStr', 'essence'), named('InfDex', 'essence'), named('PctStr', 'perfect_essence'), named('PctInt', 'perfect_essence'),
];
const amulet: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['P1', 'P2', 'P3', 'P4'], suffixes: ['S1', 'S2', 'High'] },
    desecrated: { prefixes: ['D'], suffixes: [] },
    essence: { prefixes: ['PE'], suffixes: ['E', 'InfStr', 'InfDex', 'PctStr', 'PctInt'] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(MODS.map((m) => [m.id, m])), bases: new Map([['Am', amulet]]) };
const full: Prices = {
  currency: {
    exalt: 1, chaos: 1, annul: 1, augment: 1, regal: 1, desecrate: 10, desecrate_ancient: 50,
    perfect_essence: 9, essence_greater: 3, essence: 9,
  },
  omens: {
    OmenofLight: 4, OmenoftheLiege: 7, OmenofSinistralCrystallisation: 5, OmenofDextralCrystallisation: 5,
  },
};
const without = (...keys: string[]): Prices => ({
  currency: Object.fromEntries(Object.entries(full.currency).filter(([k]) => !keys.includes(k))),
  omens: Object.fromEntries(Object.entries(full.omens).filter(([k]) => !keys.includes(k))),
});
const item = (prefixes: string[], suffixes: string[], x: Partial<ExistingItem> = {}, fractured?: string): ExistingItem => {
  const at = (modId: string) => ({ modId, tierDisplay: 1, ...(modId === fractured ? { fractured: true } : {}) });
  return { baseId: 'Am', level: 82, rarity: 'rare', prefixes: prefixes.map(at), suffixes: suffixes.map(at), ...x };
};
const row = (it_: ExistingItem, sel: Parameters<typeof currencyActions>[2], label: string, prices = full): CurrencyAction => {
  const a = currencyActions({ data, prices }, it_, sel).find((r) => r.label === label);
  if (!a) throw new Error(`no row "${label}"`);
  return a;
};

describe('Quick odds — a step the sheet does not price', () => {
  const rare = item(['P1'], ['S1']);
  it.each([
    ['Exalted Orb', { addModId: 'P2' }, 'exalt'],
    ['Orb of Annulment', { removeModId: 'P1' }, 'annul'],
    ['Desecration', { addModId: 'P2' }, 'desecrate'],
    ['Desecration + Omen of the Liege', { addModId: 'D' }, 'OmenoftheLiege'],
    ['Perfect Essence + Omen of Sinistral Crystallisation', { addModId: 'PE', removeModId: 'P1' }, 'OmenofSinistralCrystallisation'],
  ] as const)('%s keeps its odds and has no price, never 0 or a part of one', (label, sel, key) => {
    const priced = row(rare, sel, label);
    expect(priced.cost).toBeGreaterThan(0);
    const bare = row(rare, sel, label, without(key));
    expect(bare.prob).toBe(priced.prob);
    expect(bare.prob).toBeGreaterThan(0);
    expect(bare.cost).toBeUndefined();
  });
});

describe('Quick odds — why a currency can’t apply', () => {
  it('a fractured sacrifice can’t be removed, by an Annulment or by a Chaos', () => {
    const it_ = item(['P1', 'P2'], ['S1'], {}, 'P1');
    expect(row(it_, { removeModId: 'P1' }, 'Orb of Annulment').reason).toBe('P1 is fractured — nothing removes it');
    expect(row(it_, { addModId: 'P3', removeModId: 'P1' }, 'Chaos Orb').reason).toBe('P1 is fractured — nothing removes it');
  });

  it('a Chaos blocked by the add says what blocks the add, not the full side it would open', () => {
    const it_ = item(['P1', 'P2', 'P3'], ['S1'], { level: 40 });
    expect(row(it_, { addModId: 'High', removeModId: 'S1' }, 'Chaos Orb').reason).toBe('it needs item level 75');
  });

  it('a Regal on a Magic item with that side taken: the Rare has room, so only the Essence rule is left', () => {
    const it_ = item([], ['S1'], { rarity: 'magic' });
    expect(row(it_, { addModId: 'E' }, 'Regal Orb').reason).toBe('only an Essence can add it');
    expect(row(it_, { addModId: 'E' }, 'Orb of Augmentation').reason).toBe('the suffix side is full');
  });

  it('a Perfect Essence on a full side below its item level names the level', () => {
    const it_ = item(['P1', 'P2', 'P3'], ['S1'], { level: 60 });
    expect(row(it_, { addModId: 'PE', removeModId: 'P1' }, 'Perfect Essence').reason).toBe('it needs item level 72');
  });

  it('…and one whose sacrifice sits on the other side asks for a mod of the full side', () => {
    const it_ = item(['P1', 'P2', 'P3'], ['S1']);
    expect(row(it_, { addModId: 'PE', removeModId: 'S1' }, 'Perfect Essence').reason)
      .toBe('the prefix side is full — pick a prefix to remove');
  });

  it('an Ancient bone offers a low mod at its best tier, and needs an item of its own level', () => {
    // No mod here has two tiers, so the minimum takes nothing out: the same odds as a Preserved bone.
    const it_ = item(['P1'], ['S1']);
    const plain = row(it_, { addModId: 'P2' }, 'Desecration').prob;
    expect(plain).toBeGreaterThan(0);
    expect(row(it_, { addModId: 'P2' }, 'Desecration (Ancient bone)').prob).toBeCloseTo(plain, 12);
    expect(row(item(['P1'], ['S1'], { level: 39 }), { addModId: 'P2' }, 'Desecration (Ancient bone)').reason)
      .toBe('an Ancient bone needs item level 40 or more');
  });
});

describe('Quick odds — an Essence that picks its attribute at random', () => {
  it('a regular one: one in two, and the row says so', () => {
    const r = row(item(['P1'], [], { rarity: 'magic' }), { addModId: 'InfStr' }, 'Essence');
    expect(r.prob).toBeCloseTo(1 / 2, 12);
    expect(r.detail).toBe('forces one of 2 attributes at random onto the open suffix and makes the item Rare');
  });
  it('a Perfect one: half the odds of taking the sacrifice, and never “for certain”', () => {
    const r = row(item(['P1'], ['S1']), { addModId: 'PctInt', removeModId: 'S1' }, 'Perfect Essence');
    expect(r.prob).toBeCloseTo(1 / 4, 12);
    expect(r.detail).toBe('adds one of 2 attributes at random, in exchange for one modifier at random — odds it gives PctInt and takes S1, it takes any mod');
  });
  it('one that names its mod is still certain', () => {
    expect(row(item(['P1'], [], { rarity: 'magic' }), { addModId: 'E' }, 'Essence').prob).toBe(1);
  });
});

describe('Step routes — an Essence-only mod on an item you hold', () => {
  const plan = (rarity: 'magic' | 'rare') => () => optimizeItem({ data, prices: full },
    item([], ['S1'], { rarity }), [{ modId: 'E', tierDisplay: 1 }]);
  it('a Magic item is not told it needs a Magic item', () => {
    expect(plan('magic')).toThrow(/step routes don’t plan an Essence on an item you hold/);
    expect(plan('magic')).not.toThrow(/needs a Magic item/);
  });
  it('a Rare item still is', () => { expect(plan('rare')).toThrow(/a regular essence needs a Magic item/); });
});

describe('Quick odds — an orb with its omens', () => {
  const sheet: Prices = { ...full, omens: {
    ...full.omens, OmenofSinistralExaltation: 2, OmenofDextralExaltation: 2, OmenofSinistralAnnulment: 3, OmenofDextralAnnulment: 3,
    OmenofSinistralErasure: 3, OmenofDextralErasure: 3, OmenofWhittling: 50, OmenofSinistralNecromancy: 1, OmenofDextralNecromancy: 1,
  } };
  const rows = (it_: ExistingItem, sel: Parameters<typeof currencyActions>[2], prices = sheet) =>
    currencyActions({ data, prices }, it_, sel).filter((r) => r.label.includes('Omen')).map((r) => r.label);
  const held = item(['P1', 'P2'], ['S1']);

  it('takes only a prefix with an Omen of Sinistral Annulment: 1 in 2 where the orb alone is 1 in 3', () => {
    expect(row(held, { removeModId: 'P1' }, 'Orb of Annulment', sheet).prob).toBeCloseTo(1 / 3, 12);
    const omened = row(held, { removeModId: 'P1' }, 'Orb of Annulment + Omen of Sinistral Annulment', sheet);
    expect(omened).toMatchObject({ prob: 1 / 2, cost: 4 });
    expect(omened.detail).toBe('odds it removes P1 — it can only take a prefix');
  });

  it('adds one for a Chaos Orb, an Exalted Orb and a bone too', () => {
    const swap = rows(held, { addModId: 'P3', removeModId: 'P1' });
    expect(swap).toContain('Chaos Orb + Omen of Sinistral Erasure');
    expect(swap).toContain('Exalted Orb + Omen of Sinistral Exaltation');
    expect(swap).toContain('Desecration + Omen of Sinistral Necromancy');
    expect(row(held, { addModId: 'P3', removeModId: 'P1' }, 'Chaos Orb + Omen of Sinistral Erasure', sheet).prob)
      .toBeCloseTo(1.5 * row(held, { addModId: 'P3', removeModId: 'P1' }, 'Chaos Orb', sheet).prob, 12);
  });

  it('leaves out one that changes nothing, one that costs more for no better odds, and one with no price', () => {
    // Nothing on the other side to spare, and no room there to miss into.
    expect(rows(item(['P1', 'P2'], []), { removeModId: 'P1' })).toEqual([]);
    // All of one level: Whittling and Erasure together do what Erasure alone does.
    expect(rows(held, { addModId: 'P3', removeModId: 'P1' }).filter((l) => l.includes('Whittling'))).toEqual([]);
    expect(rows(held, { removeModId: 'P1' }, full)).toEqual([]);
  });
});

describe('Quick odds — a Fracturing Orb', () => {
  const sheet: Prices = { ...full, currency: { ...full.currency, fracture: 1200 } };
  const orb = (it_: ExistingItem, modId = 'P1') =>
    currencyActions({ data, prices: sheet }, it_, { removeModId: modId }).find((r) => r.label === 'Fracturing Orb');

  it('locks the one picked as often as any other: 1 in the number it can lock', () => {
    expect(orb(item(['P1', 'P2'], ['S1', 'S2']))).toMatchObject({ prob: 1 / 4, cost: 1200, feasible: true });
    expect(orb(item(['P1', 'P2', 'P3'], ['S1', 'S2']))!.prob).toBeCloseTo(1 / 5, 12);
    expect(orb(item(['P1', 'P2'], ['S1', 'S2']))!.detail).toBe('locks one modifier at random, for good — odds it’s P1');
  });

  it('neither counts nor locks a desecrated modifier, and says so', () => {
    expect(orb(item(['P1', 'P2', 'D'], ['S1', 'S2']))!.prob).toBeCloseTo(1 / 4, 12);
    expect(orb(item(['P1', 'P2', 'D'], ['S1']))).toMatchObject({ prob: 0, reason: 'it needs 4 modifiers it can lock, and the item has 3' });
    expect(orb(item(['P1', 'P2', 'D'], ['S1', 'S2']), 'D')).toMatchObject({ prob: 0, reason: 'it never locks a desecrated modifier' });
  });

  it('is refused once something is fractured, and is not listed for a Magic item', () => {
    const held = item(['P1', 'P2'], ['S1', 'S2']);
    const locked: ExistingItem = { ...held, suffixes: held.suffixes.map((m, i) => (i === 0 ? { ...m, fractured: true } : m)) };
    expect(orb(locked)).toMatchObject({ prob: 0, reason: 'the item already holds a fractured mod' });
    expect(orb({ ...item(['P1'], ['S1']), rarity: 'magic' })).toBeUndefined();
  });
});
