import { describe, expect, it } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from '../../engine/src/index.ts';
import { markBoneFloor } from '../../engine/src/bone.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { resolveProblem, type Refuse } from './markovProblem.ts';
import { specOf } from './markovMethod.ts';
import { buildLattice } from './markovLattice.ts';
import type { StateKey } from './markovState.ts';
import { decodeState, holdsAlloy, markSideOf } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// The Mark of the Abyssal Lord (bone.ts): the Essence of the Abyss takes a modifier off and puts the Mark on, and the next
// bone replaces the Mark with one of three modifiers, none under 40% of the item level.
//
// An Amulet with two fractured prefixes, three fractured wanted suffixes and one loose prefix, hunting Spirit at its better
// tier. Only the loose prefix can ever come off, so every step has one outcome but the bone's. A miss leaves a desecrated modifier,
// which the essence is refused on, so the craft begins again on another such item: the cost is worked out by hand.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number, number][], source: Mod['source'] = 'normal', family = id): Mod => ({
  id, source, type, family, tags: [], text: id,
  tiers: tiers.map(([name, ilvl, weight]) => ({ name, ilvl, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M', 'F1', 'F2'], suffixes: ['A', 'B', 'C'] },
    desecrated: { prefixes: ['D1', 'D2', 'D3'], suffixes: [] },
    essence: { prefixes: ['MK', 'AL'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 10, 600], ['s2', 60, 400]]),
    mod('L', 'prefix', [['l1', 1, 2000]]), mod('M', 'prefix', [['m1', 5, 500], ['m2', 50, 1000]]),
    mod('F1', 'prefix', [['f1', 1, 1000]]), mod('F2', 'prefix', [['f2', 1, 1000]]),
    ...['D1', 'D2', 'D3'].map((id) => mod(id, 'prefix', [[id.toLowerCase(), 65, 1000]], 'desecrated')),
    ...['A', 'B', 'C'].map((id) => mod(id, 'suffix', [[`${id.toLowerCase()}1`, 1, 1000]])),
    mod('MK', 'prefix', [['mk1', 72, 0]], 'perfect_essence', 'EssenceAbyss'),
    mod('AL', 'prefix', [['al1', 1, 0]], 'perfect_essence'),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const prices: Prices = {
  currency: { exalt: 5000, annul: 5000, chaos: 5000, desecrate: 10, 'essence:perfect:MK': 3 },
  omens: {},
};
const locked = (id: string): PlacedMod => ({ modId: id, tierName: `${id.toLowerCase()}1`, fractured: true });
const holding = (...loose: PlacedMod[]): ItemState => ({
  base, level: 100, rarity: 'rare', prefixes: [locked('F1'), locked('F2'), ...loose], suffixes: ['A', 'B', 'C'].map(locked),
});
const L: PlacedMod = { modId: 'L', tierName: 'l1' };
const MARK: PlacedMod = { modId: 'MK', tierName: 'mk1' };
const targets: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
/** Another item like the one begun with. */
const AGAIN = 30;
const opts: MarkovOptions = { spare: { prefixes: 2, suffixes: 0 }, tolerance: 1e-9, abyssalMark: true, restartCost: AGAIN };
const solve = (start: ItemState, over: MarkovOptions = {}, sheet = prices) => markovFromItem(data, sheet, start, targets, { ...opts, ...over });
type Solved = ReturnType<typeof solve>;
const plays = (r: Solved): boolean => r.nodes.some((n) => n.action?.currency === 'perfect-essence' && n.action.mark === true);

/** P(Spirit's better tier is among a bone's three): one is desecrated for certain, and 8% of the time each of the others. */
const seen = (spirit: number, others: readonly number[]): number => {
  const all = spirit + others.reduce((a, b) => a + b, 0);
  const amongTwo = spirit / all + others.reduce((sum, w) => sum + (w / all) * (spirit / (all - w)), 0);
  return (400 / spirit) * (0.92 ** 2 * amongTwo + 2 * 0.92 * 0.08 * (spirit / all));
};
/** On the Mark, item level 100: from level 40. Spirit loses its lower tier, M too; L has nothing that high and keeps its best. */
const onMark = seen(400, [2000, 1000]);
const plain = seen(1000, [2000, 1500]);
const [ESSENCE, BONE] = [3, 10];
/** What a try that hits with chance `p` comes to, each miss paying for another item. */
const tries = (one: number, p: number): number => (one + (1 - p) * AGAIN) / p;

function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('the Mark of the Abyssal Lord in the true cost', () => {
  it('costs what the craft costs by hand, and less than a bone on the loose prefix', () => {
    const r = solve(holding(L));
    expect(r.bound).toBe('exact');
    expect(plays(r)).toBe(true);
    expect(r.expectedCost).toBeCloseTo(tries(ESSENCE + BONE, onMark), 6);
    // The floor is what makes the Mark worth its essence.
    expect(solve(holding(L), { abyssalMark: false }).expectedCost).toBeCloseTo(tries(BONE, plain), 6);
    expect(onMark).toBeGreaterThan(plain);
  });

  it('plans on from an item that carries it: the bone, for the bone’s price', () => {
    const r = solve(holding(MARK));
    expect(r.nodes.find((n) => n.isStart)).toMatchObject({ abyssalMark: 'prefix', junkPrefixes: 1, action: { currency: 'desecrate', marked: true } });
    expect(r.expectedCost).toBeCloseTo(tries(BONE, onMark), 6);
  });

  it('puts the three on the Mark’s own side, and the Mark on either: worked out by hand with room on both', () => {
    // The essence takes the loose prefix, and the Mark lands on either side as often. From the prefixes the bone can give Spirit;
    // from the suffixes it never does, so there the craft begins again and the bone is saved.
    const two = { ...holding(L), suffixes: [locked('A'), locked('B')] };
    const o = { ...opts, spare: { prefixes: 2, suffixes: 1 } };
    const r = markovFromItem(data, prices, two, targets.slice(0, 3), { ...o, replay: { runs: 6_000, seed: 3 } });
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBeCloseTo(tries(ESSENCE + BONE / 2, onMark / 2), 6);
    expect(Math.abs(played(r.replay).meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
  });

  it('agrees with its replay on real items', () => {
    for (const seed of [3, 4]) {
      const r = solve(holding(L), { replay: { runs: 6_000, seed } });
      const rp = played(r.replay);
      expect(rp.movesPerCraft['perfect-essence'] ?? 0).toBeGreaterThan(0);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
    }
  });

  it('is played only where the caller asks, the essence has a price and the item is high enough', () => {
    expect(plays(solve(holding(L), { abyssalMark: false }))).toBe(false);
    const { 'essence:perfect:MK': _, ...rest } = prices.currency;
    expect(plays(solve(holding(L), {}, { ...prices, currency: rest }))).toBe(false);
    expect(plays(solve({ ...holding(L), level: 71 }))).toBe(false);
  });

  it('is not played beside another crafted modifier: an item holds one', () => {
    const crafted = holding(L);
    const r = solve({ ...crafted, prefixes: [locked('F1'), locked('AL'), L] });
    expect(plays(r)).toBe(false);
  });
});

describe('the moves around the Mark', () => {
  /** The compiled moves of one item, by what they do. */
  const at = (start: ItemState, want = targets, sheet = prices, then?: (key: StateKey) => boolean) => {
    const fail: Refuse = (reason) => { throw new Error(reason); };
    const p = resolveProblem(data, sheet, start, want, opts, boneRole(data, sheet, start, want, undefined), fail);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, fail);
    if ('answer' in l) throw new Error('no lattice');
    const i = then ? l.allStates.findIndex(then) : l.idxOfState.get(p.restartKey)!;
    return l.compiled[i]!.map((c) => ({
      action: c.def.action,
      to: [...c.to.map((t, k) => [l.allStates[t]!, c.prob[k]!] as const), ...(c.selfProb > 0 ? [[l.allStates[i]!, c.selfProb] as const] : [])],
    }));
  };
  const open: ItemState = { base, level: 100, rarity: 'rare', prefixes: [L], suffixes: [locked('A')] };

  it('puts the Mark on either side with room, as often', () => {
    const essence = at(open).find((d) => d.action.currency === 'perfect-essence' && d.action.mark === true && !d.action.side)!;
    const sides = { prefix: 0, suffix: 0 };
    for (const [key, p] of essence.to) sides[markSideOf(decodeState(key))!] += p;
    expect(sides.prefix).toBeCloseTo(0.5, 12);
    expect(sides.suffix).toBeCloseTo(0.5, 12);
  });

  it('offers a marked item the bone or starting over, never an orb that would leave the Mark on', () => {
    expect(at({ ...open, prefixes: [L, MARK] }).map((d) => d.action)).toEqual([{ currency: 'desecrate', marked: true }, { currency: 'restart', cost: AGAIN }]);
  });

  it('is never put on an item that holds a desecrated modifier, even one it would surely take off', () => {
    const carved: PlacedMod = { modId: 'D1', tierName: 'd1', desecrated: true };
    const marks = (prefixes: PlacedMod[], omens = {}): boolean =>
      at({ ...open, prefixes }, targets, { ...prices, omens: { ...prices.omens, ...omens } }).some((d) => d.action.currency === 'perfect-essence' && d.action.mark === true);
    const crystallisation = { omen_dextral_crystallisation: 1, omen_sinistral_crystallisation: 1 };
    expect(marks([L], crystallisation)).toBe(true);
    expect(marks([L, carved], crystallisation)).toBe(false);
    expect(marks([carved])).toBe(false);
    expect(marks([carved], crystallisation)).toBe(false);
  });

  it('nor where a wanted crafted modifier could stay: an item holds one', () => {
    const crafted: PlacedMod = { modId: 'AL', tierName: 'al1' };
    const want = [...targets, { modId: 'AL' }];
    const sheet = { ...prices, currency: { ...prices.currency, 'essence:perfect:AL': 1 } };
    const offers = (...prefixes: PlacedMod[]): boolean => at({ ...open, prefixes }, want, sheet).some((d) => d.action.currency === 'perfect-essence' && d.action.mark === true);
    expect(offers(L)).toBe(true);
    expect(offers(L, crafted)).toBe(false);
    // Nor where it is the one that would surely go: the game looks at the item before anything comes off.
    expect(offers(crafted)).toBe(false);
  });

  it('picks the Mark’s side before what comes off: a full side is as likely as the open one', () => {
    // Three loose prefixes and one loose suffix. On the prefixes, one of those three goes; on the suffixes, any of the four.
    const full: ItemState = { ...open, prefixes: [L, { modId: 'M', tierName: 'm1' }, { modId: 'F1', tierName: 'f1' }], suffixes: [{ modId: 'B', tierName: 'b1' }, locked('A')] };
    const to = (side?: 'prefix' | 'suffix') => {
      const sheet = { ...prices, omens: { OmenofSinistralCrystallisation: 1, OmenofDextralCrystallisation: 1 } };
      const essence = at(full, [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }], sheet).find((d) => d.action.currency === 'perfect-essence' && d.action.mark === true && d.action.side === side)!;
      const sum = { prefix: 0, suffix: 0, kept: 0 };
      for (const [key, p] of essence.to) {
        const s = decodeState(key);
        sum[markSideOf(s)!] += p;
        if (markSideOf(s) === 'suffix' && s.jp === 3) sum.kept += p;
      }
      return sum;
    };
    expect(to()).toMatchObject({ prefix: expect.closeTo(0.5, 12), suffix: expect.closeTo(0.5, 12), kept: expect.closeTo(0.125, 12) });
    // The omen for suffixes: with the prefixes full the game refuses the Mark there, and it lands on a suffix on another try.
    expect(to('suffix')).toMatchObject({ prefix: 0, suffix: expect.closeTo(1, 12), kept: expect.closeTo(1, 12) });
    // The omen for prefixes takes one of those, and the Mark lands on either side.
    expect(to('prefix')).toMatchObject({ prefix: expect.closeTo(0.5, 12), suffix: expect.closeTo(0.5, 12), kept: 0 });
  });

  it('is refused on what an Alloy left, and not on a plain modifier in the same place', () => {
    const sheet = { ...prices, currency: { ...prices.currency, 'essence:perfect:AL': 1 } };
    const carved: PlacedMod = { modId: 'D1', tierName: 'd1', desecrated: true };
    // Two prefixes locked and one suffix, so the loop plays on the prefixes.
    const loop = (loose: PlacedMod): ItemState => ({ ...holding(loose), suffixes: [locked('A')] });
    const want = targets.slice(0, 2);
    const alloy = at(loop(carved), want, sheet).find((d) => d.action.currency === 'perfect-essence' && d.action.remover === true)!;
    const [left] = alloy.to[0]!;
    expect(holdsAlloy(decodeState(left))).toBe(true);
    const moves = at(loop(carved), want, sheet, (k) => k === left).map((d) => d.action);
    expect(moves.some((a) => a.currency === 'perfect-essence')).toBe(false);
    expect(moves.some((a) => a.currency === 'annul')).toBe(true);
    expect(at(loop(L), want, sheet).some((d) => d.action.currency === 'perfect-essence' && d.action.mark === true)).toBe(true);
    // And once it is off, nothing of it is remembered.
    const after = at(loop(carved), want, sheet, (k) => k === left).find((d) => d.action.currency === 'annul')!;
    expect(after.to.every(([k]) => !holdsAlloy(decodeState(k)))).toBe(true);
  });

  it('goes by the names a rule gives it in Check my method', () => {
    const table = { positions: [['SP']], slotMasks: [1] };
    expect(specOf(table, { currency: 'desecrate', marked: true })).toEqual({ currency: 'desecrate' });
    expect(specOf(table, { currency: 'perfect-essence', target: 'MK', mark: true })).toEqual({ currency: 'abyss' });
  });

  it('starts at 40% of the item level', () => {
    expect(markBoneFloor(80)).toBeCloseTo(32, 12);
  });
});

// The app solves gear with the Omen of Whittling too, whose plan remembers the levels on the item (markovWhittled.ts).
describe('the Mark on the shipped data, beside the Omen of Whittling', () => {
  const shipped = loadShippedPatch(SHIPPED_PATCH_DIR);
  const frozen = loadFrozenPrices();
  const id = (x: string): string => `Sceptres/${x}`;
  const sheet: Prices = { ...frozen, currency: {
    ...frozen.currency, [`essence:perfect:${id('PerfectEssence_EssenceAbyss')}`]: 15, [`essence:perfect:${id('PerfectEssence_SoulCore')}`]: 15,
  } };
  // The sceptre another planner made for less than this one did (TODO 52), whose last modifier is itself a crafted one: the
  // Mark has to be gone before it lands.
  it('makes a sceptre cheaper, and agrees with its replay', () => {
    const white: ItemState = { base: shipped.bases.get('Sceptres')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
    const want = ([['IncreasedMana', 1], ['LocalIncreasedSpiritPercent', 4], ['LocalIncreasedSpiritAndMana', 4], ['PerfectEssence_SoulCore', 1]] as const)
      .map(([x, tier]): TierTarget => ({ modId: id(x), minTierIndex: shipped.mods.get(id(x))!.tiers.length - tier }));
    const o: MarkovOptions = { spare: { prefixes: 0, suffixes: 2 }, restartCost: 350, whittling: true, abyssalMark: true };
    const r = markovFromItem(shipped, sheet, white, want, { ...o, replay: { runs: 1_500, seed: 5 } });
    const without = markovFromItem(shipped, sheet, white, want, { ...o, abyssalMark: false });
    const rp = played(r.replay);
    expect([r.bound, without.bound]).toEqual(['exact', 'exact']);
    expect(plays(r)).toBe(true);
    expect(r.expectedCost).toBeLessThan(without.expectedCost * 0.9);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(4 * rp.stdErr);
  }, 300_000);

  // The plan that remembers levels has to take the Mark off before it writes down what the bone put on. Left on, the item held
  // one modifier too many, no such plan was cheaper, and the craft quietly lost the omen (667 ex against 609 at these prices).
  it('leaves room for the Omen of Whittling, both in one plan', () => {
    const boots = (x: string): string => `Boots_str/${x}`;
    const cheap: Prices = { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 1 }, currency: {
      ...frozen.currency, [`essence:perfect:${boots('PerfectEssence_EssenceAbyss')}`]: 1,
    } };
    const white: ItemState = { base: shipped.bases.get('Boots_str')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
    const want = ([['IncreasedLife', 2], ['MovementVelocity', 1]] as const)
      .map(([x, tier]): TierTarget => ({ modId: boots(x), minTierIndex: shipped.mods.get(boots(x))!.tiers.length - tier }));
    const r = markovFromItem(shipped, cheap, white, want, {
      spare: { prefixes: 3, suffixes: 3 }, restartCost: 50, solver: 'policy', heuristicSeed: true, whittling: true, abyssalMark: true, replay: { runs: 4_000, seed: 5 },
    });
    expect(plays(r)).toBe(true);
    expect(r.whittled).toBeDefined();
    expect(r.expectedCost).toBeLessThan(r.whittled!.without * 0.95);
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(4 * rp.stdErr);
  }, 300_000);
});
