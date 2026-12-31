import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { FOUND_PRICES } from './foundPrices.ts';
import { FRACTURE_KEY, fractureActions } from './markovFracture.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { resolveProblem } from './markovProblem.ts';
import { buildLattice } from './markovLattice.ts';
import type { TierTarget } from './optimize.ts';
import type { McState, McTarget } from './markovState.ts';
import { BRICK_KEY, FLAG_JUNK_PREFIX, FLAG_NONE, decodeState, encodeState, flagTarget, forgedKey } from './markovState.ts';

// No Forgemark is priced in this sheet, so every fractured modifier here is the Fracturing Orb's.
// A (prefix, two tiers) and B (suffix) are wanted among heavier junk: hard to land, dear to lose.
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
const currency = {
  transmute: 1, augment: 1, regal: 1, alchemy: 4, exalt: 1, annul: 1, chaos: 20, [FRACTURE_KEY]: 5,
};
const prices: Prices = { currency, omens: {} };
const { [FRACTURE_KEY]: _orb, ...rest } = currency;
const noOrb: Prices = { currency: rest, omens: {} };
const any: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
const top: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }];
const white: ItemState = { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
const held: ItemState = {
  base, level: 82, rarity: 'rare',
  prefixes: [{ modId: 'A', tierName: 'a2' }, { modId: 'J1', tierName: 'j' }],
  suffixes: [{ modId: 'K1', tierName: 'k' }, { modId: 'K2', tierName: 'k' }],
};
const spare = { prefixes: 2, suffixes: 2 };

const latticeOf = (start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, sheet: Prices = prices) => {
  const fail = (reason: string) => ({ answer: { reason } as never });
  const p = resolveProblem(data, sheet, start, targets, opts, boneRole(data, sheet, start, targets, opts.policy), fail);
  if ('answer' in p) throw new Error('refused');
  const l = buildLattice(p, opts, fail);
  if ('answer' in l) throw new Error('no lattice');
  return { p, l };
};
const played = (r: ReplayReport | undefined): ReplayResult => {
  if (!r || !r.ok) throw new Error(r ? r.reason : 'not replayed');
  return r;
};

describe('an item with an unwanted modifier locked on it', () => {
  const lockedJunk = (l: ReturnType<typeof latticeOf>['l']) => l.allStates.flatMap((k, i) => {
    const f = decodeState(k).forge;
    return f && f.fp === 0 ? [{ junk: f.fjp + f.fjs, moves: l.compiled[i]!.map((m) => m.def.action.currency) }] : [];
  });

  it('is only started over where no finished item may hold one, since every other move just delays that', () => {
    const { l } = latticeOf(white, any, { restartCost: 1 });
    const locked = lockedJunk(l);
    expect(locked.length).toBeGreaterThan(20);
    for (const s of locked) expect(s.moves).toEqual(['restart']);
  });

  it('is crafted on where the finished item has room for it', () => {
    const { l } = latticeOf(white, any, { restartCost: 1, spare });
    expect(lockedJunk(l).filter((s) => s.moves.length > 3).length).toBeGreaterThan(20);
  });
});

describe('what a Fracturing Orb does to an item', () => {
  const wanted = (id: string, source: Mod['source'] = 'normal'): McTarget =>
    ({ type: data.mods.get(id)!.type, mods: [{ mod: { ...data.mods.get(id)!, source }, minIndex: 0 }] }) as unknown as McTarget;
  const list = [wanted('A'), wanted('B')];
  const rare = (o: Partial<McState>): McState => ({ present: 0, blocked: 0, jp: 0, js: 0, flagged: FLAG_NONE, rarity: 'rare', ...o });
  const at = (s: McState, restart = true, l = list) => fractureActions(s, l, prices, restart);
  const key = (s: McState, fp: number, fjp: number, fjs: number) =>
    forgedKey(encodeState(s.present, s.blocked, s.jp - fjp, s.js - fjs, s.flagged, 'rare'), { fp, fjp, fjs });

  it('locks one modifier, each as likely as the next, and changes nothing else', () => {
    const s = rare({ present: 0b01, jp: 1, js: 2 });
    const [orb] = at(s);
    expect(orb!.cost).toBe(5);
    expect(Object.fromEntries(orb!.dist)).toEqual({
      [key(s, 0b01, 0, 0)]: 1 / 4, [key(s, 0, 1, 0)]: 1 / 4, [key(s, 0, 0, 1)]: 1 / 2,
    });
  });

  it('needs a Rare with four modifiers, none of them fractured', () => {
    expect(at(rare({ present: 0b11, jp: 1 }))).toEqual([]);
    expect(at(rare({ present: 0b01, js: 1, rarity: 'magic' }))).toEqual([]);
    const s = rare({ present: 0b11, jp: 1, js: 1 });
    expect(at(s)).toHaveLength(1);
    expect(at({ ...s, forge: { fp: 0b01, fjp: 0, fjs: 0 } })).toEqual([]);
    // An essence's own fractured modifier counts as fractured.
    expect(at(s, true, [{ ...list[0]!, fractured: true }, list[1]!])).toEqual([]);
  });

  it('never locks a desecrated modifier, nor counts it among the four', () => {
    // Four modifiers, one of them the bone's: three it could lock.
    expect(at(rare({ present: 0b01, jp: 1, js: 2, flagged: FLAG_JUNK_PREFIX }))).toEqual([]);
    expect(at(rare({ present: 0b01, jp: 1, js: 2, flagged: flagTarget(0) }))).toEqual([]);
    expect(at(rare({ present: 0b01, jp: 1, js: 2 }), true, [wanted('A', 'desecrated'), list[1]!])).toEqual([]);
    // Five, one of them the bone's: the other four, a quarter each.
    const s = rare({ present: 0b01, jp: 2, js: 2, flagged: FLAG_JUNK_PREFIX });
    const [orb] = at(s);
    expect(Object.fromEntries(orb!.dist)).toEqual({
      [key(s, 0b01, 0, 0)]: 1 / 4, [key(s, 0, 1, 0)]: 1 / 4, [key(s, 0, 0, 1)]: 1 / 2,
    });
  });

  it('ends the attempt when it locks what blocks a wanted modifier, so a held item is never offered it', () => {
    const s = rare({ blocked: 0b01, jp: 1, js: 2 });
    expect(at(s)[0]!.dist.get(BRICK_KEY)).toBe(1 / 4);
    expect(at(s, false)).toEqual([]);
  });

  // Random craft 165 (2026-12-31): the wanted desecrated modifier was read as locked out of the orb's reach whatever stood there.
  it('may lock an ordinary modifier that blocks a wanted DESECRATED one, but not the one a bone put there', () => {
    const l = [list[0]!, wanted('B', 'desecrated')];
    const s = rare({ present: 0b01, blocked: 0b10, jp: 1, js: 1 });
    expect(Object.fromEntries(at(s, true, l)[0]!.dist)).toEqual({
      [key(s, 0b01, 0, 0)]: 1 / 4, [key(s, 0, 1, 0)]: 1 / 4, [key(s, 0, 0, 1)]: 1 / 4, [BRICK_KEY]: 1 / 4,
    });
    expect(at(s, false, l)).toEqual([]);
    const boned = rare({ ...s, js: 2, flagged: flagTarget(1) });
    expect(at(boned, true, l)[0]!.dist.get(BRICK_KEY)).toBeUndefined();
    expect(at(boned, false, l)).toHaveLength(1);
  });
});

describe('the Fracturing Orb in the true cost', () => {
  it('is worth its price where a hard modifier is dear to lose, and agrees with its replay', () => {
    const opts: MarkovOptions = { restartCost: 0, tolerance: 1e-9 };
    const without = markovFromItem(data, noOrb, white, top, opts);
    for (const seed of [3, 4]) {
      const r = markovFromItem(data, prices, white, top, { ...opts, replay: { runs: 4_000, seed } });
      expect(r.bound).toBe('exact');
      expect(r.expectedCost).toBeLessThan(without.expectedCost * 0.8);
      const rp = played(r.replay);
      expect(rp.movesPerCraft[FRACTURE_KEY] ?? 0).toBeGreaterThan(0.1);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
    }
  });

  // Value iteration pinned a forged item at Infinity until it was built, the FINISHED one with it, so no plan
  // could end on a fractured item: it read this craft as if the orb did not exist, and called that exact.
  it('costs the same by value iteration as by policy iteration', () => {
    const cost = (solver: 'value' | 'policy') => {
      const r = markovFromItem(data, prices, white, top, { restartCost: 0, tolerance: 1e-9, solver });
      expect(r.bound).toBe('exact');
      return r.expectedCost;
    };
    expect(cost('value')).toBeCloseTo(cost('policy'), 4);
  });

  it('on an item you hold, it is used once at most and the replay agrees', () => {
    const r = markovFromItem(data, prices, held, top, { spare, tolerance: 1e-9, replay: { runs: 4_000, seed: 5 } });
    const rp = played(r.replay);
    expect(rp.movesPerCraft[FRACTURE_KEY] ?? 0).toBeGreaterThan(0);
    expect(rp.movesPerCraft[FRACTURE_KEY]!).toBeLessThanOrEqual(1);
    expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.05);
  });

  it('is absent without a price, when the player has none, when switched off, and on a fractured item', () => {
    const plain = latticeOf(white, any, { restartCost: 0 }, noOrb);
    const states = (start: ItemState, opts: MarkovOptions, sheet?: Prices) => latticeOf(start, any, { restartCost: 0, ...opts }, sheet).l.N;
    expect(plain.p.fracturing).toBe(false);
    expect(states(white, {})).toBeGreaterThan(plain.l.N);
    expect(states(white, { fracturing: false })).toBe(plain.l.N);
    expect(states(white, { policy: { excluded: new Set([FRACTURE_KEY]) } })).toBe(plain.l.N);
    const locked: ItemState = { ...held, prefixes: [{ ...held.prefixes[0]!, fractured: true }, held.prefixes[1]!] };
    expect(latticeOf(locked, any, { spare }).p.fracturing).toBe(false);
  });

  it('is never offered on a tablet: nothing read says it works there', () => {
    const tablet: ItemState = { ...held, base: { ...base, category: 'Tablets' } };
    expect(latticeOf(tablet, any, { spare }).p.fracturing).toBe(false);
    expect(latticeOf(held, any, { spare }).p.fracturing).toBe(true);
  });

  it('is not part of the crafts planned on what you find (no found weight)', () => {
    expect(FOUND_PRICES.currency[FRACTURE_KEY]).toBeUndefined();
  });
});
