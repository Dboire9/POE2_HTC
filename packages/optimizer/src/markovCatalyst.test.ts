import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { CATALYSING_OMEN, CATALYSTS_TO_FULL, allowsStep, pricesForBase, stepCost, stepIsPriced, stepPriceParts } from './cost.ts';
import { createActionSpace } from './markovActions.ts';
import { CATALYST_TAGS, CATALYST_TIMES, usefulTags } from './markovCatalyst.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { bestValues, checkWith, methodCraft, methodPlayer, specOf, type Method, type MoveSpec } from './markovMethod.ts';
import { methodFromBest } from './markovMethodPrefill.ts';
import { resolveProblem } from './markovProblem.ts';
import { resolveSiblings } from './markovSiblings.ts';
import { markovUses } from './markovUses.ts';
import type { McState, McTarget } from './markovState.ts';
import { FLAG_NONE, bit, decodeState, has, sideIndexOf } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// A and B are wanted: rare among heavy junk, and tagged. J2 (prefix) shares A's tag, so a catalyst helps it too. S is a
// second modifier of A's family: a roll of it takes A's place.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number, number][], tags: string[] = [], family = id): Mod => ({
  id, source: 'normal', type, family, tags, text: id,
  tiers: tiers.map(([name, weight, ilvl]) => ({ name, ilvl, weight, ranges: [] })),
});
const baseOf = (category: string): ItemBase => ({
  id: 'X', name: 'X', category,
  pools: {
    normal: { prefixes: ['A', 'S', 'J1', 'J2', 'J3', 'J4'], suffixes: ['B', 'C', 'K1', 'K2', 'K3', 'K4'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
});
const base = baseOf('Amulets');
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('A', 'prefix', [['a1', 6, 1], ['a2', 2, 60]], ['life']), mod('S', 'prefix', [['s', 3, 1]], ['life'], 'A'),
    mod('B', 'suffix', [['b1', 2, 1]], ['minion']), mod('C', 'suffix', [['c1', 2, 1]], ['speed']),
    mod('J2', 'prefix', [['j', 20, 1], ['jj', 5, 50]], ['life']),
    ...['J1', 'J3', 'J4'].map((id) => mod(id, 'prefix', [['j', 30, 1]])),
    ...['K1', 'K2', 'K3', 'K4'].map((id) => mod(id, 'suffix', [['k', 25, 1]])),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const currency = {
  transmute: 1, augment: 1, regal: 1, alchemy: 4, exalt: 10, exalt_perfect: 30, annul: 40, chaos: 60,
  catalyst_life: 0.2, catalyst_minion: 0.2, catalyst_speed: 0.2,
};
const prices: Prices = { currency, omens: { [CATALYSING_OMEN]: 1 } };
/** …with the omens that send an Exalt to one side. */
const sided: Prices = { ...prices, omens: { ...prices.omens, OmenofSinistralExaltation: 2, OmenofDextralExaltation: 2 } };
const without = (key: string): Prices =>
  ({ ...prices, currency: Object.fromEntries(Object.entries(currency).filter(([k]) => k !== key)) });
const targets: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }];
const held: ItemState = { base, level: 82, rarity: 'rare', prefixes: [{ modId: 'J1', tierName: 'j' }], suffixes: [{ modId: 'K1', tierName: 'k' }] };
const white: ItemState = { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };

const position = (id: string, minIndex = 0): McTarget =>
  ({ type: data.mods.get(id)!.type, mods: [{ mod: data.mods.get(id)!, minIndex }], fractured: false });
const list = [position('A', 1), position('B')];
const rare = (o: Partial<McState> = {}): McState => ({ present: 0, blocked: 0, jp: 0, js: 0, flagged: FLAG_NONE, rarity: 'rare', ...o });
const spaceOf = (times = 4, junkFamilies = false, sheet = prices) => createActionSpace({
  data, prices: sheet, level: 82, pools: base.pools, list, side: sideIndexOf(list), desecratable: false, bossTargetable: false, junkFamilies,
  siblings: resolveSiblings(data, base.pools, list, false), catalysts: { tags: ['life', 'minion'], times, slotMasks: [0b01, 0b10] },
});
const exalts = (s: McState, times?: number, junkFamilies?: boolean, sheet?: Prices) => spaceOf(times, junkFamilies, sheet).actionsOf(s)
  .flatMap((d) => (d.action.currency === 'exalt' ? [{ ...d, action: d.action }] : []));

describe('the odds of an Exalt with catalysts', () => {
  it('are a count of the open pool with the tagged modifiers weighing more', () => {
    // A side omen beside it leaves that side's modifiers alone; A is a prefix with the life tag, B a suffix with minion's.
    for (const [strength, floor] of [['base', 0], ['perfect', 50]] as const) {
      for (const [tag, side] of [['life', undefined], ['minion', undefined], ['life', 'prefix'], ['minion', 'suffix']] as const) {
        const def = exalts(rare(), 4, false, sided)
          // Where no suffix has a tier the Perfect orb leaves out, the two orbs are one move under two names.
          .find((d) => [d.action, ...(d.aliases ?? [])].some((a) => a.currency === 'exalt' && a.catalyst === tag && a.strength === strength && a.side === side))!;
        let all = 0; let hitA = 0; let below = 0; let hitB = 0;
        for (const id of [...(side === 'suffix' ? [] : base.pools.normal.prefixes), ...(side === 'prefix' ? [] : base.pools.normal.suffixes)]) {
          const m = data.mods.get(id)!;
          // An orb's floor leaves a modifier with nothing above it at its best tier (`floorFor`, pool.ts).
          const reach = m.tiers.filter((t) => t.ilvl >= floor);
          for (const t of reach.length > 0 ? reach : m.tiers.slice(-1)) {
            const w = t.weight * (m.tags.includes(tag) ? 4 : 1);
            all += w;
            if (id === 'A' && t.name === 'a2') hitA += w; else if (m.family === 'A') below += w;
            if (id === 'B') hitB += w;
          }
        }
        let gotA = 0; let gotBelow = 0; let gotB = 0; let sum = 0;
        for (const [k, p] of def.dist) {
          const s = decodeState(k);
          sum += p;
          if (has(s.present, 0)) gotA += p;
          if (has(s.blocked, 0)) gotBelow += p;
          if (has(s.present, 1)) gotB += p;
        }
        expect(sum).toBeCloseTo(1, 12);
        expect(gotA).toBeCloseTo(hitA / all, 12);
        expect(gotBelow).toBeCloseTo(below / all, 12);
        expect(gotB).toBeCloseTo(hitB / all, 12);
      }
    }
  });

  it('at once the weight are a plain Exalt’s, junk on the item included', () => {
    // Folded: the same outcomes at a higher price are the plain Exalt's other spelling, never a move of their own.
    for (const s of [rare(), rare({ jp: 2, js: 1 })]) {
      const offered = exalts(s, 1, true);
      expect(offered.some((d) => d.action.catalyst !== undefined)).toBe(false);
      expect(offered.flatMap((d) => d.aliases ?? []).filter((a) => a.currency === 'exalt' && a.catalyst !== undefined)).toHaveLength(4);
    }
  });

  it('are offered only for a modifier still missing', () => {
    const tags = (s: McState) => new Set(exalts(s).flatMap((d) => (d.action.catalyst ? [d.action.catalyst] : [])));
    expect(tags(rare())).toEqual(new Set(['life', 'minion']));
    expect(tags(rare({ present: bit(0) }))).toEqual(new Set(['minion']));
    expect(tags(rare({ blocked: bit(1) }))).toEqual(new Set(['life']));
    // …with room to land: a full side takes nothing, and the tag would only make something unwanted likelier.
    expect(tags(rare({ jp: 3 }))).toEqual(new Set(['minion']));
  });

  it('come with a side omen for a modifier wanted on that side, while the other side has room', () => {
    // Folded ones included: a move no better than another is still work.
    const both = (s: McState, sheet = sided) => new Set(exalts(s, 4, false, sheet)
      .flatMap((d) => [d.action, ...(d.aliases ?? [])])
      .flatMap((a) => (a.currency === 'exalt' && a.catalyst && a.side ? [`${a.catalyst} ${a.side}`] : [])));
    expect(both(rare())).toEqual(new Set(['life prefix', 'minion suffix']));
    expect(both(rare({ present: bit(0) }))).toEqual(new Set(['minion suffix']));
    expect(both(rare({ js: 3 }))).toEqual(new Set()); // only prefixes can land: the omen would change nothing
    expect(both(rare(), prices)).toEqual(new Set()); // the side omens have no price
  });
});

describe('the tags worth a catalyst', () => {
  const room = { prefix: true, suffix: true };
  it('leave out one whose slot another choice already fills', () => {
    const either = [0b11]; // A or B
    expect(usefulTags(['life', 'minion'], list, either, 0, 0, room)).toEqual(['life', 'minion']);
    expect(usefulTags(['life', 'minion'], list, either, bit(0), 0, room)).toEqual([]);
    // The first choice's family is taken below its tier: the other still fills the slot.
    expect(usefulTags(['life', 'minion'], list, either, 0, bit(0), room)).toEqual(['minion']);
  });

  it('leave out one with no room to land', () => {
    expect(usefulTags(['life', 'minion'], list, [0b01, 0b10], 0, 0, { prefix: false, suffix: true })).toEqual(['minion']);
    expect(usefulTags(['life', 'minion'], list, [0b01, 0b10], 0, 0, { prefix: true, suffix: false })).toEqual(['life']);
  });
});

describe('what an Exalt with catalysts costs', () => {
  const step = { currency: 'exalt', tier: 'perfect', catalyst: 'life' } as const;

  it('takes about 13.6 catalysts to reach 20% at 1 or 2% each', () => {
    // Played out: even odds of 1 or 2, until 20 is reached.
    const chance = new Map([[0, 1]]);
    let mean = 0;
    for (let q = 0; q < 20; q++) {
      const p = chance.get(q) ?? 0;
      mean += p;
      for (const d of [1, 2]) chance.set(q + d, (chance.get(q + d) ?? 0) + p / 2);
    }
    expect(CATALYSTS_TO_FULL).toBeCloseTo(mean, 12);
    expect(CATALYSTS_TO_FULL).toBeCloseTo(13.56, 2);
  });

  it('is the orb, the omen and the catalysts, line by line and in total', () => {
    expect(stepCost(prices, step)).toBeCloseTo(30 + 1 + 0.2 * CATALYSTS_TO_FULL, 12);
    const parts = stepPriceParts(prices, step);
    expect(parts.map((p) => p.key)).toEqual(['exalt_perfect', CATALYSING_OMEN, 'catalyst_life']);
    expect(parts.reduce((s, p) => s + p.price * (p.count ?? 1), 0)).toBeCloseTo(stepCost(prices, step), 12);
  });
});

it('beside a side omen pays for both omens, and needs both', () => {
  const step = { currency: 'exalt', tier: 'perfect', catalyst: 'life', constrainTo: 'prefix' } as const;
  expect(stepCost(sided, step)).toBeCloseTo(30 + 1 + 2 + 0.2 * CATALYSTS_TO_FULL, 12);
  expect(stepPriceParts(sided, step).map((p) => p.key)).toEqual(['exalt_perfect', CATALYSING_OMEN, 'OmenofSinistralExaltation', 'catalyst_life']);
  expect(stepIsPriced(sided, step)).toBe(true);
  expect(stepIsPriced(prices, step)).toBe(false);
  for (const key of [CATALYSING_OMEN, 'OmenofSinistralExaltation']) expect(allowsStep({ excluded: new Set([key]) }, step), key).toBe(false);
});

it('is a step only where the omen and the catalyst are both priced, and neither is left out', () => {
  const step = { currency: 'exalt', tier: 'perfect', catalyst: 'life' } as const;
  expect(stepIsPriced(prices, step)).toBe(true);
  expect(stepIsPriced(without('catalyst_life'), step)).toBe(false);
  expect(stepIsPriced({ ...prices, omens: {} }, step)).toBe(false);
  expect(allowsStep({ excluded: new Set(['catalyst_minion']) }, step)).toBe(true);
  for (const key of ['catalyst_life', CATALYSING_OMEN, 'exalt_perfect']) expect(allowsStep({ excluded: new Set([key]) }, step), key).toBe(false);
});

describe('the true cost with catalysts', () => {
  const solve = (start: ItemState, sheet = prices, opts: MarkovOptions = {}) =>
    markovFromItem(data, sheet, start, targets, { solver: 'policy', ...(start === white ? { restartCost: 1 } : {}), ...opts });
  const plays = (r: ReturnType<typeof solve>): string[] =>
    [...new Set([...r.policy.values()].flatMap((a) => (a.currency === 'exalt' && a.catalyst ? [a.catalyst] : [])))].sort();

  it('is lower where a wanted modifier is rare, and says which catalysts', () => {
    for (const start of [held, white]) {
      const plain = solve(start, prices, { catalysts: false });
      const boosted = solve(start);
      expect(boosted.bound).toBe('exact');
      expect(plays(plain)).toEqual([]);
      expect(plays(boosted).length).toBeGreaterThan(0);
      expect(boosted.expectedCost).toBeLessThan(plain.expectedCost * 0.97);
    }
  });

  it('is what playing the plan on real items costs', () => {
    for (const start of [held, white]) {
      const r = solve(start, prices, { replay: { runs: 1_500, seed: 5 } });
      if (!r.replay?.ok) throw new Error(r.replay?.reason ?? 'not replayed');
      expect(r.replay.spendByMove.some((m) => m.action.currency === 'exalt' && m.action.catalyst !== undefined)).toBe(true);
      expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
    }
  });

  it('uses both omens on one Exalt where that is cheaper, and costs what playing it costs', () => {
    const playsBoth = (r: ReturnType<typeof solve>) => [...r.policy.values()].some((a) => a.currency === 'exalt' && a.catalyst !== undefined && a.side !== undefined);
    const alone = solve(held, sided, { catalysts: false });
    const r = solve(held, sided, { replay: { runs: 3_000, seed: 5 } });
    expect(playsBoth(r)).toBe(true);
    expect(r.expectedCost).toBeLessThan(Math.min(alone.expectedCost, solve(held).expectedCost));
    if (!r.replay?.ok) throw new Error(r.replay?.reason ?? 'not replayed');
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
  });

  it('counts every catalyst the plan spends', () => {
    const r = solve(white, prices, { keepRoutes: true, solver: 'policy' });
    const uses = markovUses(r.routes!, pricesForBase(prices, base))!;
    expect(uses.expectedCost).toBeCloseTo(r.expectedCost, 4);
    const count = (test: (key: string) => boolean): number => uses.uses.filter((u) => test(u.key)).reduce((s, u) => s + u.count, 0);
    expect(count((k) => k.startsWith('catalyst_'))).toBeCloseTo(count((k) => k === CATALYSING_OMEN) * CATALYSTS_TO_FULL, 6);
  });

  it('is one figure at both solvers', () => {
    // Sweeps climb towards the figure and stop short of it: 18,416.5 at the default tolerance, 18,419.6839 settled.
    expect(solve(held, prices, { solver: 'value', tolerance: 1e-7 }).expectedCost).toBeCloseTo(solve(held).expectedCost, 3);
  });

  it('never plays one the sheet does not price, the player does not have, or the base does not take', () => {
    expect(plays(solve(held, without('catalyst_life')))).not.toContain('life');
    expect(plays(solve(held, { ...prices, omens: {} }))).toEqual([]);
    expect(plays(solve(held, prices, { policy: { excluded: new Set(['catalyst_minion']) } }))).not.toContain('minion');
    expect(plays(solve(held, prices, { policy: { excluded: new Set([CATALYSING_OMEN]) } }))).toEqual([]);
    for (const category of ['Belts', 'Wands']) expect(plays(solve({ ...held, base: baseOf(category) }))).toEqual([]);
    expect(plays(solve({ ...held, base: baseOf('Rings') })).length).toBeGreaterThan(0);
  });

  it('keeps two alternatives apart when a catalyst helps only one', () => {
    // B and C weigh the same, so without catalysts either stands for the other.
    const either: TierTarget[] = [{ modId: 'B', slot: 0 }, { modId: 'C', slot: 0 }];
    const classes = (sheet: Prices): number[][] => {
      const p = resolveProblem(data, sheet, held, either, {}, boneRole(data, sheet, held, either), (reason) => ({ answer: { reason } as never }));
      if ('answer' in p) throw new Error('refused');
      return p.classes;
    };
    expect(classes({ ...prices, omens: {} })).toEqual([[0, 1]]);
    expect(classes(prices)).toEqual([]);
  });
});

it('a rule names one by its catalyst', () => {
  const table = { positions: [['A'], ['B']], slotMasks: [1, 2] };
  expect(specOf(table, { currency: 'exalt', strength: 'perfect', catalyst: 'life' })).toEqual({ currency: 'exalt', strength: 'perfect', catalyst: 'life' });
  expect(specOf(table, { currency: 'exalt', strength: 'perfect', side: 'prefix' })).toEqual({ currency: 'exalt', strength: 'perfect', side: 'prefix' });
});

it('covers all 13 catalysts, at the lower of the two reported boosts', () => {
  expect(new Set(CATALYST_TAGS).size).toBe(13);
  expect(CATALYST_TIMES).toBe(4);
});

describe('a player’s rules and catalysts', () => {
  const opts: MarkovOptions = { tolerance: 1e-9, solver: 'policy', keepRoutes: true, restartCost: 5 };
  const setup = (wanted: readonly TierTarget[], how: MarkovOptions) => {
    const r = markovFromItem(data, prices, white, wanted, how);
    const craft = methodCraft(data, prices, white, wanted, how);
    if ('refused' in craft) throw new Error(craft.refused);
    const best = bestValues(craft, { routes: r.routes!, bound: r.bound });
    if ('refused' in best) throw new Error(best.refused);
    return { r, pl: methodPlayer(craft, best.V) };
  };
  const { r, pl } = setup(targets, opts);
  const plain: MoveSpec = { currency: 'exalt', strength: 'base' };
  /** Up to Rare, `add` into every free place, and start over on a full item that misses. */
  const adding = (add: MoveSpec): Method => ({
    rules: [
      { when: [{ kind: 'rarity', is: 'normal' }], move: { currency: 'transmute', strength: 'base' } },
      { when: [{ kind: 'rarity', is: 'magic' }], move: { currency: 'regal', strength: 'base' } },
      { when: [{ kind: 'slot', slot: 0, is: 'missing' }, { kind: 'open', side: 'prefix', op: '>=', n: 1 }], move: add },
      { when: [{ kind: 'slot', slot: 0, is: 'present' }, { kind: 'open', side: 'suffix', op: '>=', n: 1 }], move: plain },
    ],
    otherwise: { currency: 'restart' },
  });

  it('a plain Exalt where the best plan puts catalysts on first is a loss like any other', () => {
    expect([...r.routes!.actions].some((a) => a.currency === 'exalt' && a.catalyst !== undefined)).toBe(true);
    const c = checkWith(pl, 'exact', adding(plain));
    if (!c.ok) throw new Error(JSON.stringify(c.stop));
    expect(c.losses.some((l) => l.best.currency === 'exalt' && l.best.catalyst !== undefined && l.move.currency === 'exalt')).toBe(true);
    expect(c.losses.reduce((t, l) => t + l.loss, 0) / c.gap!).toBeCloseTo(1, 9);
  });

  it('can put them on: the best plan written whole costs the best plan, and a player’s own way costs what it plays out at', () => {
    const pre = methodFromBest(pl);
    expect(pre.faithful).toBe(true);
    expect(pre.method.rules.some((x) => x.move.currency === 'exalt' && x.move.catalyst !== undefined)).toBe(true);
    const whole = checkWith(pl, 'exact', pre.method);
    expect(whole.ok && Math.abs(whole.cost - r.expectedCost) / r.expectedCost).toBeLessThan(1e-9);
    // One modifier wanted and the rest free, so a craft is a few dozen moves.
    const one = setup(targets.slice(0, 1), { ...opts, spare: { prefixes: 2, suffixes: 3 } });
    const own = adding({ ...plain, catalyst: 'life' });
    const c = checkWith(one.pl, 'exact', { ...own, rules: own.rules.slice(0, 3) }, { replay: { runs: 2_000, seed: 5 } });
    if (!c.ok || !c.replay?.ok) throw new Error('not checked');
    expect([...c.table.actions].some((a) => a.currency === 'exalt' && a.catalyst === 'life')).toBe(true);
    expect(Math.abs(c.replay.meanCost - c.cost)).toBeLessThan(3 * c.replay.stdErr);
    expect(c.replay.stdErr / c.cost).toBeLessThan(0.05);
  });

  it('are refused where they help nothing that is still wanted', () => {
    const c = checkWith(pl, 'exact', { ...adding(plain), rules: adding(plain).rules.map((x, i) => (i === 3 ? { ...x, move: { ...plain, catalyst: 'life' } } : x)) });
    expect(c).toMatchObject({ ok: false, stop: { kind: 'not-possible', rule: 3, why: 'catalyst-no-use' } });
  });
});
