// A craft solved without locking a modifier first, so a lock that cannot pay is never built (TODO 53).
//
// Every modifier a Forgemark or a Fracturing Orb can lock is a class of states of its own, as many as the rest of the craft
// has together: on a Ring wanting any one of three resistances they were 127,000 of 144,000 states, and 14 of its 16 seconds.
// Nearly always for nothing: above item level 64 the cheapest lock costs over a hundred Exalted Orbs, and that Ring costs 195.
//
// A CRAFT THAT CAN START OVER SAYS WHICH LOCKS CAN PAY. From any item at all, starting over finishes for a fresh base plus the
// craft's cost, so no state is ever worth more than that. A move that costs as much before it has done anything cannot be
// better than starting over, and leaving it out moves no value: the answer is the same, not an approximation. The craft's cost
// without locks is at least its cost with them, so it gives a ceiling that holds.
//
// The locks left under the ceiling are solved as ever, seeded from the plan without them.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import { boneRole, markovFromItem, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { markovBuiltUp, type BuildUpOptions } from './markovBuildUp.ts';
import { resolveProblem } from './markovProblem.ts';

/**
 * How much of the building's bar the solve without locks fills. It takes less of the time than this where locks are left to
 * solve, but whether any is left is known only once it is done, and with none the rest of the bar goes by in one step.
 */
const FIRST_SHARE = 0.5;

/** Whether this craft, solved with these options, would lock modifiers at all. */
function locksModifiers(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
): boolean {
  const refuse = (reason: string): { answer: MarkovResult } => ({
    answer: { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact', reason, nodes: [], edges: [], policy: new Map() },
  });
  const p = resolveProblem(data, prices, start, targets, opts, boneRole(data, prices, start, targets, opts.policy), refuse);
  return !('answer' in p) && (p.fracturing || p.forgemarkGrades.length > 0);
}

/** The most any item of this craft can cost to finish (`MarkovOptions.lockCeiling`), from what the craft costs. */
export const lockCeilingOf = (r: MarkovResult, restartCost: number | undefined): number | undefined =>
  (restartCost !== undefined && r.feasible && r.bound !== 'lower' ? r.expectedCost + restartCost : undefined);

/**
 * `markovBuiltUp`, the locks last: solved without them, then again with those that cost less than the ceiling that gives, if
 * any is left. The two share `opts.maxMillis`. A craft with no lock in play, one that cannot start over, and one whose caller
 * already says a ceiling are solved once, as they were.
 */
export function markovLocksLast(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, smaller?: BuildUpOptions,
): MarkovResult {
  if (opts.restartCost === undefined || opts.lockCeiling !== undefined || !locksModifiers(data, prices, start, targets, opts)) {
    return markovBuiltUp(data, prices, start, targets, opts, smaller);
  }
  const { onProgress, ...quiet } = opts;
  const began = Date.now();
  const free = markovBuiltUp(data, prices, start, targets, {
    ...quiet, keepRoutes: true, lockCeiling: 0,
    ...(onProgress ? { onProgress: (p) => { onProgress({ phase: 'actions', done: (p.phase === 'actions' ? p.done : p.total) * FIRST_SHARE, total: p.total }); } } : {}),
  }, smaller);
  const lockCeiling = lockCeilingOf(free, opts.restartCost);
  // Not settled: with locks there is only more to build and to solve, on what is left of the same clock.
  if (lockCeiling === undefined || free.bound !== 'exact' || !free.routes) return free;
  if (!locksModifiers(data, prices, start, targets, { ...opts, lockCeiling })) return free;
  const left = opts.maxMillis === undefined ? undefined : opts.maxMillis - (Date.now() - began);
  if (left !== undefined && left <= 0) return free;
  const locked = markovFromItem(data, prices, start, targets, {
    ...opts, lockCeiling, seedFrom: free.routes, ...(left === undefined ? {} : { maxMillis: left }),
    // On from where the first solve left the bar: it never moves back.
    ...(onProgress ? { onProgress: (p) => {
      onProgress(p.phase === 'actions' ? { ...p, done: p.total * FIRST_SHARE + p.done * (1 - FIRST_SHARE) } : p);
    } } : {}),
  });
  return locked.feasible && locked.bound === 'exact' ? locked : free;
}
