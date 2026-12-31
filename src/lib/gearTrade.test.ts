import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { TRADE_CATEGORY, gearSearch, loadGearTrade } from './gearTrade.ts';
import { tradeUrl } from './tradeLink.ts';

// The patch as the BROWSER gets it: no stat ids on the tiers, which is why the trade file is keyed by
// modifier and reads the tier's value ranges instead.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const trade = await loadGearTrade();
const EXPLICIT = 'explicit.stat_274716455'; // +#% Critical Spell Damage Bonus

describe('a trade search for gear', () => {
  it('asks for the modifier at its tier or better, in the base’s class, however it got on the item', () => {
    const { search, loose } = gearSearch(trade, data, 'Wands', [[{ modId: 'Wands/SpellCriticalStrikeMultiplier', tierDisplay: 1 }]]);
    expect(loose).toBe(false);
    expect(search.category).toBe('weapon.wand');
    // T1 rolls 35–39: at least 35, as an explicit, desecrated, fractured or crafted modifier.
    expect(search.stats).toEqual([{ ids: [EXPLICIT, 'desecrated.stat_274716455', 'fractured.stat_274716455', 'crafted.stat_274716455'], value: { min: 35 } }]);
  });

  it('asks for no value when any tier will do', () => {
    const n = data.mods.get('Wands/SpellCriticalStrikeMultiplier')!.tiers.length;
    const { search } = gearSearch(trade, data, 'Wands', [[{ modId: 'Wands/SpellCriticalStrikeMultiplier', tierDisplay: n }]]);
    expect(search.stats[0]!.value).toBeUndefined();
  });

  it('filters "Adds # to #" on the average of the two, as the trade site does', () => {
    // An Essence modifier: no stat ids in the data at all, matched on its wording. T1 adds 31–38 to 47–59.
    const { search } = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/Essence_ColdDamage', tierDisplay: 1 }]]);
    expect(search.stats[0]!.value).toEqual({ min: 39 }); // (31 + 47) / 2
  });

  it('searches each line of a two-line modifier by its own stat and roll', () => {
    // Until 2026-12-22 the Accuracy line was searched as Light Radius, with the Light Radius roll.
    const { search } = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/LocalLightRadiusAndAccuracy', tierDisplay: 1 }]]);
    expect(search.stats.map((s) => [s.ids[0], s.value])).toEqual([
      ['explicit.stat_1263695895', { min: 15 }], ['explicit.stat_691932474', { min: 41 }],
    ]);
    // "Adds 1–12 to 202–234": the average of the two lows, not the 1 alone.
    const bow = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/LocalLightningDamage', tierDisplay: 1 }]]);
    expect(bow.search.stats[0]!.value).toEqual({ min: 101 });
  });

  it('never searches one stat twice for a modifier', () => {
    const twice = Object.entries(trade.mods).filter(([, lines]) => {
      const rows = lines.flatMap((l) => (l === null ? [] : [l[0]]));
      return new Set(rows).size < rows.length;
    });
    expect(twice.map(([id]) => id)).toEqual([]);
  });

  it('lets any of a slot’s alternatives fill it, each at its own tier', () => {
    const { search } = gearSearch(trade, data, 'Wands', [[
      { modId: 'Wands/SpellCriticalStrikeMultiplier', tierDisplay: 1 },
      { modId: 'Wands/IncreasedMana', tierDisplay: 1 },
    ]]);
    expect(search.stats).toHaveLength(1);
    const either = search.stats[0]!;
    expect(either.ids).toHaveLength(8);
    expect(either.values).toEqual([...Array(4).fill({ min: 35 }), ...Array(4).fill({ min: 150 })]);
    // …which the link turns into one "at least one of" group.
    const q = JSON.parse(decodeURIComponent(new URL(tradeUrl({ league: 'L', ...search, rarity: 'rare' })).search.slice(3))) as {
      query: { stats: { type: string; filters: { id: string; value?: unknown }[] }[]; filters: unknown };
    };
    expect(q.query.stats[1]!.type).toBe('count');
    expect(q.query.stats[1]!.filters[4]).toEqual({ id: 'explicit.stat_1050105434', value: { min: 150 }, disabled: false });
    expect(q.query.filters).toEqual({ type_filters: { filters: { category: { option: 'weapon.wand' }, rarity: { option: 'rare' } } } });
  });

  // As two groups of "one of these", one resistance would answer both, and the search would list Rings with one.
  it('asks for two of a choice asked twice, in one group', () => {
    const three = ['Fire', 'Cold', 'Lightning'].map((e) => ({ modId: `Rings/${e}Resistance`, tierDisplay: 3 }));
    const groups = (slots: { modId: string; tierDisplay: number }[][]) => {
      const { search } = gearSearch(trade, data, 'Rings', slots);
      const q = JSON.parse(decodeURIComponent(new URL(tradeUrl({ league: 'L', ...search })).search.slice(3))) as { query: { stats: { type: string; value?: { min: number }; filters: unknown[] }[] } };
      return q.query.stats.slice(1).map((g) => [g.type, g.value?.min, g.filters.length]);
    };
    expect(groups([three])).toEqual([['count', 1, 12]]);
    expect(groups([three, [...three].reverse()])).toEqual([['count', 2, 12]]);
    expect(groups([three, three.map((m) => ({ ...m, tierDisplay: 4 }))])).toEqual([['count', 1, 12], ['count', 1, 12]]);
  });

  it('searches the stat the base rolls where two print alike', () => {
    // Until 2026-12-25 these asked for either twin, and a weapon's Critical Hit Chance for everybody's alone: no weapon has it.
    const first = (base: string, modId: string) => gearSearch(trade, data, base, [[{ modId, tierDisplay: 99 }]]);
    const own = [
      ['Bows', 'Bows/LocalCriticalStrikeChance', 'explicit.stat_2375316951'],
      ['Gloves_dex', 'Gloves_dex/IncreasedAttackSpeed', 'explicit.stat_681332047'],
      ['Amulets', 'Amulets/IncreasedAccuracy', 'explicit.stat_803737631'],
      ['Bows', 'Bows/Essence_IncreasedAccuracy', 'explicit.stat_691932474'],
      ['Body_Armours_dex', 'Body_Armours_dex/LocalEvasionRating', 'explicit.stat_53045048'],
      ['Rings', 'Rings/EvasionRating', 'explicit.stat_2144192055'],
    ] as const;
    for (const [base, modId, id] of own) {
      const { search, loose } = first(base, modId);
      expect(search.stats[0]!.ids.filter((i) => i.startsWith('explicit.')), modId).toEqual([id]);
      expect(loose, modId).toBe(false);
    }
  });

  it('finds an Essence modifier as a crafted one too', () => {
    const { search } = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/Essence_IncreasedAccuracy', tierDisplay: 99 }]]);
    expect(search.stats[0]!.ids).toContain('crafted.stat_691932474');
  });

  it('says so when a modifier has no trade stat, and searches for the rest', () => {
    const { search, loose } = gearSearch(trade, data, 'Amulets', [
      [{ modId: 'Amulets/PerfectEssence_EssenceAbyss', tierDisplay: 1 }],
      [{ modId: 'Amulets/Intelligence', tierDisplay: 99 }],
    ]);
    expect(loose).toBe(true);
    expect(search.stats).toHaveLength(1);
  });
});

describe('a base that holds another number of modifiers', () => {
  it('is searched for by its name, and the usual ones by their class alone', () => {
    const life = [[{ modId: 'Amulets/IncreasedLife', tierDisplay: 1 }]];
    expect(gearSearch(trade, data, 'Amulets_p4s2', life).search).toMatchObject({ baseName: 'Dusk Amulet', category: 'accessory.amulet' });
    expect(gearSearch(trade, data, 'Amulets', life).search.baseName).toBeUndefined();
    // Two names share this row and one search takes one name.
    expect(gearSearch(trade, data, 'Amulets_p3s2', life).search.baseName).toBeUndefined();
  });
});

describe('the shipped trade ids', () => {
  it('cover every gear modifier, and every base class the planner offers', () => {
    const gear = [...data.mods.keys()].filter((id) => !id.startsWith('Tablets/'));
    expect(gear.filter((id) => !trade.mods[id])).toEqual([]);
    const classes = new Set([...data.bases.values()].map((b) => b.category).filter((c) => c !== 'Tablets'));
    expect([...classes].filter((c) => !TRADE_CATEGORY[c])).toEqual([]);
    // Nearly every line: 105 of 3,390 (3.1%) are left on 2026-12-25, the Abyssal Lord's mark and other lines the
    // trade site has no stat for. A search holding one of them says so (`loose`).
    const lines = Object.values(trade.mods).flat();
    expect(lines.filter((l) => l === null).length / lines.length).toBeLessThan(0.04);
  });

  it('searches the 1.0.0 weapon and shield classes by the category Exiled Exchange 2 maps them to', () => {
    // pathofexile-trade.ts, `CATEGORY_TO_TRADE_ID` (commit ea5ef6e): Dagger, OneHandedSword and TwoHandedSword
    // each have their own; Shield, TowerShield, Targe and CrestShield all map to armour.shield.
    expect(TRADE_CATEGORY['OneHand_Swords']).toBe('weapon.onesword');
    expect(TRADE_CATEGORY['TwoHand_Swords']).toBe('weapon.twosword');
    expect(TRADE_CATEGORY['Daggers']).toBe('weapon.dagger');
    expect(TRADE_CATEGORY['Talismans']).toBe('weapon.talisman');
    for (const c of ['Tower_Shields', 'Targes', 'Crest_Shields']) expect(TRADE_CATEGORY[c], c).toBe('armour.shield');
    // …and it reaches the search: a sword mod searched on a sword base names the sword category.
    const id = [...data.bases.get('OneHand_Swords')!.pools.normal.prefixes].find((m) => trade.mods[m]?.every((l) => l !== null))!;
    const { search } = gearSearch(trade, data, 'OneHand_Swords', [[{ modId: id, tierDisplay: 1 }]]);
    expect(search.category).toBe('weapon.onesword');
  });

  it('only ever point at explicit, desecrated, fractured or crafted stats, and never at two stats', () => {
    for (const row of trade.rows) {
      for (const id of row.ids) expect(id).toMatch(/^(explicit|desecrated|fractured|crafted)\.stat_\d+$/);
      expect(new Set(row.ids.map((id) => id.split('.')[1])).size, row.ids.join()).toBe(1);
    }
  });
});
