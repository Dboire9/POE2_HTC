import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { FRACTURE_KEY, allowsStep, pricesForBase, stepCost, stepIsPriced, stepPriceParts } from './cost.ts';
import type { McAction } from './markovActionTypes.ts';
import { pricedStepOf } from './markovActionTypes.ts';
import { MARKED_ORB_MAX_MARKS } from './markovForgemark.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { buildLattice } from './markovLattice.ts';
import { resolveProblem } from './markovProblem.ts';
import { markovUses } from './markovUses.ts';
import type { TierTarget } from './optimize.ts';
import { BRICK_KEY, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, decodeState, encodeState, flagTarget } from './markovState.ts';

// A Fracturing Orb between the marks and the reveal (`markedOrb`, markovForgemark.ts). A (prefix, two tiers) and B (suffix) are
// wanted among heavier junk: hard to land, dear to lose, and an orb alone leaves the unwanted modifiers to be cleared after.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][]): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Q', name: 'Q', category: 'Quarterstaves',
  pools: {
    normal: { prefixes: ['A', 'J1', 'J2', 'J3', 'J4'], suffixes: ['B', 'K1', 'K2', 'K3', 'K4'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('A', 'prefix', [['a1', 1], ['a2', 1]]), mod('B', 'suffix', [['b1', 1]]),
    ...['J1', 'J2', 'J3', 'J4'].map((id) => mod(id, 'prefix', [['j', 4]])),
    ...['K1', 'K2', 'K3', 'K4'].map((id) => mod(id, 'suffix', [['k', 4]])),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const currency = { transmute: 1, augment: 1, regal: 1, alchemy: 4, exalt: 1, annul: 1, chaos: 20, [FRACTURE_KEY]: 5 };
const prices: Prices = { currency, omens: {}, forgemarks: { iron: 1, iron_greater: 3, iron_perfect: 9 } };
const { [FRACTURE_KEY]: _orb, ...noOrb } = currency;
const top: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }];
const any: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
const white: ItemState = { base, level: 64, rarity: 'normal', prefixes: [], suffixes: [] };
const held: ItemState = {
  base, level: 64, rarity: 'rare',
  prefixes: [{ modId: 'A', tierName: 'a2' }, { modId: 'J1', tierName: 'j' }],
  suffixes: [{ modId: 'K1', tierName: 'k' }, { modId: 'K2', tierName: 'k' }],
};
const spare = { prefixes: 2, suffixes: 2 };

/** The Forgemark moves of one state, with and without the orb: what each leads to, by state. */
const movesAt = (key: string, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, sheet = prices) => {
  const fail = (reason: string) => ({ answer: { reason } as never });
  const p = resolveProblem(data, sheet, start, targets, opts, boneRole(data, sheet, start, targets, opts.policy), fail);
  if ('answer' in p) throw new Error('refused');
  const l = buildLattice(p, opts, fail);
  if ('answer' in l) throw new Error('no lattice');
  const at = l.idxOfState.get(key as never);
  if (at === undefined) throw new Error(`no state ${key}`);
  const all = l.compiled[at]!.flatMap((m) => (m.def.action.currency === 'forgemark' ? [{
    action: m.def.action, cost: m.cost, dist: new Map<string, number>(m.to.map((t, k) => [l.allStates[t]!, m.prob[k]!])),
  }] : []));
  return { orbed: all.filter((m) => m.action.fracture), plain: all.filter((m) => !m.action.fracture) };
};
/** A on the item, one unwanted prefix, two unwanted suffixes. */
const four = encodeState(0b01, 0, 1, 2, FLAG_NONE, 'rare');
const share = (dist: ReadonlyMap<string, number>, where: (f: { fp: number; fjp: number; fjs: number }) => boolean): number =>
  [...dist].reduce((a, [k, p]) => a + (k !== BRICK_KEY && where(decodeState(k as never).forge!) ? p : 0), 0);

describe('a Fracturing Orb on a marked item', () => {
  const { orbed, plain } = movesAt(four, white, any, { restartCost: 1, spare });
  const one = orbed.find((m) => m.action.strength === 'base' && m.action.markJp === 1 && m.action.markJs === 0)!;
  const alone = plain.find((m) => m.action.strength === 'base' && m.action.markJp === 1 && m.action.markJs === 0)!;

  it('locks each of the four as often as the next, a marked one included, and the reveal keeps its own odds', () => {
    expect([...one.dist.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const count = (f: { fp: number; fjp: number; fjs: number }): number => (f.fp & 1) + ((f.fp >> 1) & 1) + f.fjp + f.fjs;
    // On A, one time in four. On the mark, one in four: only what is revealed is locked. On a suffix, one in two.
    expect(share(one.dist, (f) => (f.fp & 0b01) !== 0)).toBeCloseTo(1 / 4, 12);
    expect(share(one.dist, (f) => count(f) === 1)).toBeCloseTo(1 / 4, 12);
    expect(share(one.dist, (f) => count(f) === 2 && (f.fp & 0b01) === 0)).toBeCloseTo(1 / 2, 12);
    // B is revealed as often as without the orb, whatever the orb took.
    const landsB = share(alone.dist, (f) => (f.fp & 0b10) !== 0);
    expect(landsB).toBeGreaterThan(0);
    expect(share(one.dist, (f) => (f.fp & 0b10) !== 0)).toBeCloseTo(landsB, 12);
    expect(share(one.dist, (f) => f.fp === 0b11)).toBeCloseTo(landsB / 4, 12);
  });

  it('adds and removes nothing beyond the marks: the same modifiers are on the item, more of them locked', () => {
    for (const [k] of one.dist) {
      const s = decodeState(k as never);
      const on = (s.present & 1) + ((s.present >> 1) & 1) + s.jp + s.js + s.forge!.fjp + s.forge!.fjs;
      expect(on).toBe(4);
    }
  });

  it('costs the mark and the orb', () => {
    expect(one.cost).toBe(alone.cost + 5);
    const step = pricedStepOf(one.action);
    const sheet = pricesForBase(prices, base);
    expect(stepCost(sheet, step)).toBe(one.cost);
    expect(stepPriceParts(sheet, step).reduce((a, p) => a + p.price, 0)).toBe(one.cost);
    expect(stepPriceParts(sheet, step).map((p) => p.key)).toContain(FRACTURE_KEY);
  });

  it('is refused as a step where the player has no orb, or the sheet no price for one', () => {
    const [step, sheet] = [pricedStepOf(one.action), pricesForBase(prices, base)];
    const without = { ...sheet, currency: Object.fromEntries(Object.entries(sheet.currency).filter(([k]) => k !== FRACTURE_KEY)) };
    expect([allowsStep(undefined, step), allowsStep({ excluded: new Set([FRACTURE_KEY]) }, step)]).toEqual([true, false]);
    expect([stepIsPriced(sheet, step), stepIsPriced(without, step)]).toEqual([true, false]);
  });

  it('takes one mark or two, on any side', () => {
    const counts = orbed.filter((m) => m.action.strength === 'base').map((m) => `${m.action.markJp}+${m.action.markJs}`).sort();
    expect(counts).toEqual(['0+1', '0+2', '1+0', '1+1']);
    expect(MARKED_ORB_MAX_MARKS).toBe(2);
  });

  it('needs four modifiers it can lock and a wanted one among them', () => {
    const at = (key: string) => movesAt(key, white, any, { restartCost: 1, spare }).orbed.length;
    expect(at(encodeState(0b01, 0, 1, 1, FLAG_NONE, 'rare'))).toBe(0);
    expect(at(encodeState(0, 0, 2, 2, FLAG_NONE, 'rare'))).toBe(0);
    expect(at(four)).toBeGreaterThan(0);
    // The one a bone placed is neither locked nor counted.
    const boned: ItemState = { ...held, suffixes: [held.suffixes[0]!, { ...held.suffixes[1]!, desecrated: true }] };
    expect(movesAt(encodeState(0b01, 0, 1, 2, FLAG_JUNK_SUFFIX, 'rare'), boned, any, { restartCost: 1, spare }).orbed).toEqual([]);
    const five: ItemState = { ...held, prefixes: [...held.prefixes, { modId: 'J2', tierName: 'j', desecrated: true }] };
    const marks = movesAt(encodeState(0b01, 0, 2, 2, FLAG_JUNK_PREFIX, 'rare'), five, any, { restartCost: 1, spare }).orbed;
    expect(marks.length).toBeGreaterThan(0);
    expect(Math.max(...marks.map((m) => m.action.markJp))).toBe(1);
    for (const m of marks) expect(share(m.dist, (f) => (f.fp & 0b01) !== 0)).toBeCloseTo(1 / 4, 12);
    // Nor is a wanted one that a bone placed: A is on the item with three others, and only those could be locked.
    const placed: ItemState = { ...held, prefixes: [{ ...held.prefixes[0]!, desecrated: true }, held.prefixes[1]!] };
    expect(movesAt(encodeState(0b01, 0, 1, 2, flagTarget(0), 'rare'), placed, any, { restartCost: 1, spare }).orbed).toEqual([]);
  });

  it('ends the attempt where the orb locks what blocks a wanted modifier, and a held item is never offered that', () => {
    // A below its tier, B on the item: with the blocker unmarked, one in four locks it.
    const blocked = encodeState(0b10, 0b01, 1, 1, FLAG_NONE, 'rare');
    const suffix = movesAt(blocked, white, top, { restartCost: 1, spare }).orbed
      .find((m) => m.action.strength === 'base' && m.action.markJs === 1 && m.action.markJp === 0 && m.action.markBlocked === 0)!;
    expect(suffix.dist.get(BRICK_KEY)).toBeCloseTo(1 / 4, 12);
    const own: ItemState = { ...held, prefixes: [{ modId: 'A', tierName: 'a1' }, { modId: 'J1', tierName: 'j' }], suffixes: [{ modId: 'B', tierName: 'b1' }, { modId: 'K1', tierName: 'k' }] };
    expect(movesAt(blocked, own, top, { spare }).orbed).toEqual([]);
    // Holding A at its tier, nothing it does can go wrong for good.
    expect(movesAt(four, held, top, { spare }).orbed.length).toBeGreaterThan(0);
  });

  it('is absent without the orb’s price or the mark’s, when the player has no orb, and where it costs more than it could save', () => {
    const at = (opts: MarkovOptions, sheet = prices) => movesAt(four, white, any, { restartCost: 1, spare, ...opts }, sheet).orbed.length;
    expect(at({})).toBeGreaterThan(0);
    expect(at({}, { ...prices, currency: noOrb })).toBe(0);
    expect(at({}, { currency, omens: {} })).toBe(0);
    expect(at({ policy: { excluded: new Set([FRACTURE_KEY]) } })).toBe(0);
    expect(at({ fracturing: false })).toBe(0);
    expect(at({ markedFracture: false })).toBe(0);
    // The orb alone (5) is under the ceiling; with a mark (6 and up) it is not.
    expect(at({ lockCeiling: 5.5 })).toBe(0);
    expect(at({ lockCeiling: 6.5 })).toBeGreaterThan(0);
  });
});

describe('the marked orb in the true cost', () => {
  // A base and an Annulment worth something: unwanted modifiers revealed into locked ones are then two fewer to clear.
  const dear: Prices = { ...prices, currency: { ...currency, annul: 20 } };
  const opts: MarkovOptions = { restartCost: 50, tolerance: 1e-9, spare };
  const plays = (r: ReturnType<typeof markovFromItem>) => [...r.policy.values()].some((a) => a.currency === 'forgemark' && a.fracture);

  it('is played where it is the cheaper way, and agrees with its replay', () => {
    const without = markovFromItem(data, dear, white, top, { ...opts, markedFracture: false });
    for (const seed of [3, 4]) {
      const r = markovFromItem(data, dear, white, top, { ...opts, replay: { runs: 6_000, seed } });
      expect(r.bound).toBe('exact');
      expect(plays(r)).toBe(true);
      expect(r.expectedCost).toBeLessThan(without.expectedCost * 0.9);
      if (!r.replay?.ok) throw new Error('not replayed');
      expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
    }
  });

  it('costs the same by value iteration as by policy iteration', () => {
    const cost = (solver: 'value' | 'policy') => markovFromItem(data, dear, white, top, { ...opts, solver }).expectedCost;
    expect(cost('value')).toBeCloseTo(cost('policy'), 4);
  });

  it('counts the orb and the mark apart in what a plan uses, each by its own name', () => {
    const r = markovFromItem(data, dear, white, top, { ...opts, keepRoutes: true });
    const { uses, restartCost, restarts } = markovUses(r.routes!, pricesForBase(dear, base))!;
    expect(uses.find((u) => u.key === FRACTURE_KEY)).toMatchObject({ kind: 'orb', price: 5, action: { currency: 'fracture' } });
    expect(uses.filter((u) => u.action?.currency === 'forgemark').map((u) => u.key)).not.toContain(FRACTURE_KEY);
    expect(uses.reduce((a, u) => a + u.price * u.count, restartCost * restarts)).toBeCloseTo(r.expectedCost, 5);
  });

  it('is played on an item you hold, once', () => {
    const r = markovFromItem(data, prices, held, top, { spare, tolerance: 1e-9, replay: { runs: 6_000, seed: 5 } });
    expect(plays(r)).toBe(true);
    if (!r.replay?.ok) throw new Error('not replayed');
    expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
  });
});

// D only a bone adds, and N is an ordinary modifier of its family: N blocks D, and an orb can lock N (random craft 165, 2026-12-31).
describe('an ordinary modifier standing where a wanted desecrated one goes', () => {
  const D: Mod = { ...mod('D', 'suffix', [['d', 1]]), family: 'DN', source: 'desecrated' };
  const N: Mod = { ...mod('N', 'suffix', [['n', 6]]), family: 'DN' };
  const own: ItemBase = {
    ...base,
    pools: { ...base.pools, normal: { ...base.pools.normal, suffixes: [...base.pools.normal.suffixes, 'N'] }, desecrated: { prefixes: [], suffixes: ['D'] } },
  };
  const world: PatchData = { patch: 't', bases: new Map([[own.id, own]]), mods: new Map([...data.mods, ['D', D], ['N', N]]) };
  const start: ItemState = { ...white, base: own };
  const targets: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'D' }];
  const sheet: Prices = { ...prices, currency: { ...currency, annul: 20, desecrate: 2 } };
  const opts: MarkovOptions = { restartCost: 50, tolerance: 1e-9, spare };

  it('ends the attempt when the orb locks it, with a mark on the item or without', () => {
    const fail = (reason: string) => ({ answer: { reason } as never });
    const p = resolveProblem(world, sheet, start, targets, opts, boneRole(world, sheet, start, targets, opts.policy), fail);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, fail);
    if ('answer' in l) throw new Error('no lattice');
    const at = l.idxOfState.get(encodeState(0b01, 0b10, 1, 1, FLAG_NONE, 'rare'))!;
    const brick = l.idxOfState.get(BRICK_KEY)!;
    const onto = (pick: (a: McAction) => boolean) => {
      const m = l.compiled[at]!.find((x) => pick(x.def.action))!;
      return m.to.reduce((sum, t, k) => sum + (t === brick ? m.prob[k]! : 0), 0);
    };
    expect(onto((a) => a.currency === 'fracture')).toBeCloseTo(1 / 4, 12);
    expect(onto((a) => a.currency === 'forgemark' && a.fracture === true && a.markJp === 1 && a.markJs === 0)).toBeGreaterThanOrEqual(1 / 4);
  });

  it('plays out at the cost shown', () => {
    for (const s of [sheet, { ...sheet, forgemarks: {} }]) {
      const r = markovFromItem(world, s, start, targets, { ...opts, replay: { runs: 6_000, seed: 7 } });
      expect(r.bound).toBe('exact');
      expect([...r.policy.values()].some((a) => a.currency === 'fracture' || (a.currency === 'forgemark' && a.fracture))).toBe(true);
      expect(r.replay).toMatchObject({ ok: true });
      if (r.replay?.ok) expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
    }
  });
});
