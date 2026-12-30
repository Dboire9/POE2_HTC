import { describe, expect, it } from 'vitest';
import type { AffixType, ItemBase, ItemState, Mod, PatchData } from '../../engine/src/types.ts';
import { boneOffers } from '../../engine/src/bone.ts';
import { boneOdds, evaluatePlanFrom, stepProbability, type PlanStep } from '../../engine/src/plan.ts';
import { averageStepCost, catalystKey, CATALYSING_OMEN, CATALYSTS_TO_FULL, ECHOES_OMEN, planCostCdf, planExpectedCost, stepCost, stepPriceParts, type Prices } from './cost.ts';
import { leverOptions } from './levers.ts';

/** Ancient bones, catalysts and Omens of Abyssal Echoes in a fixed list, by hand. */
const mod = (id: string, type: AffixType, weight: number, tags: string[] = [], ilvl = 1, source: Mod['source'] = 'normal'): Mod =>
  ({ id, family: id, type, text: id, source, tags, tiers: [{ name: 'T1', ilvl, weight }] }) as unknown as Mod;
/** Two tiers: 400 of its weight at level 1, 100 at level 45. */
const mana: Mod = { ...mod('Mana', 'prefix', 0), tiers: [{ name: 'T2', ilvl: 1, weight: 400, ranges: [] }, { name: 'T1', ilvl: 45, weight: 100, ranges: [] }] };
const mods = [
  mod('Fire', 'prefix', 100, ['fire']), mod('Flame', 'prefix', 100, ['fire']), mod('Life', 'prefix', 300, ['life']), mana,
  mod('Str', 'suffix', 400, ['attribute']), mod('Burn', 'suffix', 100, ['fire']), mod('Dex', 'suffix', 500, []),
  mod('Dark', 'prefix', 1, [], 1, 'desecrated'),
];
const of = (type: AffixType, source: Mod['source']) => mods.filter((m) => m.type === type && m.source === source).map((m) => m.id);
const pool = (source: Mod['source']) => ({ prefixes: of('prefix', source), suffixes: of('suffix', source) });
const base = (category: string): ItemBase => ({
  id: category, name: category, category, pools: { normal: pool('normal'), desecrated: pool('desecrated'), essence: { prefixes: [], suffixes: [] } },
});
const data = { mods: new Map(mods.map((m) => [m.id, m])), bases: new Map() } as unknown as PatchData;
const rare = (category = 'Rings', prefixes: string[] = [], suffixes: string[] = [], level = 80): ItemState => ({
  base: base(category), level, rarity: 'rare', prefixes: prefixes.map((modId) => ({ modId, tierName: 'T1' })), suffixes: suffixes.map((modId) => ({ modId, tierName: 'T1' })),
});
const sheet = (over: Partial<Prices> = {}): Prices => ({
  currency: { exalt: 1, desecrate: 10, desecrate_ancient: 40, [catalystKey('fire')]: 0.5 },
  omens: { [ECHOES_OMEN]: 100, [CATALYSING_OMEN]: 7, OmenofSinistralExaltation: 3, OmenofSinistralNecromancy: 5 }, ...over,
});
const exalt = (over: object = {}): PlanStep => ({ currency: 'exalt', add: 'Fire', ...over });
const bone = (over: object = {}): Extract<PlanStep, { currency: 'desecrate' }> => ({ currency: 'desecrate', add: 'Mana', ...over });

describe('a catalysed Exalt', () => {
  it('weighs every modifier with the tag four times, the wanted one and its rivals', () => {
    // 2,000 in all, 300 of it fire: 100 / 2,000 becomes 400 / (2,000 + 3 × 300).
    expect(stepProbability(data, rare(), exalt())).toBeCloseTo(100 / 2_000, 12);
    expect(stepProbability(data, rare(), exalt({ catalyst: 'fire' }))).toBeCloseTo(400 / 2_900, 12);
    // With the side omen only the prefixes: 1,000, 200 of it fire.
    expect(stepProbability(data, rare(), exalt({ catalyst: 'fire', constrainTo: 'prefix' }))).toBeCloseTo(400 / 1_600, 12);
    // A family already on the item is in neither sum.
    expect(stepProbability(data, rare('Rings', ['Flame']), exalt({ catalyst: 'fire' }))).toBeCloseTo(400 / (1_900 + 3 * 200), 12);
    // Another tag's catalyst only makes the rivals likelier.
    expect(stepProbability(data, rare(), exalt({ catalyst: 'life' }))).toBeCloseTo(100 / 2_900, 12);
  });

  it('works on a Ring or an Amulet, and on no other base', () => {
    expect(stepProbability(data, rare('Amulets'), exalt({ catalyst: 'fire' }))).toBeGreaterThan(0);
    expect(stepProbability(data, rare('Belts'), exalt({ catalyst: 'fire' }))).toBe(0);
    expect(leverOptions(data, sheet(), rare('Belts'), exalt()).some((o) => 'catalyst' in o.step)).toBe(false);
  });

  it('costs its omen and the catalysts to 20%, and is offered only with a tag of the wanted modifier', () => {
    const ways = leverOptions(data, sheet({ currency: { exalt: 1, [catalystKey('fire')]: 0.5, [catalystKey('life')]: 0.5 } }), rare(), exalt());
    const catalysed = ways.filter((o) => 'catalyst' in o.step);
    expect(catalysed.map((o) => (o.step as { catalyst: string }).catalyst)).toEqual(['fire', 'fire']); // with the side omen and without
    expect(catalysed.map((o) => o.cost)).toEqual([1 + 7 + 0.5 * CATALYSTS_TO_FULL, 1 + 7 + 3 + 0.5 * CATALYSTS_TO_FULL].map((x) => expect.closeTo(x, 9)));
  });

  it('is left out when the omen or the catalyst has no price, or the player has none', () => {
    const has = (prices: Prices, excluded: string[] = []) => leverOptions(data, prices, rare(), exalt(), { excluded: new Set(excluded) }).some((o) => 'catalyst' in o.step);
    expect(has(sheet())).toBe(true);
    expect(has(sheet({ currency: { exalt: 1 } }))).toBe(false);
    expect(has(sheet({ omens: {} }))).toBe(false);
    expect(has(sheet(), [catalystKey('fire')])).toBe(false);
    expect(has(sheet(), [CATALYSING_OMEN])).toBe(false);
  });
});

describe('an Ancient bone', () => {
  it('leaves out the tiers below level 40, on an item of level 40 or more', () => {
    // One of the three is Dark, the only desecrated prefix; the other two are drawn from Fire 100, Flame 100, Life 300 and Mana.
    const top = { constrainTo: 'prefix', minTierIndex: 1 };
    // Preserved: Mana weighs 500 and is its top tier one time in five.
    const offered = 500 / 1_000 + 2 * (100 / 1_000) * (500 / 900) + (300 / 1_000) * (500 / 700);
    expect(stepProbability(data, rare(), bone(top))).toBeCloseTo(offered / 5, 12);
    // Ancient: Mana weighs 100, all of it the top tier. The others have one tier each, which stays.
    expect(stepProbability(data, rare(), bone({ ...top, ancient: true }))).toBeCloseTo(100 / 600 + 2 * (100 / 600) * (100 / 500) + (300 / 600) * (100 / 300), 12);
    expect(stepProbability(data, rare('Rings', [], [], 39), bone({ add: 'Life', ancient: true }))).toBe(0);
    expect(stepProbability(data, rare('Rings', [], [], 39), bone({ add: 'Dark', ancient: true }))).toBe(0);
  });

  it('is offered at its own price, and never beside a boss omen', () => {
    const ways = leverOptions(data, sheet(), rare(), bone());
    expect(ways.filter((o) => 'ancient' in o.step && !('echoes' in o.step)).map((o) => o.cost)).toEqual([40, 45]);
    const boss = leverOptions(data, sheet({ omens: { OmenoftheLiege: 1 } }), rare(), { currency: 'desecrate', add: 'Dark', boss: 'liege' });
    expect(boss.some((o) => 'ancient' in o.step && 'boss' in o.step)).toBe(false);
  });
});

describe('an Omen of Abyssal Echoes', () => {
  const p = boneOffers(data, rare(), 'Life', { constrainTo: 'prefix' });
  const full = rare('Rings', ['Fire', 'Flame', 'Mana']);

  it('is spent when the wanted modifier is not offered, on its own side', () => {
    // Both sides open: half the bones land on the other side, where a reroll would change nothing.
    const both = boneOdds(data, rare(), bone({ add: 'Life', echoes: true }));
    expect(both.prob).toBeCloseTo((p + (1 - p) * p) / 2, 12);
    expect(both.reroll).toEqual({ spent: expect.closeTo((1 - p) / 2, 12), lands: expect.closeTo(((1 - p) * p) / 2, 12) });
    const sided = boneOdds(data, rare(), bone({ add: 'Life', echoes: true, constrainTo: 'prefix' }));
    expect(sided.reroll.spent).toBeCloseTo(1 - p, 12);
    // Replacing one of three: spent only once the right one is off.
    const over = boneOdds(data, full, bone({ add: 'Life', echoes: true, constrainTo: 'prefix', remove: 'Fire' }));
    const after = boneOffers(data, rare('Rings', ['Flame', 'Mana']), 'Life', { constrainTo: 'prefix' });
    expect(over.reroll.spent).toBeCloseTo((1 - after) / 3, 12);
    // Without the omen none is spent.
    expect(boneOdds(data, rare(), bone({ add: 'Life' })).reroll.spent).toBe(0);
  });

  it('is charged as often as it is spent, everywhere a list is priced', () => {
    const prices = sheet();
    const step = bone({ add: 'Life', echoes: true, constrainTo: 'prefix' });
    const each = 10 + 5 + 100 * (1 - p);
    const result = evaluatePlanFrom(data, rare(), [step]);
    expect(planExpectedCost(prices, result, [step]).expected).toBeCloseTo(each / result.total, 9);
    expect(planExpectedCost(prices, result, [step]).perAttempt).toBeCloseTo(each, 9);
    expect(averageStepCost(prices, step, 1 - p)).toBeCloseTo(each, 9);
    expect(stepPriceParts(prices, step, result.steps[0]!.reroll!.spent).reduce((s, x) => s + x.price * (x.count ?? 1), 0)).toBeCloseTo(each, 9);
    expect(leverOptions(data, prices, rare(), bone({ add: 'Life' })).find((o) => 'echoes' in o.step && !('ancient' in o.step) && 'constrainTo' in o.step)!.cost).toBeCloseTo(each, 9);
  });

  it('is counted in the chance of finishing within a budget, spent or not', () => {
    const prices = sheet();
    const steps: PlanStep[] = [exalt({ add: 'Str' }), bone({ add: 'Life', echoes: true, constrainTo: 'prefix' }), exalt({ add: 'Dex' })];
    const start = rare('Rings', ['Flame']);
    const result = evaluatePlanFrom(data, start, steps);
    const [a, b, c] = result.steps.map((s) => s.prob) as [number, number, number];
    const first = b - result.steps[1]!.reroll!.lands;
    // One run at 17 ex that never needed the omen; not enough left for a second one, but for misses on the first Exalt.
    const oneRun = (budget: number) => planCostCdf(prices, result, steps, budget, { oneRun: true }).upper;
    expect(oneRun(16.9)).toBe(0);
    expect(oneRun(17)).toBeCloseTo(a * first * c, 12);
    expect(oneRun(116.9)).toBeCloseTo(a * first * c, 12);
    expect(oneRun(117)).toBeCloseTo(a * b * c, 12);
    // Restarting: at 18 ex, one free-ish miss on the first Exalt (1 ex) before that run.
    const cdf = planCostCdf(prices, result, steps, 18);
    expect(cdf.exact).toBe(true);
    expect(cdf.upper).toBeCloseTo(a * first * c * (1 + (1 - a)), 12);
  });

  it('agrees with playing the list out', () => {
    const prices = sheet();
    const steps: PlanStep[] = [bone({ add: 'Life', echoes: true }), exalt({ add: 'Dex' })];
    const result = evaluatePlanFrom(data, rare(), steps);
    let seed = 12345;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const land = result.steps[1]!.prob;
    let spent = 0;
    let within = 0;
    const runs = 60_000;
    for (let i = 0; i < runs; i++) {
      let cost = 0;
      for (;;) {
        cost += 10;
        let there = random() < 0.5; // the side
        if (there && random() >= p) { cost += 100; there = random() < p; }
        if (!there) continue;
        cost += 1;
        if (random() < land) break;
      }
      spent += cost;
      if (cost <= 150) within++;
    }
    const expected = planExpectedCost(prices, result, steps).expected;
    expect(Math.abs(spent / runs - expected) / expected).toBeLessThan(0.02);
    expect(Math.abs(within / runs - planCostCdf(prices, result, steps, 150).upper)).toBeLessThan(0.01);
    expect(stepCost(prices, steps[0]!)).toBe(10); // up front: the bone alone
  });
});
