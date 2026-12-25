// What a FIXED plan costs from each state: the exact answer, loop by loop, for the true-cost solver's evaluation step
// (`evaluateClosedForm`, markovSolve.ts).
//
// Under one plan a state leads to a handful of others. Most of the chain has no way back; what does (an Annul and an Exalt
// that undo each other) forms small LOOPS, strongly connected groups of tens to a few hundred states among thousands.
// Sweeping the whole chain until it stops moving took 5,000 to 10,000 passes on a five-modifier Amulet, since a loop that
// is left once in a thousand turns settles once in a thousand turns, and it could look settled while it was not. So:
//
//  1. Find the groups (Tarjan). They come out with every group after all those it leads to, which is the order to solve in.
//  2. Solve each one outright, by eliminating its states one at a time (`eliminate`).
//
// THE ELIMINATION NEVER SUBTRACTS (Grassmann, Taksar and Heyman's form): the chance of leaving a state is added up from
// where it goes, not taken as 1 minus the chance of staying. Every number is a sum of products of positive ones, so a loop
// left once in a million turns is as accurate as any other.

/** One plan's chain. A terminal state's `c` and `q` are already known; every other state has its moves here. */
export interface Chain {
  readonly n: number;
  readonly isTerm: Uint8Array;
  readonly to: readonly (readonly number[])[];
  readonly prob: readonly Float64Array[];
  /** What the state's move costs, once. */
  readonly cost: Float64Array;
}
export interface ChainLimits {
  /** For a loop too large to eliminate, which is swept: when to call it settled, and when to give up. */
  readonly tol: number;
  readonly sweeps: number;
  readonly late: () => boolean;
}

/**
 * The largest loop eliminated outright; a larger one is swept. States lead to few others, so most steps are skipped: 1,291
 * states, the largest seen (a Bow's five best modifiers), took 0.1 s, where 20,000 sweeps did not settle it.
 */
export const LOOP_MAX_STATES = 3_000;

/**
 * Is a move worth giving up another for? Two that cost the same differ in the last digit, and which one looks cheaper
 * changes with every evaluation: an Amulet's plan swapped two of them for 190 rounds with nothing left to gain. So a gain
 * under one part in a million million is rounding.
 */
export const isCheaper = (cost: number, held: number): boolean => cost < held * (1 - 1e-12);

/**
 * Fill `c` (expected cost until the chain ends) and `q` (chance it ends in a terminal weighted by its `q`: a start over)
 * for every state that is not terminal. A state that can never leave its loop costs Infinity. False when it ran out of time
 * or sweeps: `c` and `q` then hold nothing to read.
 */
export function solveChain(chain: Chain, c: Float64Array, q: Float64Array, limits: ChainLimits): boolean {
  if (limits.late()) return false; // the clock is the caller's, however quick this is
  const { n, isTerm, to, prob } = chain;
  const seen = new Int32Array(n).fill(-1); // the order a state was first met in
  const low = new Int32Array(n);
  const open = new Uint8Array(n);
  const next = new Int32Array(n); // the next edge to follow
  const at = new Int32Array(n).fill(-1); // a state's row in the loop being solved
  const stack: number[] = [];
  const path: number[] = [];
  let met = 0;
  const meet = (i: number): void => { seen[i] = low[i] = met++; open[i] = 1; stack.push(i); path.push(i); };

  for (let root = 0; root < n; root++) {
    if (isTerm[root] === 1 || seen[root] !== -1) continue;
    meet(root);
    while (path.length > 0) {
      const v = path[path.length - 1]!;
      const e = next[v]!;
      if (e < to[v]!.length) {
        next[v] = e + 1;
        const w = to[v]![e]!;
        if (isTerm[w] === 1 || prob[v]![e]! <= 0) continue;
        if (seen[w] === -1) meet(w);
        else if (open[w] === 1 && seen[w]! < low[v]!) low[v] = seen[w]!;
        continue;
      }
      path.pop();
      const parent = path[path.length - 1];
      if (parent !== undefined && low[v]! < low[parent]!) low[parent] = low[v]!;
      if (low[v] !== seen[v]) continue;
      // `v` closes a loop: everything above it on the stack is in it, and all it leads to is solved.
      const loop = stack.splice(stack.lastIndexOf(v));
      for (const i of loop) open[i] = 0;
      if (loop.length > 32 && limits.late()) return false;
      if (loop.length <= LOOP_MAX_STATES) eliminate(chain, loop, at, c, q);
      else if (!sweep(chain, loop, c, q, limits)) return false;
    }
  }
  return true;
}

/** Solve one loop exactly. Its states are taken out from the last to the first, then read back in the other order. */
function eliminate(chain: Chain, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array): void {
  const { to, prob, cost } = chain;
  const m = loop.length;
  loop.forEach((i, r) => { at[i] = r; });
  const P = new Float64Array(m * m);
  const cost1 = new Float64Array(m); // paid from here before the loop is left, plus what comes after it
  const over = new Float64Array(m);
  const out = new Float64Array(m); // the chance of leaving the loop
  for (let r = 0; r < m; r++) {
    const i = loop[r]!;
    cost1[r] = cost[i]!;
    for (let j = 0; j < to[i]!.length; j++) {
      const t = to[i]![j]!;
      const p = prob[i]![j]!;
      if (p <= 0 || t === i) continue; // staying put is what the other chances leave over
      const col = at[t]!;
      if (col >= 0) { P[r * m + col] = P[r * m + col]! + p; continue; }
      out[r] = out[r]! + p;
      cost1[r] = cost1[r]! + p * c[t]!;
      over[r] = over[r]! + p * q[t]!;
    }
  }
  const leave = new Float64Array(m);
  for (let k = m - 1; k >= 0; k--) {
    let s = out[k]!;
    for (let j = 0; j < k; j++) s += P[k * m + j]!;
    leave[k] = s;
    if (s <= 0) continue; // nothing leads out: see below
    for (let r = 0; r < k; r++) {
      const f = P[r * m + k]! / s;
      if (f === 0) continue;
      for (let j = 0; j < k; j++) if (j !== r) P[r * m + j] = P[r * m + j]! + f * P[k * m + j]!;
      out[r] = out[r]! + f * out[k]!;
      cost1[r] = cost1[r]! + f * cost1[k]!;
      over[r] = over[r]! + f * over[k]!;
    }
  }
  // A loop with no way out ends nowhere: only its first state is left when that shows.
  const stuck = leave[0]! <= 0;
  for (let k = 0; k < m; k++) {
    const i = loop[k]!;
    if (stuck) { c[i] = Infinity; q[i] = 1; continue; }
    let x = cost1[k]!;
    let y = over[k]!;
    for (let j = 0; j < k; j++) {
      const p = P[k * m + j]!;
      if (p > 0) { x += p * c[loop[j]!]!; y += p * q[loop[j]!]!; }
    }
    c[i] = x / leave[k]!;
    q[i] = y / leave[k]!;
  }
  for (const i of loop) at[i] = -1;
}

/** A loop too large to eliminate: pass over it until nothing moves by more than `tol`. */
function sweep(chain: Chain, loop: readonly number[], c: Float64Array, q: Float64Array, limits: ChainLimits): boolean {
  const { to, prob, cost } = chain;
  for (const i of loop) { c[i] = 0; q[i] = 0; }
  for (let pass = 0; pass < limits.sweeps; pass++) {
    if (pass % 64 === 63 && limits.late()) return false;
    let moved = 0;
    for (const i of loop) {
      let x = cost[i]!;
      let y = 0;
      let s = 0;
      for (let j = 0; j < to[i]!.length; j++) {
        const t = to[i]![j]!;
        const p = prob[i]![j]!;
        if (p <= 0 || t === i) continue;
        s += p; x += p * c[t]!; y += p * q[t]!;
      }
      x /= s; y /= s;
      moved = Math.max(moved, Math.abs(x - c[i]!), Math.abs(y - q[i]!));
      c[i] = x; q[i] = y;
    }
    if (moved <= limits.tol) return true;
  }
  return false;
}
