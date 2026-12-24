import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { buildItemState } from './engineMap';

describe('a held item whose modifier landed fractured', () => {
  // Essence of the Breach gives a Fractured modifier (`Mod.fractures`), so one on an item is locked whether or not
  // the player ticked it: read as loose, an Annulment could take it off and a Forgemark would still be offered.
  it('is read as fractured without being marked', () => {
    const state = buildItemState(loadShippedPatch(SHIPPED_PATCH_DIR), {
      baseId: 'Rings', level: 82, rarity: 'rare', suffixes: [], prefixes: [
        { modId: 'Rings/PerfectEssence_LocalMaximumQuality', tierDisplay: 1 }, { modId: 'Rings/IncreasedLife', tierDisplay: 1 },
      ],
    });
    expect(state.prefixes.map((p) => p.fractured === true)).toEqual([true, false]);
  });
});
