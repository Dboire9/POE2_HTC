import { describe, it, expect } from 'vitest';
import type { Chain } from './markovChain.ts';
import { LOOP_MAX_STATES, isCheaper, solveChain } from './markovChain.ts';
import { solveDenseInPlace } from './denseSolve.ts';

/** A chain from its edges: `[from, to, chance]`. A state that starts none is where the chain ends. */
function chainOf(n: number, cost: number, edges: readonly (readonly [number, number, number])[]): Chain {
  const to: number[][] = Array.from({ length: n }, () => []);
  const prob: number[][] = Array.from({ length: n }, () => []);
  for (const [i, t, p] of edges) { to[i]!.push(t); prob[i]!.push(p); }
  return {
    n, isTerm: Uint8Array.from(to, (e) => (e.length === 0 ? 1 : 0)), cost: new Float64Array(n).fill(cost),
    to: to.map((e) => Int32Array.from(e)), prob: prob.map((e) => Float64Array.from(e)),
  };
}
const free = { tol: 1e-12, sweeps: 1_000_000, late: () => false };
/** State 0 is the finish and state 1 a start over (`q` = 1) in every chain here. */
const solved = (chain: Chain, limits = free): { ok: boolean; c: Float64Array; q: Float64Array } => {
  const c = new Float64Array(chain.n);
  const q = new Float64Array(chain.n);
  q[1] = 1;
  return { ok: solveChain(chain, c, q, limits), c, q };
};

describe('one plan’s chain, loop by loop', () => {
  it('costs a loop that two moves undo, worked out by hand', () => {
    // 2 → 3 always; 3 finishes half the time, starts over 1 time in 4, else goes back to 2. Two moves a lap, 4/3 laps.
    const r = solved(chainOf(4, 1, [[2, 3, 1], [3, 0, 0.5], [3, 1, 0.25], [3, 2, 0.25]]));
    expect(r.c[2]).toBeCloseTo(8 / 3, 14);
    expect(r.c[3]).toBeCloseTo(5 / 3, 14);
    expect(r.q[2]).toBeCloseTo(1 / 3, 14);
  });

  it('stays exact on a loop left once in a hundred million million turns', () => {
    const p = 1e-14; // 1 − p keeps two digits of it, so taking the chance of leaving from there would be 1% out
    const { c } = solved(chainOf(4, 1, [[2, 3, 1], [3, 0, p], [3, 2, 1 - p]]));
    expect(c[3]! * p / 2).toBeCloseTo(1, 12);
  });

  it('a loop with no way out costs Infinity, and so does what always ends in it', () => {
    const r = solved(chainOf(6, 1, [[2, 3, 1], [3, 2, 1], [4, 2, 1], [5, 0, 1]]));
    expect(r.ok).toBe(true);
    expect([...r.c.subarray(2)]).toEqual([Infinity, Infinity, Infinity, 1]);
    expect([...r.q.subarray(2)]).toEqual([1, 1, 1, 0]); // read as never finishing, not as a number that is none
  });

  it('agrees with a plain linear solve on random chains', () => {
    let seed = 7;
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let trial = 0; trial < 40; trial++) {
      const n = 12;
      const edges: [number, number, number][] = [];
      for (let i = 2; i < n; i++) {
        const w = Array.from({ length: 4 }, () => [Math.floor(rnd() * n), rnd()] as const);
        const sum = w.reduce((s, [, x]) => s + x, 0);
        for (const [t, x] of w) edges.push([i, t, 0.95 * x / sum]);
        edges.push([i, i % 2, 0.05]); // every state can end, so the system has one answer
      }
      const { c, q } = solved(chainOf(n, 3, edges));
      const m = n - 2;
      const A = new Float64Array(m * m);
      const [bc, bq] = [new Float64Array(m).fill(3), new Float64Array(m)];
      for (let i = 0; i < m; i++) A[i * m + i] = 1;
      for (const [i, t, p] of edges) {
        if (t >= 2) A[(i - 2) * m + t - 2]! -= p;
        else if (t === 1) bq[i - 2]! += p;
      }
      expect(solveDenseInPlace(A, m, [bc, bq])).toBe(true);
      for (let i = 0; i < m; i++) {
        expect(c[i + 2]! / bc[i]!).toBeCloseTo(1, 11);
        expect(q[i + 2]).toBeCloseTo(bq[i]!, 11);
      }
    }
  });

  it('sweeps a loop too large to eliminate, and says so when it ran out of sweeps or time', () => {
    // A ring: each state finishes half the time, else passes on. 2 moves on average, from anywhere.
    const n = LOOP_MAX_STATES + 3;
    const ring = chainOf(n, 1, Array.from({ length: n - 2 }, (_, k) => k + 2)
      .flatMap((i) => [[i, 0, 0.5], [i, i + 1 < n ? i + 1 : 2, 0.5]] as [number, number, number][]));
    const { ok, c } = solved(ring);
    expect(ok).toBe(true);
    expect(c[2]).toBeCloseTo(2, 9);
    expect(solved(ring, { ...free, sweeps: 1 }).ok).toBe(false);
    expect(solved(ring, { ...free, late: () => true }).ok).toBe(false);
  });
});

it('does not swap two moves that differ by rounding', () => {
  const held = 69226.05617037418; // the two an Amulet's plan swapped without end
  expect(isCheaper(held * (1 - 2.1e-16), held)).toBe(false);
  expect(isCheaper(held, held)).toBe(false);
  expect(isCheaper(held * (1 - 1e-9), held)).toBe(true);
  expect(isCheaper(5, Infinity)).toBe(true);
});
