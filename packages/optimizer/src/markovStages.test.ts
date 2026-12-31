import { describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { solveChain } from './markovChain.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { renamed } from './markovCompile.ts';
import { boneRole, markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { buildLattice } from './markovLattice.ts';
import { markovNarrowed } from './markovNarrowed.ts';
import { resolveProblem } from './markovProblem.ts';
import { surePlan } from './markovSure.ts';
import { decodeState, FLAG_NONE } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// Real solves: a loaded machine takes minutes over what takes seconds alone.
vi.setConfig({ testTimeout: 300_000 });

const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Rings')!;
const tierOf = (id: string, display: number): number => data.mods.get(`Rings/${id}`)!.tiers.length - display;
const at = (id: string, display: number, slot: number): TierTarget => ({ modId: `Rings/${id}`, minTierIndex: tierOf(id, display), slot });
const on = (id: string, display: number, fractured = false) =>
  ({ modId: `Rings/${id}`, tierName: data.mods.get(`Rings/${id}`)!.tiers[tierOf(id, display)]!.name, ...(fractured ? { fractured } : {}) });
/** Locks cheap enough to be worth playing. */
const frozen = loadFrozenPrices();
const prices: Prices = { ...frozen, currency: { ...frozen.currency, fracture: 100 }, forgemarks: { gold: 40, gold_greater: 40, gold_perfect: 40 } };
const opts: MarkovOptions = { solver: 'policy' };
/** One of its kind, and two modifiers it could have in one place: over 15,000 states without a lock. */
const ring: ItemState = { base, level: 82, rarity: 'rare', prefixes: [on('IncreasedLife', 3)], suffixes: [on('FireResistance', 3), on('Strength', 8)] };
const wanted = [
  at('IncreasedLife', 3, 0), at('FireResistance', 3, 1), at('IncreasedMana', 3, 2), at('ColdResistance', 4, 3), at('LightningResistance', 4, 3),
  at('PhysicalDamage', 4, 4), at('ChaosResistance', 3, 5),
];

const latticeOf = (start: ItemState, targets: readonly TierTarget[], o: MarkovOptions = opts) => {
  const fail = (reason: string) => ({ answer: { reason } as never });
  const p = resolveProblem(data, prices, start, targets, o, boneRole(data, prices, start, targets, o.policy), fail);
  if ('answer' in p) throw new Error(`refused: ${(p.answer as { reason?: string }).reason}`);
  const l = buildLattice(p, o, fail);
  if ('answer' in l) throw new Error('no lattice');
  return { p, l };
};

describe('a big craft on an item there is only one of (markovStages.ts)', () => {
  it('answers with the plan without locks, as a ceiling, where the locks are too much for the clock', () => {
    const now = vi.spyOn(Date, 'now');
    let ahead = 0;
    const real = performance.timeOrigin;
    now.mockImplementation(() => real + performance.now() + ahead);
    const bar: number[] = [];
    try {
      // The clock runs out as soon as the craft without locks is done.
      const r = markovFromItem(data, prices, ring, wanted, { ...opts, keepRoutes: true, maxMillis: 200_000, buildMillis: 200_000, onProgress: (e) => {
        if (e.phase === 'actions') { bar.push(e.done / e.total); if (e.done / e.total >= 0.35 - 1e-9) ahead = 1e9; }
      } });
      expect(ahead).toBe(1e9);
      const bare = markovFromItem(data, prices, ring, wanted, { ...opts, forgemarks: false, fracturing: false });
      expect(bare.bound).toBe('exact');
      expect(r).toMatchObject({ feasible: true, bound: 'upper', converged: false, underLockFree: true, outOfReach: true });
      expect(r.expectedCost / bare.expectedCost).toBeCloseTo(1, 9);
      // "Check my method" rebuilds the craft this plan is of from what the plan says was left out.
      expect(r.routes?.locate.lockCeiling).toBe(0);
      // No smaller craft can cost less, so none is solved.
      const tried = vi.fn();
      expect(markovNarrowed(data, prices, ring, wanted, { ...opts, onProgress: tried }, r)).toBe(r);
      expect(tried).not.toHaveBeenCalled();
      expect(bar.every((f, i) => f >= (bar[i - 1] ?? 0))).toBe(true);
    } finally { now.mockRestore(); }
  });

  it('answers with the plan that has locks, where one was already costed lower when the clock ran out', () => {
    const cheap: Prices = { ...prices, currency: { ...prices.currency, fracture: 1 }, forgemarks: { gold: 1, gold_greater: 1, gold_perfect: 1 } };
    const bare = markovFromItem(data, cheap, ring, wanted, { ...opts, forgemarks: false, fracturing: false });
    const now = vi.spyOn(Date, 'now');
    const real = performance.timeOrigin;
    let ahead = 0;
    now.mockImplementation(() => real + performance.now() + ahead);
    try {
      let rounds = 0;
      const r = markovFromItem(data, cheap, ring, wanted, { ...opts, maxMillis: 200_000, buildMillis: 200_000, onProgress: (e) => {
        if (e.phase !== 'actions' && ++rounds === 5) ahead = 1e9;
      } });
      expect(ahead).toBe(1e9);
      expect(r).toMatchObject({ feasible: true, bound: 'upper', converged: false, underLockFree: true });
      expect(r.expectedCost).toBeLessThan(bare.expectedCost * 0.99);
      // The locks were tried: without its Essence twins this craft might settle.
      expect(r.outOfReach).toBeUndefined();
    } finally { now.mockRestore(); }
  });

  // A Fracturing Orb picks at random: with junk on the item and no place left for it, it may lock that in for good.
  it('is offered a Fracturing Orb only where every modifier it could lock may stay', () => {
    const { l } = latticeOf(ring, wanted.filter((t) => (t.slot ?? 0) < 4), { ...opts, forgemarks: false });
    const orbs = l.compiled.flatMap((acts) => acts.filter((a) => a.def.action.currency === 'fracture'));
    expect(orbs.length).toBeGreaterThan(0);
    expect(orbs.every((a) => a.to.every((t) => l.canReach[t] === 1))).toBe(true);
    expect(l.canReach.every((r, i) => r === 1 || l.compiled[i]!.length === 0)).toBe(true);
  });

  it('builds only what the item can turn into, with every state a move leads to', () => {
    const locked: ItemState = { ...ring, suffixes: [on('FireResistance', 3, true), on('Strength', 8)] };
    const { p, l } = latticeOf(locked, wanted);
    const built = (i: number): boolean => l.compiled[i]!.length > 0;
    expect(l.N).toBeGreaterThan(20_000);
    expect(built(l.idxOfState.get(p.restartKey)!)).toBe(true);
    const open = new Set(l.compiled.flatMap((acts) => acts.flatMap((a) => a.to.filter((t) => !built(t) && l.isGoalIdx[t] !== 1))));
    expect(open.size).toBe(0);
    // Every item it can become has the fractured modifier: under half of what there is.
    expect(l.compiled.filter((acts) => acts.length > 0).length).toBeLessThan(l.N / 2);
  });

  it('builds the clean items too where the fractured modifier is one nobody asked for: they have it as well', () => {
    const locked: ItemState = { ...ring, suffixes: [on('FireResistance', 3), on('Strength', 8, true)] };
    const { p, l } = latticeOf(locked, [...wanted.slice(0, 5), at('PhysicalDamage', 4, 4), at('ColdDamage', 4, 4), at('FireDamage', 4, 4), at('ChaosResistance', 3, 3)], { ...opts, spare: { prefixes: 0, suffixes: 1 } });
    expect(l.N).toBeGreaterThan(20_000);
    expect(l.compiled[l.idxOfState.get(p.encode(0, 0, 0, 0, FLAG_NONE, 'rare'))!]!.length).toBeGreaterThan(0);
    const unbuilt = l.allStates.filter((key, i) => {
      const st = decodeState(key);
      return !st.forge && st.blocked === 0 && st.jp === 0 && st.js === 0 && l.isGoalIdx[i] !== 1 && l.compiled[i]!.length === 0;
    });
    expect(unbuilt).toEqual([]);
  });
});

describe('the plan an only item starts from (markovSure.ts)', () => {
  it('surely finishes, and costs no more than it says', () => {
    const small = wanted.slice(0, 3);
    const { l } = latticeOf(ring, small);
    const { moves, atMost } = surePlan(l);
    const isTerm = Uint8Array.from(l.isGoalIdx, (g, i) => (g === 1 || moves[i]! < 0 ? 1 : 0));
    const played = Array.from(moves, (k, i) => (k < 0 ? undefined : l.compiled[i]![k]!));
    const c = new Float64Array(l.N);
    const q = new Float64Array(l.N);
    // Each move, a bone's kept as if it dealt one modifier: its odds are those of one of the three.
    expect(solveChain({
      n: l.N, isTerm, to: played.map((a) => a?.to ?? []), prob: played.map((a) => a?.prob ?? new Float64Array(0)), cost: Float64Array.from(played, (a) => a?.cost ?? 0),
    }, c, q, { tol: 1e-9, sweeps: 1, late: () => false })).toBe(true);
    let states = 0;
    for (let i = 0; i < l.N; i++) {
      if (l.canReachPushForward[i] !== 1 || l.isGoalIdx[i] === 1) continue;
      states++;
      expect(moves[i]).toBeGreaterThanOrEqual(0);
      expect(c[i]).toBeGreaterThan(0);
      expect(c[i]!).toBeLessThanOrEqual(atMost![i]!);
    }
    expect(states).toBeGreaterThan(100);
  });

  // Improvement stops at a gain too small to see from a ceiling that high, and a free move's can be.
  it('gives no ceiling where a move is free, so the plan is costed outright', () => {
    const { l } = latticeOf(ring, wanted.slice(0, 3));
    const compiled = l.compiled.map((acts) => acts.map((a) => (a.def.action.currency === 'chaos' ? renamed(a, { ...a.def, cost: 0 }) : a)));
    expect(surePlan(l).atMost).toBeDefined();
    expect(surePlan({ ...l, compiled }).atMost).toBeUndefined();
  });
});
