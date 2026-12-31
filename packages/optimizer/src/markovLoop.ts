// One loop of a plan's chain, solved outright: the states are taken out one at a time, then read back in the other order.
//
// THE ELIMINATION NEVER SUBTRACTS (Grassmann, Taksar and Heyman's form): the chance of leaving a state is added up from
// where it goes, not taken as 1 minus the chance of staying. Every number is a sum of products of positive ones, so a loop
// left once in a million turns is as accurate as any other.
//
// Two ways to hold the loop, one arithmetic. A small loop is a full table. A large one is not: a state leads to a handful
// of others, and 14,000 of them (an Amulet there is only one of, whose every miss has to be undone by hand) would be a
// table of 1.5 GB. Its rows keep only what is there, and the state with the fewest ways in and out goes first, since
// taking one out joins each way in to each way out. What is left at the end leads nearly everywhere, and that is a table.
import type { Chain, Work } from './markovChain.ts';

/** Up to here the full table is quicker than keeping track of what is in it. */
const TABLE_STATES = 200;
/** States taken out between two looks at the clock. */
const CLOCK_EVERY = 32;

/**
 * Fill `c` and `q` (see `solveChain`) for a loop whose every exit is already known. `at` is scratch, -1 everywhere on entry
 * and on return. A loop with no way out costs Infinity and counts as starting over. False when `late` or `work` cut it short: nothing
 * is filled then, and `at` is left as it was.
 */
export function eliminate(
  chain: Chain, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array, late: () => boolean, work?: Work,
): boolean {
  const m = loop.length;
  loop.forEach((i, r) => { at[i] = r; });
  const e: Exits = { out: new Float64Array(m), paid: new Float64Array(m), over: new Float64Array(m) };
  const x = new Float64Array(m);
  const y = new Float64Array(m);
  if (m <= TABLE_STATES) {
    const P = new Float64Array(m * m);
    for (let r = 0; r < m; r++) readRow(chain, loop[r]!, r, at, c, q, e, (col, p) => { P[r * m + col] = P[r * m + col]! + p; });
    solveTable(P, m, e, x, y);
  } else if (!solveSparse(chain, loop, at, c, q, e, x, y, late, undefined, work)) return false;
  for (let r = 0; r < m; r++) {
    const i = loop[r]!;
    at[i] = -1;
    c[i] = x[r]!;
    q[i] = y[r]!;
  }
  return true;
}

/**
 * How often each state of a loop is passed through: `flow[r]` arrives at `loop[r]` from outside, and `seen[r]` is filled with
 * the visits. The same elimination read the other way: what arrives at a state taken out goes on to where it leads, and a
 * state's visits are what arrived and what the states still in sent it, over its chance of leaving. False when the loop has
 * no way out. Only the loop's own rows of `chain` are read. `at` is scratch, as in `eliminate`.
 */
export function loopVisits(chain: Pick<Chain, 'to' | 'prob'>, loop: readonly number[], at: Int32Array, flow: Float64Array, seen: Float64Array): boolean {
  const m = loop.length;
  loop.forEach((i, r) => { at[i] = r; });
  const none = new Float64Array(at.length);
  const e: Exits = { out: new Float64Array(m), paid: new Float64Array(m), over: new Float64Array(m) };
  const v: Flow = { flow, seen, stuck: false };
  solveSparse({ ...chain, cost: none }, loop, at, none, none, e, new Float64Array(m), new Float64Array(m), () => false, v);
  for (const i of loop) at[i] = -1;
  return !v.stuck;
}

interface Entries { readonly rows: number[]; readonly p: number[] }
/** What `loopVisits` asks of the elimination, by row: what arrives (it moves on as states go), and the visits it makes. */
interface Flow { readonly flow: Float64Array; readonly seen: Float64Array; stuck: boolean }

/** By row: the chance of leaving the loop, what is paid from here before it is left (and after), and the chance of starting over. */
interface Exits { readonly out: Float64Array; readonly paid: Float64Array; readonly over: Float64Array }

/** One state's moves: those that leave the loop go into `e`, the others to `inside`. */
function readRow(
  chain: Pick<Chain, 'to' | 'prob' | 'cost'>, i: number, r: number, at: Int32Array, c: Float64Array, q: Float64Array, e: Exits,
  inside: (col: number, p: number) => void,
): void {
  const to = chain.to[i]!;
  const prob = chain.prob[i]!;
  let out = 0;
  let paid = chain.cost[i]!;
  let over = 0;
  for (let j = 0; j < to.length; j++) {
    const t = to[j]!;
    const p = prob[j]!;
    if (p <= 0 || t === i) continue; // staying put is what the other chances leave over
    const col = at[t]!;
    if (col >= 0) { inside(col, p); continue; }
    out += p; paid += p * c[t]!; over += p * q[t]!;
  }
  e.out[r] = out; e.paid[r] = paid; e.over[r] = over;
}

/** Row `r` led to row `k` with `f` times the chance `k` leaves itself: it now does what `k` does. */
function inherit(e: Exits, r: number, k: number, f: number): void {
  e.out[r] = e.out[r]! + f * e.out[k]!;
  e.paid[r] = e.paid[r]! + f * e.paid[k]!;
  e.over[r] = e.over[r]! + f * e.over[k]!;
}

/** Solve the `m` × `m` table `P` in place, last state out first. False when `late` cut it short: 3,300 states take over 20 s. */
function solveTable(P: Float64Array, m: number, e: Exits, x: Float64Array, y: Float64Array, v?: Flow, late?: () => boolean): boolean {
  const leave = new Float64Array(m);
  for (let k = m - 1; k >= 0; k--) {
    if (k % CLOCK_EVERY === 0 && late?.()) return false;
    const kk = k * m;
    let s = e.out[k]!;
    for (let j = 0; j < k; j++) s += P[kk + j]!;
    leave[k] = s;
    if (s <= 0) { if (v) v.stuck = true; continue; } // nothing leads out: read back below
    if (v) for (let j = 0; j < k; j++) v.flow[j] = v.flow[j]! + (v.flow[k]! * P[kk + j]!) / s;
    for (let r = 0; r < k; r++) {
      const rr = r * m;
      const f = P[rr + k]! / s;
      if (f === 0) continue;
      // The way back to itself is staying put: it is added up here and read nowhere.
      for (let j = 0; j < k; j++) P[rr + j] = P[rr + j]! + f * P[kk + j]!;
      inherit(e, r, k, f);
    }
  }
  if (v) {
    // Column k still holds what each state before it led to k with when k was taken out.
    for (let k = 0; k < m; k++) {
      let n = v.flow[k]!;
      for (let r = 0; r < k; r++) n += v.seen[r]! * P[r * m + k]!;
      v.seen[k] = n / leave[k]!;
    }
    return true;
  }
  for (let k = 0; k < m; k++) {
    // No way out ends nowhere. In a loop only the first state is left when that shows, and every other leads to it.
    if (leave[k]! <= 0) { x[k] = Infinity; y[k] = 1; continue; }
    let paid = e.paid[k]!;
    let over = e.over[k]!;
    for (let j = 0; j < k; j++) {
      const p = P[k * m + j]!;
      if (p > 0) { paid += p * x[j]!; over += p * y[j]!; }
    }
    x[k] = paid / leave[k]!;
    y[k] = over / leave[k]!;
  }
  return true;
}

function solveSparse(
  chain: Pick<Chain, 'to' | 'prob' | 'cost'>, loop: readonly number[], at: Int32Array, c: Float64Array, q: Float64Array, e: Exits,
  x: Float64Array, y: Float64Array, late: () => boolean, v?: Flow, work?: Work,
): boolean {
  const m = loop.length;
  // Row r leads to `cols[r][0..len[r])`, each once. `into[k]` lists the rows leading to k, those already out included.
  const cols: Int32Array[] = new Array<Int32Array>(m);
  const vals: Float64Array[] = new Array<Float64Array>(m);
  const len = new Int32Array(m);
  const into: number[][] = Array.from({ length: m }, () => []);
  const ways = new Int32Array(m); // the rows still in that lead to k
  const pos = new Int32Array(m).fill(-1); // where a column sits in the row at hand
  const unmark = (r: number): void => { for (let j = 0; j < len[r]!; j++) pos[cols[r]![j]!] = -1; };
  for (let r = 0; r < m; r++) {
    const width = chain.to[loop[r]!]!.length;
    const cc = cols[r] = new Int32Array(width);
    const vv = vals[r] = new Float64Array(width);
    let n = 0;
    readRow(chain, loop[r]!, r, at, c, q, e, (col, p) => {
      const h = pos[col]!;
      if (h >= 0) { vv[h] = vv[h]! + p; return; }
      pos[col] = n; cc[n] = col; vv[n++] = p;
      into[col]!.push(r); ways[col] = ways[col]! + 1;
    });
    len[r] = n;
    unmark(r);
  }

  const degree = (k: number): number => ways[k]! * len[k]!;
  const heap = new LowestFirst();
  for (let k = 0; k < m; k++) heap.push(degree(k), k);
  const gone = new Uint8Array(m);
  const leave = new Float64Array(m);
  const order: number[] = [];
  /** For the visits, by state taken out: the rows then still in that led to it, and with what chance. */
  const from: Entries[] = [];
  while (heap.size > 0) {
    const was = heap.lowest;
    const k = heap.pop();
    const now = degree(k);
    if (now > was) { heap.push(now, k); continue; } // it gained ways since it was put in; one that lost some goes a little late
    const left = m - order.length;
    if (left > 1 && now * 4 > left * left) { heap.push(now, k); break; } // the table takes it from here
    if (order.length % CLOCK_EVERY === 0 && ((work && work.left < 0) || late())) return false;
    gone[k] = 1;
    order.push(k);
    const ck = cols[k]!;
    const vk = vals[k]!;
    const lk = len[k]!;
    let s = e.out[k]!;
    for (let j = 0; j < lk; j++) { s += vk[j]!; ways[ck[j]!] = ways[ck[j]!]! - 1; }
    leave[k] = s;
    const back: Entries | undefined = v && { rows: [], p: [] };
    if (back) from[k] = back;
    if (s <= 0) { if (v) v.stuck = true; continue; }
    if (v) for (let j = 0; j < lk; j++) v.flow[ck[j]!] = v.flow[ck[j]!]! + (v.flow[k]! * vk[j]!) / s;
    for (const r of into[k]!) {
      if (gone[r] === 1) continue; // it can be read back through k as it is
      let n = len[r]!;
      if (work) work.left -= n + lk;
      if (cols[r]!.length < n + lk) {
        const room = Math.max(n + lk, 2 * n);
        const [cc, vv] = [new Int32Array(room), new Float64Array(room)];
        cc.set(cols[r]!.subarray(0, n)); vv.set(vals[r]!.subarray(0, n));
        cols[r] = cc; vals[r] = vv;
      }
      const cr = cols[r]!;
      const vr = vals[r]!;
      for (let j = 0; j < n; j++) pos[cr[j]!] = j;
      // k leaves the row, the last entry takes its place, and what k leads to joins it.
      const here = pos[k]!;
      const f = vr[here]! / s;
      if (back) { back.rows.push(r); back.p.push(vr[here]!); }
      pos[k] = -1;
      n--;
      if (here !== n) { cr[here] = cr[n]!; vr[here] = vr[n]!; pos[cr[n]!] = here; }
      for (let j = 0; j < lk; j++) {
        const t = ck[j]!;
        if (t === r) continue; // a way back to itself is staying put
        const h = pos[t]!;
        if (h >= 0) { vr[h] = vr[h]! + f * vk[j]!; continue; }
        pos[t] = n; cr[n] = t; vr[n++] = f * vk[j]!;
        into[t]!.push(r); ways[t] = ways[t]! + 1;
      }
      len[r] = n;
      unmark(r);
      inherit(e, r, k, f);
    }
  }

  const core: number[] = [];
  for (let k = 0; k < m; k++) if (gone[k] === 0) { pos[k] = core.length; core.push(k); }
  const w = core.length;
  if (work && (work.left -= (w * w * w) / 3) < 0) return false;
  if (w > 0) {
    const P = new Float64Array(w * w);
    core.forEach((k, r) => { for (let j = 0; j < len[k]!; j++) P[r * w + pos[cols[k]![j]!]!] = vals[k]![j]!; });
    const of = (all: Float64Array): Float64Array => Float64Array.from(core, (k) => all[k]!);
    const [cx, cy] = [new Float64Array(w), new Float64Array(w)];
    const inner: Flow | undefined = v && { flow: of(v.flow), seen: new Float64Array(w), stuck: false };
    if (!solveTable(P, w, { out: of(e.out), paid: of(e.paid), over: of(e.over) }, cx, cy, inner, late)) return false;
    if (v && inner) { v.stuck ||= inner.stuck; core.forEach((k, r) => { v.seen[k] = inner.seen[r]!; }); }
    core.forEach((k, r) => { x[k] = cx[r]!; y[k] = cy[r]!; });
  }
  for (let o = order.length - 1; o >= 0; o--) {
    const k = order[o]!;
    if (v) {
      const { rows, p } = from[k]!;
      v.seen[k] = rows.reduce((n, r, j) => n + v.seen[r]! * p[j]!, v.flow[k]!) / leave[k]!;
      continue;
    }
    if (leave[k]! <= 0) { x[k] = Infinity; y[k] = 1; continue; }
    let paid = e.paid[k]!;
    let over = e.over[k]!;
    for (let j = 0; j < len[k]!; j++) {
      const t = cols[k]![j]!;
      paid += vals[k]![j]! * x[t]!;
      over += vals[k]![j]! * y[t]!;
    }
    x[k] = paid / leave[k]!;
    y[k] = over / leave[k]!;
  }
  return true;
}

/** A binary heap of numbered states, lowest key first. */
class LowestFirst {
  private readonly keys: number[] = [];
  private readonly ids: number[] = [];
  get size(): number { return this.keys.length; }
  get lowest(): number { return this.keys[0]!; }
  push(key: number, id: number): void {
    let i = this.keys.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.keys[up]! <= key) break;
      this.put(i, this.keys[up]!, this.ids[up]!);
      i = up;
    }
    this.put(i, key, id);
  }
  pop(): number {
    const top = this.ids[0]!;
    const key = this.keys.pop()!;
    const id = this.ids.pop()!;
    const n = this.keys.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let down = 2 * i + 1;
      if (down >= n) break;
      if (down + 1 < n && this.keys[down + 1]! < this.keys[down]!) down++;
      if (this.keys[down]! >= key) break;
      this.put(i, this.keys[down]!, this.ids[down]!);
      i = down;
    }
    this.put(i, key, id);
    return top;
  }
  private put(i: number, key: number, id: number): void { this.keys[i] = key; this.ids[i] = id; }
}
