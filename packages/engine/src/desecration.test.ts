import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ItemState, PatchData, PlacedMod } from './index.ts';
import {
  boneOffers, desecrationBossProbability, loadPatch,
} from './index.ts';

const data: PatchData = loadPatch('data/patches/0.5');
const rare = (baseId: string): ItemState =>
  ({ base: data.bases.get(baseId)!, level: 100, rarity: 'rare', prefixes: [], suffixes: [] });

// --- hand-computed on the 0.5 baseline (Amulets has all three boss pools on both slots) ---------
describe('desecration boss omen — hand-computed', () => {
  const amulet = rare('Amulets');

  it('a boss omen picks uniformly among that boss\'s desecrated mods of the slot', () => {
    // Amulets amanamu prefixes = 4 → 1/4; amanamu suffixes = 6 → 1/6 (from the pool tag counts).
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';       // amanamu-tagged prefix
    const amanamuSuffix = 'Amulets/DESECRATED_INCREASED_MINION_DAMAGE_IF_YOU_HIT_ENEMY'; // amanamu suffix
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 4, 12);
    expect(desecrationBossProbability(data, amulet, amanamuSuffix, { omen: 'liege' })).toBeCloseTo(1 / 6, 12);
  });

  it('0 when the mod does not carry the omen\'s boss tag', () => {
    // An amanamu mod queried under the Kurgal (blackblooded) / Ulaman (sovereign) omens → 0.
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'blackblooded' })).toBe(0);
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'sovereign' })).toBe(0);
  });

  it('0 for an unknown mod id', () => {
    expect(desecrationBossProbability(data, amulet, 'NOPE', { omen: 'liege' })).toBe(0);
  });
});

// --- what a bone with a boss omen shows ----------------------------------------------------------
// The side first, evenly among those where the boss has something; then three of that side's modifiers of that boss, none
// twice. Amulets/amanamu = 4 prefixes + 6 suffixes.
describe('a bone with a boss omen — hand-computed', () => {
  const amulet = rare('Amulets');
  const prefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';                              // family AllDefences
  const suffix = 'Amulets/DESECRATED_STRENGTH_AND_INTELLIGENCE';
  const others = ['Amulets/DESECRATED_REMNANT_EFFECT', 'Amulets/DESECRATED_BODY_ARMOUR_FROM_BODY_ARMOUR'];
  const p = (id: string): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });

  it('shows three of the boss’s modifiers of one side, all different', () => {
    expect(boneOffers(data, amulet, prefix, { boss: 'liege', constrainTo: 'prefix' })).toBeCloseTo(3 / 4, 12);
    expect(boneOffers(data, amulet, suffix, { boss: 'liege', constrainTo: 'suffix' })).toBeCloseTo(3 / 6, 12);
    // With no Necromancy omen each side comes up half the time.
    expect(boneOffers(data, amulet, prefix, { boss: 'liege' })).toBeCloseTo(3 / 8, 12);
    expect(boneOffers(data, amulet, suffix, { boss: 'liege' })).toBeCloseTo(3 / 12, 12);
  });

  it('throws all three back onto the same side', () => {
    expect(boneOffers(data, amulet, suffix, { boss: 'liege', constrainTo: 'suffix', reroll: true })).toBeCloseTo(3 / 4, 12);
    expect(boneOffers(data, amulet, suffix, { boss: 'liege', reroll: true })).toBeCloseTo(3 / 8, 12);
  });

  it('leaves out a family the item holds, and shows every one where three or fewer are left', () => {
    const held = (n: number): ItemState => ({ ...amulet, prefixes: others.slice(0, n).map(p) });
    expect(boneOffers(data, held(1), prefix, { boss: 'liege', constrainTo: 'prefix' })).toBe(1);
    expect(boneOffers(data, held(2), prefix, { boss: 'liege', constrainTo: 'prefix' })).toBe(1);
    expect(boneOffers(data, held(1), others[0]!, { boss: 'liege', constrainTo: 'prefix' })).toBe(0);
  });

  it('is certain of the one side left when the other is full', () => {
    const full: ItemState = { ...amulet, prefixes: [...others, 'Amulets/BASE_MAXIMUM_LIFE'].map(p) };
    expect(boneOffers(data, full, prefix, { boss: 'liege' })).toBe(0);
    expect(boneOffers(data, full, suffix, { boss: 'liege' })).toBeCloseTo(3 / 6, 12);
  });

  it('never shows another boss’s modifier, an ordinary one, or any below item level 65', () => {
    expect(boneOffers(data, amulet, prefix, { boss: 'blackblooded' })).toBe(0);
    expect(boneOffers(data, amulet, 'Amulets/BASE_MAXIMUM_LIFE', { boss: 'liege' })).toBe(0);
    expect(boneOffers(data, { ...amulet, level: 64 }, prefix, { boss: 'liege' })).toBe(0);
  });
});

// --- default (no-boss-omen) desecration: combined normal ∪ desecrated pool, by weight -----------
// Synthetic base: prefix pool = N1(w10, normal) + D1(w30, desecrated); suffix pool = N2(w60, normal).
// --- differential vs Java (DesecrationProbe) — the only desecration path Java models --------------
type BossVals = { blackblooded: number; liege: number; sovereign: number };
interface Fixture { patch: string; bases: Record<string, Record<string, BossVals>>; }
const fixture = JSON.parse(
  readFileSync('packages/engine/src/__fixtures__/desecration-java.json', 'utf8'),
) as Fixture;

describe('desecration boss omen — TS vs Java differential', () => {
  for (const [baseId, mods] of Object.entries(fixture.bases)) {
    describe(baseId, () => {
      const item = rare(baseId);
      for (const [modId, v] of Object.entries(mods)) {
        it(`add ${modId} (blackblooded/liege/sovereign)`, () => {
          expect(desecrationBossProbability(data, item, modId, { omen: 'blackblooded' })).toBeCloseTo(v.blackblooded, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'liege' })).toBeCloseTo(v.liege, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'sovereign' })).toBeCloseTo(v.sovereign, 12);
        });
      }
    });
  }
});
