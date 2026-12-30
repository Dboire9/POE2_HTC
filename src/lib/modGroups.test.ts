import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { listMods } from './engine';
import { anyResistanceIn, anyResistanceSlot, sharedTiers } from './modGroups';
import { slotsOf } from './targetSlots';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const suffixes = (baseId: string) => listMods(data, baseId, []).suffixes;
const bases = [...data.bases.keys()].filter((b) => data.mods.has(`${b}/FireResistance`));

describe('“Any elemental resistance” as one choice (modGroups.ts)', () => {
  it('finds the three rolled resistances wherever a base has them, and no Essence’s or Chaos', () => {
    expect(bases.length).toBeGreaterThan(20);
    for (const b of bases) {
      expect(anyResistanceIn(suffixes(b))?.map((m) => m.id), b)
        .toEqual([`${b}/FireResistance`, `${b}/ColdResistance`, `${b}/LightningResistance`]);
    }
    expect(anyResistanceIn(suffixes('Wands'))).toBeNull();
    expect(anyResistanceIn(suffixes('Rings').filter((m) => m.id !== 'Rings/ColdResistance'))).toBeNull();
  });

  // What makes one tier for the three an honest question: a tier rolls the same values on each.
  it('offers every tier with the values all three roll there, from the item level the last of them needs', () => {
    for (const b of bases) {
      const three = anyResistanceIn(suffixes(b))!;
      const tiers = sharedTiers(three);
      expect(tiers.map((t) => t.display), b).toEqual(three[0]!.tiers.map((t) => t.display));
      for (const t of tiers) {
        expect(t.values, `${b} tier ${t.display}`).not.toBe('');
        expect(t.ilvl).toBe(Math.max(...three.map((m) => m.tiers.find((x) => x.display === t.display)!.ilvl)));
      }
    }
  });

  it('reads a place back as the one choice only when it is exactly the three at one tier', () => {
    const three = anyResistanceIn(suffixes('Rings'))!;
    const modById = new Map(suffixes('Rings').map((m) => [m.id, m]));
    const at = (tiers: readonly number[], slot = 4) => three.map((m, i) => ({ modId: m.id, tierDisplay: tiers[i]!, slot }));
    const read = (targets: { modId: string; tierDisplay: number; slot?: number }[]) => anyResistanceSlot(slotsOf(targets, modById)[0]!, targets, modById);
    expect(read(at([3, 3, 3]))).toEqual({ mods: three, tier: 3 });
    expect(read(at([3, 3, 2]))).toBeNull();
    expect(read(at([3, 3, 3]).slice(0, 2))).toBeNull();
    expect(read([...at([3, 3, 3]), { modId: 'Rings/ChaosResistance', tierDisplay: 3, slot: 4 }])).toBeNull();
  });
});
