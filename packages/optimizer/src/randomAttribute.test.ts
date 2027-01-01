import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import { essencePickChance, essenceRivals } from '../../engine/src/probability.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { stepProbability } from '../../engine/src/plan.ts';
import { runesFor, withRunes } from '../../engine/src/runes.ts';
import type { ItemBase, ItemState, PlacedMod } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { optimizePareto } from './optimize.ts';

// Essence of the Infinite gives "Strength, Dexterity or Intelligence": random among the attributes the base
// can roll, certain where there is one (the maintainer's ruling, 2026-12-22). It was counted certain everywhere.
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = loadFrozenPrices();
const base = (id: string): ItemBase => data.bases.get(id)!;
const at = (modId: string, k = 0): PlacedMod => ({ modId, tierName: resolveMod(data, modId).tiers[k]!.name });
const item = (b: ItemBase, rarity: 'magic' | 'rare', prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState =>
  ({ base: b, level: 82, rarity, prefixes, suffixes });
const PCT = (a: string) => `Amulets/PerfectEssence_Percentage${a}`;

describe('Essence of the Infinite — the odds', () => {
  it.each([
    ['Boots_int', 'Intelligence', 1], ['Boots_dex_int', 'Intelligence', 1 / 2], ['Boots_dex_int', 'Dexterity', 1 / 2],
    ['Body_Armours_str', 'Strength', 1], ['Helmets_str_int', 'Strength', 1 / 2],
  ])('%s, %s: %s', (b, attr, want) => {
    const life = [...base(b).pools.normal.prefixes][0]!;
    const p = stepProbability(data, item(base(b), 'magic', [at(life)], []), { currency: 'essence', add: `${b}/Essence_${attr}` });
    expect(p).toBeCloseTo(want, 12);
  });

  it('a Perfect one on an Amulet: a third of the removal’s odds', () => {
    const it_ = item(base('Amulets'), 'rare', [at('Amulets/IncreasedLife')], [at('Amulets/FireResistance')]);
    expect(stepProbability(data, it_, { currency: 'perfect-essence', add: PCT('Dexterity'), remove: 'Amulets/FireResistance' }))
      .toBeCloseTo(1 / 2 / 3, 12);
  });

  it('with a second crafted slot, an attribute already on the item is out of the pick', () => {
    const astrid = withRunes(base('Amulets'), ['astrids-creativity']);
    expect(runesFor(base('Amulets')).some((r) => r.id === 'astrids-creativity')).toBe(true);
    const held = item(astrid, 'rare', [], [at(PCT('Strength'))]);
    expect(essencePickChance(data, held, resolveMod(data, PCT('Dexterity')))).toBeCloseTo(1 / 2, 12);
  });

  it('is the only Essence that picks: no other mod has a rival on any base', () => {
    const names = new Set<string>();
    for (const b of data.bases.values()) {
      for (const id of [...b.pools.essence.prefixes, ...b.pools.essence.suffixes]) {
        const m = resolveMod(data, id);
        if (essenceRivals(data, b.pools.essence, m).length > 0) names.add(m.tiers[0]!.name);
      }
    }
    expect([...names].sort()).toEqual(['Lesser Essence of the Infinite', 'Perfect Essence of the Infinite']);
  });
});

/** The dice against the solved cost, inside the solver's own known gap (junk families, engineering-notes). */
const agrees = (r: ReturnType<typeof markovFromItem>): void => {
  expect(r.bound).toBe('exact');
  const played = r.replay!;
  if (!played.ok) throw new Error(played.reason);
  expect(Math.abs(played.meanCost - r.expectedCost)).toBeLessThan(4 * played.stdErr + 0.02 * r.expectedCost);
};

describe('Essence of the Infinite — the plans', () => {
  const targets = (b: string, attr: string) => [{ modId: `${b}/IncreasedLife` }, { modId: `${b}/Essence_${attr}` }];

  it('step routes: half the chance on a two-attribute base', () => {
    const chance = (b: string): number =>
      Math.max(...optimizePareto(data, prices, base(b), targets(b, 'Intelligence'), { level: 82 }).frontier
        .map((p) => p.result.steps.find((s) => s.currency === 'essence')!.prob));
    expect(chance('Boots_int')).toBe(1);
    expect(chance('Boots_dex_int')).toBeCloseTo(1 / 2, 12);
  });

  it('true cost, from white: exact, and the dice agree', () => {
    const b = 'Boots_dex_int';
    const r = markovFromItem(data, prices, whiteItem(base(b), 82), targets(b, 'Intelligence'), { restartCost: 0, replay: { runs: 20_000, seed: 3 } });
    agrees(r);
  }, 300_000);

  it('a held Magic item with no base to start over on: one try, and the refusal says so', () => {
    const b = 'Boots_dex_int';
    const start = item(base(b), 'magic', [at(`${b}/IncreasedLife`)], []);
    const again = (opts: { restartCost?: number }) => markovFromItem(data, prices, start, targets(b, 'Intelligence'), opts);
    expect(again({}).feasible).toBe(false);
    expect(again({}).reason).toMatch(/picks its attribute at random/);
    expect(again({ restartCost: 1 }).feasible).toBe(true);
    // One attribute to pick from: nothing random, so the same craft is fine.
    const pure = item(base('Boots_int'), 'magic', [at('Boots_int/IncreasedLife')], []);
    expect(markovFromItem(data, prices, pure, targets('Boots_int', 'Intelligence'), {}).feasible).toBe(true);
  });

  it('true cost, a Perfect one on a held Amulet: a wrong attribute has to come off, and the dice agree', () => {
    const start = item(base('Amulets'), 'rare', [at('Amulets/IncreasedLife', 5)], [at('Amulets/FireResistance'), at('Amulets/ColdResistance')]);
    const r = markovFromItem(data, prices, start, [{ modId: 'Amulets/IncreasedLife' }, { modId: PCT('Dexterity') }],
      { replay: { runs: 20_000, seed: 5 } });
    agrees(r);
    // At least three tries on average (one in three lands), and an Annulment for the wrong ones.
    const moves = r.replay!.ok ? r.replay!.movesPerCraft : {};
    expect(moves['perfect-essence']).toBeGreaterThan(2.9);
    expect(moves['annul']).toBeGreaterThan(1);
  }, 300_000);

  it('a wrong attribute comes off first, even where the essence would surely take it', () => {
    // Full suffixes, two of them locked on: the essence could only remove the third. An item holds one crafted modifier and
    // the game looks before it removes, so that works on a Fire Resistance there and not on a Strength.
    const lock = (id: string): PlacedMod => ({ ...at(id), fractured: true });
    const first = (third: string) => markovFromItem(data, { currency: { annul: 100, exalt: 50, [`essence:perfect:${PCT('Dexterity')}`]: 5 }, omens: {} },
      item(base('Amulets'), 'rare', [at('Amulets/IncreasedLife', 5)], [lock('Amulets/ColdResistance'), lock('Amulets/LightningResistance'), at(third)]),
      [{ modId: 'Amulets/IncreasedLife' }, { modId: PCT('Dexterity') }], { restartCost: 400, spare: { prefixes: 0, suffixes: 2 } }).nodes.find((n) => n.isStart)!.action!.currency;
    expect(first('Amulets/FireResistance')).toBe('perfect-essence');
    expect(first(PCT('Strength'))).toBe('annul');
  });
});
