// The true expected cost, as a Markov Decision Process. The step planners (optimize.ts, fromItem.ts)
// price a FIXED sequence and restart on the first miss; a real miss leaves a worse item you can keep
// working on — an Annulment removes a uniformly random mod — and buying the item again is never free.
// Here the actual stochastic process is modelled: states of the item, actions with their real pool
// weights, and the minimum expected cost with the policy that achieves it. Starting over is one of the
// actions when the caller prices a base (`restartCost`), so the policy restarts only where that is cheaper.
//
// This file is the ORCHESTRATION and the public face (the result and option types). The solve runs in
// four phases, each its own module, each reading the last one's output:
//   • markovProblem.ts — resolve the targets into positions, and refuse by name what can't be planned
//   • markovLattice.ts — enumerate the states, find the goals, compile the actions, find the dead ends
//   • markovSolve.ts   — phase A / phase B, and the `bound` (markovOffer.ts prices an offer for both)
//   • markovReadout.ts — the plan (`RouteTable`), the route, the starting-item table, the replay
// (split out of this one file 2026-11-12 by MOVING the code; markovSplit.test.ts holds every answer
// byte-identical to before). They stand on —
//   • markovState.ts    — what a state IS (present / blocked / junk per side / desecration flag / rarity)
//   • markovActions.ts  — what you can DO from a state, what it costs, and where it lands you
//   • markovSymmetry.ts — merging and canonicalising interchangeable targets
//   • markovRoute.ts    — reading the policy as a route and a graph
//
// THE SOLVE: phase A is value iteration without restart, from 0; phase B adds restart and starts from
// phase A's values, by value iteration or (the app's default) policy iteration with each policy costed in
// closed form. Dead states are found first (`prob1`) and pinned at Infinity. `bound` says whether the
// number is exact, a floor or a ceiling. docs/ALGORITHM.md has the whole account.
//
// WHAT IT APPROXIMATES OR LEAVES OUT:
//   • The lattice counts junk, never WHICH junk, so a junk mod's family is taken out of the next roll's
//     pool on average (`junkFamilies`, mean-field) rather than exactly: within 2% of the replay on the 18
//     crafts measured (TODO 23, 2026-09-24).
//   • The Omen of Whittling removes the lowest-LEVEL mod, and the state keeps no levels. A second pass adds
//     states that remember level BANDS and plays it there (`whittling: true`, markovWhittled.ts), within the
//     replay's reach (scripts/whittling.mts). Not played: Greater Exaltation (14a, measured).

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { pricesForBase } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import type { Spare } from './slots.ts';
import type { McAction } from './markovActions.ts';
import type { PolicyEdge, PolicyNode, RouteTable } from './markovRoute.ts';
import type { Holding } from './markovStarts.ts';
import type { ReplayOptions, ReplayReport } from './markovReplay.ts';
import type { Answer, Why } from './markovProblem.ts';
import { resolveProblem } from './markovProblem.ts';
import { buildLattice, type BuiltLattice, type McLattice } from './markovLattice.ts';
import { withoutLocks } from './markovStages.ts';
import { isWhittledMove, secondPass, whittledKeyOf } from './markovWhittled.ts';
import { ownPass } from './markovOwn.ts';
import { solveLattice } from './markovSolve.ts';
import { readOut } from './markovReadout.ts';

// The action vocabulary is this module's public face too — callers (the facade, the UI, tests) import
// it from here rather than reaching into markovActions.ts. So are the route's shapes, which live beside
// the walk that builds them (markovRoute.ts).
export type { McAction, ExaltStrength } from './markovActions.ts';
export { actionCostOf } from './markovActions.ts';
export type { PolicyEdge, PolicyNode, RouteTable } from './markovRoute.ts';
export type { Holding } from './markovStarts.ts';
export type { ReplayOptions, ReplayReport, ReplayResult, WatchMod } from './markovReplay.ts';


export interface MarkovResult {
  /**
   * On a plan that plays the Omen of Whittling: what the craft costs without it, and the least any omen could bring it to
   * (`bestCase`, markovWhittled.ts), which the real cost lies between.
   */
  readonly whittled?: { readonly without: number; readonly atBest: number };
  /**
   * The Omen of Whittling might make it cheaper, and the solve ran out of time or room before it could tell. The cost, and its
   * `bound`, are then those of the best plan without the omen.
   */
  readonly omenUntried?: true;
  /** Minimum expected cost (exalt-equivalents) to reach the target under the optimal policy. */
  readonly expectedCost: number;
  /** False when a target mod can't be rolled at all (ungettable at this item level) — cost is ∞. */
  readonly feasible: boolean;
  readonly reason?: string;
  /**
   * Set when there is no number because the solve ran out of clock or sweeps before it had one — the
   * one failure a higher Search effort can fix, since both limits rise with it. Every other `reason` is
   * about the target itself, and trying harder changes nothing.
   */
  readonly stoppedEarly?: true;
  /**
   * It was the room for it that ran out, not the time (`MarkovOptions.room`): more time would change nothing. On an answer with no
   * number, beside `stoppedEarly`; on one with a number, that is what it is "at most" for.
   */
  readonly outOfRoom?: true;
  /** Set when there is no number because the craft names more modifiers than the solver takes — its limit, not the game's. */
  readonly tooMany?: true;
  /**
   * Whether a Desecration was in the model, and why. `required`: the craft needs a bone — a desecrated
   * target, or a carved mod already on the item. `optional`: only a priced bone put it there, so the same
   * craft can also be planned without one (`markovBoneFree.ts`). Absent: no Desecration in play.
   */
  readonly bones?: 'optional' | 'required';
  /**
   * The answer is the exact cost of the best plan WITHOUT Desecration, given because the solve with it
   * ran out — a ceiling on the craft with bones, which can only make it cheaper (`markovBoneFree.ts`).
   * `bound` is then `upper`.
   */
  readonly withoutBones?: true;
  /**
   * The answer is no dearer than the best plan that locks no modifier, which was solved to the end: on an item there is only one
   * of, where the solve with locks was too much for the clock (markovStages.ts). `bound` is then `upper`, and no smaller craft
   * without locks can be cheaper.
   */
  readonly underLockFree?: true;
  /** With locks this craft is so far beyond the clock that they were not tried (`far`, markovStages.ts). */
  readonly outOfReach?: true;
  /**
   * Whether value iteration actually reached `tolerance`, or gave up at `maxIters`.
   *
   * This is NOT a detail: an unconverged `expectedCost` is a bound, not an estimate. Which bound is
   * `bound`'s job — read that, don't assume. It happens for real: an untargeted armour desecration
   * lands one specific mod about 1 in 121,510 times, and VI's convergence rate is governed by exactly
   * that probability, so it exhausts all 100k sweeps.
   */
  readonly converged: boolean;
  /**
   * Which side of the truth `expectedCost` falls on — the caller renders "x", "≥ x" or "≤ x" from it.
   *
   * Not derivable from `converged`, because the two solve modes truncate in OPPOSITE directions and
   * getting that backwards prints the most precise-looking wrong figure in the app:
   *   • `exact`  — VI reached `tolerance`.
   *   • `lower`  — a push-forward solve (no `restartCost`) that ran out. VI 0-initialises and CLIMBS,
   *                so the true cost is at least this and may be far more.
   *   • `upper`  — a restart-enabled solve that ran out. It seeds from a proper policy's value and
   *                DESCENDS, so the true cost is at most this. See the two-phase note at the solver.
   * Meaningful only when `feasible`.
   */
  readonly bound: 'exact' | 'lower' | 'upper';
  /** Reachable states under the optimal policy (the graph's squares), start first. */
  readonly nodes: readonly PolicyNode[];
  /** Policy transitions (the graph's arrows). */
  readonly edges: readonly PolicyEdge[];
  /** Optimal action for EVERY non-goal state (key → action), for simulation/validation. */
  readonly policy: ReadonlyMap<string, McAction>;
  /**
   * What this same craft would cost starting from a BARE item of the start's rarity — none of the
   * targets, no junk. The zero point `expectedCost` is progress against.
   *
   * **Free.** The solve already computes V for every state in the lattice, and the bare state is one
   * of them; this reads it out rather than solving anything twice. A second solve would double a
   * three-minute craft.
   *
   * It exists because "how many of my targets are already on the item" is a bad proxy for how far
   * along you are, and measurably so: on a 6-target T2 Wand, holding FOUR of the six is 4.4% of the
   * cost, not 67% (docs/validation.md, 2026-09-03). Cost is back-loaded — each mod added shrinks the
   * slots an Exalt can land in, while a miss then needs an Annulment that picks uniformly and can take
   * what was banked.
   *
   * `expectedCost` can be LARGER than this, and that is measured rather than assumed: a Wand carrying
   * three junk mods and none of the six targets costs **1.509914e6 against the bare 1.509425e6 — 489 ex
   * WORSE than an empty base**, because the junk has to come off and an Annulment takes a mod at
   * random. Callers must handle that sign rather than assuming progress is positive. (A first attempt
   * to demonstrate this failed: the item held four targets alongside the junk, and their value swamped
   * it at +14,196. A branch for a state nobody has produced is dead code dressed as care.)
   *
   * Absent when there is nothing to compare — the guard for an item that already matches its target
   * returns before a lattice exists — or when the bare state is unreachable (V pinned at Infinity).
   */
  readonly bareCost?: number;
  /**
   * Every clean item the craft could START from, priced — see `Holding` and markovStarts.ts.
   *
   * Read straight out of the solved lattice, so it costs nothing and is exactly as trustworthy as
   * `expectedCost`: same `bound`, same solve. Absent when the craft did not reach value iteration.
   * The empty Rare is a row, and equals `bareCost` only when the craft starts Rare.
   */
  readonly holdings?: readonly Holding[];
  /**
   * The solved policy over the whole lattice, so a route can be drawn from any state without solving
   * again — see `RouteTable`. Only when asked for (`keepRoutes`), and only on an EXACT solve or a CEILING
   * whose plan is checked to finish (`finishesFrom`): that plan is not proven cheapest, but it is a plan,
   * and every figure from it is a ceiling like the result's. Never on a floor, whose policy may not finish.
   */
  readonly routes?: RouteTable;
  /** The `restartCost` this solve ran with, echoed — present exactly when starting over was a move. */
  readonly restartCost?: number;
  /** The solved policy played on real items — present exactly when `replay` was asked for and the solve
   *  was EXACT. See markovReplay.ts. */
  readonly replay?: ReplayReport;
}

/**
 * Where a solve currently is. `done`/`total` are raw counts, NOT a percentage: how to weight the
 * phases against each other is a presentation decision (they are wildly unequal — see below) and
 * belongs to the caller, not here.
 */
export interface MarkovProgress {
  /**
   * `omen`: the second pass, which adds the Omen of Whittling (markovWhittled.ts). `narrowed`: the smaller crafts tried once
   * this one ran out (markovNarrowed.ts), after whatever the bar had reached.
   */
  readonly phase: 'actions' | 'solve' | 'omen' | 'narrowed';
  readonly done: number;
  readonly total: number;
}

export interface MarkovOptions {
  /**
   * Value-iteration convergence tolerance (max ΔV), in exalt-equivalents.
   *
   * Defaults to a THOUSANDTH of the cheapest action in the craft rather than a fixed 1e-9, because
   * these values span ten orders of magnitude between crafts — a flat 1e-9 makes a 2e6 ex solve grind
   * fifteen decades of residual to settle digits neither the price sheet nor the player has. Measured
   * on a 5-target from-white Wand, the full two-phase solve: **102.5 s → 50.1 s**, for a relative error
   * of **1.0e-3**.
   *
   * Two things make that error acceptable rather than merely small. It is far below what the inputs
   * support — the price sheet moves daily and the desecrated spawn weight is unverified by ~900x — and
   * it is one-directional: the sequence stops ABOVE the fixed point, so the number overstates the cost
   * and never understates it. (The residual is not the error. A descending sequence stopping at Δ < tol
   * still sits tol/(1−r) above the limit, and r is near 1 here — which is why the error is ~1e-3 and
   * not ~1e-6. Dividing by 10,000 instead buys 10x the accuracy for almost none of the speed: 92.2 s.)
   *
   * That direction was measured under value iteration. Under policy iteration it does NOT hold: measured
   * 2026-11-13, every cost at `tolerance: 1e-9` came out a little HIGHER than at the default (Rings ×6
   * T2: 163,469.79 → 163,487.96), so there the default reads slightly low. Why is open — TODO 29.
   *
   * Pass a value to override, which is what the hand-computed tests do: they assert the model's
   * arithmetic to nine decimals, so they ask for a tolerance that supports it.
   */
  readonly tolerance?: number;
  /** Safety cap on iterations. Default 100000. */
  readonly maxIters?: number;
  /** Cap on policy-improvement rounds when `solver: 'policy'`. A runaway guard, not a budget. */
  readonly maxRounds?: number;
  /** Which solver runs phase B. 'value' is the shipped Gauss-Seidel VI; 'policy' is policy iteration,
   *  which ends on a proof that the policy is optimal rather than on a residual tolerance. */
  readonly solver?: 'value' | 'policy';
  /**
   * Cost each policy by ITERATING its value rather than solving it in closed form.
   *
   * Only for measurement and differential testing — the closed form is exact and vastly faster (see
   * `evaluateClosedForm`). Kept because "the two agree" is the evidence that licenses the fast path,
   * and that comparison has to stay runnable.
   */
  readonly iterativeEval?: boolean;
  /**
   * Start policy iteration from a guessed plan instead of computing phase A's optimal push-forward value. ON unless `false`,
   * for the policy solver; a guess that does not hold falls back to phase A. A craft that can start over guesses freely, one
   * that cannot takes a plan that surely finishes (`surePlan`, markovSure.ts).
   *
   * It was off until 2026-12-25: a worse start takes more rounds, and each round swept the whole plan, so a six-target craft
   * went 264 s -> 445 s. A plan is now costed in milliseconds (markovChain.ts), and phase A is what is slow: three-modifier
   * crafts run 2 to 30 times faster without it, none measured is slower, and no cost moved (validation.md, "Loops solved
   * outright").
   *
   * `true` also keeps a craft of four or more modifiers from being built up from smaller ones (`markovBuiltUp`).
   */
  readonly heuristicSeed?: boolean;
  /**
   * Seed policy iteration from ANOTHER solve's plan for the same craft — the one without bones
   * (markovBoneFree.ts) — read in this solve's states (`projectPlan`), the guessed policy filling the
   * states it has no counterpart for. Skips phase A like `heuristicSeed`; falls back the same way when
   * the seed turns out improper or does not settle inside its cap. Policy solver only.
   */
  readonly seedFrom?: RouteTable;
  /**
   * Take each junk mod's family out of the next roll's pool, on average (`ActionSpaceParams.junkFamilies`,
   * TODO 23). ON unless `false`: measured against the replay on 18 crafts, it takes the solver from 2–12%
   * high to within 2% (docs/validation.md). `false` is the old model, kept for that comparison.
   */
  readonly junkFamilies?: boolean;
  /**
   * The full-side rules of 2026-12-21 (the maintainer's): a bone on a full side replaces, a Perfect Essence
   * or Alloy adding to a full side removes from it, and the essence-cycle remover (`ActionSpaceParams`'
   * `remover`). ON unless `false`; `false` is the model before them, kept so the identity recordings
   * (`pre-split-markov.json`, `pre-sibling-markov.json`) still show what they were recorded to show.
   */
  readonly fullSideRules?: boolean;
  /**
   * Let a regular Essence fill a free position (`spare`), its modifier being no target's (essenceFillers.ts,
   * TODO 40). ON unless `false`, which is the model before 2026-12-22, kept for measuring it.
   */
  readonly essenceFillers?: boolean;
  /**
   * Play the Omen of Whittling (TODO 12b): a second pass that remembers the level band of what is unwanted on the item
   * (markovWhittled.ts), from the plan without it. OFF unless `true`, which the app passes for gear; policy solver only, and
   * only where the sheet prices the omen and the player has not excluded it. A pass its clock cuts short before it found
   * anything cheaper leaves the answer as it was, marked `omenUntried`.
   */
  readonly whittling?: boolean;
  /**
   * Play the Mark of the Abyssal Lord: an Essence of the Abyss, then a bone that leaves out low modifiers (`markOutcomes`,
   * markovActions.ts). OFF unless `true`, which the app passes for gear: its floor is an estimate (bone.ts).
   */
  readonly abyssalMark?: boolean;
  /**
   * Tell the held item's own unwanted modifiers apart for as long as each is on it (markovOwn.ts). OFF unless `true`, which the
   * app passes; policy solver only.
   */
  readonly ownJunk?: boolean;
  /** The clock of that second pass, where it is not `maxMillis`: a solve with bones may be given longer (markovBoneFree.ts). */
  readonly whittlingMillis?: number;
  /**
   * Offer a Forgemark mark-and-reveal (markovForgemark.ts) where the base takes one and the sheet prices
   * it. ON unless `false`; `false` keeps the lattice a craft had before Forgemarks, for measuring them.
   */
  readonly forgemarks?: boolean;
  /**
   * Offer a Fracturing Orb (markovFracture.ts) where the sheet prices it. ON unless `false`, which keeps the
   * lattice a craft had before it, for measuring.
   */
  readonly fracturing?: boolean;
  /** `false` offers no Fracturing Orb on a marked item (`markedOrb`, markovForgemark.ts): the lattice a craft had before it, for measuring. */
  readonly markedFracture?: boolean;
  /**
   * The most any item of this craft can cost to finish, when that is known beforehand: a Forgemark or a Fracturing Orb at this
   * price or above is left out, since it cannot pay (markovLockFree.ts). `0` leaves out every one. Absent ⇒ none is left out.
   */
  readonly lockCeiling?: number;
  /**
   * Exalts with catalysts on a Ring or an Amulet (markovCatalyst.ts): how many times likelier a full 20% makes the
   * modifiers of its tag. `CATALYST_TIMES` unless said; `false` offers none. Only where the sheet prices the omen and
   * the catalyst.
   */
  readonly catalysts?: number | false;
  /**
   * Wall-clock ceiling in milliseconds, from the player's "how hard should I look?" setting.
   *
   * ABSENT means no limit, and that is deliberate: it keeps the test suite deterministic (a clock
   * makes results machine-dependent), so only the app passes one. Hitting it stops the sweeps and
   * yields `converged: false`, which callers must render as a lower bound — see that field.
   */
  readonly maxMillis?: number;
  /**
   * The most the BUILDING may take before the solve gives up (`stoppedEarly`): `maxMillis` starts only once it is done.
   * Passed where another answer is in hand (markovBoneFree.ts). Absent ⇒ no limit.
   */
  readonly buildMillis?: number;
  /**
   * The most memory its states and moves may take, in bytes as markovRoom.ts counts them. Past it the solve gives up like one out
   * of time (`stoppedEarly`), marked `outOfRoom`. Absent ⇒ no limit: only the app, which knows what the browser gives it, says one.
   */
  readonly room?: number;
  /**
   * Called as the solve advances, so a UI can show progress and stay honest about a multi-second wait.
   * A plain callback — not I/O, not DOM — so this file stays pure.
   *
   * Report it from the `actions` phase, not from value iteration: measured on a 3-target Wand craft,
   * loosening `tolerance` from 1e-9 to 1e-1 moved the total only 3877ms → 3458ms, so VI is ~11% of the
   * work and building the action distributions is the rest. A bar driven by VI sweeps would sit at
   * zero for three seconds and then jump to done.
   */
  readonly onProgress?: (p: MarkovProgress) => void;
  /**
   * What another base costs, when the craft can be abandoned and begun again.
   *
   * ABSENT means it cannot be — the from-item default, and the premise of the push-forward model: the
   * specific Rare in your stash is not for sale. Pass it for a from-white craft, where it is not a
   * refinement but a correctness requirement. Without the action the policy has to dig a bad Transmute
   * out with a 158.7ex Annulment rather than bin 0.18ex and reroll, and the answer comes out far too
   * high. Zero is a legitimate value: a white base is, to a rounding error, free.
   */
  readonly restartCost?: number;
  /** Currencies the player doesn't have; the policy never plays one. */
  readonly policy?: CurrencyPolicy;
  /**
   * Positions on the finished item the player doesn't care about — see `Spare` in markovState.ts.
   *
   * It widens the accepting set and nothing else: no extra states, no extra candidates, no change to
   * what an action can do. Absent ⇒ `NO_SPARE`, which is the goal set this solver has always had.
   */
  readonly spare?: Spare;
  /**
   * A Magic item that holds every wanted modifier counts as finished, where only a Rare does otherwise. The app
   * asks for it unless the player wants a Rare (2026-12-22): a craft of one prefix and one suffix was sent on
   * through a Regal, and an unwanted modifier to clear, for nothing the player had asked for.
   */
  readonly magicCounts?: boolean;
  /**
   * A finished item still has its empty slots filled, one Exalted Orb each. A Precursor Tablet is
   * always run with all four modifiers, so a craft that stops at two still has two Exalts to pay —
   * and an Exalt on a Rare with room always lands something, so that is exactly what filling costs.
   * Charged as the cost of FINISHING in that state, so the policy weighs it like any other cost and
   * may prefer to finish fuller; the replay pays it too. Absent ⇒ finishing is free, as it always was.
   * It only has room to act where `spare` leaves slots open: a strict target finishes full or not at all.
   */
  readonly fillOnFinish?: boolean;
  /**
   * Carry the solved policy (`MarkovResult.routes`) on an exact result, or a ceiling whose plan finishes.
   *
   * Opt-in because it is the whole lattice: the Lab asks for it, to draw the route from any item the
   * player might buy instead, and no other caller pays to ship it.
   */
  readonly keepRoutes?: boolean;
  /**
   * Play the solved policy on real items afterwards (markovReplay.ts): what following it really costs,
   * and how often each watched mod or combination shows up on the way.
   *
   * Only on an EXACT solve, for the reason `keepRoutes` gives — a bound's policy is not the optimal one,
   * and numbers drawn from it would describe a plan nobody should follow.
   */
  readonly replay?: ReplayOptions;
}


/** Either grade of bone — Preserved (`desecrate`) or Ancient (`desecrate_ancient`), as price-sheet keys. */
export const BONE_KEYS = ['desecrate', 'desecrate_ancient'] as const;

/**
 * Whether a Desecration is in this craft's model, and why (`MarkovResult.bones`): `required` for a
 * desecrated target or a carved mod already on the item, `optional` when only a priced bone puts it
 * there, absent when neither does or the player excluded bones. Known before solving, so a caller can
 * plan around it (markovBoneFree.ts).
 *
 * A desecrated target to craft, a flagged mod on the item to clear — or simply a bone on the price
 * sheet. A bone OFFERS three modifiers and you keep one, so it can be the cheapest way to add an
 * ORDINARY mod, and whether it is depends on what a miss would cost, which only the solve knows.
 *
 * A price test used to stand here — bones only when one cost less than `DESECRATION_OFFER_COUNT`
 * Exalts — sold as a necessary condition: the offer at most triples the chance of a hit, so a dearer
 * bone "cannot win". That weighs one bone against three Exalts, but three Exalts put three mods on
 * the item and a bone puts one, and every miss is a mod to take off again (an Annulment, which may
 * take a target instead) or the item itself. What the offer buys is not a hit; it is not having to
 * take a miss. Measured 2026-09-10 on a held Rare Wand: a jawbone priced at 30 Exalts still takes the
 * craft from 4,073.8ex to 2,608.8ex. By then the market had closed the test on every base (jawbone
 * 4.2ex, rib 21ex, collarbone 110ex, Exalt 1ex), so no craft desecrated for an ordinary mod.
 *
 * What the test protected is real, and now paid for: the flag axis, ~3x the states and 2-8x the solve
 * time on a craft that would not otherwise have used it. TODO 20.
 *
 * An ABSENT price reads as "no bone", not as a free one: `stepCost` turns a missing key into 0, and
 * a 0 here would switch desecration on for every base in a sheet that simply doesn't price bones.
 */
export function boneRole(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], policy?: CurrencyPolicy,
): MarkovResult['bones'] {
  const prices = pricesForBase(rawPrices, start.base);
  // None of it matters if the player has excluded the currency: with no Desecration in the action space
  // nothing can ever set the flag, so enumerating the axis is pure cost. Checked here rather than left
  // to `allowsAction`, which prunes ACTIONS and cannot shrink the lattice.
  const allowed = BONE_KEYS.some((k) => !policy?.excluded.has(k));
  const priced = BONE_KEYS.some((k) => prices.currency[k] !== undefined && !policy?.excluded.has(k));
  // A mod a bone placed is on the held item exactly when `classifyStart` will flag one — read off the
  // item itself. A merged slot shares one source, so the targets as named answer for the merged list.
  const needs = targets.some((t) => data.mods.get(t.modId)?.source === 'desecrated')
    || [...start.prefixes, ...start.suffixes].some((p) => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated');
  if (!allowed || !(needs || priced)) return undefined;
  return needs ? 'required' : 'optional';
}

export function markovFromItem(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions = {},
): MarkovResult {
  // Said on every answer, a failure's too, so a caller can tell a craft that could be planned without
  // bones from one that needs them.
  const bones = boneRole(data, rawPrices, start, targets, opts.policy);
  const fail = (reason: string, why: Why = {}): MarkovResult => ({
    expectedCost: Infinity, feasible: false, converged: true, bound: 'exact',
    reason, nodes: [], edges: [], policy: new Map(), ...why, ...(bones ? { bones } : {}),
  });
  const refuse = (reason: string, why: Why = {}): Answer => ({ answer: fail(reason, why) });

  // Four phases, each reading the last one's output (the header has the map). Any of them may answer
  // outright — a refusal by name, or an item that is already finished.
  const problem = resolveProblem(data, rawPrices, start, targets, opts, bones, refuse);
  if ('answer' in problem) return problem.answer;
  const free = withoutLocks(problem, (o) => resolveProblem(data, rawPrices, start, targets, o, bones, refuse), opts, refuse);
  if (free && 'answer' in free) return free.answer;
  const lattice = buildLattice(problem, free?.then ?? opts, refuse, free);
  const solved = 'answer' in lattice ? lattice : solveLattice(problem, lattice, free?.then ?? opts, refuse);
  if (free?.plan && ('answer' in solved || solved.bound !== 'exact')) {
    // The locks were too much for the clock. What the craft costs without them is what a plan really costs, so it is a ceiling,
    // unless a plan with some of them had already been costed lower.
    const bare = readOut(free.problem, plain(free.lattice), { ...free.plan, converged: false, bound: 'upper' }, opts, bones, refuse);
    const reached = 'answer' in lattice || 'answer' in solved || solved.bound !== 'upper' ? undefined
      : readOut(problem, plain(lattice), solved, opts, bones, refuse);
    if (!('answer' in bare)) {
      const best = reached && !('answer' in reached) && reached.expectedCost < bare.expectedCost ? reached : bare;
      return {
        ...best, ...(free.plan.bound === 'exact' ? { underLockFree: true } : {}), ...(free.far() ? { outOfReach: true } : {}),
        ...('answer' in lattice && lattice.answer.outOfRoom ? { outOfRoom: true } : {}),
      };
    }
  }
  if ('answer' in lattice) return lattice.answer;
  if ('answer' in solved) return solved.answer;
  // Then again with the Omen of Whittling in play, from that plan (markovWhittled.ts).
  const omen = secondPass(problem, lattice, solved, opts, refuse);
  if (omen.kind === 'plan') {
    const { w } = omen;
    const better = readOut(w.problem, w.lattice, omen.solved, opts, bones, refuse, { locate: { bands: w.levels.info }, without: solved.V, keyOf: whittledKeyOf(w) });
    if (!('answer' in better) && [...better.policy.values()].some(isWhittledMove)) {
      return { ...better, whittled: { without: solved.V[lattice.idxOfState.get(problem.restartKey)!]!, atBest: omen.atBest } };
    }
  }
  // …or, where the omen is not played, with the item's own unwanted modifiers told apart (markovOwn.ts).
  const own = ownPass(problem, lattice, solved, opts, refuse);
  const result = own ? readOut(own.problem, own.lattice, own.solved, opts, bones, refuse, { locate: { own: own.own }, without: solved.V, keyOf: own.keyOf })
    : readOut(problem, plain(lattice), solved, opts, bones, refuse);
  if ('answer' in result) return result.answer;
  return omen.kind === 'untried' ? { ...result, omenUntried: true } : result;
}

const plain = ({ landingsOf: _landingsOf, bytes: _bytes, ...lattice }: BuiltLattice): McLattice => lattice;
