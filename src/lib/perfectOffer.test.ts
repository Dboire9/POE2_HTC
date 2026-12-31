import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { MarkovResult } from '../../packages/optimizer/src/markovFromItem.ts';
import { checkItemMethod, optimizeItem, optimizeItemMarkov } from './engine.ts';
import { buildItemState, toTierTargets } from './engineMap.ts';
import type { ExistingItem, ItemModInput, TargetInput } from './engineTypes.ts';
import { heldTierOf } from './heldTwins.ts';
import { offerWins, perfectOffer, withPerfectOffer, worthOffering } from './perfectOffer.ts';

// "use Essence of Hysteria to get the increased Damage with Bow Skills" (a player, 2026-12-27, TODO 58).
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const frozen = loadFrozenPrices();
const Q = 'Quivers/';
const BOW = `${Q}DamageWithBowSkills`;
const HYSTERIA = `${Q}PerfectEssence_DamageWithWeaponTypeSkill`;
const at = (price: number) => ({ data, prices: { ...frozen, currency: { ...frozen.currency, [`essence:perfect:${HYSTERIA}`]: price } } });
const eng = at(20);
const m = (id: string, tierDisplay: number, more: Partial<ItemModInput> = {}): ItemModInput => ({ modId: id, tierDisplay, ...more });
const quiver = data.bases.get('Quivers')!;
const life = quiver.pools.normal.prefixes.map((id) => data.mods.get(id)!).find((x) => x.id !== BOW && x.tiers.length >= 5)!.id;
const suffix = quiver.pools.normal.suffixes.map((id) => data.mods.get(id)!).find((x) => x.tiers.length >= 5)!.id;
const item = (prefixes: ItemModInput[], suffixes: ItemModInput[]): ExistingItem => ({ baseId: 'Quivers', level: 82, rarity: 'rare', prefixes, suffixes });
const held = item([m(life, 3)], [m(suffix, 3)]);
const wanted: TargetInput[] = [m(BOW, 2), m(life, 3), m(suffix, 3)];
const offerOn = (it: ExistingItem, targets = wanted, policy?: { excluded: Set<string> }) =>
  perfectOffer(data, eng.prices, buildItemState(data, it), toTierTargets(data, targets), policy);

describe('a rolled modifier from a Perfect Essence', () => {
  it('makes a held item cheaper, the plan plays the Essence, and playing it costs that', () => {
    const plain = optimizeItemMarkov(eng, held, wanted, { policy: { excluded: new Set([`essence:perfect:${HYSTERIA}`]) } });
    const got = optimizeItemMarkov(eng, held, wanted, { keepRoutes: true, replay: { runs: 20_000, seed: 3 } });
    for (const r of [plain, got]) expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    expect(got.expectedCost).toBeLessThan(0.6 * plain.expectedCost);
    expect(got.routes!.positions).toContainEqual([HYSTERIA]);
    expect(Math.abs(got.replay!.meanCost - got.expectedCost)).toBeLessThan(4 * got.replay!.stdErr);
  }, 120_000);

  it('is left out of a craft that costs under twice the Essence, whose answer is the one without it', () => {
    const plain = optimizeItemMarkov(eng, held, wanted, { policy: { excluded: new Set([`essence:perfect:${HYSTERIA}`]) } });
    const got = optimizeItemMarkov(at(plain.expectedCost * 0.51), held, wanted, { keepRoutes: true });
    expect(got.expectedCost).toBe(plain.expectedCost);
    expect(got.routes!.positions.flat()).not.toContain(HYSTERIA);
    const r = (x: Partial<MarkovResult>): MarkovResult => ({ feasible: true, bound: 'exact', expectedCost: 100, ...x }) as MarkovResult;
    const offer = (price: number) => ({ tiers: [], price });
    expect([worthOffering(offer(51), r({})), worthOffering(offer(50), r({})), worthOffering(offer(51), r({ feasible: false })), worthOffering(offer(51), r({ bound: 'lower' }))]).toEqual([false, true, true, true]);
    // Kept only where it is a plan, and the cheaper one.
    expect([offerWins(r({ expectedCost: 99 }), r({})), offerWins(r({ expectedCost: 101 }), r({})), offerWins(r({ bound: 'lower', expectedCost: 1 }), r({})),
      offerWins(r({ feasible: false }), r({})), offerWins(r({ expectedCost: 101 }), r({ bound: 'lower' })), offerWins(r({}), r({ feasible: false }))]).toEqual([true, false, false, false, true, true]);
  }, 120_000);

  it('is not offered beside a crafted modifier, for a fractured one, nor when excluded', () => {
    expect(offerOn(held)?.price).toBe(20);
    expect(offerOn(held)?.tiers.filter((t) => t.essenceTwin).map((t) => t.modId)).toEqual([HYSTERIA]);
    const other = quiver.pools.essence.suffixes.find((id) => data.mods.get(id)!.source === 'perfect_essence')!;
    expect(offerOn(item([m(life, 3)], [m(other, 1)]))).toBeUndefined();
    expect(offerOn(item([m(BOW, 2, { fractured: true })], []))).toBeUndefined();
    expect(offerOn(held, wanted, { excluded: new Set(['perfect_essence']) })).toBeUndefined();
    expect(offerOn(held, [m(BOW, 1)])).toBeUndefined(); // it gives a T2
  });

  it('is in the fixed step lists too, but for a craft that wants a desecrated modifier', () => {
    const steps = optimizeItem(eng, held, wanted).frontier.flatMap((p) => p.steps);
    expect(steps.some((s) => s.currency === 'perfect-essence')).toBe(true);
    const tiers = toTierTargets(data, [...wanted, { modId: quiver.pools.desecrated.suffixes[0]!, tierDisplay: 1 }]);
    expect(withPerfectOffer(data, eng.prices, buildItemState(data, held), tiers, undefined)).toBe(tiers);
  }, 120_000);

  it('“Start from the best plan” writes the plan with it, at its cost', () => {
    const [one, two] = [item([], [m(suffix, 3)]), [m(BOW, 2), m(suffix, 3)]];
    const best = optimizeItemMarkov(eng, one, two, { keepRoutes: true });
    expect(best.routes!.positions).toContainEqual([HYSTERIA]);
    const got = checkItemMethod(eng, one, two, {}, 'best', { routes: best.routes!, bound: best.bound });
    expect(got.prefilled?.kind).toBe('whole');
    if (got.result?.ok !== true) throw new Error('not costed');
    expect(got.result.best.cost).toBe(best.expectedCost); // read off the plan's own table, not another craft's
    expect(got.result.cost).toBeCloseTo(best.expectedCost, 3);
  }, 120_000);

  it('counts on an item that has it from the Essence already', () => {
    expect(heldTierOf(data, [m(HYSTERIA, 1)], BOW)).toBe(2);
    const done = item([m(HYSTERIA, 1), m(life, 3)], [m(suffix, 3)]);
    expect(optimizeItemMarkov(eng, done, wanted)).toMatchObject({ feasible: true, expectedCost: 0 });
    expect(optimizeItemMarkov(eng, done, [m(BOW, 1), m(life, 3), m(suffix, 3)]).expectedCost).toBeGreaterThan(0);
  }, 120_000);
});
