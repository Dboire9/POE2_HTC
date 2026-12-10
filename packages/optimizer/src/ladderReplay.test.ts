import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { LadderReplayResult } from './ladder.ts';
import { replayLadder } from './ladderReplay.ts';
import type { CompiledAction } from './markovLattice.ts';
import { ladderFromItem } from './ladder.ts';
import type { LadderResult } from './ladder.ts';
import type { MiniCraft } from './__fixtures__/ladderCrafts.ts';
import { AB, miniCraft, sheet, workedExample } from './__fixtures__/ladderCrafts.ts';
import type { TierTarget } from './optimize.ts';

function played(r: LadderResult): LadderReplayResult {
  if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
  return r.replay;
}

/**
 * The ladder played on real items, checked three ways: the mean against the exact value (3 standard
 * errors), the three counters that must be zero, and every (state, move) pair visited often enough against
 * the model's own odds (4 standard errors). Where the model is exact — here, one junk family, so the
 * mean-field family exclusion has nothing to be wrong about — all three have to hold.
 */
function agrees(c: MiniCraft, start: ItemState, targets: readonly TierTarget[], runs: number, seed: number) {
  const r = ladderFromItem(c.data, c.prices, start, targets, { tolerance: 1e-12, replay: { runs, seed } });
  expect(r.feasible).toBe(true);
  expect(r.bound).toBe('exact');
  const rp = played(r);
  expect(rp.runs).toBe(runs);
  expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  expect(rp.lockedLostBeyondLast).toBe(0);
  expect(rp.unmodelled).toBe(0);
  expect(rp.offPlan).toBe(0);
  return { r, rp };
}

describe('the ladder replay', () => {
  it('F2: mean within 3 SE of 28/3, zero losses beyond the last, every outcome modelled', () => {
    const c = workedExample(2);
    const { r, rp } = agrees(c, c.held(), AB, 60_000, 7);
    expect(r.expectedCost).toBeCloseTo(28 / 3, 9);
    // The model expects some falls per craft, and the dice give about that many.
    expect(r.fallsPerCraft).toBeGreaterThan(0.3);
    expect(Math.abs(rp.fallsPerCraft - r.fallsPerCraft)).toBeLessThan(0.02);
  });

  it('F2: every (state, move) pair seen 1,000 times matches the model within 4 SE', () => {
    const c = workedExample(2);
    const r = ladderFromItem(c.data, c.prices, c.held(), AB, { tolerance: 1e-12, replay: { runs: 60_000, seed: 3 } });
    const rp = played(r);
    expect(rp.transitions.length).toBeGreaterThanOrEqual(5);
    for (const t of rp.transitions) {
      expect(t.outcomes.reduce((s, o) => s + o.model, 0), `${t.state} outcomes sum to 1`).toBeCloseTo(1, 12);
      expect(t.worstZ, `${t.state} ${t.move.currency}`).toBeLessThan(4);
    }
  });

  it('a craft with an off-tier roll (a blocked target) and a held mod agrees too', () => {
    // A rolls at three tiers and the craft wants the top: the other two block it until annulled.
    const c = miniCraft(
      [{ id: 'A', type: 'prefix', weights: [3, 2, 1] }, { id: 'J', type: 'prefix', weights: [2] },
        { id: 'B', type: 'suffix', weights: [1] }, { id: 'C', type: 'suffix', weights: [2] }],
      { prefixes: 2, suffixes: 2 }, sheet(1),
    );
    const targets: TierTarget[] = [{ modId: 'A', minTierIndex: 2 }, { modId: 'B' }, { modId: 'C' }];
    const { rp } = agrees(c, c.held([{ id: 'C' }]), targets, 60_000, 5);
    expect(rp.transitions.length).toBeGreaterThanOrEqual(4);
    for (const t of rp.transitions) expect(t.worstZ, `${t.state} ${t.move.currency}`).toBeLessThan(4);
  });

  it('a craft whose best move is a plain Chaos Orb: its removal and its add are what the model says', () => {
    // One prefix slot, held by junk; a Chaos (0.5) is cheaper than an Annulment and an Exalt (2), so the
    // policy spams Chaos at the one-mod-or-fewer item — the only place a plain Chaos is legal.
    const c = miniCraft(
      [{ id: 'A', type: 'prefix', weights: [1] }, { id: 'J1', type: 'prefix', weights: [2] }, { id: 'J2', type: 'prefix', weights: [3] }],
      { prefixes: 1, suffixes: 0 }, { currency: { exalt: 1, annul: 1, chaos: 0.5 }, omens: {} },
    );
    const { r, rp } = agrees(c, c.held([{ id: 'J1' }]), [{ modId: 'A' }], 40_000, 13);
    expect([...r.policy.values()].some((a) => a.currency === 'chaos')).toBe(true);
    expect(rp.movesPerCraft['chaos']).toBeGreaterThan(1);
    expect(r.expectedCost).toBeCloseTo(0.5 * 6, 9); // one Chaos in six lands A: six Chaos Orbs on average
    for (const t of rp.transitions) expect(t.worstZ, t.state).toBeLessThan(4);
  });

  it('its counters are live: an illegal move, an outcome the model lacks and a state with no move are each counted', () => {
    // Take F2's solved lattice and, at "B then A locked, junk on the prefix", hand the policy a PLAIN Annulment —
    // which the ladder never would, since it can take B, locked and not the last. The replay must see it.
    const c = workedExample(2);
    const r = ladderFromItem(c.data, c.prices, c.held(), AB, { tolerance: 1e-12, keepLattice: true });
    const ctx = r.replayContext!;
    const lat = ctx.lat;
    const at = lat.idxOf.get('1,0|0|1|0|0')!; // stack B, A; one junk prefix
    const goal = lat.idxOf.get('1,0|0|0|0|0')!;
    const fall = lat.idxOf.get('1|0|1|0|0')!; // A removed: B and the junk
    const lostB = lat.idxOf.get('0|0|1|0|0')!; // B removed: A and the junk
    const annul = (to: number[]): CompiledAction => ({
      def: { action: { currency: 'annul' }, cost: 1, dist: new Map() }, cost: 1, selfProb: 0, offer: 1, rerollCost: Infinity,
      isRestart: false, to: Int32Array.from(to), prob: Float64Array.from(to.map(() => 1 / to.length)), order: new Int32Array(0),
    });
    const play = (to: number[]) => {
      const compiled = lat.compiled.map((a) => [...a]);
      compiled[at] = [annul(to)];
      const pol = Int32Array.from(ctx.pol);
      pol[at] = 0;
      const rp = replayLadder({ ...ctx, lat: { ...lat, compiled }, pol }, { runs: 400, seed: 2 });
      if (!rp.ok) throw new Error(rp.reason);
      return rp;
    };
    const all = play([goal, fall, lostB]);
    expect(all.lockedLostBeyondLast).toBeGreaterThan(0);
    expect(all.unmodelled).toBe(0);
    // …and with B's outcome left out of the model, the dice still reach it: unmodelled.
    expect(play([goal, fall]).unmodelled).toBeGreaterThan(0);
    // A state the policy has no move for is off the plan.
    const pol = Int32Array.from(ctx.pol);
    pol[at] = -1;
    const stuck = replayLadder({ ...ctx, pol }, { runs: 400, seed: 2 });
    if (!stuck.ok) throw new Error(stuck.reason);
    expect(stuck.offPlan).toBeGreaterThan(0);
  });

  it('the replay is reproducible from its seed', () => {
    const c = workedExample(2);
    const run = (seed: number) => played(ladderFromItem(c.data, c.prices, c.held(), AB, { tolerance: 1e-12, replay: { runs: 2000, seed } })).meanCost;
    expect(run(9)).toBe(run(9));
    expect(run(9)).not.toBe(run(10));
  });
});

describe('the ladder replay on real data', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const prices = loadFrozenPrices();

  it('a Wand: two prefixes and a suffix from an empty Rare — the exact value is what the dice give', () => {
    const base = data.bases.get('Wands')!;
    const ids = [...base.pools.normal.prefixes.slice(0, 2), ...base.pools.normal.suffixes.slice(0, 1)];
    const top = (id: string): number => data.mods.get(id)!.tiers.length - 1;
    const targets: TierTarget[] = ids.map((id) => ({ modId: id, minTierIndex: Math.max(0, top(id) - 1) }));
    const start: ItemState = { base, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    const r = ladderFromItem(data, prices, start, targets, { tolerance: 1e-6, replay: { runs: 10_000, seed: 21 } });
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    const rp = played(r);
    expect(rp.lockedLostBeyondLast).toBe(0);
    expect(rp.unmodelled).toBe(0);
    expect(rp.offPlan).toBe(0);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
    for (const t of rp.transitions) expect(t.worstZ, t.state).toBeLessThan(4);
  });
});
