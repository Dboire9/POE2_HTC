// Which of RePoE's variants a row is built from (`pickVariant`), on a synthetic class of each shape.

import { describe, it, expect } from 'vitest';
import { pickVariant } from './variants.mjs';

const of = (...bases) => ({ bases, mods: {} });
const pick = (variants) => pickVariant({ C: variants }, 'C', null)?.sig;

describe('pickVariant', () => {
  it('takes the plain variant, however many bases a family has', () => {
    expect(pick({ 'karui_basetype,c,default': of('a', 'b', 'c'), 'c,default': of('d') })).toBe('c,default');
  });

  // Every Talisman belongs to a family since 1.0.0, and the class came out of the refresh with a warning and no row.
  it('takes the family with the most bases where no variant is plain', () => {
    expect(pick({ 'vaal_basetype,c,default': of('a'), 'karui_basetype,c,default': of('b', 'c') })).toBe('karui_basetype,c,default');
  });

  it('never builds a row from a Runeforged, an unsold or a one-element variant', () => {
    expect(pick({
      'karui_basetype,runeforged,c,default': of('a', 'b'), 'not_for_sale,c,default': of('c'), 'no_fire_spell_mods,c,default': of('d'),
    })).toBeUndefined();
  });
});
