import { describe, it, expect } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from './loadPatch.ts';
import { BONE_BY_CATEGORY, bossOmenAllowed, desecrationBoneFor } from './probability.ts';
import { TABLET_CATEGORY } from './types.ts';

// Which bone desecrates which category. An unknown category silently falls back to the Rib (and so refuses
// boss omens), which is right for armour and wrong for a weapon — that is how a new weapon class would
// misprice every desecration. So every shipped category must be NAMED, not fall through.

describe('the desecration bone of each shipped category', () => {
  const data = loadPatch(SHIPPED_PATCH_DIR);
  const categories = [...new Set([...data.bases.values()].map((b) => b.category))].filter((c) => c !== TABLET_CATEGORY);

  it('is named for every category the shipped data holds (nothing reaches the Rib fallback unseen)', () => {
    expect(categories.filter((c) => BONE_BY_CATEGORY[c] === undefined)).toEqual([]);
  });

  it('gives the 1.0.0 weapons the Jawbone, which is the bone that takes boss omens', () => {
    for (const c of ['OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Talismans']) {
      expect(categories, c).toContain(c);
      expect(desecrationBoneFor(c), c).toBe('jawbone');
      expect(bossOmenAllowed(c), c).toBe(true);
    }
  });

  it('gives the three shield classes the Rib, as Shields had: armour takes no boss omen', () => {
    for (const c of ['Tower_Shields', 'Targes', 'Crest_Shields']) {
      expect(categories, c).toContain(c);
      expect(desecrationBoneFor(c), c).toBe('rib');
      expect(bossOmenAllowed(c), c).toBe(false);
    }
  });
});
