// The ladder planner: the cheapest way to craft a Rare to its targets that never risks a locked mod, solved
// EXACTLY. Public entry: `ladderFromItem`. docs/ladder-design.md is the reasoning; in one paragraph — the
// ladder is the MDP with a legality rule. Same craft (`resolveProblem`), same moves and outcome odds
// (`createActionSpace`), same prices; the difference is which moves a state may play: a move is legal when no
// outcome can take a locked mod other than the last one locked. The state therefore remembers the ORDER of
// the locked mods (ladderState.ts), and the optimum over legal moves is the exact value of the restricted
// problem — so, with today's moves (Exalts, side Annulments, plain Chaos), never below the MDP's.
//
// What it refuses, by name, is in `refusal`: below Rare, a Desecration, a target only an essence or a bone can
// place — plus whatever `resolveProblem` already refuses.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import type { McAction } from './markovActions.ts';
import { createActionSpace } from './markovActions.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import type { Answer } from './markovProblem.ts';
import { resolveProblem } from './markovProblem.ts';
import type { McLattice } from './markovLattice.ts';
import { solveLattice } from './markovSolve.ts';
import type { McState, StateKey } from './markovState.ts';
import { FLAG_NONE, bit, isAccepting, representative } from './markovState.ts';
import { bossOmenAllowed } from '../../engine/src/probability.ts';
import type { LadderFrame, LadderState } from './ladderState.ts';
import type { LadderLattice } from './ladderLattice.ts';
import { buildLadder } from './ladderLattice.ts';
import type { LadderRung, LadderWitness } from './ladderReadout.ts';
import { explainStart, readRungs } from './ladderReadout.ts';
import type { LadderReplayContext, LadderReplayOptions, LadderReplayReport } from './ladderReplay.ts';
import { replayLadder } from './ladderReplay.ts';

export type { LadderRung, LadderCase, LadderWitness, LadderOutcomeKind } from './ladderReadout.ts';
export type { LadderReplayOptions, LadderReplayReport, LadderReplayResult, LadderTransitionRow } from './ladderReplay.ts';

/** The most held targets whose order is searched: 6! = 720 start states, all in one lattice. */
const MAX_HELD_TARGETS = 6;
/** Past this many states the ladder refuses instead of approximating (design section 4). */
export const DEFAULT_MAX_STATES = 400_000;

export interface LadderOptions extends Pick<MarkovOptions, 'tolerance' | 'maxIters' | 'junkFamilies' | 'policy' | 'spare' | 'maxMillis' | 'onProgress'> {
  /** Refuse past this many states. Default `DEFAULT_MAX_STATES`. */
  readonly maxStates?: number;
  /** Also solve the unrestricted MDP on the same sheet and options, and report it beside the ladder. */
  readonly withMdp?: boolean;
  /** Play the solved ladder on real items afterwards (ladderReplay.ts). */
  readonly replay?: LadderReplayOptions;
  /** Carry the solved lattice on the result — every state, move and edge — for tests and measurements. */
  readonly keepLattice?: boolean;
}

export interface LadderResult {
  /** False with a `reason` when the craft is refused, or has no legal ladder (`witness`). */
  readonly feasible: boolean;
  readonly reason?: string;
  /** Exalt-equivalents; Infinity when infeasible. */
  readonly expectedCost: number;
  /** `exact` once the solve reached its tolerance; `lower` when it ran out first. */
  readonly bound: 'exact' | 'lower';
  readonly converged: boolean;
  /** Ladder states the search found (reachable under legal moves). */
  readonly states: number;
  readonly solveMs: number;
  /** The order the held targets are taken as locked (mod ids, oldest first) — the best of the k! orders. */
  readonly startOrder: readonly string[];
  /** Every order the held targets could be taken as locked, with what finishing from it costs (Infinity: no legal ladder). */
  readonly startOrders: readonly { readonly order: readonly string[]; readonly cost: number }[];
  /** Best legal move per ladder state (keyed by `ladderKey`), for the replay and for tests. */
  readonly policy: ReadonlyMap<string, McAction>;
  readonly rungs: readonly LadderRung[];
  /** Expected number of falls (the last locked mod lost) per craft under the policy. */
  readonly fallsPerCraft: number;
  /** Why there is no legal ladder, when there is none (the start state's moves, each with its reason). */
  readonly witness?: LadderWitness;
  /** With `withMdp`: the unrestricted MDP's cost on the same sheet, and the ladder's premium over it. */
  readonly mdpCost?: number;
  readonly gap?: number;
  readonly replay?: LadderReplayReport;
  /** With `keepLattice`: the lattice the answer was solved on, and what `replayLadder` needs to play it. */
  readonly lattice?: LadderLattice;
  readonly replayContext?: LadderReplayContext;
}

const refused = (reason: string, extra: Partial<LadderResult> = {}): LadderResult => ({
  feasible: false, reason, expectedCost: Infinity, bound: 'exact', converged: true, states: 0, solveMs: 0,
  startOrder: [], startOrders: [], policy: new Map(), rungs: [], fallsPerCraft: 0, ...extra,
});

/** Every ordering of `items` — at most 720 of them (`MAX_HELD_TARGETS`). */
function orders(items: readonly number[]): number[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((x, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [x, ...rest]));
}

export function ladderFromItem(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: LadderOptions = {},
): LadderResult {
  if (start.rarity !== 'rare') {
    return refused('the ladder starts from a Rare item — it does not plan the Transmute and Regal climb or a restart');
  }
  // A craft that NEEDS a bone (a carved target, a carved mod on the item) has no ladder: there is no flag axis.
  if (boneRole(data, rawPrices, start, targets, opts.policy) === 'required') {
    return refused('this craft needs a Desecration, which the ladder does not plan');
  }
  const mdpOpts: MarkovOptions = {
    ...(opts.junkFamilies === undefined ? {} : { junkFamilies: opts.junkFamilies }),
    ...(opts.policy ? { policy: opts.policy } : {}),
    ...(opts.spare ? { spare: opts.spare } : {}),
  };
  const refuse = (reason: string): Answer => ({
    answer: { expectedCost: Infinity, feasible: false, reason, converged: true, bound: 'exact', nodes: [], edges: [], policy: new Map() },
  });
  // `bones` undefined: no Desecration is ever in the ladder's model, a priced bone on the sheet or not.
  const problem = resolveProblem(data, rawPrices, start, targets, mdpOpts, undefined, refuse);
  if ('answer' in problem) {
    const a = problem.answer;
    return a.feasible
      ? { ...refused(''), feasible: true, expectedCost: a.expectedCost, states: 1, solveMs: 0 }
      : refused(a.reason ?? 'refused');
  }
  const { list, n, side, slotMasks, spare, siblings, s0, limits, prices, pools, level, idsOf } = problem;
  const named = (i: number): string => representative(list[i]!).id;
  const offPlan = list.findIndex((t) => !t.twin && !t.obstacle && representative(t).source !== 'normal');
  if (offPlan >= 0) {
    return refused(`${named(offPlan)} can only be added by an essence or a Desecration, not by an Exalted or Chaos Orb — the ladder does not plan it`);
  }
  if (s0.flagged !== FLAG_NONE) return refused('the item carries a mod a Desecration placed, which the ladder does not plan');

  const obstacles = siblings.obstacles.prefix | siblings.obstacles.suffix;
  const fixed = list.reduce((m, t, i) => (t.fractured ? m | bit(i) : m), 0);
  const frame: LadderFrame = { fixed, obstacles };
  const lockable = ((1 << n) - 1) & ~fixed & ~obstacles;
  const held = [...Array(n).keys()].filter((i) => (s0.present & lockable & bit(i)) !== 0);
  if (held.length > MAX_HELD_TARGETS) {
    return refused(`the item already holds ${held.length} target mods; the ladder searches the order of at most ${MAX_HELD_TARGETS}`);
  }
  const starts: LadderState[] = orders(held).map((stack) => ({ stack, blocked: s0.blocked, jp: s0.jp, js: s0.js, obs: s0.present & obstacles }));

  const { actionsOf } = createActionSpace({
    data, prices, level, pools, list, side, desecratable: false, limits, siblings,
    junkFamilies: opts.junkFamilies !== false,
    bossTargetable: bossOmenAllowed(start.base.category),
    ...(opts.policy ? { policy: opts.policy } : {}),
  });
  const isGoal = (s: McState): boolean => isAccepting(s, slotMasks, spare, siblings.obstacles);

  const t0 = Date.now();
  const built = buildLadder({
    actionsOf, frame, isGoal, starts, maxStates: opts.maxStates ?? DEFAULT_MAX_STATES,
  });
  if ('tooLarge' in built) {
    return refused(`this craft's ladder is too large to solve exactly (more than ${built.tooLarge - 1} states) — raise the cap or drop a target`);
  }
  const lat = built;
  const { N } = lat;
  const keyOf = lat.keys as readonly StateKey[];
  const goalIdx = [...Array(N).keys()].filter((i) => lat.isGoalIdx[i] === 1);
  const reach = Uint8Array.from(lat.canReach);
  const mc: McLattice = {
    rarities: ['rare'], allStates: [...keyOf], magicGoalKey: undefined, goalKeys: new Set(goalIdx.map((i) => keyOf[i]!)),
    goalKey: keyOf[goalIdx[0] ?? 0]!, idxOfState: new Map(keyOf.map((k, i) => [k, i])), N, compiled: lat.compiled,
    cheapestAction: lat.cheapestAction, widestOffer: 0, isGoalIdx: Uint8Array.from(lat.isGoalIdx), finishCost: new Float64Array(N),
    canRestart: false, canReachPushForward: reach, canReach: reach,
  };
  const solved = solveLattice(
    { list, idsOf, restartKey: keyOf[lat.starts[0]!]! }, mc,
    { ...(opts.tolerance === undefined ? {} : { tolerance: opts.tolerance }),
      ...(opts.maxIters === undefined ? {} : { maxIters: opts.maxIters }),
      ...(opts.maxMillis === undefined ? {} : { maxMillis: opts.maxMillis }),
      ...(opts.onProgress ? { onProgress: opts.onProgress } : {}) },
    refuse,
  );
  if ('answer' in solved) return refused(solved.answer.reason ?? 'the solve stopped early', { states: N });
  const { V } = solved;
  const solveMs = Date.now() - t0;

  // The best order of the held targets: the start state with the least value.
  let startIdx = lat.starts[0]!;
  for (const si of lat.starts) if (V[si]! < V[startIdx]!) startIdx = si;
  const startOrders = lat.starts.map((si) => ({ order: lat.states[si]!.stack.map(named), cost: V[si]! }));
  const explainCtx = { lat, frame, list, named, actionsOf };
  if (!Number.isFinite(V[startIdx]!)) {
    return refused('no legal ladder: every move from the start risks a locked mod or leads somewhere no legal move finishes', {
      states: N, solveMs, startOrders, witness: explainStart(explainCtx, startIdx),
    });
  }

  // The greedy policy against the settled values.
  const pol = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (lat.isGoalIdx[i] === 1 || lat.canReach[i] !== 1) continue;
    let best = Infinity;
    const acts = lat.compiled[i]!;
    for (let k = 0; k < acts.length; k++) {
      const a = acts[k]!;
      let q = a.cost;
      for (let j = 0; j < a.to.length; j++) q += a.prob[j]! * V[a.to[j]!]!;
      q /= 1 - a.selfProb;
      if (q < best) { best = q; pol[i] = k; }
    }
  }
  const policy = new Map<string, McAction>();
  for (let i = 0; i < N; i++) if (pol[i]! >= 0) policy.set(lat.keys[i]!, lat.compiled[i]![pol[i]!]!.def.action);

  const read = readRungs({ lat, frame, list, named, V, pol, startIdx });
  const base: LadderResult = {
    feasible: true, expectedCost: V[startIdx]!, bound: solved.converged ? 'exact' : 'lower', converged: solved.converged,
    states: N, solveMs, policy, rungs: read.rungs, fallsPerCraft: read.fallsPerCraft,
    startOrder: lat.states[startIdx]!.stack.map(named), startOrders,
  };
  const extra: { mdpCost?: number; gap?: number; replay?: LadderReplayReport } = {};
  if (opts.withMdp) {
    const m = markovFromItem(data, rawPrices, start, targets, {
      ...mdpOpts, tolerance: opts.tolerance ?? 1e-10, solver: 'policy', exactEvaluation: true,
    });
    if (m.feasible) { extra.mdpCost = m.expectedCost; extra.gap = base.expectedCost - m.expectedCost; }
  }
  const ctx: LadderReplayContext = {
    data, start, list, idxOf: problem.idxOf, blocks: siblings.blocks, frame, lat, pol, startIdx, isGoal,
  };
  if (opts.replay) extra.replay = replayLadder(ctx, opts.replay);
  return { ...base, ...extra, ...(opts.keepLattice ? { lattice: lat, replayContext: ctx } : {}) };
}
