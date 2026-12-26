import { describe, it, expect } from 'vitest';
import { currencyActions, type CurrencyAction, type ExistingItem } from './engine.ts';
import type { ItemBase, Mod, PatchData } from '../../packages/engine/src/types.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';

// The Quick check's bone on a full side or item (it removes the sacrifice, then adds), on a synthetic
// Amulet so every odds is arithmetic.
const mod = (id: string, type: 'prefix' | 'suffix', weight: number, source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: `fam_${id}`, tags: source === 'desecrated' ? ['amanamu_mod'] : [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
const MODS = [
  mod('P1', 'prefix', 1000), mod('P2', 'prefix', 1000), mod('P3', 'prefix', 1000), mod('Q', 'prefix', 2000),
  mod('A', 'prefix', 1000), mod('S1', 'suffix', 1000), mod('S2', 'suffix', 1000), mod('S3', 'suffix', 1000),
  mod('D1', 'prefix', 1000, 'desecrated'), mod('D2', 'prefix', 1000, 'desecrated'),
];
const amulet: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['P1', 'P2', 'P3', 'Q'], suffixes: ['S1', 'S2', 'S3'] },
    desecrated: { prefixes: ['D1', 'D2'], suffixes: [] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const armour: ItemBase = { ...amulet, id: 'Body', category: 'Body_Armours_str' };
const data: PatchData = {
  patch: 't', mods: new Map(MODS.map((m) => [m.id, m])), bases: new Map([['Am', amulet], ['Body', armour]]),
};
const prices: Prices = {
  currency: { exalt: 1, chaos: 1, annul: 1, desecrate: 10, desecrate_ancient: 50 },
  omens: { OmenofSinistralNecromancy: 5, OmenofDextralNecromancy: 5, OmenoftheLiege: 7, OmenofAbyssalEchoes: 3 },
};

const item = (prefixes: string[], suffixes: string[], baseId = 'Am'): ExistingItem => ({
  baseId, level: 100, rarity: 'rare',
  // P1 and P2 are always fractured.
  prefixes: prefixes.map((modId) => ({ modId, tierDisplay: 1, ...(modId === 'P1' || modId === 'P2' ? { fractured: true } : {}) })),
  suffixes: suffixes.map((modId) => ({ modId, tierDisplay: 1 })),
});
const full = item(['P1', 'P2', 'A'], ['S1', 'S2', 'S3']);
const prefixFull = item(['P1', 'P2', 'A'], ['S1', 'S2']);
const bones = (it_: ExistingItem, remove?: string, sheet: Prices = prices): CurrencyAction[] =>
  currencyActions({ data, prices: sheet }, it_, { addModId: 'D1', ...(remove ? { removeModId: remove } : {}) })
    .filter((a) => a.currency === 'desecrate');

const SIDED = 'Desecration + Omen of Sinistral Necromancy';
const BOSS = 'Desecration + Omen of the Liege + Omen of Sinistral Necromancy';

describe('Quick odds — a bone that replaces the sacrifice', () => {
  it('on a full item: no omen, the side omen and the boss omen, each priced with what it uses', () => {
    const rows = bones(full, 'A');
    // The blocked plain, boss, Ancient and Echoes rows give way to these three.
    expect(rows.map((r) => r.label)).toEqual(['Desecration', SIDED, BOSS]);
    // The offer, A gone and only a prefix open: D1 or D2 for certain, and the other as well unless both remaining
    // offers are ordinary, 0.92² of the time. So D1 is missed 0.8464/2 = 0.4232 of the time, and offered 0.5768.
    // No omen removes one of A, S1, S2, S3: 1/4 × 0.5768 = 0.1442.
    expect(rows[0]!.prob).toBeCloseTo(0.1442, 12);
    // The omen's side has one removable prefix: 1 × 0.5768.
    expect(rows[1]!.prob).toBeCloseTo(0.5768, 12);
    // The Liege's prefixes are D1 and D2: 1/2 a draw, 1 − (1/2)³ = 0.875.
    expect(rows[2]!.prob).toBeCloseTo(0.875, 12);
    expect(rows.map((r) => r.cost)).toEqual([10, 15, 22]);
    expect(rows[0]!.detail).toBe('removes one random modifier — odds it’s A, then offers 3 modifiers — the odds one of them is D1');
    expect(rows[1]!.detail).toBe('removes one random prefix — odds it’s A, then offers 3 modifiers — the odds one of them is D1');
    expect(rows[2]!.detail).toBe(`${rows[1]!.detail}, from the Liege’s carved pool`);
  });

  it('with only the add’s side full, offers it under that side’s omen alone', () => {
    const rows = bones(prefixFull, 'A');
    expect(rows.map((r) => r.label)).toEqual([SIDED, BOSS]);
    expect(rows[0]!.prob).toBeCloseTo(0.5768, 12);
  });

  it('does not offer a row whose omen the sheet does not price', () => {
    const { OmenofSinistralNecromancy: _gone, ...omens } = prices.omens;
    const without = { ...prices, omens };
    expect(bones(full, 'A', without).map((r) => r.label)).toEqual(['Desecration']);
    // Prefix side full, item not: nothing can replace, so the full side is the answer again.
    expect(bones(prefixFull, 'A', without).find((r) => r.label === 'Desecration')!.reason).toBe('the prefix side is full');
  });

  it('a sacrifice that is fractured, on the other side, absent or unnamed gives no row, and says what to pick', () => {
    for (const remove of ['P1', 'S1', 'Q', undefined]) {
      const rows = bones(prefixFull, remove);
      expect(rows.map((r) => r.label)).toEqual(['Desecration', 'Desecration + Omen of the Liege']);
      expect(rows.map((r) => r.reason)).toEqual(Array(2).fill('the prefix side is full — pick a prefix to remove'));
      expect(rows.every((r) => !r.feasible)).toBe(true);
    }
  });

  it('keeps the plain refusal, and every variant, where no sacrifice could help', () => {
    const rows = bones(item(['P1', 'P2'], ['S1', 'S2', 'S3'], 'Am'), 'S1');
    expect(rows.find((r) => r.label === 'Desecration')!.feasible).toBe(true); // a prefix is open: nothing to replace
    expect(rows.map((r) => r.label)).not.toContain(SIDED);
    expect(rows.map((r) => r.label)).toContain('Desecration (Ancient bone) + Omen of Abyssal Echoes');

    const locked: ExistingItem = { ...full, prefixes: full.prefixes.map((m) => ({ ...m, fractured: true })) };
    const stuck = bones(locked, 'S1');
    expect(stuck).toHaveLength(6); // plain, Ancient and boss, each with and without Echoes
    expect(stuck.every((r) => r.reason === 'the prefix side is full')).toBe(true);
  });

  it('refuses every bone while the item holds a desecrated mod', () => {
    const rows = bones(item(['P1', 'P2', 'D2'], ['S1', 'S2', 'S3']), 'D2');
    expect(rows.every((r) => r.reason === 'the item already holds a desecrated mod — remove it first')).toBe(true);
    expect(rows.map((r) => r.label)).not.toContain(SIDED);
  });

  it('on armour keeps the boss row’s own reason beside the replace rows', () => {
    const rows = bones(item(['P1', 'P2', 'A'], ['S1', 'S2', 'S3'], 'Body'), 'A');
    expect(rows.map((r) => r.label)).toEqual([
      'Desecration + Omen of the Liege', 'Desecration + Omen of the Liege + Omen of Abyssal Echoes', 'Desecration', SIDED,
    ]);
    expect(rows[0]!.reason).toBe('the boss omens only work on a Weapon or Jewellery');
  });
});
