// What a FIXED plan costs from each state: the exact answer, loop by loop, for the true-cost solver's evaluation step
// (`evaluateClosedForm`, markovSolve.ts).
//
// Under one plan a state leads to a handful of others. Most of the chain has no way back; what does (an Annul and an Exalt
// that undo each other) forms small LOOPS, strongly connected groups of tens to a few hundred states among thousands.
// Sweeping the whole chain until it stops moving took 5,000 to 10,000 passes on a five-modifier Amulet, since a loop that
// is left once in a thousand turns settles once in a thousand turns, and it could look settled while it was not. So:
//
//  1. Find the groups (Tarjan). They come out with every group after all those it leads to, which is the order to solve in.
//  2. Solve each one outright, by eliminating its states one at a time (`eliminate`, markovLoop.ts).
import { eliminate } from './markovLoop.ts';
import { rough } from './markovRough.ts';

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
  /** A tangled loop's costs may be a hair too high (markovRough.ts), where taking its states out one at a time could take seconds. */
  readonly hurry?: Hurry | undefined;
}
/** `used` is set where some loop's costs are a hair too high. */
export interface Hurry { used: boolean }
/** How many numbers are left to add up before a loop is given up on: under 0, that is what stopped it. */
export interface Work { left: number }

/** The most a loop may take where there is a hurry, about a tenth of a second. The answer's own plan seldom needs more. */
export const TANGLED = 5e7;

/**
 * The largest loop eliminated outright; a larger one is swept. The largest seen is 14,000 states (six modifiers on an Amulet
 * there is only one of): 1 to 3 s, where sweeping it did not settle in a minute.
 */
export const LOOP_MAX_STATES = 30_000;

/**
 * Is a move worth giving up another for? Two that cost the same differ in the last digit, and which one looks cheaper
 * changes with every evaluation: an Amulet's plan swapped two of them for 190 rounds with nothing left to gain. So a gain
 * under one part in a million million is rounding.
 */
export const isCheaper = (cost: number, held: number): boolean => cost < held * CHEAPER;
/** …as what the other's cost is multiplied by. */
export const CHEAPER = 1 - 1e-12;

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
      const ok = solveLoop(chain, loop, at, c, q, limits);
      if (!ok) return false;
    }
  }
  return true;
}

function solveLoop(chain: Chain, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array, limits: ChainLimits): boolean {
  const { hurry, late } = limits;
  if (hurry) {
    const work: Work = { left: loop.length <= LOOP_MAX_STATES ? TANGLED : -1 };
    if (work.left > 0 && eliminate(chain, loop, at, c, q, late, work)) return true;
    if (work.left >= 0) return false; // it was the clock
    for (const i of loop) at[i] = -1;
    if (rough(chain, loop, at, c, q, late)) return hurry.used = true;
  }
  return loop.length <= LOOP_MAX_STATES ? eliminate(chain, loop, at, c, q, late) : sweep(chain, loop, c, q, limits);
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
