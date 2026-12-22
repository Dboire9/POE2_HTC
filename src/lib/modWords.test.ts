import { describe, it, expect } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { modWords } from './modWords';

describe('modWords', () => {
  it('names a modifier without its number slots', () => {
    expect(modWords('+# to Intelligence')).toBe('Intelligence');
    expect(modWords('#% more Spell Damage\n+# to maximum Mana')).toBe('more Spell Damage and maximum Mana');
    expect(modWords('Adds # to # Fire Damage')).toBe('Adds Fire Damage');
    expect(modWords('Gain #% of Damage as Extra Fire Damage')).toBe('Gain Damage as Extra Fire Damage');
    expect(modWords('Monsters have #% increased Effectiveness')).toBe('Monsters have increased Effectiveness');
  });

  it('leaves no slot and no empty name on any modifier of the patch', () => {
    const bad = [...loadPatch(SHIPPED_PATCH_DIR).mods.values()].flatMap((m) => m.text ?? [])
      .filter((t) => modWords(t).includes('#') || modWords(t).split(' and ').some((x) => x.trim() === ''));
    expect([...new Set(bad)]).toEqual([]);
  });
});
