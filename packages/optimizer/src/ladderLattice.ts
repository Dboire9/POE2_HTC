// The ladder planner, part 2: the LATTICE. Forward search from the start over LEGAL moves only
// (docs/ladder-design.md 6.1), compiled to the arrays the MDP solver reads, and the states from which no
// legal sequence finishes. A state is never enumerated: only what a legal policy can reach exists.

import type { ActionDef } from './markovActions.ts';
import type { CompiledAction } from './markovCompile.ts';
import { prob1 } from './markovLattice.ts';
import type { McState } from './markovState.ts';
import { encodeState } from './markovState.ts';
import type { LadderFrame, LadderState } from './ladderState.ts';
import { ladderKey, movesOf, projectOf } from './ladderState.ts';

export interface LadderBuild {
  /** The MDP's moves at one MDP state (`createActionSpace`'s `actionsOf`, built WITHOUT canonicalisation). */
  readonly actionsOf: (s: McState) => ActionDef[];
  readonly frame: LadderFrame;
  /** `isAccepting` of the craft — the MDP's own test for "finished". */
  readonly isGoal: (s: McState) => boolean;
  readonly starts: readonly LadderState[];
  /** Refuse past this many states rather than approximate. */
  readonly maxStates: number;
  readonly onProgress?: (done: number) => void;
}

export interface LadderLattice {
  readonly N: number;
  readonly states: readonly LadderState[];
  readonly keys: readonly string[];
  readonly idxOf: ReadonlyMap<string, number>;
  /** Legal moves per state (empty for a goal), self-loops hoisted — the MDP solver's own shape. */
  readonly compiled: CompiledAction[][];
  readonly isGoalIdx: Uint8Array;
  /** 1 where a legal policy reaches the goal with probability 1; 0 is a dead state. */
  readonly canReach: Uint8Array;
  readonly cheapestAction: number;
  /** Indices of the start states (one per order of the held targets). */
  readonly starts: readonly number[];
}

/** The search ran past `maxStates`. */
export interface LadderTooLarge { readonly tooLarge: number }

export function buildLadder(b: LadderBuild): LadderLattice | LadderTooLarge {
  const { actionsOf, frame, isGoal, maxStates } = b;
  const states: LadderState[] = [];
  const keys: string[] = [];
  const idxOf = new Map<string, number>();
  const add = (s: LadderState): number => {
    const k = ladderKey(s);
    let i = idxOf.get(k);
    if (i === undefined) { i = states.length; states.push(s); keys.push(k); idxOf.set(k, i); }
    return i;
  };
  const starts = b.starts.map(add);

  // Several orders of the same stack share one MDP state, so its moves are asked for once.
  const defsAt = new Map<string, ActionDef[]>();
  const compiled: CompiledAction[][] = [];
  const goal: number[] = [];
  let cheapest = Infinity;
  for (let i = 0; i < states.length; i++) {
    if (states.length > maxStates) return { tooLarge: states.length };
    const s = states[i]!;
    const proj = projectOf(frame, s);
    if (isGoal(proj)) { compiled.push([]); goal.push(i); continue; }
    const mk = encodeState(proj.present, proj.blocked, proj.jp, proj.js, proj.flagged, proj.rarity);
    let defs = defsAt.get(mk);
    if (!defs) { defs = actionsOf(proj); defsAt.set(mk, defs); }
    const acts: CompiledAction[] = [];
    for (const m of movesOf(frame, s, defs)) {
      // Legality is judged on the whole move BEFORE any successor is enqueued: queueing from an illegal
      // move would put states into the lattice that no legal policy can reach.
      if (!m.legal) continue;
      const to: number[] = [];
      const prob: number[] = [];
      let selfProb = 0;
      for (const o of m.outcomes) {
        const j = add(o.next);
        if (j === i) selfProb += o.p;
        else { to.push(j); prob.push(o.p); }
      }
      acts.push({
        def: m.def, cost: m.def.cost, selfProb, selfAt: -1, offer: 1, hands: undefined, rerollCost: Infinity, isRestart: false,
        to, prob: Float64Array.from(prob), order: new Int32Array(0),
      });
      if (m.def.cost > 0 && m.def.cost < cheapest) cheapest = m.def.cost;
    }
    compiled.push(acts);
    if (b.onProgress && i % 256 === 0) b.onProgress(i);
  }
  const N = states.length;
  const isGoalIdx = new Uint8Array(N);
  for (const g of goal) isGoalIdx[g] = 1;
  return { N, states, keys, idxOf, compiled, isGoalIdx, canReach: prob1(N, compiled, isGoalIdx, false), cheapestAction: cheapest, starts };
}
