import { describe, it, expect, vi } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { McAction } from './markovActions.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { buildLattice } from './markovLattice.ts';
import type { Banded } from './markovLevels.ts';
import { bandedKey, canonBands, createLevels, cutsOf, levelsOf, readBands } from './markovLevels.ts';
import { keyOfItem } from './markovLocate.ts';
import { FLAG_JUNK_PREFIX, FLAG_NONE, classifyStart, decodeState, encodeState, flagTarget, type McTarget } from './markovState.ts';
import { resolveProblem } from './markovProblem.ts';
import { solveLattice } from './markovSolve.ts';
import { permutationClasses } from './markovSymmetry.ts';
import type { WhittledOptions } from './markovWhittled.ts';
import { bestCase, secondPass, whittledLattice } from './markovWhittled.ts';
import { ceilingChoices, levelDistOf, lowestOdds, whittles, type LevelDist } from './markovWhittling.ts';

/**
 * The Omen of Whittling in the true expected cost (TODO 12b): "your next Chaos Orb will remove the lowest
 * level modifier", played by a second pass whose states remember the level band of what is unwanted (markovWhittled.ts).
 */

const at = (...pairs: [number, number][]): LevelDist => levelDistOf(pairs)!;
const sum = (xs: Iterable<number>): number => { let s = 0; for (const x of xs) s += x; return s; };

describe('lowestOdds — which mod is lowest, by order statistics', () => {
  it('takes a unique lowest for certain', () => {
    expect(lowestOdds([{ dist: at([10, 1]), count: 1 }, { dist: at([20, 1]), count: 1 }])).toEqual([1, 0]);
  });

  it('splits a tie evenly — two mods at one level are half each, three a third', () => {
    const [a, b] = lowestOdds([{ dist: at([10, 1]), count: 1 }, { dist: at([10, 1]), count: 1 }]);
    expect(a).toBeCloseTo(0.5, 15);
    expect(b).toBeCloseTo(0.5, 15);
    // A group of three interchangeable mods: each a third, the group the whole.
    const [each] = lowestOdds([{ dist: at([10, 1]), count: 3 }]);
    expect(each).toBeCloseTo(1 / 3, 15);
  });

  /**
   * A at 10 or 20 evenly, B at 20: A is lowest outright half the time; the other half they tie and A
   * takes half of it. So A 0.5 + 0.5·0.5 = 0.75, B 0.25.
   */
  it('mixes outright wins and ties as the levels fall', () => {
    const [a, b] = lowestOdds([{ dist: at([10, 1], [20, 1]), count: 1 }, { dist: at([20, 1]), count: 1 }]);
    expect(a).toBeCloseTo(0.75, 15);
    expect(b).toBeCloseTo(0.25, 15);
  });

  /**
   * Three mods by hand. A ∈ {10, 30} evenly, B = 20, C ∈ {20, 30} evenly.
   *   A = 10 (½): A outright.
   *   A = 30 (½): B = 20 is lowest, tied with C when C = 20 (½) — B ¾ of it, C ¼.
   * So A ½, B ½·¾ = 3/8, C ½·¼ = 1/8.
   */
  it('gets a three-mod case with a tie right by hand', () => {
    const odds = lowestOdds([
      { dist: at([10, 1], [30, 1]), count: 1 }, { dist: at([20, 1]), count: 1 }, { dist: at([20, 1], [30, 1]), count: 1 },
    ]);
    expect(odds[0]).toBeCloseTo(1 / 2, 15);
    expect(odds[1]).toBeCloseTo(3 / 8, 15);
    expect(odds[2]).toBeCloseTo(1 / 8, 15);
  });

  it('sums to one, groups counted by their members', () => {
    const groups = [
      { dist: at([1, 3], [16, 2], [33, 1], [70, 1]), count: 2 },
      { dist: at([16, 1], [46, 1], [70, 2]), count: 1 },
      { dist: at([65, 1]), count: 1 },
      { dist: at([1, 1], [70, 5], [80, 1]), count: 3 },
    ];
    const odds = lowestOdds(groups);
    expect(sum(odds.map((p, k) => p * groups[k]!.count))).toBeCloseTo(1, 14);
  });
});

// ── A small synthetic craft: every mod one tier, so every level is known and the average is exact ──────

const one = (id: string, type: 'prefix' | 'suffix', ilvl: number, weight: number, source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: id, tags: [], text: id, tiers: [{ name: `${id}1`, ilvl, weight, ranges: [] }],
});
/** Target A: a tier at 20 below the one asked (a2 at 50). B at 50. Junk J (prefix) and K (suffix) at 10. */
const A: Mod = {
  id: 'A', source: 'normal', type: 'prefix', family: 'A', tags: [], text: 'A',
  tiers: [{ name: 'a1', ilvl: 20, weight: 100, ranges: [] }, { name: 'a2', ilvl: 50, weight: 100, ranges: [] }],
};
const base: ItemBase = {
  id: 'S', name: 'S', category: 'Wands',
  pools: {
    normal: { prefixes: ['A', 'J'], suffixes: ['B', 'K'] },
    desecrated: { prefixes: ['D'], suffixes: [] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([A, one('B', 'suffix', 50, 100), one('J', 'prefix', 10, 10), one('K', 'suffix', 10, 10),
    one('D', 'prefix', 65, 100, 'desecrated')].map((m) => [m.id, m])),
  bases: new Map([['S', base]]),
};
const prices: Prices = { currency: { exalt: 5, annul: 100, chaos: 1 }, omens: { OmenofWhittling: 1 } };
const target = (m: Mod, minIndex = 0, fractured = false): McTarget => ({ mods: [{ mod: m, minIndex }], type: m.type, fractured });
const list: McTarget[] = [target(A, 1), target(data.mods.get('B')!)];

const isWhittling = (a: McAction): boolean => a.currency === 'chaos' && a.whittling === true;

describe('the bands', () => {
  it('cuts at the lowest level accepted, always, then at the highest ones', () => {
    const accepted = [at([20, 1], [60, 1]), at([75, 1])];
    expect(cutsOf(accepted, 2)).toEqual([20]);
    expect(cutsOf(accepted, 3)).toEqual([20, 75]);
    expect(cutsOf(accepted, 5)).toEqual([20, 60, 75]);
    expect(cutsOf([], 3)).toEqual([]);
  });

  it('cuts at what a held item should keep, where something under it would share its band', () => {
    const accepted = [at([75, 1]), at([72, 1]), at([77, 1]), at([40, 1])];
    expect(cutsOf(accepted, 3)).toEqual([40, 77]);
    // 50 shares the band from 40 to 76 with the 72 and 75 to keep: the cut goes between them.
    expect(cutsOf(accepted, 3, { keep: [75, 72], lose: [54, 65, 50] })).toEqual([40, 72]);
    // Already told apart, nothing to keep, nothing lower to lose: as ever.
    expect(cutsOf(accepted, 3, { keep: [77], lose: [50] })).toEqual([40, 77]);
    expect(cutsOf(accepted, 3, { keep: [75, 72], lose: [30, 78] })).toEqual([40, 77]);
    expect(cutsOf(accepted, 3, { keep: [], lose: [50] })).toEqual([40, 77]);
    expect(cutsOf(accepted, 3, { keep: [40], lose: [30] })).toEqual([40, 77]);
  });

  // A is asked at 50 and B sits at 50: the bands are under 50, and from 50 up.
  const levels = createLevels({ data, level: 82, pools: base.pools, list });
  const item = (x: Partial<Banded>): Banded => ({ present: 0, blocked: 0, flagged: FLAG_NONE, rarity: 'rare', at: [0, 0], jp: [0, 0], js: [0, 0], ...x });

  it('takes the lowest band first, for certain, and a tie between known levels evenly', () => {
    expect(levels.info.cuts).toEqual([50]);
    // A junk prefix at 10 under A and B at 50: it goes, whatever else is there.
    expect(levels.offLowest(item({ present: 0b11, jp: [1, 0] }))).toEqual([[{ left: item({ present: 0b11 }), p: 1 }]]);
    // A and B alone, both at 50: half each.
    expect(levels.offLowest(item({ present: 0b11 })).map((w) => w.map((o) => o.p))).toEqual([[0.5, 0.5]]);
    // A below the tier asked (20), beside B: the low roll goes.
    expect(levels.offLowest(item({ present: 0b10, blocked: 0b01 }))).toEqual([[{ left: item({ present: 0b10 }), p: 1 }]]);
  });

  /**
   * W is wanted at 60, V at 50, and one cut at 50 leaves W in a band with junk of 55 or 80. What an earlier omen left on the
   * item is likelier the 80, so an average of the two promised a cost the play-out ran three times over (2026-12-26).
   */
  it('says every way it could go where the band cannot say, and one where the levels settle it', () => {
    const spread = (id: string, ...ilvls: number[]): Mod => ({ ...one(id, 'prefix', 0, 1), tiers: ilvls.map((ilvl, k) => ({ name: `${id}${k}`, ilvl, weight: 100, ranges: [] })) });
    const [w, v] = [one('W', 'prefix', 60, 100), one('V', 'suffix', 50, 100)];
    /** With W and one junk prefix on the item, no V: per way it can go, how likely W goes. */
    const off = (junk: Mod): number[] => {
      const mods = new Map([w, v, junk].map((m) => [m.id, m]));
      const pools: ItemBase['pools'] = { ...base.pools, normal: { prefixes: ['W', junk.id], suffixes: ['V'] }, desecrated: { prefixes: [], suffixes: [] } };
      const two = createLevels({ data: { ...data, mods }, level: 82, pools, list: [target(w), target(v)], maxBands: 2 });
      expect(two.info.cuts).toEqual([50]);
      return two.offLowest(item({ present: 0b01, jp: [0, 1] })).map((way) => way.reduce((q, o) => q + (o.left.present === 0 ? o.p : 0), 0));
    };
    expect(off(spread('J', 55, 80))).toEqual([1, 0]);
    expect(off(spread('J', 52, 55))).toEqual([0]);
    expect(off(spread('J', 60))).toEqual([0.5]);
  });

  it('never takes a fractured modifier, even the lowest one', () => {
    const fr = createLevels({ data, level: 82, pools: base.pools, list: [target(A, 1, true), target(data.mods.get('B')!)] });
    expect(fr.offLowest(item({ present: 0b11 }))).toEqual([[{ left: item({ present: 0b01 }), p: 1 }]]);
  });

  it('reads the unwanted modifier a bone placed at the desecrated level (65), above what is asked', () => {
    const [[off]] = levels.offLowest(item({ present: 0b01, jp: [0, 1], flagged: FLAG_JUNK_PREFIX })) as [[unknown]];
    expect(off).toEqual({ left: item({ jp: [0, 1], flagged: FLAG_JUNK_PREFIX }), p: 1 }); // A at 50 is lower
  });

  /** A modifier a bone puts on can be ordinary, at any level it rolls, or desecrated, at 65: the place it takes does not say. */
  it('says every band a bone can leave a modifier in, and every level where it blocks a wanted one', () => {
    const [b, d] = [data.mods.get('B')!, data.mods.get('D')!];
    // A is good from 20 up, so the bands are under 20, 20 to 49, and from 50.
    const wide = createLevels({ data, level: 82, pools: base.pools, list: [target(A), target(b)], maxBands: 3 });
    expect(wide.info.cuts).toEqual([20, 50]);
    expect(wide.boneBands(0, 'present', 0, false)).toEqual([1, 2]);
    expect(wide.boneBands(0, 'present', 40, false)).toEqual([2]); // an ancient bone: no low roll
    expect(wide.boneBands(1, 'present', 0, false)).toEqual([0]); // B sits at one level: no band to remember
    // A asked at 50, and D of its family: what blocks it is A at 20, or D. A boss's omen deals D alone.
    const sib = createLevels({ data, level: 82, pools: base.pools, list, sameSide: [[d], []] });
    expect(sib.boneBands(0, 'blocked', 0, false)).toEqual([0, 1]);
    expect(sib.boneBands(0, 'blocked', 0, true)).toEqual([1]);
    // D (65) blocks A beside B (50): the omen takes B, not what is in the way.
    const boned = item({ present: 0b10, blocked: 0b01, at: [1, 0], flagged: flagTarget(0) });
    expect(sib.offLowest(boned)).toEqual([[{ left: { ...boned, present: 0 }, p: 1 }]]);
  });

  /** Under item level 65 no desecrated modifier lands, nor on a side without any: what a bone leaves there is an ordinary one. */
  it('remembers the band of what a bone leaves where it can only be ordinary, and takes that one off', () => {
    const low = createLevels({ data, level: 60, pools: base.pools, list });
    expect([levels.boneShares('prefix', 0), low.boneShares('prefix', 0)]).toEqual([undefined, [1, 0]]);
    expect(levels.boneShares('suffix', 0)).toEqual([1, 0]); // no desecrated suffix at any level
    // J, a prefix at 10, placed by a bone beside A at 50: the omen takes J.
    const held: ItemState = { base, level: 60, rarity: 'rare', prefixes: [{ modId: 'A', tierName: 'a2' }, { modId: 'J', tierName: 'J1', desecrated: true }], suffixes: [] };
    const idxOf = new Map([['A', 0], ['B', 1]]);
    const s = classifyStart(data, held, list, idxOf, new Map());
    const read = readBands(low.info, data, s, held, idxOf, new Map())!;
    expect(read).toEqual(item({ present: 0b01, jp: [1, 0], flagged: FLAG_JUNK_PREFIX, boned: 0 }));
    expect(low.offLowest(read)).toEqual([[{ left: item({ present: 0b01 }), p: 1 }]]);
    expect(low.offFlagged(read)).toEqual(item({ present: 0b01 }));
    // Beside another in the other band, which of the two the bone placed is part of the name.
    const two = [0, 1].map((boned) => item({ jp: [1, 1], flagged: FLAG_JUNK_PREFIX, boned }));
    expect(low.tagOf(two[0]!)).not.toEqual(low.tagOf(two[1]!));
    expect(two.map((x) => low.offFlagged(x)!.jp)).toEqual([[0, 1], [1, 0]]);
  });

  it('counts the levels of a held item that no roll gives', () => {
    // Junk prefixes roll at 10 alone; the one held sits at 60, in the band of B (50): B is the lower.
    const odd = createLevels({ data, level: 82, pools: base.pools, list, odd: [{ on: 'prefix', level: 60 }] });
    expect(odd.offLowest(item({ present: 0b10, jp: [0, 1] }))).toEqual([[{ left: item({ jp: [0, 1] }), p: 1 }]]);
  });

  it('splits a roll over the bands by weight, and a stronger orb leaves the low ones out', () => {
    // The only junk prefix sits at 10; a floor above its one tier still lands it (`floorFor`: a mod's own best tier).
    expect(levels.junkShares('prefix', 0)).toEqual([1, 0]);
    // A lands below the tier asked only at 20.
    expect(levels.blockedShares(0, 0)).toEqual([1, 0]);
  });

  it('names a real item by its bands, reads them back, and spells swapped positions one way', () => {
    const idxOf = new Map([['A', 0], ['B', 1]]);
    const held: ItemState = { base, level: 82, rarity: 'rare', prefixes: [{ modId: 'A', tierName: 'a1' }, { modId: 'D', tierName: 'D1', desecrated: true }], suffixes: [{ modId: 'K', tierName: 'K1' }] };
    const s = classifyStart(data, held, list, idxOf, new Map());
    const key = bandedKey(levels.info, [], data, s, held, idxOf, new Map())!;
    expect(levelsOf(levels.info, decodeState(key))).toEqual({
      prefix: [{ count: 1, from: 50 }], suffix: [{ count: 1, to: 49 }], at: [{ count: 1, to: 49 }, undefined],
    });
    // Nothing unwanted on it: no tag.
    const clean: ItemState = { ...held, prefixes: [{ modId: 'A', tierName: 'a2' }], suffixes: [] };
    expect(bandedKey(levels.info, [], data, classifyStart(data, clean, list, idxOf, new Map()), clean, idxOf, new Map())).toBeUndefined();
    // Two interchangeable positions, one low and one high: the same item whichever is called first.
    const [x, y] = [item({ blocked: 0b11, at: [1, 0] }), item({ blocked: 0b11, at: [0, 1] })];
    expect(canonBands(x, [[0, 1]])).toEqual(canonBands(y, [[0, 1]]));
    expect(canonBands(x, [])).toEqual(x);
  });
});

describe('interchangeable positions', () => {
  /**
   * Two cross-family alternatives whose windowed weights agree at every reachable floor (200 at floor
   * 0, none from 35 up) but whose tiers sit at different levels: Whittling tells them apart, so the
   * symmetry canonicaliser must not swap them.
   */
  it('keeps the canonicaliser from swapping two positions Whittling can tell apart', () => {
    const two = (id: string, l1: number, l2: number): Mod => ({
      id, source: 'normal', type: 'prefix', family: id, tags: [], text: id,
      tiers: [{ name: `${id}1`, ilvl: l1, weight: 100, ranges: [] }, { name: `${id}2`, ilvl: l2, weight: 100, ranges: [] }],
    });
    const none = { prefixes: [], suffixes: [] };
    const pools = { normal: { prefixes: ['X', 'Y', 'Z'], suffixes: [] }, desecrated: none, essence: none };
    const mods = new Map([two('X', 1, 20), two('Y', 10, 30), two('Z', 1, 20)].map((m) => [m.id, m]));
    const d: PatchData = { patch: 't', mods, bases: new Map() };
    const three = [target(mods.get('X')!), target(mods.get('Y')!), target(mods.get('Z')!)];
    const classes = permutationClasses({ data: d, pools, level: 82, whittling: true }, three, [[0, 1, 2]]);
    // X and Z (identical tables) stay one class; Y, at other levels, is not in it.
    expect(classes).toEqual([[0, 2]]);
    // Without the omen nothing reads a level: the three are one class, as a solve without it always had.
    expect(permutationClasses({ data: d, pools, level: 82 }, three, [[0, 1, 2]])).toEqual([[0, 1, 2]]);
    // And a solve asks the question exactly when it plays the omen: one slot of the three alternatives,
    // from a Rare holding a junk suffix.
    const bs: ItemBase = { id: 'T', name: 'T', category: 'Wands', pools: { normal: { prefixes: ['X', 'Y', 'Z'], suffixes: ['K'] }, desecrated: none, essence: none } };
    const dd: PatchData = { patch: 't', mods: new Map([...mods, ['K', one('K', 'suffix', 10, 10)]]), bases: new Map([['T', bs]]) };
    const start: ItemState = { base: bs, level: 82, rarity: 'rare', prefixes: [], suffixes: [{ modId: 'K', tierName: 'K1' }] };
    const classesOf = (whittling: boolean) => markovFromItem(dd, prices, start, ['X', 'Y', 'Z'].map((modId) => ({ modId, slot: 0 })),
      { tolerance: 1e-12, solver: 'policy', keepRoutes: true, whittling }).routes!.locate.classes;
    expect(classesOf(true)).toEqual([[0, 2]]);
    expect(classesOf(false)).toEqual([[0, 1, 2]]);
  });
});

describe('the best case, whose removal the player names', () => {
  it('offers one removal per junk side, flagged and not, and per blocked position — never a present target', () => {
    const s = encodeState(0b10, 0b01, 1, 1, FLAG_JUNK_PREFIX, 'rare');
    const got = ceilingChoices(decodeState(s), list, encodeState);
    expect(got.map((c) => c.choice)).toEqual([{ junk: 'prefix', flagged: true }, { junk: 'suffix' }, { position: 0 }]);
    for (const { mid } of got) expect(decodeState(mid).present).toBe(0b10);
    expect(got.map((c) => decodeState(c.mid).flagged)).toEqual([FLAG_NONE, FLAG_JUNK_PREFIX, FLAG_JUNK_PREFIX]);
  });
});

describe('the omen in the average cost', () => {
  const held = (prefixes: ItemState['prefixes'], suffixes: ItemState['suffixes']): ItemState =>
    ({ base, level: 82, rarity: 'rare', prefixes, suffixes });
  const solve = (start: ItemState, opts: Partial<WhittledOptions> = {}, sheet: Prices = prices, d: PatchData = data): MarkovResult => markovFromItem(
    d, sheet, start, [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }],
    { tolerance: 1e-12, solver: 'policy', whittling: true, keepRoutes: true, ...opts },
  );
  const low = held([{ modId: 'A', tierName: 'a2' }, { modId: 'J', tierName: 'J1' }], []);

  /**
   * By hand. A at 50 is on the item, with the junk suffix K at 10; no other prefix exists, so once K is off a Chaos Orb can
   * only put B (weight 100) or K (10) back. The omen takes K every time and costs 2 with its orb, so it takes 110/100 tries:
   * 2.2 ex. A plain Chaos at 1 ex takes A half the time.
   */
  it('costs a craft worked out by hand', () => {
    const only: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['A'], suffixes: ['B', 'K'] }, desecrated: { prefixes: [], suffixes: [] } } };
    const start: ItemState = { base: only, level: 82, rarity: 'rare', prefixes: [{ modId: 'A', tierName: 'a2' }], suffixes: [{ modId: 'K', tierName: 'K1' }] };
    // The plain Chaos dear enough to stay out of it.
    const r = solve(start, {}, { currency: { exalt: 5, annul: 100, chaos: 1 }, omens: { OmenofWhittling: 1 } });
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBeCloseTo(2.2, 12);
    expect(r.nodes[0]!.action).toEqual({ currency: 'chaos', whittling: true });
    expect(r.nodes[0]!.levels).toEqual({ prefix: [], suffix: [{ count: 1, to: 49 }], present: [undefined], blocked: [], obstacles: [] });
    expect(r.whittled!.without).toBeGreaterThan(2.2);
    expect(r.whittled!.atBest).toBeLessThanOrEqual(2.2);
  });

  /** Every modifier has one level here, so the model IS the game, and the play-out lands on V within the dice. */
  it('is what playing the plan on real tiers costs', () => {
    const starts = [low, held([{ modId: 'A', tierName: 'a1' }, { modId: 'J', tierName: 'J1' }], [{ modId: 'K', tierName: 'K1' }])];
    for (const start of starts) {
      const r = solve(start, { replay: { runs: 20_000, seed: 5 } });
      expect(r.bound).toBe('exact');
      const rp = r.replay!;
      if (!rp.ok) throw new Error(rp.reason);
      expect(rp.spendByMove.some((m) => isWhittling(m.action) && m.count > 0.5)).toBe(true);
      expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
      expect(solve(start, { whittling: false }).expectedCost).toBeGreaterThan(r.expectedCost + 0.5);
    }
  });

  /**
   * Item level 60, where a bone deals no desecrated modifier: B, or junk at 10 or at 55, under and over what is wanted (50). Read
   * as desecrated, all of it sat over: this cost 113 ex and played 121, fourteen standard errors (2026-12-31).
   */
  it('costs what it takes to play where a bone leaves an ordinary modifier', () => {
    const suffixes = [one('B', 'suffix', 50, 20), one('K', 'suffix', 10, 100), one('L', 'suffix', 55, 100), one('M', 'suffix', 10, 100), one('N', 'suffix', 55, 100)];
    const mods = [one('A', 'prefix', 50, 100), one('J', 'prefix', 10, 100), ...suffixes, one('D', 'suffix', 65, 1, 'desecrated')];
    const low: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['A', 'J'], suffixes: suffixes.map((m) => m.id) }, desecrated: { prefixes: [], suffixes: ['D'] } } };
    const start: ItemState = { base: low, level: 60, rarity: 'rare', prefixes: [{ modId: 'A', tierName: 'A1' }], suffixes: [] };
    const r = markovFromItem({ patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['S', low]]) },
      { currency: { exalt: 20, annul: 40, chaos: 2, desecrate: 3 }, omens: { OmenofWhittling: 3 } }, start, [{ modId: 'A' }, { modId: 'B' }],
      { tolerance: 1e-12, solver: 'policy', whittling: true, replay: { runs: 40_000, seed: 5 } });
    const rp = r.replay!;
    if (!rp.ok) throw new Error(rp.reason);
    expect(r.bound).toBe('exact');
    expect(rp.movesPerCraft.desecrate).toBeGreaterThan(0.9);
    expect(rp.spendByMove.some((m) => isWhittling(m.action) && m.count > 0.5)).toBe(true);
    expect(rp.meanCost - r.expectedCost).toBeLessThan(3 * rp.stdErr);
    // A little under: the three offered are read as dealt one by one, and with two modifiers a band here they are less alike than that.
    expect(rp.meanCost / r.expectedCost).toBeGreaterThan(0.97);
  });

  it('is only in play when asked for, priced and allowed: otherwise the answer is the one without it, to the last digit', () => {
    const without = solve(low, { whittling: false });
    const same = [
      markovFromItem(data, prices, low, [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }], { tolerance: 1e-12, solver: 'policy' }),
      solve(low, {}, { ...prices, omens: {} }),
      solve(low, { policy: { excluded: new Set(['OmenofWhittling']) } }),
      // Dear enough never to pay.
      solve(low, {}, { ...prices, omens: { OmenofWhittling: 1e6 } }),
    ];
    for (const r of same) {
      expect(r.bound).toBe('exact');
      expect(r.expectedCost).toBe(without.expectedCost);
      expect(r.whittled).toBeUndefined();
      expect([...r.policy.values()].some(isWhittling)).toBe(false);
    }
    expect(solve(low).expectedCost).toBeLessThan(without.expectedCost);
  });

  it('offers each strength of Chaos Orb the sheet prices with the omen', () => {
    const sheet: Prices = { currency: { chaos: 1, chaos_greater: 3 }, omens: { OmenofWhittling: 1 } };
    expect(whittles(sheet, undefined, 82).map((o) => [o.action, o.cost, o.floor])).toEqual([
      [{ currency: 'chaos', whittling: true }, 2, 0], [{ currency: 'chaos', whittling: true, strength: 'greater' }, 4, 35],
    ]);
    expect(whittles(sheet, { excluded: new Set(['OmenofWhittling']) }, 82)).toEqual([]);
    // Below its minimum level the game refuses the orb: a Greater one needs an item of 35.
    expect(whittles(sheet, undefined, 35)).toHaveLength(2);
    expect(whittles(sheet, undefined, 34).map((o) => o.floor)).toEqual([0]);
  });

  it('short of room for its states, is a ceiling where it found something cheaper, and otherwise the answer without the omen', () => {
    const [without, whole] = [solve(low, { whittling: false }).expectedCost, solve(low).expectedCost];
    const none = solve(low, { most: 0 });
    expect([none.bound, none.expectedCost, none.omenUntried]).toEqual(['exact', without, true]);
    const seen = [1, 2, 3, 4, 6, 8].map((most) => solve(low, { most }));
    for (const r of seen) {
      expect(r.expectedCost).toBeLessThanOrEqual(without);
      expect(r.expectedCost).toBeGreaterThanOrEqual(whole * (1 - 1e-12));
    }
    expect(seen.some((r) => r.bound === 'upper' && r.expectedCost < without)).toBe(true);
    for (const r of seen) expect(r.omenUntried === true).toBe(r.bound === 'exact' && r.expectedCost === without);
  });

  /** Not "at most": the answer is exact for every plan without the omen, and a player keeps the tables drawn from it. */
  it('out of time, gives the answer without the omen as it was, and says the omen was not tried', () => {
    const now = vi.spyOn(Date, 'now');
    try {
      let ahead = 0;
      const real = performance.timeOrigin;
      now.mockImplementation(() => real + performance.now() + ahead);
      // The clock runs out the moment the second pass reports.
      const r = solve(low, { maxMillis: 60_000, onProgress: (e) => { if (e.phase === 'omen') ahead = 1e9; } });
      expect(ahead).toBe(1e9);
      const without = solve(low, { whittling: false });
      expect([r.bound, r.expectedCost, r.omenUntried]).toEqual(['exact', without.expectedCost, true]);
      expect(r.whittled).toBeUndefined();
    } finally { now.mockRestore(); }
    expect(solve(low).omenUntried).toBeUndefined();
    expect(solve(low, {}, { ...prices, omens: { OmenofWhittling: 1e6 } }).omenUntried).toBeUndefined();
  });

  it('places a pasted item by its levels', () => {
    const r = solve(low);
    const t = r.routes!;
    const got = keyOfItem(t, data, low);
    expect(got).toMatchObject({ ok: true, key: t.keys[t.restartIdx] });
    expect(got.ok && decodeState(got.key).seen).toBeDefined();
    expect(got.ok && t.value[got.index]).toBe(r.expectedCost);
    // The states without bands come first, each with what it costs without the omen.
    expect(t.without!.length).toBe(t.keys.findIndex((k) => decodeState(k).seen !== undefined));
  });
});

/**
 * A real craft, frozen sheet, the omen priced at 1 ex (the frozen sheet has no quote, so it is otherwise never offered): a
 * white Wand, two prefixes and a suffix at their second tier, 30 ex a base.
 */
describe('a real craft', () => {
  it('costs less with the omen, no less than its best case, and what playing it costs', async () => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const frozen = loadFrozenPrices();
    expect(frozen.omens.OmenofWhittling).toBeUndefined();
    const sheet: Prices = { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 1 } };
    const wands = real.bases.get('Wands')!;
    const ids = [...wands.pools.normal.prefixes.slice(0, 2), wands.pools.normal.suffixes[0]!];
    const targets = ids.map((id) => ({ modId: id, minTierIndex: real.mods.get(id)!.tiers.length - 2 }));
    const run = (whittling: boolean, p: Prices = sheet, extra: MarkovOptions = {}) => markovFromItem(real, p, whiteItem(wands, 82), targets, {
      restartCost: 30, whittling, tolerance: 1e-9, solver: 'policy', maxIters: 20_000_000, ...extra,
    });
    const off = run(false);
    const on = run(true, sheet, { replay: { runs: 3_000, seed: 7 } });
    for (const r of [off, on]) expect(r.bound).toBe('exact');
    expect(on.whittled!.without).toBeCloseTo(off.expectedCost, 6);
    expect(on.expectedCost).toBeLessThan(0.7 * off.expectedCost);
    expect(on.whittled!.atBest).toBeLessThanOrEqual(on.expectedCost);
    const rp = on.replay!;
    if (!rp.ok) throw new Error(rp.reason);
    // The average this replaced promised a cost its play-out ran 279% over.
    expect(Math.abs(rp.meanCost / on.expectedCost - 1)).toBeLessThan(0.1);
    // On the frozen sheet as it is, nothing moves: no quote, no omen.
    expect(run(true, frozen).expectedCost).toBe(run(false, frozen).expectedCost);
  }, 300_000);

  /**
   * An item there is only one of: a plan cannot start over when the omen takes a wanted modifier, so a wrong guess at which is
   * lower costs most here. Averaged inside its band, this one's play-out ran 34% over its cost, nine standard errors.
   */
  it.each([[2, 1], [1, 2]])('costs a held item no less than playing it does: %i prefixes, %i suffixes', async (np, ns) => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const frozen = loadFrozenPrices();
    const wands = real.bases.get('Wands')!;
    const { prefixes, suffixes } = wands.pools.normal;
    const best = (id: string): { modId: string; tierName: string } => ({ modId: id, tierName: real.mods.get(id)!.tiers.at(-1)!.name });
    const targets = [...prefixes.slice(0, np), ...suffixes.slice(0, ns)].map((id) => ({ modId: id, minTierIndex: real.mods.get(id)!.tiers.length - 1 }));
    const start: ItemState = {
      base: wands, level: 82, rarity: 'rare', prefixes: [best(prefixes[0]!), best(prefixes[3]!)], suffixes: [best(suffixes[0]!), best(suffixes[3]!)],
    };
    const r = markovFromItem(real, { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 100 } }, start, targets, {
      whittling: true, solver: 'policy', tolerance: 1e-9, replay: { runs: 800, seed: 7 },
    });
    expect(r.bound).toBe('exact');
    expect([...r.policy.values()].some(isWhittling)).toBe(true);
    const rp = r.replay!;
    if (!rp.ok) throw new Error(rp.reason);
    expect(r.expectedCost).toBeLessThan(0.8 * r.whittled!.without);
    expect((rp.meanCost - r.expectedCost) / rp.stdErr).toBeLessThan(3);
  }, 300_000);

  /**
   * A bone fills a place with an ordinary modifier at any of its levels, or a desecrated one, and the omen reads that level. Read as
   * always desecrated (65, out of the omen's reach), a wanted one made this Helmet play 7.5% over its cost (2026-12-27).
   */
  it('counts what a bone leaves at the worst level it can have', async () => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const frozen = loadFrozenPrices();
    const sheet: Prices = { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 30 } };
    const tiers = (id: string): Mod['tiers'] => real.mods.get(id)!.tiers;
    const start: ItemState = {
      base: real.bases.get('Helmets_dex')!, level: 66, rarity: 'rare', prefixes: [],
      suffixes: [{ modId: 'Helmets_dex/FireResistance', tierName: tiers('Helmets_dex/FireResistance').at(-7)!.name }],
    };
    const targets = ([['Helmets_dex/CriticalStrikeChance', 4], ['Helmets_dex/ChaosResistance', 3]] as const)
      .map(([id, tier]) => ({ modId: id, minTierIndex: tiers(id).length - tier }));
    const opts: MarkovOptions = { whittling: true, tolerance: 1e-9, solver: 'policy' };
    const refuse = (reason: string): never => { throw new Error(reason); };
    const p = resolveProblem(real, sheet, start, targets, opts, 'required', refuse);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, refuse);
    if ('answer' in l) throw new Error('refused');
    const first = solveLattice(p, l, opts, refuse);
    if ('answer' in first) throw new Error('refused');
    const second = secondPass(p, l, first, opts, refuse);
    if (second.kind !== 'plan') throw new Error(second.kind);
    const { w: { lattice }, solved: { V } } = second;
    // The same item but for its levels: one name, up to the tag.
    const plain = (i: number): string => String(lattice.allStates[i]!).split(':w')[0]!;
    let open = 0;
    for (const a of lattice.compiled.flat()) {
      if (a.def.action.currency !== 'desecrate' || !a.others) continue;
      for (const o of a.others()) {
        const t = a.to.find((x) => plain(x) === plain(o))!;
        expect(V[o]! / V[t]!).toBeLessThanOrEqual(1 + 1e-6);
        if (V[o]! < 0.9 * V[t]!) open++;
      }
    }
    expect(open).toBeGreaterThan(0);
    // No desecrated modifier is a prefix here, so what a bone leaves on that side is told apart by band: the odds of each place
    // are still those its hands give it, and the solver has room for them all.
    let apart = 0;
    for (const a of lattice.compiled.flat()) {
      if (!a.hands) continue;
      const { cards, p: odds } = a.hands;
      const shown = a.to.map(() => 0);
      cards.forEach((c, k) => { shown[c]! += odds[Math.floor(k / 3)]! / 3; });
      shown.forEach((q, j) => { if (!(Math.abs(q - a.prob[j]!) < 1e-12)) throw new Error(`place ${j}: ${q} in the hands, ${a.prob[j]} in the odds`); });
      if (new Set(a.to.map(plain)).size < a.to.length) { apart++; expect(lattice.widestOffer).toBeGreaterThanOrEqual(a.to.length); }
    }
    expect(apart).toBeGreaterThan(0);
  }, 300_000);

  /**
   * What a player keeps of a bone's three is part of the plan, and is read off what each would cost to finish. Handed the
   * moves alone, the second pass opened on a dearer plan than the first, and out of time it said so: a Dagger of 415,454 exact
   * read "at most 519,295" (2026-12-26).
   */
  it('starts from the first plan at what it costs, a bone in it included', async () => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const frozen = loadFrozenPrices();
    const sheet: Prices = { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 1 } };
    const amulets = real.bases.get('Amulets')!;
    const ids = [amulets.pools.desecrated.suffixes[0]!, ...amulets.pools.normal.prefixes.slice(0, 2), amulets.pools.normal.suffixes[0]!];
    const targets = ids.map((id) => ({ modId: id, minTierIndex: Math.max(0, real.mods.get(id)!.tiers.length - 2) }));
    const start = whiteItem(amulets, 82);
    const opts: MarkovOptions = { restartCost: 30, whittling: true, tolerance: 1e-9, solver: 'policy' };
    const refuse = (reason: string): never => { throw new Error(reason); };
    const p = resolveProblem(real, sheet, start, targets, opts, 'required', refuse);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, refuse);
    if ('answer' in l) throw new Error('refused');
    const first = solveLattice(p, l, opts, refuse);
    if ('answer' in first) throw new Error('refused');
    const was = first.V[l.idxOfState.get(p.restartKey)!]!;
    expect(l.compiled.some((acts, i) => l.canReach[i] === 1 && acts.some((a) => a.hands !== undefined))).toBe(true);
    const best = bestCase(p, l, first, opts, refuse);
    if (best === undefined || best === 'cut') throw new Error('nothing to gain');
    const w = whittledLattice(p, l, first, best, opts)!;
    // No rounds of improvement: what comes back is what the plan it was handed costs.
    const opened = solveLattice(w.problem, w.lattice, { ...opts, maxRounds: 0 }, refuse, w.seed);
    if ('answer' in opened) throw new Error('refused');
    expect(opened.V[w.lattice.idxOfState.get(w.problem.restartKey)!]! / was).toBeCloseTo(1, 9);
  }, 300_000);

  /**
   * A player's Amulet (2026-12-29): a fractured Rarity prefix, Melee (75) and Critical Hit (72) to keep, Cold Resistance (50) to
   * lose. The omen takes the Cold for certain, and the plan opened on a bare Annulment, two times in five a modifier to keep.
   */
  it('takes the low modifier off a held item for certain, rather than annul at random', async () => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const { BONE_KEYS } = await import('./markovBoneFree.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const frozen = loadFrozenPrices();
    const sheet: Prices = { ...frozen, omens: { ...frozen.omens, OmenofWhittling: 300 } };
    const id = (name: string): string => `Amulets/${name}`;
    const on = (name: string, display: number, fractured?: true): ItemState['prefixes'][number] =>
      ({ modId: id(name), tierName: real.mods.get(id(name))!.tiers.at(-display)!.name, ...(fractured ? { fractured } : {}) });
    const start: ItemState = {
      base: real.bases.get('Amulets')!, level: 79, rarity: 'rare',
      prefixes: [on('GlobalEnergyShieldPercent', 3), on('GlobalPhysicalDamageReductionRatingPercent', 2), on('ItemFoundRarityIncreasePrefix', 1, true)],
      suffixes: [on('GlobalIncreaseMeleeSkillGemLevel', 1), on('CriticalStrikeChance', 1), on('ColdResistance', 4)],
    };
    const targets = ['ItemFoundRarityIncreasePrefix', 'GlobalIncreaseMeleeSkillGemLevel', 'CriticalStrikeChance', 'GlobalEvasionRatingPercent', 'ItemFoundRarityIncrease']
      .map((name) => ({ modId: id(name), minTierIndex: real.mods.get(id(name))!.tiers.length - 1 }));
    const r = markovFromItem(real, sheet, start, targets, { whittling: true, solver: 'policy', tolerance: 1e-9, policy: { excluded: new Set(BONE_KEYS) } });
    expect(r.bound).toBe('exact');
    // Cut as ever, the omen saved 2% here; cut between the 50 and the 72, it saves 87%.
    expect(r.expectedCost).toBeLessThan(0.2 * r.whittled!.without);
    // Nothing to keep leaves the item on the first move, whatever that move is.
    const first = r.nodes.find((x) => x.isStart)!;
    const keeps = (key: string): number => r.nodes.find((x) => x.key === key)!.present.length;
    for (const e of r.edges.filter((x) => x.from === first.key)) expect(keeps(e.to)).toBeGreaterThanOrEqual(first.present.length);
  }, 300_000);
});
