import { describe, it, expect } from 'vitest';
import type { Mod, PatchData, PlanResult, PlanStep } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/index.ts';
import { allowsStep, cheapestEssenceLevel, essenceLevelOf, planExpectedCost, pricesForBase, indexPrices, stepAvailable, stepCost, stepIsPriced, stepOmenIds } from './cost.ts';
import type { Prices } from './cost.ts';
import { loadPrices } from './loadPrices.ts';
import { optimizeCost } from './optimize.ts';

// --- restart-on-first-failure formula: E = (Σ c_k · S_{k-1}) / S_n --------------------------------
describe('planExpectedCost — hand-computed restart model', () => {
  const prices: Prices = { currency: { transmute: 1, exalt: 4 }, omens: {} };
  const steps: PlanStep[] = [{ currency: 'transmute', add: 'x' }, { currency: 'exalt', add: 'y' }];
  const plan: PlanResult = {
    steps: [{ currency: 'transmute', target: 'x', prob: 0.5 }, { currency: 'exalt', target: 'y', prob: 0.25 }],
    total: 0.125,
  };

  it('matches the closed form: (c1 + p1·c2)/(p1·p2)', () => {
    // (1 + 0.5·4)/(0.5·0.25) = 3/0.125 = 24; cheap early step paid every attempt, dear step only on reach
    const c = planExpectedCost(prices, plan, steps);
    expect(c.expected).toBeCloseTo(24, 12);
    expect(c.perAttempt).toBeCloseTo(5, 12);      // 1 + 4
    expect(c.expectedAttempts).toBeCloseTo(8, 12); // 1 / 0.125
  });

  it('an unachievable plan (some step prob 0) costs Infinity', () => {
    const dead: PlanResult = { steps: [{ currency: 'transmute', target: 'x', prob: 0 }], total: 0 };
    const c = planExpectedCost(prices, dead, [{ currency: 'transmute', add: 'x' }]);
    expect(c.expected).toBe(Infinity);
    expect(c.expectedAttempts).toBe(Infinity);
  });
});

describe('stepCost — currency price plus omen surcharge', () => {
  const prices: Prices = { currency: { exalt: 1, annul: 1.5 }, omens: { OmenofSinistralExaltation: 3 } };
  it('adds the omen surcharge when a step uses an omen', () => {
    expect(stepCost(prices, { currency: 'exalt' })).toBe(1);
    expect(stepCost(prices, { currency: 'exalt', constrainTo: 'prefix' })).toBe(1 + 3);
    expect(stepCost(prices, { currency: 'annul' })).toBe(1.5);
  });
  it('unknown currencies/omens cost 0 (never NaN)', () => {
    expect(stepCost({ currency: {}, omens: {} }, { currency: 'exalt' })).toBe(0);
  });
});

/**
 * A CHAOS ORB HAS STRENGTHS, AND THEY WERE FREE.
 *
 * `currencyKey` gated its `_greater`/`_perfect` suffix on a four-currency list — transmute, augment,
 * regal, exalt — and chaos was not on it. Meanwhile the engine had honoured the strength all along:
 * `chaosProbability` forwards its `opts` to `exaltProbability`, so the ilvl floor applied and the odds
 * moved. Only the bill stayed at the base price.
 *
 * Latent for as long as no planner emitted a tiered chaos. The from-item orb-strength axis emits them
 * constantly and chaos is that planner's main transform, so this had to be fixed BEFORE the axis, not
 * after: a Perfect Chaos at 33.39ex for 4.5x the odds dominates every frontier it can reach.
 *
 * Two failures, one key. `stepCost` under-bills it 62x; `allowsStep` reads the SAME `currencyKey`, so a
 * player who ticked "I don't have Perfect Chaos Orbs" — the UI offers exactly that
 * (`CURRENCY_GROUPS`), and `cost.ts` cites `'chaos_perfect'` as its own example exclusion key — would
 * have been handed a plan built on them.
 */
describe('stepCost — a Chaos Orb has strengths, and they are not free', () => {
  const prices: Prices = {
    currency: { chaos: 33.39, chaos_greater: 98.47, chaos_perfect: 2058, exalt: 1, exalt_greater: 4.796 },
    omens: {},
  };
  const chaos = (tier?: 'base' | 'greater' | 'perfect'): PlanStep =>
    ({ currency: 'chaos', remove: 'A', add: 'B', ...(tier ? { tier } : {}) });

  it('bills a Greater/Perfect Chaos at its own key, not the base one', () => {
    expect(stepCost(prices, chaos())).toBe(33.39);
    expect(stepCost(prices, chaos('base'))).toBe(33.39);
    expect(stepCost(prices, chaos('greater'))).toBe(98.47);
    expect(stepCost(prices, chaos('perfect'))).toBe(2058);
  });

  it('still refuses a strength the player says they do not have', () => {
    const policy = { excluded: new Set(['chaos_perfect']) };
    expect(allowsStep(policy, chaos('perfect'))).toBe(false);
    expect(allowsStep(policy, chaos('greater'))).toBe(true);
    expect(allowsStep(policy, chaos())).toBe(true);
  });

  /**
   * The other half of the same guard, and the reason a caller may not simply enumerate all three:
   * `stepCost` charges 0 for a key the sheet omits, so an unlisted strength comes back FREE and wins
   * every comparison it enters. Whoever enumerates strengths has to skip the ones the sheet does not
   * price — pinned here so the rule has a home next to the thing that makes it necessary.
   */
  it('charges 0 for a strength the sheet does not list — which is why callers must skip those', () => {
    const thin: Prices = { currency: { chaos: 33.39 }, omens: {} };
    expect(stepCost(thin, chaos('perfect'))).toBe(0);
  });
});

describe('prices.json loads', () => {
  it('has the base currencies priced', () => {
    const p = loadPrices('data/patches/0.5');
    expect(p.currency.exalt).toBe(1);
    expect(p.currency.perfect_essence).toBeGreaterThan(0);
  });
});

// --- the decision the cost model unlocks: essence vs roll flips with price -----------------------
describe('optimizeCost — essence-vs-roll crossover', () => {
  const data: PatchData = loadPatch('data/patches/0.5');
  const wands = data.bases.get('Wands')!;
  const P1 = 'Wands/MAXIMUM_MANA';
  const P2 = 'Wands/INCREASED_SPELL_DAMAGE';
  const S1 = 'Wands/INTELLIGENCE';
  const base = { transmute: 0.002, augment: 0.01, regal: 0.15, exalt: 1 };
  const candidates = [P1, P2, S1]; // let the optimizer choose WHICH mod to guarantee (and where)
  const hasEssence = (steps: readonly PlanStep[]): boolean => steps.some((s) => s.currency === 'essence');

  it('a CHEAP essence is worth it — the cheapest plan guarantees a mod (placed last, no forced exalt)', () => {
    const prices: Prices = { currency: { ...base, essence: 0.5 }, omens: {} };
    const best = optimizeCost(data, prices, wands, [P1, P2, S1], { essenceCandidates: candidates })[0]!;
    expect(hasEssence(best.steps)).toBe(true);
    // the essence guarantees the final mod (transmute → augment → essence), avoiding an exalt (D2)
    expect(best.steps[best.steps.length - 1]!.currency).toBe('essence');
  });

  it('an EXPENSIVE essence is not — the cheapest plan rolls everything', () => {
    const prices: Prices = { currency: { ...base, essence: 1000 }, omens: {} };
    const best = optimizeCost(data, prices, wands, [P1, P2, S1], { essenceCandidates: candidates })[0]!;
    expect(hasEssence(best.steps)).toBe(false);
  });

  it('plans are returned cheapest-first with finite expected cost', () => {
    const prices: Prices = { currency: { ...base, essence: 0.5 }, omens: {} };
    const plans = optimizeCost(data, prices, wands, [P1, P2, S1], { essenceCandidates: candidates });
    for (let k = 1; k < plans.length; k++) {
      expect(plans[k - 1]!.cost.expected).toBeLessThanOrEqual(plans[k]!.cost.expected);
    }
    expect(Number.isFinite(plans[0]!.cost.expected)).toBe(true);
  });
});

/**
 * Which essence LEVEL to buy — the choice both planners now share.
 *
 * An essence mod's tiers ascend, so every level at or above the wanted one satisfies the target AND
 * rolls better stats. Both planners used to take the wanted level itself, on the reasonable assumption
 * that weaker means cheaper. The sheet says otherwise for **250 of 302 fully-priced essences (83%)**,
 * and the aggregate is not marginal: over all 317 essence targets in 0.5.0 the quoted price falls
 * 8,595.8ex → 646.6ex, a 13.3x drop, with `Bows/Essence_FireDamage` alone going 364.2ex → 0.3ex.
 */
describe('cheapestEssenceLevel — a better essence is often the cheaper one', () => {
  const ess = (id: string, ilvls: number[]): Mod => ({
    id, source: 'essence', type: 'suffix', family: `F${id}`,
    tags: [], text: id,
    tiers: [
      { name: `Lesser Essence of ${id}`, ilvl: ilvls[0]!, weight: 0, ranges: [] },
      { name: `Essence of ${id}`, ilvl: ilvls[1]!, weight: 0, ranges: [] },
      { name: `Greater Essence of ${id}`, ilvl: ilvls[2]!, weight: 0, ranges: [] },
    ],
  });
  const priced = (lesser: number, normal: number, greater: number): Prices => ({
    currency: { 'essence:lesser:E': lesser, 'essence:normal:E': normal, 'essence:greater:E': greater },
    omens: {},
  });
  const E = ess('E', [15, 30, 60]);

  it('takes a strictly better level when it costs less', () => {
    // The shape of Amulets/Essence_FireResistance: lesser 15, normal 100, greater 1.886.
    expect(cheapestEssenceLevel(priced(15, 100, 1.886), E, 0, 82)).toBe(2);
  });

  it('takes the named level when the sheet IS monotone', () => {
    expect(cheapestEssenceLevel(priced(1, 10, 100), E, 0, 82)).toBe(0);
  });

  it('never goes BELOW the wanted tier, however cheap', () => {
    // Lesser is nearly free and still illegal: the target asked for the Greater roll.
    expect(cheapestEssenceLevel(priced(0.01, 0.02, 500), E, 2, 82)).toBe(2);
  });

  it('skips a cheaper better level the item outranks', () => {
    // Greater is ilvl 60 and the item is 50, so the bargain is unbuyable and Lesser stands.
    expect(cheapestEssenceLevel(priced(15, 100, 1.886), E, 0, 50)).toBe(0);
  });

  it('ties keep the lower level, so a flat sheet reproduces the old behaviour', () => {
    expect(cheapestEssenceLevel(priced(7, 7, 7), E, 0, 82)).toBe(0);
  });

  /**
   * Priced through `stepCost`, not the raw key — so a level whose per-mod entry is MISSING is compared
   * at what it will actually be charged (`essence_<lvl>`), and the choice can never disagree with the
   * bill. Here the greater has no per-mod price and its fallback is dear, so it must lose.
   */
  it('compares levels at the price that will actually be charged', () => {
    const sheet: Prices = {
      currency: { 'essence:lesser:E': 15, 'essence:normal:E': 100, essence_greater: 900 },
      omens: {},
    };
    expect(cheapestEssenceLevel(sheet, E, 0, 82)).toBe(0);
    expect(stepCost(sheet, { currency: 'essence', add: 'E', essenceLevel: essenceLevelOf(E.tiers[2]!.name) }))
      .toBe(900);
  });

  /**
   * An UNPRICED level is unavailable, not free. `stepCost` reads it as 0, so it used to win this
   * comparison; the caller's availability gate then dropped the action and no level was offered at all
   * (the found sheet lists no Greater Essence). Here it must lose to the dearest level that IS priced.
   */
  it('never picks a level the sheet does not price, however "cheap" it reads', () => {
    const sheet: Prices = { currency: { 'essence:lesser:E': 15, 'essence:normal:E': 100 }, omens: {} };
    expect(stepCost(sheet, { currency: 'essence', add: 'E', essenceLevel: 'greater' })).toBe(0); // the trap
    expect(cheapestEssenceLevel(sheet, E, 0, 82)).toBe(0);
    expect(cheapestEssenceLevel(sheet, E, 1, 82)).toBe(1);
  });

  /** "I don't have Greater Essences" (excluded by LEVEL) must hand the choice to the next-cheapest level. */
  it('never picks a level the player excluded, when told the policy', () => {
    const sheet = priced(15, 100, 1.886);
    const noGreater = { excluded: new Set(['essence_greater']) };
    expect(cheapestEssenceLevel(sheet, E, 0, 82)).toBe(2);
    expect(cheapestEssenceLevel(sheet, E, 0, 82, noGreater)).toBe(0);
    // Excluding the per-essence key works the same way.
    expect(cheapestEssenceLevel(sheet, E, 0, 82, { excluded: new Set(['essence:greater:E']) })).toBe(0);
    // An empty policy changes nothing.
    expect(cheapestEssenceLevel(sheet, E, 0, 82, { excluded: new Set() })).toBe(2);
  });

  it('with no level on offer, hands back the named one for the caller to refuse', () => {
    const none = { excluded: new Set(['essence_lesser', 'essence', 'essence_greater']) };
    expect(cheapestEssenceLevel(priced(15, 100, 1.886), E, 1, 82, none)).toBe(1);
  });
});

describe('a bone has two grades, priced apart, and the Echoes omen rides on either', () => {
  const wands = loadPatch('data/patches/0.5.0').bases.get('Wands')!;
  const sheet: Prices = {
    currency: { desecrate: 9 }, omens: { OmenofAbyssalEchoes: 3 },
    bones: { jawbone: 1, jawbone_ancient: 50, rib: 2, rib_ancient: 40 },
  };

  it('resolves the Ancient grade for the base’s own bone, beside the Preserved one', () => {
    const p = pricesForBase(sheet, wands);
    expect(p.currency['desecrate']).toBe(1);
    expect(p.currency['desecrate_ancient']).toBe(50);
    expect(stepCost(p, { currency: 'desecrate', ancient: true })).toBe(50);
  });

  // 2026-12-12: a new league had not traded the Ancient bones yet, and the flat `desecrate_ancient` key
  // (the old league's 1,040 ex) priced them anyway. With a bones block, a grade the base's bone lacks
  // is unavailable.
  it('leaves a grade unpriced when the base’s bone lacks it, whatever the flat keys say', () => {
    const fresh: Prices = {
      currency: { desecrate: 9, desecrate_ancient: 1040 }, omens: {},
      bones: { jawbone: 1, rib: 2 },
    };
    const p = pricesForBase(fresh, wands);
    expect(p.currency['desecrate']).toBe(1);
    expect(p.currency['desecrate_ancient']).toBeUndefined();
    expect(stepIsPriced(p, { currency: 'desecrate', ancient: true })).toBe(false);
  });

  /** Spent only on a reroll, so it is no part of the up-front price — the solver and the Quick check
   *  add its expected spend themselves. */
  it('leaves the omen out of the up-front price, since it is spent only on a reroll', () => {
    const p = pricesForBase(sheet, wands);
    expect(stepCost(p, { currency: 'desecrate', echoes: true })).toBe(1);
    expect(stepCost(p, { currency: 'desecrate', ancient: true, echoes: true })).toBe(50);
  });

  it('lets a player be without Ancient bones, or without the omen, and keep the rest', () => {
    const noAncient = { excluded: new Set(['desecrate_ancient']) };
    expect(allowsStep(noAncient, { currency: 'desecrate' })).toBe(true);
    expect(allowsStep(noAncient, { currency: 'desecrate', ancient: true })).toBe(false);
    const noEchoes = { excluded: new Set(['OmenofAbyssalEchoes']) };
    expect(allowsStep(noEchoes, { currency: 'desecrate' })).toBe(true);
    expect(allowsStep(noEchoes, { currency: 'desecrate', echoes: true })).toBe(false);
  });
});

// --- Omens of Sinistral / Dextral Erasure on a Chaos Orb (traced 2026-12-10) ------------------------
// A chaos step carrying `omen: 'sinistral' | 'dextral'` spends the Erasure omen; `whittling-*` spends
// Whittling AND the Erasure. An unpriced omen makes the step UNAVAILABLE (never free).
describe('a Chaos Orb with an Erasure omen is priced and gated like any omen step', () => {
  const sheet: Prices = {
    currency: { chaos: 2 },
    omens: { OmenofSinistralErasure: 5, OmenofDextralErasure: 7, OmenofWhittling: 11 },
  };
  const without = (id: string): Prices =>
    ({ ...sheet, omens: Object.fromEntries(Object.entries(sheet.omens).filter(([k]) => k !== id)) });

  it('names the omen each side spends', () => {
    expect(stepOmenIds({ currency: 'chaos', omen: 'sinistral' })).toEqual(['OmenofSinistralErasure']);
    expect(stepOmenIds({ currency: 'chaos', omen: 'dextral' })).toEqual(['OmenofDextralErasure']);
    expect(stepOmenIds({ currency: 'chaos', omen: 'whittling-sinistral' })).toEqual(['OmenofWhittling', 'OmenofSinistralErasure']);
    expect(stepOmenIds({ currency: 'chaos', omen: 'whittling-dextral' })).toEqual(['OmenofWhittling', 'OmenofDextralErasure']);
    expect(stepOmenIds({ currency: 'chaos' })).toEqual([]);
  });

  it('is unavailable when its omen is unpriced', () => {
    expect(stepIsPriced(without('OmenofSinistralErasure'), { currency: 'chaos', omen: 'sinistral' })).toBe(false);
    expect(stepAvailable(without('OmenofDextralErasure'), undefined, { currency: 'chaos', omen: 'dextral' })).toBe(false);
    // The stacked step needs BOTH omens.
    expect(stepIsPriced(without('OmenofWhittling'), { currency: 'chaos', omen: 'whittling-sinistral' })).toBe(false);
    expect(stepIsPriced(without('OmenofSinistralErasure'), { currency: 'chaos', omen: 'whittling-sinistral' })).toBe(false);
    // The other side's omen does not stand in for it.
    expect(stepIsPriced(without('OmenofSinistralErasure'), { currency: 'chaos', omen: 'dextral' })).toBe(true);
  });

  it('costs the orb plus the omen when priced', () => {
    expect(stepIsPriced(sheet, { currency: 'chaos', omen: 'sinistral' })).toBe(true);
    expect(stepCost(sheet, { currency: 'chaos', omen: 'sinistral' })).toBe(2 + 5);
    expect(stepCost(sheet, { currency: 'chaos', omen: 'dextral' })).toBe(2 + 7);
    expect(stepCost(sheet, { currency: 'chaos', omen: 'whittling-dextral' })).toBe(2 + 11 + 7);
    expect(stepCost(sheet, { currency: 'chaos' })).toBe(2);
  });

  it('a player who is without the omen excludes the step', () => {
    const policy = { excluded: new Set(['OmenofSinistralErasure']) };
    expect(stepAvailable(sheet, policy, { currency: 'chaos', omen: 'sinistral' })).toBe(false);
    expect(stepAvailable(sheet, policy, { currency: 'chaos', omen: 'dextral' })).toBe(true);
  });
});

describe('indexPrices — a sheet must say it is observed, silence never claims it', () => {
  it('reads a sheet with no `estimated` field as estimated', () => {
    expect(indexPrices({ prices: { exalt: 1 } }).meta?.estimated).toBe(true);
    expect(indexPrices({ prices: { exalt: 1 }, estimated: false }).meta?.estimated).toBe(false);
  });
});
