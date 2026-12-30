// A big craft on an item there is only one of, solved without locks before the locks are added (TODO 60, 2026-12-30).
//
// Every modifier a Fracturing Orb or a Forgemark can lock is a copy of the craft with that one locked in: three quarters of the
// states of a held Ring. A craft that ran out of time building them had nothing to show for it, and fell back on smaller crafts
// (markovNarrowed.ts), one modifier per "or". But the craft WITHOUT locks is a quarter of the work, it is a real plan for the
// whole craft, and all of it is needed for the craft with locks anyway: so it goes first. Where the locks then prove too much,
// its cost is the answer, "at most", and lower than any smaller craft's.
//
// A craft that can start over has its own way to the same end (`markovLocksLast`, markovLockFree.ts): there the cost without
// locks says which locks can pay. Here it cannot, since no state's cost has a limit.

import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { buildLattice, type BuiltLattice, type WithoutLocks } from './markovLattice.ts';
import type { Answer, McProblem, Refuse } from './markovProblem.ts';
import { solveLattice, type McSolved } from './markovSolve.ts';

/** A craft of fewer states than this without its locks takes a second or two with them: it is solved once. */
const STAGED_ABOVE = 15_000;

/**
 * How much longer than its clock the solve with locks may look to take, going by the one without, for it to be tried. Going
 * by size alone is rough, and the clock ends it anyway.
 */
const REACH = 1.5;

/**
 * Past this many times the clock, the locks are far out of reach: the same craft without its Essence twins, about two thirds of
 * the size on a held Ring, would not get there either (`outOfReach`, src/lib/engine.ts).
 */
const FAR = 1.75;

/** The share of the building's bar that belongs to the craft without locks, and of that, to working out its moves. */
const FIRST_SHARE = 0.35;
const FIRST_BUILDING = 0.7;

export interface Staged extends WithoutLocks {
  readonly problem: McProblem;
  readonly lattice: BuiltLattice;
  /** Its plan, where it was solved: a craft too small to be solved twice has only its moves taken over. */
  readonly plan?: McSolved;
  /** The options for the solve with locks. */
  readonly then: MarkovOptions;
  /** The locks were not tried, being far too much for the clock (`FAR`). */
  readonly far: () => boolean;
}

/** The craft without its locks, or undefined where it has none or can start over. An answer where there is nothing more to try. */
export function withoutLocks(
  p: McProblem, resolve: (opts: MarkovOptions) => McProblem | Answer, opts: MarkovOptions, refuse: Refuse,
): Staged | { readonly answer: MarkovResult } | undefined {
  if (opts.restartCost !== undefined || opts.lockCeiling !== undefined || opts.solver !== 'policy' || !(p.fracturing || p.forgemarkGrades.length > 0)) return undefined;
  const { onProgress, ...quiet } = opts;
  const bare: MarkovOptions = { ...quiet, lockCeiling: 0 };
  const problem = resolve(bare);
  if ('answer' in problem) return undefined;
  const during = (from: number, to: number): Pick<MarkovOptions, 'onProgress'> => (onProgress
    ? { onProgress: (e) => { onProgress({ phase: 'actions', done: from + (to - from) * (e.done / Math.max(1, e.total)), total: 1 }); } } : {});
  const began = Date.now();
  const lattice = buildLattice(problem, { ...bare, ...during(0, FIRST_SHARE * FIRST_BUILDING) }, refuse);
  // It could not be built in the time, or no item at all satisfies the targets: with locks there is only more to build.
  if ('answer' in lattice) return lattice;
  const built = Date.now() - began;
  // The two share the time there is to build in.
  const left = opts.buildMillis === undefined ? undefined : Math.max(1, opts.buildMillis - built);
  const then: MarkovOptions = { ...quiet, ...(left === undefined ? {} : { buildMillis: left }), ...(onProgress ? { onProgress: (e) => {
    onProgress(e.phase === 'actions' ? { ...e, done: e.total * FIRST_SHARE + e.done * (1 - FIRST_SHARE) } : e);
  } } : {}) };
  if (lattice.N < STAGED_ABOVE) return { problem, lattice, then, fits: () => true, far: () => false };
  const plan = solveLattice(problem, lattice, { ...bare, ...during(FIRST_SHARE * FIRST_BUILDING, FIRST_SHARE) }, refuse);
  if ('answer' in plan || plan.bound === 'lower') return { problem, lattice, then, fits: () => true, far: () => false };
  // Cut short, it is still what a plan costs, and with locks there is more to work out in the same time.
  if (plan.bound !== 'exact') return { problem, lattice, plan, then, fits: () => false, far: () => true };
  const solved = Date.now() - began - built;
  let far = false;
  const fits = (states: number): boolean => {
    const times = states / lattice.N;
    const building = left === undefined ? 0 : (built * (times - 1)) / left;
    const solving = opts.maxMillis === undefined ? 0 : (solved * times) / opts.maxMillis;
    far = Math.max(building, solving) > FAR;
    return building <= 1 && solving <= REACH;
  };
  return { problem, lattice, plan, then, fits, far: () => far };
}
