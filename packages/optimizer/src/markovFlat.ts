// Every move of a craft in flat arrays, to find each state's cheapest one quickly (2026-12-30).
//
// Policy iteration asks "what is the cheapest move here?" of every state, a dozen times a round: on a held Ring that was most
// of the solve. A move is an object of its own (markovCompile.ts), so half the time went on fetching them. Here the outcomes of
// all of them stand in two arrays, each list of states and each set of odds once, as the compiler shares them.
//
// A MOVE IS GIVEN UP AS SOON AS IT CANNOT WIN. Costs and odds are never negative, so what a move adds up to only grows on the
// way: past the best so far, the rest of it is not read. Neither changes an answer: a move that could win is added up in the
// same order, to the same last digit, as `valueOf` (markovOffer.ts) adds it.

import { CHEAPER } from './markovChain.ts';
import type { CompiledAction } from './markovCompile.ts';

/** How far under the least it could be worth a bone's value may round. */
const ROUNDING = 1 - 1e-9;

export interface FlatMoves {
  /** The first of state `i`'s cheapest moves, or -1 where none costs `under` or less. What it costs is then `best.value`. */
  readonly cheapest: (i: number, under: number) => number;
  /** The move that is left when each in turn takes over from the best so far, `under` at first, only where `isCheaper` says so. */
  readonly cheaper: (i: number, under: number) => number;
  readonly best: { value: number };
}

export function flatMoves(compiled: readonly (readonly CompiledAction[])[], V: Float64Array, valueOf: (a: CompiledAction) => number): FlatMoves {
  const N = compiled.length;
  const first = new Int32Array(N + 1);
  let moves = 0;
  for (let i = 0; i < N; i++) { first[i] = moves; moves += compiled[i]!.length; }
  first[N] = moves;
  const cost = new Float64Array(moves);
  /** 1 less the chance nothing changes; 0 for a move that only loops back, which is never worth playing. */
  const leaves = new Float64Array(moves);
  const start = new Int32Array(moves);
  const odds = new Int32Array(moves);
  const size = new Int32Array(moves);
  const dealt = new Uint8Array(moves);
  const probAt = new Map<Float64Array, number>();
  let places = 0;
  let chances = 0;
  for (let i = 0, m = 0; i < N; i++) {
    const acts = compiled[i]!;
    const mine = m;
    for (const a of acts) {
      // The Exalts of one state share one list: looked for among its own moves only, as nothing else shares it.
      let same = m - 1;
      while (same >= mine && acts[same - mine]!.to !== a.to) same--;
      if (same >= mine) start[m] = start[same]!;
      else { start[m] = places; places += a.to.length; }
      let at = probAt.get(a.prob);
      if (at === undefined) { probAt.set(a.prob, at = chances); chances += a.prob.length; }
      odds[m] = at;
      cost[m] = a.cost;
      leaves[m] = !a.hands && a.selfProb >= 1 - 1e-12 ? 0 : 1 - a.selfProb;
      size[m] = a.to.length;
      dealt[m] = a.hands ? 1 : 0;
      m++;
    }
  }
  const to = new Int32Array(places);
  for (let i = 0; i < N; i++) compiled[i]!.forEach((a, k) => { const at = start[first[i]! + k]!; for (let j = 0; j < a.to.length; j++) to[at + j] = a.to[j]!; });
  const prob = new Float64Array(chances);
  for (const [list, at] of probAt) prob.set(list, at);

  const best = { value: Infinity };
  const scan = (i: number, under: number, from: number, by: number): number => {
    let value = from;
    let found = -1;
    for (let m = first[i]!, end = first[i + 1]!; m < end; m++) {
      const c = cost[m]!;
      const l = leaves[m]!;
      if (l === 0) continue;
      const n = size[m]!;
      const t = start[m]!;
      let v: number;
      if (dealt[m] === 1) {
        // The best of three is worth no less than the best there is.
        let least = Infinity;
        for (let j = 0; j < n; j++) { const w = V[to[t + j]!]!; if (w < least) least = w; }
        const floor = (c + least) * ROUNDING;
        if (floor >= value || floor > under) continue;
        v = valueOf(compiled[i]![m - first[i]!]!);
      } else {
        const p = odds[m]!;
        // What the outcomes may add up to before the move is out: rounded up, so that a close one is always added up in full.
        const out = (Math.min(value, under) * l - c) * (1 + 1e-9) + 1e-9 * c;
        let s = 0;
        let j = 0;
        for (; j < n; j++) { s += prob[p + j]! * V[to[t + j]!]!; if (s > out) break; }
        if (j < n) continue;
        v = (c + s) / l;
      }
      if (v > under) continue;
      if (v < value * by) { value = v; found = m - first[i]!; }
    }
    best.value = value;
    return found;
  };
  return { cheapest: (i, under) => scan(i, under, Infinity, 1), cheaper: (i, under) => scan(i, under, under, CHEAPER), best };
}
