// What one big loop of a plan costs, near enough and quickly: for the plans on the way to the answer, never for the answer.
//
// With an item there is only one of, a plan's loops are thousands of states, and on the way to the best plan a few are so tangled that
// taking the states out one at a time (markovLoop.ts) takes 3 to 10 s each. Solved here in under a tenth of one (validation.md, "Tangled
// plans on the way"): GMRES on x = b + Px, preconditioned by an incomplete elimination that keeps only the entries there already are.
//
// THE ERROR IS KNOWN, not hoped for. I - P has an inverse with no negative number in it, so where what is left over at every state is at
// most `e` of that state's own b, the answer is within `e` of itself at every state. It is then raised by twice that: more than the plan
// costs, and still a number the solver can come down from. Where that cannot be shown, `false`, and the loop is solved outright.
import type { Chain } from './markovChain.ts';

/** The error let through, by state, of what it costs. */
export const ROUGH_ERROR = 1e-6;
/** …and the one it stops improving at. */
const ENOUGH = 1e-9;
/** How much of what is missing one start leaves; the steps it may take, all kept in memory; and how many starts there may be. */
const AIM = 1e-7;
const STEPS = 60;
const STARTS = 6;

/** Fill `c` for a loop whose every exit is known and none of which starts over (`q` is then 0). `at` is scratch, as in `eliminate`. */
export function rough(chain: Chain, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array, late: () => boolean): boolean {
  const m = loop.length;
  loop.forEach((i, r) => { at[i] = r; });
  const read = readLoop(chain, loop, at, c, q);
  for (const i of loop) at[i] = -1;
  if (!read) return false;
  const { b } = read;
  const undo = incomplete(read);
  const x = new Float64Array(m);
  const left = new Float64Array(m);
  /** What is still missing at `x`, and the largest share of its own `b` a state misses. */
  const missing = (): number => {
    times(read, x, left);
    let most = 0;
    for (let i = 0; i < m; i++) { left[i] = b[i]! - left[i]!; most = Math.max(most, Math.abs(left[i]!) / b[i]!); }
    return most;
  };
  // Each start works on what the one before left, until that no longer helps: the last digits are lost to rounding.
  let error = missing();
  for (let s = 0; s < STARTS && error > ENOUGH; s++) {
    undo(left);
    const size = Math.sqrt(dot(left, left));
    if (!(size > 0) || !steps(read, undo, left, size, size * AIM, x, late)) return false;
    const now = missing();
    if (!(now < error / 2)) { error = now; break; }
    error = now;
  }
  if (!(error <= ROUGH_ERROR)) return false;
  for (let r = 0; r < m; r++) if (!(x[r]! > 0)) return false;
  for (let r = 0; r < m; r++) { c[loop[r]!] = x[r]! * (1 + 2 * error); q[loop[r]!] = 0; }
  return true;
}

/** I - P by row, columns in order, each row over the chance of leaving its state. `mid[r]` is where the 1 sits. */
interface Rows { readonly start: Int32Array; readonly mid: Int32Array; readonly col: Int32Array; readonly val: Float64Array; readonly b: Float64Array }

function readLoop(chain: Chain, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array): Rows | undefined {
  const m = loop.length;
  let most = m;
  for (const i of loop) most += chain.to[i]!.length;
  const start = new Int32Array(m + 1);
  const mid = new Int32Array(m);
  const col = new Int32Array(most);
  const val = new Float64Array(most);
  const b = new Float64Array(m);
  const odds = new Float64Array(m);
  let n = 0;
  for (let r = 0; r < m; r++) {
    const i = loop[r]!;
    const to = chain.to[i]!;
    const prob = chain.prob[i]!;
    let leave = 0;
    let paid = chain.cost[i]!;
    const cols = [r];
    for (let j = 0; j < to.length; j++) {
      const t = to[j]!;
      const p = prob[j]!;
      if (p <= 0 || t === i) continue;
      leave += p;
      const k = at[t]!;
      if (k < 0) { if (q[t]! > 0) return undefined; paid += p * c[t]!; continue; }
      if (odds[k] === 0) cols.push(k);
      odds[k] = odds[k]! + p;
    }
    b[r] = paid / leave;
    // A free move off a free state gives nothing to measure the error by; a dead end no number at all.
    if (!(b[r]! > 0) || b[r] === Infinity) return undefined;
    cols.sort((u, v) => u - v);
    for (const k of cols) {
      if (k === r) mid[r] = n;
      col[n] = k;
      val[n++] = k === r ? 1 : -odds[k]! / leave;
      odds[k] = 0;
    }
    start[r + 1] = n;
  }
  return { start, mid, col: col.subarray(0, n), val: val.subarray(0, n), b };
}

/** `out` = (I - P) `v`. */
function times({ start, col, val }: Rows, v: Float64Array, out: Float64Array): void {
  for (let r = 0; r < v.length; r++) {
    let s = 0;
    for (let e = start[r]!; e < start[r + 1]!; e++) s += val[e]! * v[col[e]!]!;
    out[r] = s;
  }
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/** The elimination with every new entry dropped, as a function that nearly undoes I - P, in place. */
function incomplete({ start, mid, col, val }: Rows): (v: Float64Array) => void {
  const m = mid.length;
  const f = val.slice();
  const pos = new Int32Array(m).fill(-1);
  for (let r = 0; r < m; r++) {
    for (let e = start[r]!; e < start[r + 1]!; e++) pos[col[e]!] = e;
    for (let e = start[r]!; e < mid[r]!; e++) {
      const k = col[e]!;
      const by = f[e] = f[e]! / f[mid[k]!]!;
      for (let g = mid[k]! + 1; g < start[k + 1]!; g++) {
        const h = pos[col[g]!]!;
        if (h >= 0) f[h] = f[h]! - by * f[g]!;
      }
    }
    for (let e = start[r]!; e < start[r + 1]!; e++) pos[col[e]!] = -1;
  }
  return (v) => {
    for (let r = 0; r < m; r++) {
      let s = v[r]!;
      for (let e = start[r]!; e < mid[r]!; e++) s -= f[e]! * v[col[e]!]!;
      v[r] = s;
    }
    for (let r = m - 1; r >= 0; r--) {
      let s = v[r]!;
      for (let e = mid[r]! + 1; e < start[r + 1]!; e++) s -= f[e]! * v[col[e]!]!;
      v[r] = s / f[mid[r]!]!;
    }
  };
}

/** Up to `STEPS` steps of GMRES from what is `left` (of `size`), added to `x`. False when `late`. */
function steps(rows: Rows, undo: (v: Float64Array) => void, left: Float64Array, size: number, aim: number, x: Float64Array, late: () => boolean): boolean {
  const m = x.length;
  const basis = [left.map((v) => v / size)];
  const h: number[][] = [];
  const turn: { readonly cos: number; readonly sin: number }[] = [];
  const g = [size];
  while (h.length < STEPS && Math.abs(g[h.length]!) > aim) {
    if (late()) return false;
    const k = h.length;
    const w = new Float64Array(m);
    times(rows, basis[k]!, w);
    undo(w);
    const column: number[] = [];
    for (const u of basis) {
      const d = dot(w, u);
      column.push(d);
      for (let i = 0; i < m; i++) w[i] = w[i]! - d * u[i]!;
    }
    const rest = Math.sqrt(dot(w, w));
    column.push(rest);
    turn.forEach(({ cos, sin }, j) => {
      const [a, b] = [column[j]!, column[j + 1]!];
      column[j] = cos * a + sin * b;
      column[j + 1] = cos * b - sin * a;
    });
    const all = Math.hypot(column[k]!, rest);
    if (!(all > 0)) break;
    const { cos, sin } = { cos: column[k]! / all, sin: rest / all };
    turn.push({ cos, sin });
    column[k] = all;
    h.push(column);
    g.push(-sin * g[k]!);
    g[k] = cos * g[k]!;
    if (rest === 0) break;
    basis.push(w.map((v) => v / rest));
  }
  const y = new Float64Array(h.length);
  for (let i = h.length - 1; i >= 0; i--) {
    let s = g[i]!;
    for (let j = i + 1; j < h.length; j++) s -= h[j]![i]! * y[j]!;
    y[i] = s / h[i]![i]!;
  }
  y.forEach((by, j) => { const u = basis[j]!; for (let i = 0; i < m; i++) x[i] = x[i]! + by * u[i]!; });
  return true;
}
