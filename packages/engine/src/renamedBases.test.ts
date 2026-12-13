import { describe, it, expect } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';
import { indexPatch } from './indexPatch.ts';
import { currentBaseId } from './types.ts';
import type { ItemBase, PatchData } from './types.ts';

// A base the patch renamed or split one-for-one keeps working under its new id. The map is DATA
// (`base_items.json` `renamedBases`, written by tools/refresh/refresh.mjs from patch.mjs), never a table
// in the engine or the UI: these tests hold both halves.

describe('currentBaseId', () => {
  const data = loadPatch(SHIPPED_PATCH_DIR);

  it('maps the three 1.0.0 shield classes from the ids they replaced, as the shipped data says', () => {
    expect(currentBaseId(data, 'Shields_str')).toBe('Tower_Shields');
    expect(currentBaseId(data, 'Shields_str_dex')).toBe('Targes');
    expect(currentBaseId(data, 'Shields_str_int')).toBe('Crest_Shields');
  });

  it('answers a base that still exists with itself, and one that never did with nothing', () => {
    expect(currentBaseId(data, 'Wands')).toBe('Wands');
    expect(currentBaseId(data, 'Tower_Shields')).toBe('Tower_Shields');
    expect(currentBaseId(data, 'Shields_dex')).toBeUndefined();
    expect(currentBaseId(data, '')).toBeUndefined();
  });

  it('never answers with a successor the data does not hold', () => {
    const lost: PatchData = { ...data, renamedBases: new Map([['Old', 'NotInThisPatch']]) };
    expect(currentBaseId(lost, 'Old')).toBeUndefined();
  });

  it('is built by indexPatch from the file, and absent where the file has none', () => {
    const base = { id: 'B', name: 'B', bases: [], category: 'B', class: 'B', pools: {} } as unknown as ItemBase;
    const mods = { patch: 'x', mods: [] };
    const withMap = indexPatch(mods, { patch: 'x', items: [base], renamedBases: { A: 'B' } });
    expect(currentBaseId(withMap, 'A')).toBe('B');
    const without = indexPatch(mods, { patch: 'x', items: [base] });
    expect(without.renamedBases).toBeUndefined();
    expect(currentBaseId(without, 'A')).toBeUndefined();
  });

  it('is not in the 0.5.0 data, where nothing was renamed', () => {
    expect(loadPatch('data/patches/0.5.0').renamedBases).toBeUndefined();
  });
});
