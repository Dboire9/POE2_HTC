import { describe, it, expect } from 'vitest';
import type { ItemState, PlacedMod, Rarity } from './index.ts';
import {
  loadPatch, addAffixProbability, addNormalAffixProbability, itemFamilies,
  augmentationProbability, regalProbability, exaltProbability,
} from './index.ts';

// Legality gating for the add-affix currencies. The probability MATH is covered exhaustively by the
// add-affix differential vs Java; here we check that each currency is only legal on the right rarity,
// respects family exclusion and slot fullness, and otherwise returns the shared math.
//
// NOTE: the Java engine (and therefore this port, for differential parity) treats every rarity as
// 3 prefix + 3 suffix slots — it does not enforce the magic 1+1 limit. That mechanic gap is left for
// the Phase-3 external-validation pass.

const data = loadPatch('data/patches/0.5');
const wands = data.bases.get('Wands')!;
const placed = (id: string): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
const item = (rarity: Rarity, prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState =>
  ({ base: wands, level: 100, rarity, prefixes, suffixes });

const MANA = 'Wands/MAXIMUM_MANA';          // prefix, family IncreasedMana
const INT = 'Wands/INTELLIGENCE';           // suffix, family Intelligence
const SPELL = 'Wands/INCREASED_SPELL_DAMAGE'; // prefix
const COLD = 'Wands/INCREASED_COLD_SPELL_DAMAGE'; // prefix, shares WeaponCasterDamagePrefix with SPELL

describe('augmentation (magic only)', () => {
  const magic1p = item('magic', [placed(MANA)], []);

  it('legal add returns the shared add-affix math (family exclusion D6 + magic 1-slot D2)', () => {
    // magic item with 1 prefix → augment can only add a suffix (D2), from the family-excluded pool (D6)
    const p = augmentationProbability(data, magic1p, INT);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeCloseTo(addAffixProbability(data, magic1p, INT, { occupiedFamilies: itemFamilies(data, magic1p), slotLimits: { prefixes: 1, suffixes: 1 } }), 12);
  });

  it('augment cannot add a second prefix to a magic item (D2)', () => {
    expect(augmentationProbability(data, magic1p, SPELL)).toBe(0); // SPELL is a prefix; magic prefix slot is full
  });

  it("family already present → 0 (can't re-add IncreasedMana)", () => {
    expect(augmentationProbability(data, magic1p, MANA)).toBe(0);
  });

  it('a different mod of a present family → 0', () => {
    const magicCaster = item('magic', [placed(SPELL)], []);
    expect(augmentationProbability(data, magicCaster, COLD)).toBe(0); // shares WeaponCasterDamagePrefix
  });

  it('wrong rarity (normal / rare) → 0', () => {
    expect(augmentationProbability(data, item('normal', [], []), INT)).toBe(0);
    expect(augmentationProbability(data, item('rare', [], []), INT)).toBe(0);
  });
});

describe('regal (magic only)', () => {
  it('works on magic, 0 on rare', () => {
    expect(regalProbability(data, item('magic', [placed(MANA)], []), INT)).toBeGreaterThan(0);
    expect(regalProbability(data, item('rare', [], []), INT)).toBe(0);
  });
});

describe('exalt (rare only) + slot fullness', () => {
  it('0 on magic', () => {
    expect(exaltProbability(data, item('magic', [], []), INT)).toBe(0);
  });

  it('prefixes full → prefix candidate 0, suffix candidate > 0 (suffix-only branch)', () => {
    const rare3p = item('rare', [placed(MANA), placed(SPELL), placed('Wands/DAMAGE_AS_EXTRA_FIRE_DAMAGE')], []);
    expect(exaltProbability(data, rare3p, COLD)).toBe(0);   // prefix, no slot
    expect(exaltProbability(data, rare3p, INT)).toBeGreaterThan(0); // suffix, open
  });
});

/**
 * "Perfect Orb of Transmutation … guaranteeing 1 modifier with minimum modifier level of 70. Augmentation
 * is the same", and "for greater both are minimum modifier level of 55" (confirmed 2026-09-10). One table
 * used to give every orb the Exalt's ladder — Greater 35, Perfect 50.
 */
describe('Transmutation and Augmentation roll at modifier level 55 (Greater) and 70 (Perfect)', () => {
  const shipped = loadPatch('data/patches/0.5.0');
  const rings = shipped.bases.get('Rings')!;
  const LIFE = 'Rings/IncreasedLife'; // best tier ilvl 54 — under both floors
  const RES = 'Rings/AllResistances'; // best tier ilvl 68 — between them
  const at = (rarity: Rarity): ItemState => ({ base: rings, level: 82, rarity, prefixes: [], suffixes: [] });
  const p = (currency: 'transmute' | 'augment' | 'regal', id: string, tier: 'greater' | 'perfect'): number =>
    addNormalAffixProbability(shipped, at(currency === 'transmute' ? 'normal' : 'magic'), currency, id, { currencyTier: tier });

  it('reads the best tiers these tests lean on', () => {
    const best = (id: string) => Math.max(...shipped.mods.get(id)!.tiers.map((t) => t.ilvl));
    expect(best(LIFE)).toBe(54);
    expect(best(RES)).toBe(68);
  });

  /** How many of the mod's tiers the orb can land, best first. */
  const reach = (currency: 'transmute' | 'augment' | 'regal', id: string, tier: 'greater' | 'perfect'): number => {
    const n = shipped.mods.get(id)!.tiers.length;
    const from = (i: number) => addNormalAffixProbability(shipped, at(currency === 'transmute' ? 'normal' : 'magic'), currency, id, { currencyTier: tier, minTierIndex: i });
    return Array.from({ length: n }, (_, i) => i).filter((i) => from(i) > (i + 1 < n ? from(i + 1) : 0)).length;
  };
  const tiersFrom = (id: string, floor: number) => shipped.mods.get(id)!.tiers.filter((t) => t.ilvl >= floor).length;

  it('a mod whose best tier is under the minimum keeps that tier alone (poe2db, "Minimum Modifier Level")', () => {
    for (const c of ['transmute', 'augment'] as const) {
      expect(p(c, RES, 'perfect'), c).toBeGreaterThan(0);
      expect(reach(c, RES, 'perfect'), c).toBe(1);
      expect(reach(c, LIFE, 'greater'), c).toBe(1);
    }
  });

  it('a mod with tiers at the minimum rolls those: Transmutation from 55, a Regal from 35 and 50', () => {
    for (const c of ['transmute', 'augment'] as const) expect(reach(c, RES, 'greater'), c).toBe(tiersFrom(RES, 55));
    expect(reach('regal', LIFE, 'greater')).toBe(tiersFrom(LIFE, 35));
    expect(reach('regal', LIFE, 'perfect')).toBe(tiersFrom(LIFE, 50));
    expect(tiersFrom(LIFE, 35)).toBeGreaterThan(1); // or this would not tell the two rules apart
  });
});
