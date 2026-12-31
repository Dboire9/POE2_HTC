// A craft on an item there is only one of, given smaller to solve when it runs out of time (2026-12-30).
//
// A seventh place (Serle's Triumph), a choice of two modifiers for it and a Forgemark on any of the seven make hundreds of
// thousands of states: a held pair of Boots spent over a minute building them and answered "no number", where one Ancient
// bone after another finishes it for 46,324 ex. A craft that can start over has the plan without bones to fall back on
// (markovBoneFree.ts); this one had nothing.
//
// EVERY PLAN OF A SMALLER CRAFT PLAYS IN THE FULL ONE. Taking one modifier of an "or" gives up the others, and going without
// locks gives up moves: neither lets anything happen that the full craft does not allow. So the cheapest of them is a cost the
// craft can be finished for, "at most", and never more than that.
//
// Not for a craft that settled, and not for one that can start over.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import { slotIndexGroups } from './slots.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { resolveProblem } from './markovProblem.ts';

/** How many smaller crafts are tried: each takes up to its whole clock, after a solve that already ran out of one. */
export const NARROWED_TRIES = 3;

/** The share of the bar the building of each takes. */
const BUILDING = 0.5;

/** The target lists with one modifier taken per slot, never one modifier twice: those the item already holds first, then in the order asked for. */
export function narrowings(start: ItemState, targets: readonly TierTarget[]): (readonly TierTarget[])[] {
  const held = new Set([...start.prefixes, ...start.suffixes].map((p) => p.modId));
  let lists: (readonly TierTarget[])[] = [[]];
  for (const group of slotIndexGroups(targets)) {
    const members = group.map((i) => targets[i]!);
    members.sort((a, b) => Number(held.has(b.modId)) - Number(held.has(a.modId)));
    lists = lists.flatMap((l) => members.flatMap((t) => (l.some((x) => x.modId === t.modId) ? [] : [[...l, t]])));
  }
  return lists.slice(0, NARROWED_TRIES);
}

/** Whether the craft has a Fracturing Orb or a Forgemark to play. */
function hasLocks(data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, res: MarkovResult): boolean {
  const p = resolveProblem(data, prices, start, targets, opts, undefined, () => ({ answer: res }));
  return !('answer' in p) && (p.fracturing || p.forgemarkGrades.length > 0);
}

/** `res`, or a cheaper plan that surely finishes this craft, as a ceiling, where `res` is not settled. */
export function markovNarrowed(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, res: MarkovResult,
): MarkovResult {
  const ranOut = res.stoppedEarly === true || (res.feasible && res.bound !== 'exact');
  // The craft without locks, solved to the end, costs no more than any smaller one.
  if (opts.restartCost !== undefined || !ranOut || res.underLockFree) return res;
  const { replay: _replay, onProgress, ...same } = opts;
  let best = res;
  // With nothing to lock and no "or", the only list there is is this craft itself, which has just been solved.
  const lists = narrowings(start, targets);
  const tries = lists[0]?.length === targets.length && !hasLocks(data, prices, start, targets, opts, res) ? [] : lists;
  tries.forEach((t, k) => {
    const r = markovFromItem(data, prices, start, t, {
      ...same, forgemarks: false, fracturing: false, whittling: false,
      ...(onProgress ? { onProgress: (p) => {
        const f = p.done / Math.max(1, p.total);
        onProgress({ phase: 'narrowed', done: k + (p.phase === 'actions' ? f * BUILDING : BUILDING + f * (1 - BUILDING)), total: tries.length });
      } } : {}),
    });
    if (!r.feasible || r.bound === 'lower') return;
    const known = best.feasible && best.bound !== 'lower';
    if (!known || r.expectedCost < best.expectedCost) best = { ...r, converged: false, bound: 'upper' };
  });
  return best === res || !res.outOfRoom ? best : { ...best, outOfRoom: true };
}
