// The ladder planner, part 5: the MONTE CARLO. Plays the solved ladder policy on REAL items with the same dice
// the MDP replay rolls (`createItemDraws`), and checks what the exact value cannot: that the model's moves do
// what the game's do (docs/ladder-design.md section 10). Besides the mean it counts, and each must be 0:
//   lockedLostBeyondLast — a locked mod other than the last was lost (the legality rule failed in play);
//   unmodelled           — the item reached a state outside the move's modelled outcomes;
//   offPlan              — the item reached a state the lattice does not hold.
// and it returns the per-(state, move) outcome table, which names the state and the move where a mean that is
// a little off would only say "somewhere".

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import { CURRENCY_FLOOR } from '../../engine/src/types.ts';
import type { McAction } from './markovActions.ts';
import type { McState, McTarget } from './markovState.ts';
import { bit, classifyStart } from './markovState.ts';
import { createItemDraws, percentiles } from './markovReplay.ts';
import { mulberry32 } from './simulate.ts';
import type { LadderLattice } from './ladderLattice.ts';
import type { LadderFrame, LadderState } from './ladderState.ts';
import { ladderKey, stackMask } from './ladderState.ts';

export interface LadderReplayOptions {
  /** How many crafts to play. */
  readonly runs: number;
  /** Seed for the dice. Default 1. */
  readonly seed?: number;
  /** Give up on a craft after this many moves. A runaway guard. Default 1,000,000. */
  readonly maxActions?: number;
  /** A (state, move) pair enters the outcome table after this many visits. Default 1,000. */
  readonly minVisits?: number;
}

/** What the replay needs of a solved ladder. */
export interface LadderReplayContext {
  readonly data: PatchData;
  readonly start: ItemState;
  readonly list: readonly McTarget[];
  readonly idxOf: ReadonlyMap<string, number>;
  readonly blocks: ReadonlyMap<string, number>;
  readonly frame: LadderFrame;
  readonly lat: LadderLattice;
  /** Index into `lat.compiled[i]` of the move played at state i, or -1. */
  readonly pol: Int32Array;
  readonly startIdx: number;
  readonly isGoal: (s: McState) => boolean;
}

/** One (state, move) pair's outcomes, the model's odds against what the dice gave. */
export interface LadderTransitionRow {
  /** The ladder state (its `ladderKey`) and the move played there. */
  readonly state: string;
  readonly move: McAction;
  readonly visits: number;
  /** One entry per modelled outcome (the stay-put outcome has `to: 'self'`). */
  readonly outcomes: readonly { readonly to: string; readonly model: number; readonly observed: number; readonly z: number }[];
  /** The largest |z| among its outcomes. */
  readonly worstZ: number;
}

export interface LadderReplayResult {
  readonly ok: true;
  readonly runs: number;
  readonly meanCost: number;
  readonly stdErr: number;
  readonly meanActions: number;
  readonly costPercentiles: readonly number[];
  readonly movesPerCraft: Readonly<Record<string, number>>;
  /** Falls (the last locked mod lost) per craft, observed. */
  readonly fallsPerCraft: number;
  readonly lockedLostBeyondLast: number;
  readonly unmodelled: number;
  readonly offPlan: number;
  readonly transitions: readonly LadderTransitionRow[];
}

export type LadderReplayReport = LadderReplayResult | { readonly ok: false; readonly reason: string };

export function replayLadder(ctx: LadderReplayContext, opts: LadderReplayOptions): LadderReplayReport {
  const { data, start, list, idxOf, blocks, frame, lat, pol, startIdx, isGoal } = ctx;
  const runs = Math.max(1, Math.floor(opts.runs));
  const rng = mulberry32(opts.seed ?? 1);
  const maxActions = opts.maxActions ?? 1_000_000;
  const minVisits = opts.minVisits ?? 1000;
  const { add, remove } = createItemDraws(data, start, rng, new Set(), new WeakMap());

  const play = (a: McAction, item: ItemState): ItemState | undefined => {
    switch (a.currency) {
      case 'exalt': return add(item, CURRENCY_FLOOR.exalt[a.strength], a.side, 'rare');
      case 'annul': return a.light ? undefined : remove(item, a.side);
      case 'chaos': {
        if (a.whittling || a.named) return undefined;
        const mid = remove(item);
        return add(mid, 0, undefined, mid.rarity) ?? mid;
      }
      default: return undefined;
    }
  };
  const read = (item: ItemState): McState => classifyStart(data, item, list, idxOf, blocks);
  const stateOf = (stack: readonly number[], t: McState): LadderState =>
    ({ stack, blocked: t.blocked, jp: t.jp, js: t.js, obs: t.present & frame.obstacles });

  // Observed outcome counts per state: destination index -> count, with the stay-put outcome as the state itself.
  const visits = new Map<number, number>();
  const seenOut = new Map<number, Map<number, number>>();
  let sum = 0; let sumSq = 0; let played = 0; let movesTotal = 0; let falls = 0;
  let lockedLostBeyondLast = 0; let unmodelled = 0; let offPlan = 0;
  const costs: number[] = [];
  const moveCount = new Map<string, number>();
  const startStack = lat.states[startIdx]!.stack;

  for (let run = 0; run < runs; run++) {
    let item = start;
    let stack: readonly number[] = startStack;
    let cost = 0;
    let moves = 0;
    let broken = false;
    let t = read(item);
    for (;;) {
      if (isGoal(t)) break;
      const idx = lat.idxOf.get(ladderKey(stateOf(stack, t)));
      if (idx === undefined) { offPlan++; broken = true; break; }
      const k = pol[idx]!;
      if (k < 0) { offPlan++; broken = true; break; }
      const act = lat.compiled[idx]![k]!;
      if (++moves > maxActions) return { ok: false, reason: `a craft ran past ${maxActions} moves` };
      const next = play(act.def.action, item);
      if (next === undefined) return { ok: false, reason: `the ladder plays a ${act.def.action.currency} the replay could not play (nothing on the item can roll, or it is a move it does not model)` };
      moveCount.set(act.def.action.currency, (moveCount.get(act.def.action.currency) ?? 0) + 1);
      cost += act.cost;
      item = next;
      // The stack by identity: a pop for what was lost, a push for what landed — as the lattice builds it.
      const n = read(item);
      t = n;
      const have = stackMask(stack);
      const lost = have & ~n.present;
      const gained = n.present & ~have & ~frame.fixed & ~frame.obstacles;
      const last = stack.length > 0 ? bit(stack[stack.length - 1]!) : 0;
      if ((lost & ~last) !== 0) lockedLostBeyondLast++;
      if (lost !== 0) falls++;
      const nextStack = stack.filter((i) => (lost & bit(i)) === 0);
      const pushed = [...nextStack];
      for (let i = 0; gained >> i !== 0; i++) if ((gained >> i & 1) === 1) pushed.push(i);
      stack = pushed;
      // Is where it went one of the move's modelled outcomes?
      const to = lat.idxOf.get(ladderKey(stateOf(stack, n)));
      const modelled = to !== undefined && (to === idx || act.to.includes(to));
      if (!modelled) unmodelled++;
      visits.set(idx, (visits.get(idx) ?? 0) + 1);
      const m = seenOut.get(idx) ?? new Map<number, number>();
      const dest = to !== undefined && modelled ? to : -1;
      m.set(dest, (m.get(dest) ?? 0) + 1);
      seenOut.set(idx, m);
    }
    if (broken) continue;
    played++;
    costs.push(cost);
    sum += cost;
    sumSq += cost * cost;
    movesTotal += moves;
  }
  if (played === 0) return { ok: false, reason: 'no craft reached the goal inside the lattice' };
  const mean = sum / played;
  const variance = played > 1 ? Math.max(0, (sumSq - played * mean * mean) / (played - 1)) : 0;

  const transitions: LadderTransitionRow[] = [];
  for (const [idx, nVisits] of visits) {
    if (nVisits < minVisits) continue;
    const act = lat.compiled[idx]![pol[idx]!]!;
    const got = seenOut.get(idx)!;
    const rows: { to: string; model: number; observed: number; z: number }[] = [];
    const push = (dest: number, model: number): void => {
      const observed = (got.get(dest) ?? 0) / nVisits;
      const sd = Math.sqrt(model * (1 - model) / nVisits);
      rows.push({ to: dest === idx ? 'self' : lat.keys[dest]!, model, observed, z: sd > 0 ? (observed - model) / sd : (observed === model ? 0 : Infinity) });
    };
    // `selfProb` was hoisted out of the outcome arrays; it is the move leaving the item as it was.
    if (act.selfProb > 0) push(idx, act.selfProb);
    for (let j = 0; j < act.to.length; j++) push(act.to[j]!, act.prob[j]!);
    transitions.push({
      state: lat.keys[idx]!, move: act.def.action, visits: nVisits, outcomes: rows,
      worstZ: rows.reduce((w, r) => Math.max(w, Math.abs(r.z)), 0),
    });
  }
  return {
    ok: true, runs: played, meanCost: mean, stdErr: Math.sqrt(variance / played), meanActions: movesTotal / played,
    costPercentiles: percentiles(costs),
    movesPerCraft: Object.fromEntries([...moveCount].map(([k, v]) => [k, v / played])),
    fallsPerCraft: falls / played, lockedLostBeyondLast, unmodelled, offPlan, transitions,
  };
}
