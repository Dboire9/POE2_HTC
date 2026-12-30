import { describe, expect, it } from 'vitest';
import type { ItemState } from '../../engine/src/types.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import { SHIPPED_PATCH_DIR, loadPatch } from '../../engine/src/loadPatch.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { desecrationOmenForMod, forgemarkMaterialFor } from '../../engine/src/probability.ts';
import { combinations, permutations } from './combinatorics.ts';
import { withBones } from './boneAdds.ts';
import { withGreaterExaltations } from './doubleExalt.ts';
import { pricesForBase } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { optimizeFromItem } from './fromItem.ts';
import { searchSkeletons } from './leverDp.ts';
import type { RouteTask } from './routeStates.ts';
import { FORGEMARK_ROUTE_MAX_MARKS, searchRoutes } from './routeStates.ts';

// The routes from a held item are searched item by item (routeStates.ts). Here every order is WRITTEN OUT, as the
// planner did until 2026-12-25, and both must name the same routes, odds and costs and count the same plans.

const data = loadPatch(SHIPPED_PATCH_DIR);
// The frozen sheet predates Forgemarks and has no price for them.
const sheet = { ...loadFrozenPrices(), forgemarks: { gold: 1, gold_greater: 3, gold_perfect: 9 } };

/** Every (choice of swaps, order) of `task`, one by one. */
function everyOrder(task: RouteTask): PlanStep[][] {
  const tier = (id: string): number => task.tierOf.get(id) ?? 0;
  const out: PlanStep[][] = [];
  type Victim = string | { readonly side: 'prefix' | 'suffix' };
  const victims = (junk: readonly string[], n: number): Victim[][] => n === 0 ? [[]]
    : [...junk, { side: 'prefix' as const }, { side: 'suffix' as const }].flatMap((head) =>
      victims(junk.filter((j) => j !== head), n - 1).map((tail) => [head, ...tail]));
  for (const opener of task.openers) {
    const left = (ids: readonly string[]): string[] => ids.filter((id) => !opener.adds.includes(id));
    const [rollable, perfect] = [left(task.missingRollable), left(task.missingPerfect)];
    for (const eaten of victims(task.junk, perfect.length)) {
      const perfectUnits = perfect.map((add, i): PlanStep[] => {
        const v = eaten[i]!;
        if (typeof v === 'string') return [{ currency: 'perfect-essence', add, remove: v }];
        const throwaway = { id: `throwaway:${task.missingPerfect.indexOf(add)}`, side: v.side, for: add };
        return [{ currency: 'throwaway', orb: 'exalt', throwaway }, { currency: 'perfect-essence', add, remove: throwaway.id }];
      });
      const junk = task.junk.filter((j) => !eaten.includes(j));
      const forges: (Extract<PlanStep, { currency: 'forgemark' }> | undefined)[] = [undefined];
      for (let k = 1; k <= FORGEMARK_ROUTE_MAX_MARKS; k++) {
        for (const marks of combinations(junk.filter((j) => task.markable.includes(j)), k)) {
          for (const aims of combinations(rollable, k)) {
            forges.push({
              currency: 'forgemark', marks, adds: aims.map((modId) => ({ modId, minTierIndex: tier(modId) })),
              ...(task.material ? { material: task.material } : {}),
            });
          }
        }
      }
      for (const forge of forges) {
        const off = junk.filter((j) => !forge?.marks.includes(j));
        const on = rollable.filter((m) => !forge?.adds.some((a) => a.modId === m));
        for (let c = 0; c <= Math.min(off.length, on.length); c++) {
          for (const gone of combinations(off, c)) {
            for (const come of combinations(on, c).flatMap((m) => permutations(m))) {
              const units: PlanStep[][] = [
                ...perfectUnits, ...(forge ? [[forge]] : []), ...(task.fixed ? [[...task.fixed]] : []),
                ...task.desecrations.map((d) => [d]),
                ...gone.map((remove, i): PlanStep[] => [{ currency: 'chaos', remove, add: come[i]!, minTierIndex: tier(come[i]!) }]),
                ...off.filter((j) => !gone.includes(j)).map((remove): PlanStep[] => [{ currency: 'annul', remove }]),
                ...on.filter((m) => !come.includes(m)).map((add): PlanStep[] => [{ currency: 'exalt', add, minTierIndex: tier(add) }]),
              ];
              for (const order of permutations(units)) out.push([...opener.steps, ...order.flat()]);
            }
          }
        }
      }
    }
  }
  return out;
}

const on = (baseId: string, level: number, rarity: 'magic' | 'rare', prefixes: string[], suffixes: string[], locked: string[] = []): ItemState => {
  const put = (id: string) => ({ modId: `${baseId}/${id}`, tierName: '', ...(locked.includes(id) ? { fractured: true } : {}) });
  return { base: data.bases.get(baseId)!, level, rarity, prefixes: prefixes.map(put), suffixes: suffixes.map(put) };
};

/** A task on `start`: what is not locked comes off, `rolled` / `perfect` / `carved` go on. */
function taskOf(start: ItemState, rolled: string[], more: Partial<RouteTask> & { carved?: string[]; perfect?: string[]; keep?: string[] } = {}): RouteTask {
  const { carved = [], perfect = [], keep = [], ...rest } = more;
  const full = (id: string): string => `${start.base.id}/${id}`;
  return {
    start, junk: [...start.prefixes, ...start.suffixes].filter((m) => !m.fractured && !keep.map(full).includes(m.modId)).map((m) => m.modId),
    missingRollable: rolled.map(full), missingPerfect: perfect.map(full),
    desecrations: carved.map(full).map((add) => {
      const boss = desecrationOmenForMod(resolveMod(data, add));
      return { currency: 'desecrate' as const, add, ...(boss ? { boss } : {}) };
    }),
    tierOf: new Map(rolled.map((id, i) => [full(id), i % 2 ? 0 : Math.max(0, resolveMod(data, full(id)).tiers.length - 3)])),
    openers: [{ steps: [], adds: [] }], markable: [], ...rest,
  };
}
const wand = on('Wands', 82, 'rare', ['IncreasedMana'], ['Intelligence', 'LightRadiusAndManaRegeneration']);

const crafts: Record<string, RouteTask> = {
  'removals and adds': taskOf(wand, ['WandMoreSpellDamage', 'IncreasedCastSpeed']),
  'three adds, two bought as one orb': taskOf(on('Wands', 82, 'rare', [], ['Intelligence']), ['WandMoreSpellDamage', 'IncreasedCastSpeed', 'SpellCriticalStrikeChance']),
  'four adds, at most two of them as one orb': taskOf(on('Wands', 82, 'rare', [], []),
    ['WandMoreSpellDamage', 'IncreasedCastSpeed', 'SpellCriticalStrikeChance', 'IncreasedMana']),
  'a boss Desecration among them': taskOf(on('Daggers', 82, 'rare', ['LocalFireDamage'], ['Dexterity']), ['LocalIncreasedAttackSpeed'],
    { carved: ['Desecrated_DaggerChanceToDoubleProjectiles'] }),
  'a Perfect Essence and what it eats': taskOf(on('Amulets', 82, 'rare', ['IncreasedLife'], ['Strength']), ['BaseSpirit'],
    { perfect: ['PerfectEssence_LocalMaximumQuality'] }),
  'a Forgemark': (() => {
    const t = taskOf(on('Rings', 60, 'rare', ['IncreasedMana'], ['Strength', 'Dexterity']), ['IncreasedLife', 'ColdResistance']);
    return { ...t, markable: t.junk, material: forgemarkMaterialFor(t.start.base.category) };
  })(),
  'a Magic item, opened by a Regal or an Augmentation': (() => {
    const t = taskOf(on('Wands', 82, 'magic', ['WandMoreSpellDamage'], []), ['IncreasedCastSpeed', 'SpellCriticalStrikeChance'], { keep: ['WandMoreSpellDamage'] });
    const [a, b] = t.missingRollable as [string, string];
    const add = (currency: 'augment' | 'regal', id: string): PlanStep => ({ currency, add: id, minTierIndex: t.tierOf.get(id) ?? 0 });
    return {
      ...t, openers: [{ steps: [], adds: [] }, { steps: [add('regal', a)], adds: [a] }, { steps: [add('regal', b)], adds: [b] },
        { steps: [add('augment', a)], adds: [a] }, { steps: [add('augment', a), add('regal', b)], adds: [a, b] }],
    };
  })(),
  'a unit of its own, played once': (() => {
    const t = taskOf(on('Amulets', 82, 'rare', ['IncreasedLife'], ['Strength', 'Dexterity', 'FireResistance'], ['Strength', 'Dexterity']), ['BaseSpirit'], { keep: ['FireResistance'] });
    return { ...t, fixed: [{ currency: 'desecrate', add: 'Amulets/ColdResistance', constrainTo: 'suffix', remove: 'Amulets/FireResistance' }] };
  })(),
};

/** What each of these crafts is there to show, so it must be in a route worth taking or in one that can be played. */
const about: Record<string, PlanStep['currency']> = {
  'removals and adds': 'chaos', 'three adds, two bought as one orb': 'greater-exalt',
  'four adds, at most two of them as one orb': 'greater-exalt', 'a boss Desecration among them': 'desecrate',
  'a Perfect Essence and what it eats': 'throwaway', 'a Forgemark': 'forgemark',
  'a Magic item, opened by a Regal or an Augmentation': 'augment', 'a unit of its own, played once': 'desecrate',
};

describe('the routes from a held item', () => {
  it.each(Object.entries(crafts))('%s: the same as every order written out', (name, task) => {
    const prices = pricesForBase(sheet, task.start.base);
    const orders = withGreaterExaltations(prices, withBones(prices, everyOrder(task)));
    const written = searchSkeletons(data, prices, task.start, orders);
    const shows = orders.filter((steps) => steps.some((step) => step.currency === about[name]));
    expect(searchSkeletons(data, prices, task.start, shows).searched).toBeGreaterThan(0);
    const found = searchRoutes(data, prices, task);
    expect(written.candidates.length).toBeGreaterThan(0);
    expect(found.searched).toBe(written.searched);
    // The old list keeps routes that tie to the last digit; the search keeps one of them.
    const front = (rows: typeof found.candidates): [number, number][] => {
      const out: [number, number][] = [];
      for (const r of rows) if (r.probability > (out.at(-1)?.[1] ?? 0) * (1 + 1e-9)) out.push([r.expected, r.probability]);
      return out;
    };
    const [a, b] = [front(found.candidates), front(written.candidates)];
    expect(a.length).toBe(b.length);
    a.forEach(([cost, odds], i) => {
      expect(cost / b[i]![0]).toBeCloseTo(1, 9);
      expect(odds / b[i]![1]).toBeCloseTo(1, 9);
    });
  });

  it('a full Rare with nothing wanted on it is searched to the end', () => {
    // Written out, this has over 20 million orders: the list alone took 2 GB and the browser with it.
    const full = on('TwoHand_Maces', 81, 'rare', ['LocalFireDamage', 'LocalColdDamage', 'LocalLightningDamage'],
      ['Strength', 'LocalAttributeRequirements', 'GlobalIncreaseMeleeSkillGemLevelWeapon']);
    const r = optimizeFromItem(data, sheet, full,
      ['AftershockChance', 'LocalIncreasedAttackSpeed', 'LocalPhysicalDamagePercent', 'LocalPhysicalDamage'].map((id) => ({ modId: `TwoHand_Maces/${id}` })));
    expect(r.truncated).toBeUndefined();
    expect(r.frontier.length).toBeGreaterThan(0);
    expect(r.plansEvaluated).toBeGreaterThan(20_000_000);
  });

  it('stops at its clock and says so', () => {
    const none = searchRoutes(data, sheet, crafts['removals and adds']!, { maxMillis: 0 });
    expect(none).toEqual({ candidates: [], searched: 0, truncated: true });
  });

  it('the bar only moves forward', () => {
    // A Forgemark leads to more items than the bar's total allows for.
    const at: number[] = [];
    const task = crafts['a Forgemark']!;
    searchRoutes(data, pricesForBase(sheet, task.start.base), task, { onProgress: (done, total) => at.push(done / total) });
    expect(at.at(-1)).toBe(1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(new Set(at).size).toBe(at.length);
  });
});
