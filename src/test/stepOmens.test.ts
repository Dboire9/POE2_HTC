import { describe, expect, it } from 'vitest';
import type { AffixType, CurrencyTier, ItemState } from '../../packages/engine/src/types.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { planStates, stepProbability, type PlanStep } from '../../packages/engine/src/plan.ts';
import { catalystKey, pricesForBase, stepAvailable, stepCost, stepOmenIds, type Prices } from '../../packages/optimizer/src/cost.ts';
import { optimizeFromItem } from '../../packages/optimizer/src/fromItem.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { actionPriceParts, pricedStepOf, type McAction } from '../../packages/optimizer/src/markovActionTypes.ts';
import { CATALYST_TAGS } from '../../packages/optimizer/src/markovCatalyst.ts';
import { markovFromItem } from '../../packages/optimizer/src/markovFromItem.ts';
import { optimizePareto, type ParetoPlan } from '../../packages/optimizer/src/optimize.ts';
import { OMEN_GROUP } from '../lib/currencyPrefs.ts';
import { buildItemState } from '../lib/engineMap.ts';
import { actionLabel, mapFrontier, omenLabel } from '../lib/engineMap.ts';
import { orbName, stepOrbName } from '../lib/orbNames.ts';
import { randomCraft } from './randomCrafts.ts';

/**
 * Every omen the game sells for a step is tried, named and charged, on random crafts.
 *
 * A player found the first of these by reading a list (2026-12-30): an Annulment at 1 in 4 where an omen makes it certain. The
 * same look at the other steps found four more, none of which any test could see, because each test asked about an omen somebody
 * had already thought of. These ask about all of them.
 */
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const frozen = loadFrozenPrices();
const OMENS = OMEN_GROUP.members.flatMap((m) => m.keys);
/** The frozen sheet is older than this data's Essences and Alloys. */
const essences = Object.fromEntries([...data.mods.values()].filter((m) => m.source === 'perfect_essence').map((m) => [`essence:perfect:${m.id}`, 40]));
/** Omens at a price that makes each worth trying somewhere, orbs as they were. */
const sheetAt = (omen: number): Prices => ({ ...frozen, currency: { ...frozen.currency, ...essences }, omens: Object.fromEntries(OMENS.map((id) => [id, omen])) });

/** Omens no fixed list plays, and why. Anything else has to turn up in one. */
const NOT_IN_LISTS: Record<string, string> = {
  OmenofAbyssalEchoes: 'its reroll is decided on seeing the offer, which a set sequence cannot do',
  OmenofCatalysingExaltation: 'needs the quality on the item, which a list does not track',
};

/**
 * Random crafts neither want nor hold a desecrated modifier or a Perfect Essence's, which is what bones, boss omens, the Omen of
 * Light and the Crystallisation omens are for: three held ones in four take one, where there is room for it.
 */
const crafts = Array.from({ length: 320 }, (_, i) => {
  const craft = randomCraft(data, 20261230, i);
  const kind = (['wants desecrated', 'holds desecrated', 'wants perfect', 'as it is'] as const)[i % 4]!;
  if (craft.kind !== 'item' || kind === 'as it is') return craft;
  const { item } = craft;
  const holds = kind === 'holds desecrated';
  const room = (type: AffixType): boolean =>
    (holds ? (type === 'prefix' ? item.prefixes : item.suffixes) : craft.targets.filter((t) => data.mods.get(t.modId)!.type === type)).length < 3;
  const { desecrated, essence } = data.bases.get(item.baseId)!.pools;
  const pools = kind === 'wants perfect' ? essence : desecrated;
  const open = [...(room('prefix') ? pools.prefixes : []), ...(room('suffix') ? pools.suffixes : [])]
    .filter((id) => data.mods.get(id)!.source !== 'essence' && data.mods.get(id)!.tiers[0]!.ilvl <= item.level);
  const id = open[i % Math.max(1, open.length)];
  if (id === undefined) return craft;
  if (!holds) return { ...craft, targets: [...craft.targets, { modId: id, tierDisplay: 1 }] };
  const side = data.mods.get(id)!.type === 'prefix' ? 'prefixes' : 'suffixes';
  return { ...craft, item: { ...item, [side]: [...item[side], { modId: id, tierDisplay: 1 }] } };
});
const plansAt = (prices: Prices) => crafts.flatMap((craft) => {
  const wanted = craft.targets.map((t) => ({ modId: t.modId, minTierIndex: data.mods.get(t.modId)!.tiers.length - t.tierDisplay }));
  const from = craft.kind === 'lab' && 'baseId' in craft.from ? craft.from : undefined;
  if (craft.kind === 'lab' && !from) throw new Error('a random craft from white names its base');
  const start: ItemState = craft.kind === 'item' ? buildItemState(data, craft.item)
    : { base: data.bases.get(from!.baseId)!, level: from!.level, rarity: 'normal', prefixes: [], suffixes: [] };
  const sheet = pricesForBase(prices, start.base);
  try {
    const res = craft.kind === 'item' ? optimizeFromItem(data, prices, start, wanted) : optimizePareto(data, prices, start.base, wanted, { level: start.level });
    return [{ start, sheet, res }];
  } catch { return []; } // a target no list can name: not this file's business
});
const cheap = plansAt(sheetAt(0.5));
const dear = [...plansAt(sheetAt(60)), ...plansAt(sheetAt(3_000))];

/** Every way to spend this step's orb, read off the step's own type rather than off the planner's list. */
function everyWay(step: PlanStep): PlanStep[] {
  const tiers: (CurrencyTier | undefined)[] = [undefined, 'greater', 'perfect'];
  const sides: (AffixType | undefined)[] = [undefined, 'prefix', 'suffix'];
  switch (step.currency) {
    case 'transmute': case 'augment': case 'regal': case 'greater-exalt': case 'forgemark': return tiers.map((tier) => ({ ...step, tier }));
    case 'exalt': return tiers.flatMap((tier) => sides.map((constrainTo) => ({ ...step, tier, constrainTo })));
    case 'throwaway': return tiers.flatMap((tier) => (step.orb === 'exalt' ? sides : [undefined]).map((constrainTo) => ({ ...step, tier, constrainTo })));
    case 'chaos': return tiers.flatMap((tier) => (['none', 'whittling', 'sinistral', 'dextral', 'whittling-sinistral', 'whittling-dextral'] as const)
      .map((omen) => ({ ...step, tier, omen })));
    case 'annul': return (['none', 'sinistral', 'dextral', 'light'] as const).map((omen) => ({ ...step, omen }));
    case 'perfect-essence': return (['none', 'sinistral', 'dextral'] as const).map((omen) => ({ ...step, omen }));
    // The boss omens only where the step had one: they work on weapons and jewellery alone.
    case 'desecrate': return (step.boss ? [undefined, 'blackblooded', 'liege', 'sovereign'] as const : [undefined])
      .flatMap((boss) => sides.map((constrainTo) => ({ ...step, boss, constrainTo })));
    default: return [step];
  }
}

describe('the fixed step lists and their omens', () => {
  it('plan enough random crafts to mean something', () => {
    expect(cheap.filter((c) => c.res.frontier.length > 0).length).toBeGreaterThan(120);
  });

  it('name every omen a step pays for, and no other', () => {
    for (const { res, sheet } of [...cheap, ...dear]) {
      for (const plan of mapFrontier(data, res, false, sheet).frontier) {
        for (const step of plan.steps) {
          const paid = step.spends!.filter((p) => p.kind === 'omen').map((p) => omenLabel(p.key)).sort();
          expect([...stepOrbName(step.label).omens].sort(), step.label).toEqual(paid);
        }
      }
    }
  });

  it('play every omen the app knows somewhere, but for the ones left out for a reason', () => {
    const played = new Set([...cheap, ...dear].flatMap(({ res, sheet }) => mapFrontier(data, res, false, sheet).frontier
      .flatMap((p) => p.steps.flatMap((s) => s.spends!.filter((x) => x.kind === 'omen').map((x) => x.key)))));
    expect(OMENS.filter((id) => !played.has(id)).sort()).toEqual(Object.keys(NOT_IN_LISTS).sort());
  });

  it('cannot be beaten by another omen or orb strength on the same steps', () => {
    let checked = 0;
    for (const { res, sheet, start } of [...cheap, ...dear]) {
      if (res.frontier.length === 0) continue;
      const likeliest = res.frontier.reduce((a, b) => (b.probability > a.probability ? b : a));
      const cheapest = res.frontier.reduce((a, b) => (b.cost.expected < a.cost.expected ? b : a));
      const states = (p: ParetoPlan) => planStates(data, start, p.steps);
      likeliest.steps.forEach((step, k) => {
        const at = states(likeliest)[k]!;
        const now = stepProbability(data, at, step);
        for (const way of everyWay(step)) {
          if (!stepAvailable(sheet, undefined, way)) continue;
          checked++;
          expect(stepProbability(data, at, way), `likeliest: ${JSON.stringify(step)} against ${JSON.stringify(way)}`).toBeLessThanOrEqual(now * (1 + 1e-9));
        }
      });
      const probs = cheapest.steps.map((s, k) => stepProbability(data, states(cheapest)[k]!, s));
      const costs = cheapest.steps.map((s) => stepCost(sheet, s));
      /** What a run costs on average, from the last step back: c / (chance of everything from here on). */
      const expected = (p: readonly number[], c: readonly number[]): number => {
        let tail = 1, sum = 0;
        for (let k = p.length - 1; k >= 0; k--) { tail *= p[k]!; sum += c[k]! / tail; }
        return sum;
      };
      const best = expected(probs, costs);
      cheapest.steps.forEach((step, k) => {
        for (const way of everyWay(step)) {
          if (!stepAvailable(sheet, undefined, way)) continue;
          const p = stepProbability(data, states(cheapest)[k]!, way);
          if (!(p > 0)) continue;
          checked++;
          const other = expected(probs.map((x, j) => (j === k ? p : x)), costs.map((x, j) => (j === k ? stepCost(sheet, way) : x)));
          expect(other, `cheapest: ${JSON.stringify(step)} against ${JSON.stringify(way)}`).toBeGreaterThanOrEqual(best * (1 - 1e-9));
        }
      });
    }
    expect(checked).toBeGreaterThan(5_000);
  });
});

/** Omens the average-cost plan never plays, and why. */
const NOT_IN_PLAN: Record<string, string> = { OmenofGreaterExaltation: 'measured: slower, and no answer moved (CLAUDE.md, "Decided")' };

describe('the average-cost plan and its omens', () => {
  it('plays every omen the app knows somewhere, but for the ones left out for a reason', () => {
    const missing = new Set(OMENS);
    const cheapOmens = sheetAt(0.5);
    const prices = { ...cheapOmens, currency: { ...cheapOmens.currency, ...Object.fromEntries(CATALYST_TAGS.map((tag) => [catalystKey(tag), 0.01])) } };
    // Jewellery first: catalysts go on nothing else. A craft of one or two modifiers solves in a moment.
    const small = crafts.flatMap((c) => (c.kind === 'item' && c.targets.length <= 2 ? [c] : []));
    const jewels = small.filter((c) => c.item.baseId === 'Rings' || c.item.baseId === 'Amulets');
    for (const craft of [...jewels, ...small.filter((c) => !jewels.includes(c))]) {
      if (missing.size === Object.keys(NOT_IN_PLAN).length) break;
      const m = markovFromItem(data, prices, buildItemState(data, craft.item),
        craft.targets.map((t) => ({ modId: t.modId, minTierIndex: data.mods.get(t.modId)!.tiers.length - t.tierDisplay })),
        { whittling: true, abyssalMark: true, keepRoutes: true, solver: 'policy', maxMillis: 1_500 });
      for (const a of m.routes?.actions ?? []) for (const id of stepOmenIds(pricedStepOf(a))) missing.delete(id);
    }
    expect([...missing]).toEqual(Object.keys(NOT_IN_PLAN));
  }, 60_000);

  const sides = [undefined, 'prefix', 'suffix'] as const;
  const strengths = ['base', 'greater', 'perfect'] as const;
  const target = 'Rings/PerfectEssence_IncreasedCastSpeed';
  const side = (sd: AffixType | undefined) => (sd ? { side: sd } : {});
  const moves = [
    ...sides.flatMap((sd) => strengths.flatMap((strength) => [undefined, 'fire'].map((catalyst) => ({ currency: 'exalt', strength, ...side(sd), ...(catalyst ? { catalyst } : {}) })))),
    ...sides.map((sd) => ({ currency: 'annul', ...side(sd) })), { currency: 'annul', light: true },
    ...sides.flatMap((sd) => [{ currency: 'chaos', ...side(sd) }, ...strengths.map((s) => ({ currency: 'chaos', whittling: true, ...side(sd), ...(s === 'base' ? {} : { strength: s }) }))]),
    ...sides.flatMap((sd) => [undefined, 'blackblooded', 'liege', 'sovereign'].flatMap((boss) => [{}, { ancient: true }].map((grade) => ({ currency: 'desecrate', ...grade, ...(boss ? { boss } : {}), ...side(sd) })))),
    ...sides.flatMap((sd) => [{ currency: 'perfect-essence', target, ...side(sd) }, { currency: 'perfect-essence', target: 'Rings/PerfectEssence_EssenceAbyss', mark: true, ...side(sd) }]),
  ] as unknown as McAction[];

  it('names every omen a move pays for, and no other', () => {
    for (const move of moves) {
      const paid = actionPriceParts(sheetAt(1), move).filter((p) => p.kind === 'omen').map((p) => omenLabel(p.key)).sort();
      const named = orbName(actionLabel(data, move)).omens.filter((o) => o.startsWith('Omen')).sort();
      expect(named, JSON.stringify(move)).toEqual(paid);
    }
  });
});
