import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { FRACTURE_KEY } from './cost.ts';
import { createActionSpace } from './markovActions.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { boneRole } from './markovFromItem.ts';
import { buildLattice } from './markovLattice.ts';
import { resolveProblem } from './markovProblem.ts';
import type { McTarget } from './markovState.ts';
import type { TierTarget } from './optimize.ts';
import { FLAG_JUNK_PREFIX, FLAG_NONE, decodeState, encodeState, sideIndexOf } from './markovState.ts';

// WHICH unwanted modifiers a Forgemark's marks leave on the item (`leftBy`, markovJunk.ts). Two left of three are not two fresh
// ones: read as such, a white Staff was shown 5% under what it costs to play (random crafts 172 and 7, 2026-12-31). One wanted
// prefix T beside five families of very different weights, so the difference is plain; every number is checked against each
// way of getting there, played out one modifier at a time.
const T = 100;
const W = [600, 200, 100, 60, 40];
const LEVEL = 64;
const mod = (id: string, weight: number, type: 'prefix' | 'suffix' = 'prefix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
const mods = [mod('T', T), ...W.map((w, i) => mod(`J${i}`, w)), mod('S', 50, 'suffix')];
const base: ItemBase = {
  id: 'Q', name: 'Q', category: 'Quarterstaves',
  pools: {
    normal: { prefixes: ['T', ...W.map((_, i) => `J${i}`)], suffixes: [] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['Q', base]]) };
const list: McTarget[] = [{ mods: [{ mod: data.mods.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];
const TOTAL = T + W.reduce((a, b) => a + b, 0);

/** Every ordered way `n` unwanted modifiers can land one after the other on `on`, with its odds. */
const land = (n: number, on: readonly number[] = []): { on: number[]; p: number }[] => {
  if (n === 0) return [{ on: [...on], p: 1 }];
  const free = W.reduce((a, w, i) => (on.includes(i) ? a : a + w), 0);
  return W.flatMap((w, i) => (on.includes(i) ? [] : land(n - 1, [...on, i]).map((x) => ({ on: x.on, p: (x.p * w) / free }))));
};
/** …less `k` of them picked at random, the first `keep` never among them. */
const pick = (from: readonly { on: number[]; p: number }[], k: number, keep = 0): { on: number[]; p: number }[] => (k === 0 ? [...from]
  : pick(from.flatMap(({ on, p }) => on.slice(keep).map((x) => ({ on: on.filter((y) => y !== x), p: p / (on.length - keep) }))), k - 1, keep));
/** How often the next roll beside them is the wanted one, `beside` being what the other side adds to the pool. */
const landsT = (ways: readonly { on: number[]; p: number }[], beside = 0): number => {
  const all = ways.reduce((a, x) => a + x.p, 0);
  return ways.reduce((a, { on, p }) => a + (p / all) * (T / (TOTAL + beside - on.reduce((s, i) => s + W[i]!, 0))), 0);
};

const space = (replaceable: boolean) => createActionSpace({
  data, prices: { currency: { exalt: 1 }, omens: {} }, level: LEVEL, pools: base.pools, list, side: sideIndexOf(list), desecratable: false,
  bossTargetable: false, junkFamilies: true, limits: { prefixes: 5, suffixes: 0 },
  ...(replaceable ? { restart: { cost: 1, dist: new Map([[encodeState(0, 0, 0, 0, FLAG_NONE, 'normal'), 1]]) } } : {}),
});
const NONE = { marked: 0, landed: 0 };
const plan = (held: number, marked: number, landed: number, { replaceable = true, flagged = FLAG_NONE } = {}): number => {
  const s = decodeState(encodeState(0, 0, held, 0, flagged, 'rare'));
  return space(replaceable).addOutcomes(s, 0, { prefix: { marked, landed }, suffix: NONE }).get(encodeState(1, 0, held, 0, flagged, 'rare')) ?? 0;
};

describe('what a Forgemark’s marks leave on the item', () => {
  it('is what is left of the modifiers that were there, not as many fresh ones', () => {
    const played = landsT(pick(land(3), 1));
    expect(plan(2, 1, 0)).toBeCloseTo(played, 12);
    // The reading before, two fresh ones, promised a fifth more.
    expect(landsT(land(2))).toBeGreaterThan(played * 1.2);
    expect(plan(1, 2, 0)).toBeCloseTo(landsT(pick(land(3), 2)), 12);
    expect(plan(1, 1, 0)).toBeCloseTo(landsT(pick(land(2), 1)), 12);
  });

  it('with two marks, has what the first reveal put back beside it', () => {
    const left = pick(land(3), 2);
    const played = landsT(left.flatMap(({ on, p }) => land(1, on).map((x) => ({ on: x.on, p: x.p * p }))));
    expect(plan(2, 2, 1)).toBeCloseTo(played, 12);
  });

  it('on an item that is cleaned and rolled again, starts from what that leaves', () => {
    const three = land(3).map(({ on }) => ({ on, p: on.reduce((a, i) => a * W[i]!, 1) }));
    expect(plan(2, 1, 0, { replaceable: false })).toBeCloseTo(landsT(pick(three, 1)), 12);
  });

  it('never took off the one a bone placed, unless that is the one marked', () => {
    // Nothing desecrated to land in this pool, so the bone's is drawn like the rest, first.
    expect(plan(2, 1, 0, { flagged: FLAG_JUNK_PREFIX })).toBeCloseTo(landsT(pick(land(3), 1, 1)), 12);
  });

  it('changes nothing where no unwanted modifier was marked on that side', () => {
    const s = decodeState(encodeState(0, 0, 2, 0, FLAG_NONE, 'rare'));
    expect(plan(2, 0, 0)).toBe(space(true).addOutcomes(s, 0).get(encodeState(1, 0, 2, 0, FLAG_NONE, 'rare')));
  });
});

describe('a Forgemark in the true cost', () => {
  const currency = { transmute: 1, augment: 1, regal: 1, alchemy: 4, exalt: 1, annul: 30, chaos: 40, desecrate: 2 };
  const prices: Prices = { currency, omens: {}, forgemarks: { iron: 3, iron_greater: 9, iron_perfect: 27 } };
  const full: ItemBase = { ...base, pools: { ...base.pools, normal: { ...base.pools.normal, suffixes: ['S'] } } };
  const world: PatchData = { ...data, bases: new Map([['Q', full]]) };
  const white: ItemState = { base: full, level: LEVEL, rarity: 'normal', prefixes: [], suffixes: [] };
  const opts: MarkovOptions = { restartCost: 60, tolerance: 1e-9, spare: { prefixes: 2, suffixes: 3 } };

  /** How often marking an unwanted prefix (or `marks`) of the three in state `key`, `flagged` with the bone's or not, lands the wanted one. */
  const lands = (key: string, flagged: boolean, { targets = [{ modId: 'T' }], sheet = prices, marks = 1, orb = false }:
  { targets?: TierTarget[]; sheet?: Prices; marks?: number; orb?: boolean } = {}): number => {
    const fail = (reason: string) => ({ answer: { reason } as never });
    const p = resolveProblem(world, sheet, white, targets, opts, boneRole(world, sheet, white, targets, opts.policy), fail);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, fail);
    if ('answer' in l) throw new Error('no lattice');
    const m = l.compiled[l.idxOfState.get(key as never)!]!.find(({ def: { action: a } }) => a.currency === 'forgemark' && a.strength === 'base'
      && a.markJp === marks && a.markJs === 0 && (a.markFlagged === true) === flagged && (a.fracture === true) === orb)!;
    return m.to.reduce((sum, t, k) => sum + ((decodeState(l.allStates[t]!).present & 1) !== 0 ? m.prob[k]! : 0), 0);
  };

  it('reads its reveal that way', () => {
    expect(lands(encodeState(0, 0, 3, 0, FLAG_NONE, 'rare'), false)).toBeCloseTo(landsT(pick(land(3), 1), 50), 12);
  });

  it('marking the bone’s own modifier leaves the two that were there before it, as they landed', () => {
    expect(lands(encodeState(0, 0, 3, 0, FLAG_JUNK_PREFIX, 'rare'), true)).toBeCloseTo(landsT(land(2), 50), 12);
  });

  it('with an orb between two marks and the reveal, draws the second beside what the first put back', () => {
    // S is on the item, so nothing can land on the suffix side. The orb locks one and changes no draw.
    const first = landsT(pick(land(3), 2));
    const second = landsT(pick(land(3), 2).flatMap(({ on, p }) => land(1, on).map((x) => ({ on: x.on, p: x.p * p }))));
    const sheet = { ...prices, currency: { ...currency, [FRACTURE_KEY]: 1 } };
    const got = lands(encodeState(0b10, 0, 3, 0, FLAG_NONE, 'rare'), false, { targets: [{ modId: 'T' }, { modId: 'S' }], sheet, marks: 2, orb: true });
    expect(got).toBeCloseTo(first + (1 - first) * second, 12);
  });
});
