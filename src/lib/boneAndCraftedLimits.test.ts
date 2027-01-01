import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { currencyActions, optimizeItem, optimizeItemMarkov, type ExistingItem } from './engine.ts';

// Two limits of the game that every tab has to keep, on the shipped data: a carved modifier needs item level 65,
// boss omen or not, and an item holds one crafted modifier. Both were missing until 2026-12-21.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const eng = { data, prices: loadFrozenPrices() };
const any = (modId: string, x: { fractured?: boolean } = {}) => ({ modId, tierDisplay: data.mods.get(modId)!.tiers.length, ...x });
const wand = (level: number, prefixes: ExistingItem['prefixes'], suffixes: ExistingItem['suffixes'], runes?: string[]): ExistingItem =>
  ({ baseId: 'Wands', level, rarity: 'rare', prefixes, suffixes, ...(runes ? { runes } : {}) });

const CARVED = 'Wands/Desecrated_WeaponCasterDamagePrefix_2';
const INT = 'Wands/Intelligence';
const FIRE = 'Wands/DamageGainedAsFire';
const ALLOY_SUFFIX = 'Wands/PerfectEssence_ManaCostEfficiency';
const ALLOY_PREFIX = 'Wands/PerfectEssence_IncreasedMana';

describe('a carved modifier needs item level 65', () => {
  const at = (level: number) => wand(level, [], [any(INT)]);
  const bones = (level: number) => currencyActions(eng, at(level), { addModId: CARVED }).filter((a) => a.currency === 'desecrate');

  it('Quick odds: no bone can add it at 64, and the reason is the level', () => {
    expect(bones(64).length).toBeGreaterThan(1);
    for (const row of bones(64)) {
      expect(row.feasible, row.label).toBe(false);
      expect(row.reason, row.label).toBe('it needs item level 65');
    }
    expect(bones(65).some((r) => r.feasible && r.label.includes('Blackblooded'))).toBe(true);
  });

  it('the step routes and the true cost refuse it at 64 and craft it at 65', () => {
    const want = [any(CARVED), any(INT)];
    expect(optimizeItem(eng, at(64), want).frontier).toEqual([]);
    expect(optimizeItem(eng, at(65), want).frontier.length).toBeGreaterThan(0);
    const low = optimizeItemMarkov(eng, at(64), want);
    expect(low.feasible).toBe(false);
    expect(low.reason).toMatch(/item level 64/);
    expect(optimizeItemMarkov(eng, at(65), want).feasible).toBe(true);
  }, 300_000);
});

describe('an item holds one crafted modifier', () => {
  const alloy = (item: ExistingItem, sacrifice: string) =>
    currencyActions(eng, item, { addModId: ALLOY_PREFIX, removeModId: sacrifice }).find((a) => a.label === 'Perfect Essence')!;

  it('Quick odds: no second one, not even by taking the first: the game looks at the item as it stands', () => {
    const held = wand(82, [any(FIRE)], [any(ALLOY_SUFFIX), any(INT)]);
    expect(alloy(held, INT)).toMatchObject({ feasible: false, reason: 'the item already holds a crafted mod' });
    expect(alloy(held, ALLOY_SUFFIX)).toMatchObject({ feasible: false, reason: 'the item already holds a crafted mod' });
    expect(alloy(wand(82, [any(FIRE)], [any(INT)]), INT).prob).toBeCloseTo(1 / 2, 12);
  });

  it('Astrid’s Creativity allows a second', () => {
    expect(alloy(wand(82, [any(FIRE)], [any(ALLOY_SUFFIX), any(INT)], ['astrids-creativity']), INT).prob).toBeCloseTo(1 / 3, 12);
  });

  it('the step routes offer none while the first is fractured', () => {
    const stuck = wand(82, [any(FIRE)], [any(ALLOY_SUFFIX, { fractured: true })]);
    expect(optimizeItem(eng, stuck, [any(ALLOY_PREFIX)]).frontier).toEqual([]);
  });
});

describe('why an add is blocked', () => {
  it('counts the fourth suffix Serle’s Triumph allows', () => {
    const three = ['Wands/Intelligence', 'Wands/IncreasedCastSpeed', 'Wands/SpellCriticalStrikeChance'].filter((id) => data.mods.has(id));
    const suffixes = [...new Set([...three, ...data.bases.get('Wands')!.pools.normal.suffixes])]
      .filter((id, i, all) => all.findIndex((o) => data.mods.get(o)!.family === data.mods.get(id)!.family) === i).slice(0, 3);
    const item = wand(82, [], suffixes.map((id) => any(id)), ['serles-triumph']);
    const row = currencyActions(eng, item, { addModId: suffixes[0]! }).find((a) => a.label === 'Exalted Orb')!;
    expect(row.reason).toMatch(/family is already on the item/);
  });
});
