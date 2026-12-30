// A plan that surely finishes WITHOUT starting over, for an item there is only one of: where policy iteration starts from.
//
// The states some plan finishes from with certainty (`canReachPushForward`) each have a move that never leaves them and may
// lead closer to a goal. Levels are counted along such moves only, and the plan always plays one: every step may come closer
// and none can strand it, so it ends. It is often a dear plan, which improvement then puts right.
//
// WHAT IT COSTS IS NOT WORKED OUT, ONLY WHAT IT CANNOT COST MORE THAN (2026-12-30). It wanders everywhere, so its one loop
// was the largest table of a whole solve: 42 s on a held Ring of 97,000 states, where the seven plans after it took 8 s
// together, and the clock is 15. Policy iteration only needs somewhere to come down from: costs no plan's own cost is above.
// Say every state of a level pays the dearest move played on that level, comes one level closer with the smallest chance of
// any of them, and otherwise falls back to the furthest level of all. That is worse than what the plan does, at each step, so
// the plan costs no more; and it is one line of arithmetic a level.

import type { McLattice } from './markovLattice.ts';

export interface SurePlan {
  /** By state: the move, -1 for a goal and for a state nothing finishes from. */
  readonly moves: Int32Array;
  /** By state: what the plan costs at most, where the sum stays a number and every move costs something. */
  readonly atMost?: Float64Array;
}

export function surePlan(
  { N, compiled, isGoalIdx, canReachPushForward, finishCost }: Pick<McLattice, 'N' | 'compiled' | 'isGoalIdx' | 'canReachPushForward' | 'finishCost'>,
): SurePlan {
  const moves = new Int32Array(N).fill(-1);
  const level = new Int32Array(N).fill(-1);
  const preds: number[][] = Array.from({ length: N }, () => []);
  const safe = (a: (typeof compiled)[number][number]): boolean =>
    !a.isRestart && a.to.every((t, j) => a.prob[j]! <= 0 || canReachPushForward[t] === 1);
  // A free move (a player can type a price of 0) gains nothing a ceiling this high can show, so improvement could stop at it.
  let free = false;
  for (let i = 0; i < N; i++) {
    if (isGoalIdx[i] === 1 || canReachPushForward[i] !== 1) continue;
    for (const a of compiled[i]!) {
      if (!safe(a)) continue;
      free ||= a.cost <= 0;
      for (let j = 0; j < a.to.length; j++) if (a.prob[j]! > 0) preds[a.to[j]!]!.push(i);
    }
  }
  const queue: number[] = [];
  let finish = 0;
  for (let i = 0; i < N; i++) if (isGoalIdx[i] === 1) { level[i] = 0; queue.push(i); finish = Math.max(finish, finishCost[i]!); }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head]!;
    for (const from of preds[t]!) if (level[from] === -1) { level[from] = level[t]! + 1; queue.push(from); }
  }
  const last = queue.length > 0 ? level[queue[queue.length - 1]!]! : 0;
  const dearest = new Float64Array(last + 1);
  const least = new Float64Array(last + 1).fill(1);
  for (let i = 0; i < N; i++) {
    const at = level[i]!;
    if (isGoalIdx[i] === 1 || at < 0) continue;
    // Per exalt spent, the likeliest to come closer: each try costs the move, and it takes 1/closer of them.
    let best = Infinity;
    compiled[i]!.forEach((a, k) => {
      if (!safe(a)) return;
      let closer = 0;
      for (let j = 0; j < a.to.length; j++) if (level[a.to[j]!]! < at) closer += a.prob[j]!;
      if (!(closer > 0 && (moves[i]! < 0 || a.cost / closer < best))) return;
      best = a.cost / closer;
      moves[i] = k;
    });
    const a = compiled[i]![moves[i]!]!;
    // The chance of staying put is outside `prob`, and is played again until something happens. A bone's odds are those of one
    // of its three offers taken at random: keeping the best of them, or throwing them back, only costs less.
    let closer = 0;
    for (let j = 0; j < a.to.length; j++) if (level[a.to[j]!]! < at) closer += a.prob[j]!;
    const moving = a.hands ? 1 : 1 - a.selfProb;
    dearest[at] = Math.max(dearest[at]!, a.cost / moving);
    least[at] = Math.min(least[at]!, closer / moving);
  }
  // From level l: paid[l] + (1 - gone[l]) × W, W being what the furthest level costs, and gone[l] the chance of never being there again.
  const paid = new Float64Array(last + 1);
  const gone = new Float64Array(last + 1);
  paid[0] = finish;
  gone[0] = 1;
  for (let l = 1; l <= last; l++) { paid[l] = dearest[l]! + least[l]! * paid[l - 1]!; gone[l] = least[l]! * gone[l - 1]!; }
  const W = paid[last]! / gone[last]!;
  if (free || !Number.isFinite(W)) return { moves };
  const atMost = new Float64Array(N);
  for (let i = 0; i < N; i++) atMost[i] = level[i]! < 0 ? Infinity : paid[level[i]!]! + (1 - gone[level[i]!]!) * W;
  return { moves, atMost };
}
