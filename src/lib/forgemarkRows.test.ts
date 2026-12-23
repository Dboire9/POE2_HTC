import { describe, it, expect } from 'vitest';
import { currencyActions, type ExistingItem } from './engine.ts';
import { buildItemState } from './engineMap.ts';
import { forgemarkProbability } from '../../packages/engine/src/probability.ts';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';

// The frozen 0.5 Wands craft with a Forgemark price block added (the 0.5 sheet predates Forgemarks).
// Wands take Iron. Only basic and Greater are listed, so no Perfect row may appear.
const data = loadPatch('data/patches/0.5');
const base = loadPrices('data/patches/0.5');
const eng = { data, prices: { ...base, forgemarks: { iron: 1.5, iron_greater: 40 } } };
const MANA = 'Wands/MAXIMUM_MANA';
const INT = 'Wands/INTELLIGENCE';
const SPELL = 'Wands/INCREASED_SPELL_DAMAGE';
const rare = (prefixes: string[], suffixes: string[], level = 64): ExistingItem => ({
  baseId: 'Wands', level, rarity: 'rare',
  prefixes: prefixes.map((modId) => ({ modId, tierDisplay: 1 })),
  suffixes: suffixes.map((modId) => ({ modId, tierDisplay: 1 })),
});
const prefixes = () => data.bases.get('Wands')!.pools.normal.prefixes.filter((id) => id !== MANA && id !== SPELL);
const suffixes = () => data.bases.get('Wands')!.pools.normal.suffixes.filter((id) => id !== INT);

describe('Quick odds — Forgemark rows', () => {
  it('marks the sacrifice and quotes the reveal’s odds, named and priced per grade', () => {
    const [p1] = prefixes();
    const [s1] = suffixes();
    const item = rare([MANA, p1!], [INT, s1!]);
    const acts = currencyActions(eng, item, { addModId: SPELL, removeModId: MANA });
    const rows = acts.filter((a) => a.currency === 'forgemark');
    expect(rows.map((r) => r.label)).toEqual(['Crimson Iron', 'Sanguine Iron']);
    const state = buildItemState(data, item);
    expect(rows[0]!.prob).toBeCloseTo(forgemarkProbability(data, state, [MANA], [{ modId: SPELL }]), 12);
    expect(rows[0]!.prob).toBeGreaterThan(0);
    expect(rows[0]!.cost).toBeCloseTo(1.5, 12);
    expect(rows[1]!.cost).toBeCloseTo(40, 12);
    expect(rows[0]!.detail).toMatch(/aims for/);
  });

  it('says why when the item cannot take one', () => {
    const item = rare([MANA], [INT]);
    const locked = { ...item, suffixes: [{ ...item.suffixes[0]!, fractured: true }] };
    const rows = currencyActions(eng, locked, { addModId: SPELL, removeModId: MANA }).filter((a) => a.currency === 'forgemark');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.feasible).toBe(false);
    expect(rows[0]!.reason).toBe('the item already holds a fractured mod');
  });

  it('above item level 64 the basic one says so, and the Greater one still works', () => {
    const rows = currencyActions(eng, rare([MANA], [INT], 65), { addModId: SPELL, removeModId: MANA }).filter((a) => a.currency === 'forgemark');
    expect(rows.map((r) => [r.label, r.feasible])).toEqual([['Crimson Iron', false], ['Sanguine Iron', true]]);
    expect(rows[0]!.reason).toBe('a basic Forgemark works up to item level 64');
  });

  it('shows none where the sheet prices none', () => {
    const plain = { data, prices: base };
    const [p1] = prefixes();
    const [s1] = suffixes();
    const acts = currencyActions(plain, rare([MANA, p1!], [INT, s1!]), { addModId: SPELL, removeModId: MANA });
    expect(acts.some((a) => a.currency === 'forgemark')).toBe(false);
  });
});
