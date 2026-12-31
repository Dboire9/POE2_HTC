// What a "compute" actually is, as data rather than as a pile of calls at a click handler.
//
// The heavy planners used to run inline on the main thread, so pressing Compute froze the tab — a
// 3-target from-item craft blocks for ~3.9 seconds, and value iteration is only ~11% of that (the rest
// is building the action lattice), so no tuning was going to fix it. They now run in a Web Worker.
//
// Crossing a worker boundary means a request has to be describable as a plain message, which is what
// this file is for: `SolveRequest` names the two computes the UI can ask for, and `runSolve` performs
// one. It stays free of Worker and DOM so it can be unit-tested directly — the worker adapter around
// it (engine.worker.ts) is then thin enough to hold no logic worth testing, which matters because
// jsdom has no Worker at all.

import type { Engine, MethodPhase } from './engine.ts';
import {
  optimize, optimizeItem, optimizeItemMarkov, alternatives, alternativesForItem, priceBasis, pricedWith, checkItemMethod, playsWhittling,
} from './engine.ts';
import type {
  AltTargetInput, EngineAlternatives, EngineMarkovResult, EngineMethodBest, EngineMethodResult, EnginePriceBasis,
  EngineFirstMoves, EngineResult, EngineWholePlan, ExistingItem, Method, TargetInput,
} from './engineTypes.ts';
import { FOUND_BASE_WEIGHT, FOUND_PRICES } from '../../packages/optimizer/src/foundPrices.ts';
import type { BoneFreeOptions } from '../../packages/optimizer/src/markovBoneFree.ts';
import type { MarkovProgress, WatchMod } from '../../packages/optimizer/src/markovFromItem.ts';
import type { CurrencyPolicy } from '../../packages/optimizer/src/cost.ts';
import type { OwnPrices } from '../../packages/optimizer/src/ownPrices.ts';
import type { Spare } from '../../packages/optimizer/src/slots.ts';

/**
 * The two computes the UI can ask for, each mirroring one existing Compute button:
 *  - `lab`  — the Engine Lab's planner: a cost↔probability frontier, plus the budget near-miss list
 *             when a budget is set. Starts from a white base, or from the carved item when the user
 *             has marked fractured mods.
 *  - `item` — the from-item planner: the same frontier for an item you hold, plus the MDP's true
 *             expected cost and policy graph.
 */
interface ExcludingRequest {
  /**
   * Also play the solved plan out on real items (markovReplay.ts) — the spread of what one craft costs,
   * for the gear tabs' "Play it out". On demand, because it runs to a clock of its own: seconds a
   * compute nobody asked it of would wait through. The Tablets tab gets it from its watch list instead.
   */
  readonly playOut?: boolean;
  /**
   * Price-sheet keys for currencies and omens the player doesn't have ('chaos_perfect',
   * 'OmenofLight', …). An array, not a Set, so the worker message is plainly structured-clone-safe;
   * `runSolve` rebuilds the Set once per solve.
   */
  readonly excluded?: readonly string[];
  /**
   * What the player pays where it is not what the sheet says, in exalts by listing
   * (packages/optimizer/src/ownPrices.ts). Laid over the trade sheet for EVERY planner in the solve; the
   * found sheet, whose numbers are no prices, ignores it.
   */
  readonly ownPrices?: OwnPrices;
  /**
   * Runes the player says are socketed, by id (`packages/engine/src/runes.ts`).
   *
   * They change what the item may hold — a second crafted modifier, a fourth suffix — so EVERY planner
   * in the solve has to see the same set, exactly as `excluded` does: a frontier built without them
   * beside a model built with them would be two answers to different questions.
   */
  readonly runes?: readonly string[];
  /**
   * Positions on the finished item the player said they don't care about — one count per side
   * (`Spare`, packages/optimizer/src/slots.ts). A plain object of two numbers, so the worker message
   * stays trivially structured-clone-safe.
   *
   * It changes what FINISHED means, so it goes everywhere `runes` goes and for the same reason: a
   * frontier built without it beside a model built with it would be two answers to different questions.
   * Which of them can act on it differs — see `OptimizeParetoOptions.spare` — but being TOLD is not
   * optional for any of them.
   */
  readonly spare?: Spare;
  /**
   * A Magic item holding every wanted modifier is a finished craft (`MarkovOptions.magicCounts`). Like `spare` it
   * changes what FINISHED means. The step planners need no telling: a route of one prefix and one suffix has
   * always stopped at its Augment.
   */
  readonly magicCounts?: boolean;
  /**
   * The player's "how hard should I look?" limits (src/lib/searchEffort.ts). Plain numbers so the
   * worker message stays trivially structured-clone-safe, same reasoning as `excluded` above.
   * Absent ⇒ each planner keeps its own built-in default, which is what tests rely on.
   */
  readonly effort?: {
    readonly maxMillis: number;
    /** The longer clock for the solve with Desecration once the plan without it has settled (TODO 34). */
    readonly withBonesMillis?: number;
    readonly maxNodes: number;
    /** Value-iteration sweeps. Absent ⇒ the solver's own default, which is what tests rely on. */
    readonly maxSweeps?: number;
    /** Phase-B solver. 'policy' ends on a proof of optimality rather than a residual tolerance. */
    readonly solver?: 'value' | 'policy';
  };
  /** What this browser has room for (`solverRoom`, memoryRoom.ts), said by the page since the worker cannot ask. Absent ⇒ no limit. */
  readonly room?: number;
}

export type SolveRequest =
  | ({
      readonly kind: 'lab';
      /** A white base to craft from, or the item the fractured mods carve out. */
      readonly from: { readonly baseId: string; readonly level: number } | { readonly item: ExistingItem };
      readonly targets: readonly TargetInput[];
      /** Set to also answer "what does this much money actually buy?". */
      readonly budget?: number;
      /** What another white base costs the player, in exalt-equivalents. Absent ⇒ WHITE_BASE_COST.
       *  Only reaches the model on a from-WHITE craft or a `rebuyable` item: a held or carved one cannot be
       *  restarted. */
      readonly baseCost?: number;
      /** Targets with pins applied, for the budget search. Defaults to `targets`. */
      readonly want?: readonly AltTargetInput[];
      /**
       * Modifiers to watch for on the way — each entry a set that has to sit on the item at once. The
       * Tablets tab's watch list: "while you roll for that, this can land, and it sells for more".
       *
       * Answered by PLAYING the solved policy on real items (markovReplay.ts), so it costs a second or
       * two on top of the solve and only a from-white craft asks for it.
       */
      readonly watch?: readonly (readonly WatchMod[])[];
      /**
       * What each `watch` entry sells for, in exalts, in the same order — 0 for one nobody priced. The
       * replay then sells a priced set when that beats carrying on (`ReplayOptions.sell`).
       */
      readonly sell?: readonly number[];
      /**
       * What a start over's abandoned item sells for, in exalts — a missed tablet. A start over then costs
       * `baseCost` less this, never under 0, so the plan starts over sooner and the cost counts it; a sale
       * of a watched set still pays the whole `baseCost` for its replacement. Only where the craft may start
       * over, and never on the found sheet. Absent or 0 ⇒ a miss is worth nothing.
       */
      readonly missSells?: number;
      /** Fill the finished item's empty slots with Exalts, and charge for them — `MarkovOptions.fillOnFinish`. */
      readonly fillOnFinish?: boolean;
      /**
       * Solve a SMALL lattice in one go, from the guessed plan (`MarkovOptions.heuristicSeed`), never built up from smaller
       * crafts: a few hundred states settle at once. The Tablets tab's.
       */
      readonly smallLattice?: boolean;
      /**
       * The `from.item` can be bought again, at `baseCost`, and a start over buys one — a Magic tablet off
       * the market that a tablet craft starts from instead of a plain one. A held or carved item cannot.
       */
      readonly rebuyable?: boolean;
      /**
       * Which sheet the craft is planned on. Absent ⇒ the trade sheet the app loaded, exactly as always.
       * `'found'` ⇒ the FOUND sheet (packages/optimizer/src/foundPrices.ts), used WHOLE by every planner
       * in this solve — scarcity weights for what a new player picks up, for a starter recipe. A start over
       * then costs `FOUND_BASE_WEIGHT` unless `baseCost` says otherwise; `excluded` still applies on top.
       * Nothing that only means something on a market runs: no budget search (`budget` is ignored), no
       * replay (`playOut`, `watch`, `sell` are ignored), no starting-item table (`holdings`). The result
       * says so in `basis` and counts what the plan uses (`EngineMarkovResult.uses`).
       */
      readonly priceBasis?: 'found';
      /**
       * Count what the solved plan uses (`EngineMarkovResult.uses`) on a trade-basis solve too. Always on
       * for `priceBasis: 'found'`. Off by default so a trade result is exactly what it always was; the
       * count itself is cheap (measured 2026-11-14: a median 0.14 ms on a four-target Wand, 1.6 ms on a
       * six-target one whose solve took 106 s).
       */
      readonly uses?: boolean;
    } & ExcludingRequest)
  | ({
      readonly kind: 'item';
      readonly item: ExistingItem;
      readonly targets: readonly TargetInput[];
      /** Count what the solved plan uses, as on a `lab` request. */
      readonly uses?: boolean;
      /**
       * The player can buy ANOTHER item like this one, at this many exalts, so the plan may give this one up
       * and start over on the next. Absent: it is the only one, and never thrown away. It also lets the plan
       * reforge where a reveal can lock a modifier in below its tier, which an only item never risks.
       */
      readonly another?: number;
    } & ExcludingRequest)
  /**
   * "Check my method" (markovMethod.ts): the player's rules costed against the best plan, on the craft a
   * `lab` request solved. `from`, `targets`, `baseCost`, `rebuyable`, `fillOnFinish` and the shared fields
   * (`excluded`, `runes`, `spare`, `effort`) must be that request's, so the lattice is rebuilt exactly; `best`
   * hands back its result's table (`EngineMarkovResult.routes`) and bound, so the best plan is not solved
   * again. Always played out too, as Play it out is. A found-sheet craft is not checked: its costs are
   * scarcity weights, not prices. `method: 'best'` is "Start from the best plan": the worker writes the
   * best plan as short rules (markovMethodFirstMoves.ts) and checks them, and the result carries them in
   * `prefilled` — or, where the plan is too intricate for a short list, only its first moves, unchecked.
   */
  | ({
      readonly kind: 'method';
      readonly from: { readonly baseId: string; readonly level: number } | { readonly item: ExistingItem };
      readonly targets: readonly TargetInput[];
      readonly baseCost?: number;
      readonly rebuyable?: boolean;
      readonly fillOnFinish?: boolean;
      readonly method: Method | 'best';
      readonly best?: EngineMethodBest;
    } & ExcludingRequest);

export type SolveResult =
  | {
      readonly kind: 'lab'; readonly result: EngineResult; readonly alts: EngineAlternatives | null;
      /** The true-cost model for a lab craft too. It only ever ran for the Item tab, so the app's
       *  PRIMARY mode — craft this from a white base — had no honest cost and no policy at all. */
      readonly markov: EngineMarkovResult;
      /**
       * The sheet this solve was planned on, when it is NOT the trade sheet the app loaded: present
       * exactly on a `priceBasis: 'found'` solve, with `found: true` and no exchange rates. Every cost in
       * such a result — the frontier's, the model's, every node's — is a scarcity weight: a UI shows the
       * counts (`markov.uses`, `markov.restarts`) and this basis's caveat, never an Exalted or Chaos figure.
       */
      readonly basis?: EnginePriceBasis;
    }
  | { readonly kind: 'item'; readonly plan: EngineResult; readonly markov: EngineMarkovResult }
  | MethodSolveResult;

/**
 * A method check's answer. On `method: 'best'`, `prefilled` is the rules written: the whole best plan,
 * checked (`method` beside it), or — where it is too intricate for a short list — its first moves, with
 * no check (`method` absent: first moves alone rarely finish a craft).
 */
export type MethodSolveResult =
  | { readonly kind: 'method'; readonly method: EngineMethodResult; readonly prefilled?: EngineWholePlan }
  | { readonly kind: 'method'; readonly method?: undefined; readonly prefilled: EngineFirstMoves };

/**
 * Every phase that can report. `item` runs the MDP's three; `lab` runs planning, the MDP (on a big
 * from-white craft, after the smaller crafts it is built up from; with bones, after the solve without
 * them), a replay of its policy when the request has a watch list, and, when a budget is set, the budget
 * search.
 */
export type SolvePhase =
  | MarkovProgress['phase'] | 'plan' | 'replay' | 'playout' | 'smaller' | 'withoutBones' | 'alternatives' | MethodPhase
  /** A checked method played out on real items. */
  | 'playMethod';

/**
 * How far along a solve is, as a single 0–1 fraction the UI can render directly.
 *
 * The solvers deliberately report only raw done/total counts, because weighting phases against each
 * other is a presentation call — and they are nowhere near equal in wall-clock terms.
 */
export interface SolveProgress {
  readonly phase: SolvePhase;
  readonly fraction: number;
}

type Span = readonly [number, number];

/** Place `done/total` inside a span. Total 0 means "nothing to do", which is done, not undefined. */
function within(span: Span, done: number, total: number): number {
  const f = total > 0 ? Math.min(1, Math.max(0, done / total)) : 1;
  return span[0] + (span[1] - span[0]) * f;
}

/**
 * Wall-clock share of each MDP phase, by how the craft is solved (measured 2026-12-25 on 24 crafts, docs/validation.md
 * "Building the biggest crafts"):
 *
 *   costed   the craft can be started over, so each plan is costed outright: building the moves is about three quarters
 *   swept    a held item that cannot be: values are swept until they settle. 4-45% builds, and a hard one sweeps to its clock
 *
 * Where the Omen of Whittling is in play (`playsWhittling`) a second pass follows, over the last of the bar. The smaller crafts of
 * one that ran out (`narrowed`) take what is left of it, wherever it stopped.
 */
const MDP_SPAN: Record<'costed' | 'swept', Record<MarkovProgress['phase'], Span>> = {
  costed: { actions: [0, 0.8], solve: [0.8, 1], omen: [1, 1], narrowed: [0, 1] },
  swept: { actions: [0, 0.2], solve: [0.2, 1], omen: [1, 1], narrowed: [0, 1] },
};

/**
 * An item compute runs the step planner and then the MDP. Measured on the reported craft: ~3.2s for
 * the step planner against an MDP that runs to its cap (15s at the Standard effort). The step planner
 * used to report nothing at all, so the bar sat motionless through its share.
 */
const ITEM_PLAN: Span = [0, 0.1];
const ITEM_MDP: Span = [0.1, 1];
/** Share of the effort budget the ITEM tab's step planner may spend before the MDP takes the rest.
 *  The lab's step planner takes the whole clock as a CEILING and normally finishes far inside it, so
 *  the model gets the remainder (`clockLeft`) rather than a fixed share. */
const ITEM_PLAN_SHARE = 0.4;

/**
 * What another white base costs when the player has not said — NOT what the app believes one costs.
 *
 * Zero, and deliberately so rather than by omission: the sheet has no key for a base (`stepCost` would
 * silently make an absent key 0 anyway — see CLAUDE.md), and any other default would be a number
 * nobody has measured, which is the failure `DESECRATED_ASSUMED_WEIGHT` already represents.
 *
 * It is not a harmless default. This is the MDP's `restartCost`, and at 0 the policy bins almost
 * anything rather than repair it — measured at 1,015 of 1,041 states choosing to start over, stable at
 * every sweep budget, so the true optimum rather than an artifact. That is correct arithmetic on a
 * premise only the player can supply, which is why `LabRequest.baseCost` exists and this is merely
 * where the answer falls back to.
 */
const WHITE_BASE_COST = 0;

/**
 * How much replaying may cost when a request names modifiers to watch for.
 *
 * Crafts differ by three orders of magnitude in how long they run — a 2+2 tablet plays ~800 moves, one
 * wanting two of the rarest suffixes ~21,000 — so a fixed run count would be instant on one and a
 * minute on the other. The clock is what the player actually waits, and `ReplayResult.runs` says how
 * many crafts fitted inside it, which is what a panel showing the share has to weigh.
 */
const REPLAY_RUNS = 20_000;
const REPLAY_MILLIS = 2_000;
/**
 * The model's share of its span of the bar when a replay follows it. The replay runs to its clock — on
 * a tablet ~2s, after a model done in ~30ms — so it takes the rest, rather than leaving a full bar
 * standing still while it plays.
 */
const MODEL_BEFORE_REPLAY = 0.1;
/**
 * A gear craft played out on request: longer than a tablet's, since the player asked and is watching the
 * bar, and a long gear craft fits only a few hundred crafts into two seconds. The model's share of the bar
 * is larger too — a gear solve can itself take seconds, where a tablet's takes milliseconds.
 */
const PLAYOUT_MILLIS = 4_000;
const MODEL_BEFORE_PLAYOUT = 0.5;
/**
 * The model's share of the bar the solve without bones takes, when a craft is solved that way first
 * (markovBoneFree.ts): 11–35% of the pair's time, least on the big crafts (2026-12-25). It was 75–90% until a plan was costed
 * outright; what is left is building the moves, and a bone's mark on the item makes those many more.
 */
const BONE_FREE_SHARE = 0.18;
/**
 * The model's share of the bar the smaller crafts take, when a big craft is built up from them first
 * (markovBuildUp.ts). A thin slice at the front: each is normally solved in a fraction of a second,
 * and the solve they seed is the long one.
 */
const SMALLER_SHARE = 0.1;

/**
 * A lab compute's split depends on whether a budget was set, which is why these can't be a static
 * per-phase table like the MDP's. With a budget the search dominates by two orders of magnitude (at 6
 * targets: ~64ms planning against ~7.3s searching); without one, planning IS the whole compute — and
 * planning alone can still be slow enough to watch, which is how the bar came to sit at 0%.
 */
// A lab compute now has up to three phases, not two: the step frontier, the true-cost model, and —
// only when a budget is set — the near-miss search. The model is the slow one when there is no budget,
// so it owns most of the bar there; with a budget the search still dominates by two orders of magnitude
// (~64ms planning against ~7.3s searching at 6 targets).
const LAB_PLAN_ALONE: Span = [0, 0.05];
const LAB_MDP_ALONE: Span = [0.05, 1];
const LAB_PLAN_THEN_SEARCH: Span = [0, 0.05];
const LAB_MDP_THEN_SEARCH: Span = [0.05, 0.35];
const LAB_SEARCH: Span = [0.35, 1];

/**
 * A method check's stages over the bar (engine.ts `checkItemMethod`), roughly as long as each takes.
 * Measured 2026-11-26 on a five-target T1 Wand (scripts/method-check.mts): rebuilding the craft 0.3–1.3 s,
 * reading the best plan off the solve's table up to 0.3 s, shortening its rules 0.3–1.5 s, the check
 * under 0.2 s, the play-out 2–3 s of its clock (PLAYOUT_MILLIS).
 */
const METHOD_SPANS: Record<'best' | 'check', Record<MethodPhase | 'playMethod', Span>> = {
  best: { rebuild: [0, 0.2], bestPlan: [0.2, 0.25], shorten: [0.25, 0.55], check: [0.55, 0.6], playMethod: [0.6, 1] },
  check: { rebuild: [0, 0.3], bestPlan: [0.3, 0.35], shorten: [0.35, 0.35], check: [0.35, 0.4], playMethod: [0.4, 1] },
};

/**
 * An item there is only one of leaves this last of the bar to the smaller crafts tried if it runs out (markovNarrowed.ts). Whether
 * they are is known only then, so a craft that settles goes over it in one step.
 */
const BEFORE_NARROWED = 0.85;

/** The share of the bar before the second pass, where there is one. */
const BEFORE_OMEN = 0.8;

/** Map the MDP's raw counts onto one monotone 0–1 fraction. `omened`: the Omen of Whittling's pass comes last. */
export function toFraction(p: MarkovProgress, how: 'costed' | 'swept' = 'costed', omened = false): number {
  if (!omened || p.phase === 'narrowed') return within(MDP_SPAN[how][p.phase], p.done, p.total);
  return p.phase === 'omen' ? within([BEFORE_OMEN, 1], p.done, p.total) : BEFORE_OMEN * within(MDP_SPAN[how][p.phase], p.done, p.total);
}

/**
 * Run the true-cost model without letting its failure take down the rest of the solve.
 *
 * The MDP is an ADDITION to both tabs: the step frontier is what the user asked for and it has already
 * been computed by the time this runs. A model that cannot represent some craft — an essence target, a
 * shape it has no action for — must say so in its own card, not remove the answer sitting next to it.
 * Not a blanket catch: the message is carried through to `reason`, which the panel renders.
 */
function markovOrReason(run: () => EngineMarkovResult): EngineMarkovResult {
  try {
    return run();
  } catch (err) {
    return {
      applicable: false, feasible: false, expectedCost: Infinity, converged: true, bound: 'exact', assumedOdds: false,
      nodes: [], edges: [],
      reason: `the true-cost model couldn’t handle this craft: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * …and the same protection in the other direction, which the rule above always implied.
 *
 * The step planner throws on shapes it cannot express, and `runSolve` called it unguarded — so a craft
 * naming ONLY an essence mod ("an essence-only mod needs a Magic item first") took down the whole
 * compute, model included, even though the MDP answers it perfectly well: transmute, roll whatever
 * lands, then essence. That is the exact inverse of the failure `markovOrReason` exists to prevent, and
 * it became reachable the moment the model learned to buy an Essence (2026-08-28).
 *
 * An empty frontier is already a state both tabs render. Carrying the planner's own sentence into
 * `reason` is what stops it rendering as the generic "nothing this search tried worked", which would be
 * a confident wrong diagnosis — the search did not try and fail, it declined to start.
 */
function frontierOrReason(run: () => EngineResult): EngineResult {
  try {
    return run();
  } catch (err) {
    return {
      frontier: [], plansEvaluated: 0, assumedOdds: false,
      reason: `the step planner can’t lay out this craft: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

type MethodRequest = Extract<SolveRequest, { readonly kind: 'method' }>;

/** Perform one solve. Pure compute — no Worker, no DOM — so tests can call it directly. Its result is of
 *  the request's kind: a method check answers a method check, a craft a craft. */
export function runSolve(
  eng: Engine, req: MethodRequest & { readonly method: Method }, onProgress?: (p: SolveProgress) => void,
): Extract<MethodSolveResult, { readonly method: EngineMethodResult }>;
export function runSolve(
  eng: Engine, req: MethodRequest, onProgress?: (p: SolveProgress) => void,
): MethodSolveResult;
export function runSolve(
  eng: Engine, req: Exclude<SolveRequest, MethodRequest>, onProgress?: (p: SolveProgress) => void,
): Exclude<SolveResult, { readonly kind: 'method' }>;
export function runSolve(eng: Engine, req: SolveRequest, onProgress?: (p: SolveProgress) => void): SolveResult;
export function runSolve(loaded: Engine, req: SolveRequest, onProgress?: (p: SolveProgress) => void): SolveResult {
  const eng = pricedWith(loaded, req.ownPrices);
  // Built once per solve, then shared by every planner below — they must all run under the same rules,
  // or the frontier and the MDP could recommend plans the other considers unbuildable.
  const policy: CurrencyPolicy | undefined = req.excluded?.length
    ? { excluded: new Set(req.excluded) }
    : undefined;
  const withPolicy = <T extends object>(o: T): T => (policy ? { ...o, policy } : o);
  // The socketed runes, carried onto whatever each planner is handed: the OPTIONS on a from-white call,
  // which has no item, and the ITEM itself everywhere else (`buildItemState` applies them there).
  const runes = req.runes?.length ? req.runes : undefined;
  const runed = <T extends object>(o: T): T => (runes ? { ...o, runes } : o);
  // Free slots, carried onto every planner's OPTIONS. Unlike runes there is no item half to this: a
  // free slot describes the target, not the thing in your stash.
  const spare = req.spare && (req.spare.prefixes > 0 || req.spare.suffixes > 0) ? req.spare : undefined;
  const spared = <T extends object>(o: T): T =>
    ({ ...o, ...(spare ? { spare } : {}), ...(req.magicCounts ? { magicCounts: true } : {}) });
  // Each limit goes to the planner that owns it: relaxed targets to the budget search, the clock to
  // the step planner. Absent ⇒ the planner's own default stands.
  //
  // `withPlanLimit` used to sit here handing the step planner `maxPlans`, which chose a coarser
  // orb-strength depth. The lever DP removed that dial (see searchEffort.ts), so the step planner's
  // only throttle is time — which it had never actually been given on the lab path, where
  // `OptimizeParetoOptions.maxMillis` was declared and read by nothing. It is a CEILING, not a
  // reservation: the model still takes whatever is left over via `clockLeft()`, and the item tab
  // overrides it with its own minority share below.
  const eff = req.effort;
  const withClock = <T extends object>(o: T): T => (eff ? { ...o, maxMillis: eff.maxMillis } : o);
  const withNodeLimit = <T extends object>(o: T): T => (eff ? { ...o, maxNodes: eff.maxNodes } : o);
  /**
   * The MDP's sweep cap, and the room it has — and they must reach BOTH the lab and item paths, which is why it is a helper
   * rather than a spread at each call site.
   *
   * On a craft that exhausts its sweeps the wall clock never binds, so without this the whole effort
   * ladder is inert for exactly the crafts the reader raised it for: measured, a six-target T1 craft
   * ran 1,035s and stopped on the sweep cap, not the clock. Wiring only one of the two paths is a
   * live failure mode — the first version of this did that, and only a behavioural test caught it.
   */
  const withSweepLimit = <T extends object>(o: T): T => ({
    ...o,
    ...(eff?.maxSweeps === undefined ? {} : { maxIters: eff.maxSweeps }),
    ...(eff?.solver === undefined ? {} : { solver: eff.solver }),
    ...(req.room === undefined ? {} : { room: req.room }),
  });
  const started = Date.now();
  /**
   * What is LEFT of the wall clock, with a floor.
   *
   * The preset promises the user a total wait, so the model gets the remainder after the step search
   * rather than a fixed share of the whole. A fixed share is worse in both directions: the step
   * planner takes the clock as a ceiling it rarely approaches, so on a craft where it finishes in
   * three seconds a 40% reservation is budget nobody spends — measured at Thorough that was 24 of 60
   * seconds simply dropped, on exactly the craft that needed them.
   *
   * The floor matters too: a search that ate the whole budget would otherwise leave the model zero
   * sweeps and a value of 0, which renders as "≥ 0" — technically true, useless to read.
   */
  const clockLeft = (): number | undefined =>
    (eff ? Math.max(2_000, eff.maxMillis - (Date.now() - started)) : undefined);

  if (req.kind === 'item') {
    // Establish the bar's origin here rather than relying on the planner's first report: when the item
    // already IS the target the step planner returns immediately and reports nothing, so the first
    // thing the bar would otherwise show is the MDP's share — a jump to 20% before anything ran.
    onProgress?.({ phase: 'plan', fraction: 0 });
    // ONE budget across both halves, not one each — the effort preset promises a wall clock for the
    // compute, and handing `maxMillis` to each planner independently would quietly double it.
    //
    // The MDP gets priority because it is the better model: it adapts and recovers in place, where the
    // step planner prices one fixed sequence against a free-restart assumption a held item cannot
    // satisfy. So the step planner is capped at a minority share and the MDP inherits everything left,
    // including whatever the step planner didn't spend (measured: it wants ~3.2s).
    const planShare = eff ? Math.max(1_000, Math.round(eff.maxMillis * ITEM_PLAN_SHARE)) : undefined;
    const planOnProgress = onProgress
      ? { onProgress: (done: number, total: number): void => onProgress({ phase: 'plan', fraction: within(ITEM_PLAN, done, total) }) }
      : {};
    const planOpts = spared(withClock(withPolicy(planOnProgress)));
    const plan = frontierOrReason(() => optimizeItem(eng, runed(req.item), req.targets,
      planShare === undefined ? planOpts : { ...planOpts, maxMillis: planShare }));
    // The honest expected cost + optimal-policy graph.
    const mdpSpan: Span = req.playOut ? [ITEM_MDP[0], ITEM_MDP[0] + (ITEM_MDP[1] - ITEM_MDP[0]) * MODEL_BEFORE_PLAYOUT] : ITEM_MDP;
    // An item that can be bought again is solved in stages, as a white base's craft is (`first`, below). Each
    // stage counts from nothing, so the bar takes its share of the span and never moves back.
    const again = req.another !== undefined;
    let furthest = 0;
    let stoppedAt: number | undefined;
    const own = again ? 1 : BEFORE_NARROWED;
    const stage = (from: number, to: number, omened = false) => (p: MarkovProgress): void => {
      const f = toFraction(p, again ? 'costed' : 'swept', omened);
      if (p.phase === 'narrowed') stoppedAt ??= furthest; // where the craft itself ran out: early, or on its clock
      furthest = stoppedAt === undefined ? Math.max(furthest, (from + (to - from) * f) * own) : stoppedAt + (to - stoppedAt) * f;
      onProgress?.({ phase: p.phase, fraction: within(mdpSpan, furthest, 1) });
    };
    const mdpReport = onProgress ? { onProgress: stage(again ? 0.3 : 0, 1, playsWhittling(eng, req.item.baseId, policy)) } : {};
    const playOut = req.playOut ? { replay: {
      runs: REPLAY_RUNS, seed: 1, watch: [], maxMillis: PLAYOUT_MILLIS,
      onProgress: (fraction: number): void => onProgress?.({ phase: 'playout', fraction: within([mdpSpan[1], ITEM_MDP[1]], fraction, 1) }),
    } } : {};
    // …and the whole solved policy, so Craft along can follow the plan move by move from the item you hold
    // without another solve (exact solves only — the solver attaches it to nothing else).
    const mdpOpts = spared(withSweepLimit(withPolicy({
      ...mdpReport, ...playOut, keepRoutes: true, ...(again ? { restartCost: req.another } : {}),
    })));
    const remaining = clockLeft();
    // Without bones first, and built up from smaller crafts, on the clocks a white base's craft gets: a held
    // item's own solve asks what it costs never to start over, and ran out on crafts this settles in seconds.
    const first: BoneFreeOptions | undefined = again ? {
      ...(remaining === undefined ? {} : { maxMillis: remaining }),
      ...(eff?.withBonesMillis === undefined ? {} : { withBonesMillis: Math.max(2_000, eff.withBonesMillis - (Date.now() - started)) }),
      ...(onProgress ? {
        onProgress: stage(0.1, 0.3),
        smaller: { onLevel: (done: number, of: number): void => stage(0, 0.1)({ phase: 'solve', done, total: of }) },
      } : {}),
    } : undefined;
    const markov = markovOrReason(() => optimizeItemMarkov(eng, runed(req.item), req.targets,
      remaining === undefined ? mdpOpts : { ...mdpOpts, maxMillis: remaining }, first, req.uses === true));
    onProgress?.({ phase: req.playOut ? 'playout' : stoppedAt === undefined ? 'solve' : 'narrowed', fraction: 1 });
    return { kind: 'item', plan, markov };
  }

  if (req.kind === 'method') {
    // Each stage over its own slice of the bar (METHOD_SPANS), the play-out last; the panel names the stage.
    const fromWhite = !('item' in req.from);
    const item: ExistingItem = runed('item' in req.from
      ? req.from.item
      : { baseId: req.from.baseId, level: req.from.level, rarity: 'normal', prefixes: [], suffixes: [] });
    const spans = req.method === 'best' ? METHOD_SPANS.best : METHOD_SPANS.check;
    const opts = spared(withSweepLimit(withPolicy({
      ...(fromWhite || req.rebuyable ? { restartCost: req.baseCost ?? WHITE_BASE_COST } : {}),
      ...(req.fillOnFinish ? { fillOnFinish: true } : {}),
      ...(eff ? { maxMillis: eff.maxMillis } : {}),
    })));
    // The bar only moves forward: a second rebuild (the first was not the solve's craft) starts its own
    // count over, and is shown at the furthest point reached.
    // Sent only when what the panel shows changes (a phase, or a tenth of a percent).
    let furthest = 0;
    let said = '';
    const report = onProgress
      ? (phase: MethodPhase, fraction: number): void => {
        furthest = Math.max(furthest, within(spans[phase], fraction, 1));
        const now = `${phase}:${Math.round(furthest * 1000)}`;
        if (now !== said) { said = now; onProgress({ phase, fraction: furthest }); }
      }
      : undefined;
    report?.('rebuild', 0);
    const answer = checkItemMethod(eng, item, req.targets, opts, req.method, req.best, {
      runs: REPLAY_RUNS, seed: 1, maxMillis: PLAYOUT_MILLIS,
      onProgress: (fraction: number): void => onProgress?.({ phase: 'playMethod', fraction: within(spans.playMethod, fraction, 1) }),
    }, report);
    if (!answer.result) return { kind: 'method', prefilled: answer.prefilled };
    onProgress?.({ phase: 'playMethod', fraction: 1 });
    return { kind: 'method', method: answer.result, ...(answer.prefilled ? { prefilled: answer.prefilled } : {}) };
  }

  const from = req.from;
  // The found sheet replaces the trade sheet for EVERY planner below, never merged with it: spread over
  // the trade sheet it would inherit that sheet's omens and bones (foundPrices.ts).
  const found = req.priceBasis === 'found';
  const sheet: Engine = found ? { ...eng, prices: FOUND_PRICES } : eng;
  // A budget also asks the near-miss question: what's the closest thing this much money actually buys?
  // A question about money, so not on the found sheet, whose numbers are no amount of anything.
  const budget = req.budget;
  const hasBudget = !found && budget !== undefined && Number.isFinite(budget) && budget > 0;
  const emit = (phase: SolvePhase, span: Span) =>
    (done: number, total: number): void => onProgress?.({ phase, fraction: within(span, done, total) });

  const planOpts = spared(withClock(withPolicy(onProgress
    ? { onProgress: emit('plan', hasBudget ? LAB_PLAN_THEN_SEARCH : LAB_PLAN_ALONE) }
    : {})));
  const result = frontierOrReason(() => ('item' in from
    // The from-item planner has no progress reporting of its own yet; a carved craft therefore shows
    // no movement until the budget search starts.
    ? optimizeItem(sheet, runed(from.item), req.targets, spared(withClock(withPolicy({}))))
    : optimize(sheet, from.baseId, from.level, req.targets, runed(planOpts))));

  // The same push-forward model the Item tab uses. A white base is not an item you hold, so it gets the
  // one thing a held item cannot have: permission to scrap and start again, priced at what another base
  // costs. Without that the policy would be forced to dig a bad Transmute out with a 158.7ex Annulment
  // rather than bin 0.18ex and reroll — measured at an 83x overestimate. A CARVED item (fractured mods)
  // is a real item and gets no such permission.
  const fromWhite = !('item' in from);
  const mdpItem: ExistingItem = runed('item' in from
    ? from.item
    : { baseId: from.baseId, level: from.level, rarity: 'normal', prefixes: [], suffixes: [] });
  // What a fresh base costs, and what starting over costs once the one left behind is sold (`missSells`).
  const baseCost = req.baseCost ?? (found ? FOUND_BASE_WEIGHT : WHITE_BASE_COST);
  const missSells = !found && req.missSells !== undefined && req.missSells > 0 ? req.missSells : 0;
  // Reported, not silent: this can run for seconds, and a bar that stops moving through a phase is the
  // thing that made a 24-second solve feel like ten minutes in the first place.
  // A watch list asks for the replay — an EMPTY one too: the spread of what a craft costs comes from
  // the same walk, and the Tablets tab wants it whether or not anything is watched.
  // Not on the found sheet: the replay's spread is of what a craft COSTS, and a watched set sells for
  // exalts — the counts (`uses`) are what a found-basis result reports instead.
  const watch = found ? undefined : req.watch ?? (req.playOut ? [] : undefined);
  const replayPhase: SolvePhase = req.watch ? 'replay' : 'playout';
  const [modelFrom, modelTo] = hasBudget ? LAB_MDP_THEN_SEARCH : LAB_MDP_ALONE;
  const modelShare = req.watch ? MODEL_BEFORE_REPLAY : MODEL_BEFORE_PLAYOUT;
  const mdpSpan: Span = watch ? [modelFrom, modelFrom + (modelTo - modelFrom) * modelShare] : [modelFrom, modelTo];
  const replayProgress = emit(replayPhase, [mdpSpan[1], modelTo]);
  // A big from-white craft is built up from smaller crafts first (markovBuildUp.ts), over a thin slice at
  // the front of the model's span; the solves they seed take the rest. Whether a craft is built up is
  // known only once the first smaller craft reports, and none of them reports before it, so a craft that
  // is not keeps the whole span — the same bar it had before the build-up existed.
  const built = mdpSpan[0] + (mdpSpan[1] - mdpSpan[0]) * SMALLER_SHARE;
  let builtUp = false;
  const rest = (): Span => [builtUp ? built : mdpSpan[0], mdpSpan[1]];
  // A craft whose bones are optional is two solves (markovBoneFree.ts): without bones first, over the
  // first part of what is left of the model's span, then with them over the rest. The end keeps the last
  // label.
  const split = (): number => {
    const [from, to] = rest();
    return from + (to - from) * BONE_FREE_SHARE;
  };
  let freeRan = false;
  let lastPhase: SolvePhase = 'solve';
  const omened = playsWhittling(sheet, mdpItem.baseId, policy);
  const report = (phase: SolvePhase, span: Span, pr: MarkovProgress, last = false): void => {
    lastPhase = phase;
    onProgress?.({ phase, fraction: within(span, toFraction(pr, fromWhite || req.rebuyable ? 'costed' : 'swept', last && omened), 1) });
  };
  const mdpClock = clockLeft();
  // What is left of the longer clock, counted from the same start as `mdpClock` (the budget search, if
  // any, has already spent its part). Only a clock for the solve with bones; the later phases have
  // their own caps (`maxNodes`), so none is starved by it.
  const bonesClock = eff?.withBonesMillis === undefined ? undefined
    : Math.max(2_000, eff.withBonesMillis - (Date.now() - started));
  const model = markovOrReason(() => optimizeItemMarkov(sheet, mdpItem, req.targets, spared(withSweepLimit(withPolicy({
    ...(watch ? { replay: {
      runs: REPLAY_RUNS, seed: 1, watch, maxMillis: req.watch ? REPLAY_MILLIS : PLAYOUT_MILLIS,
      ...(req.sell?.some((p) => p > 0) ? { sell: req.sell, ...(missSells ? { replaceCost: baseCost } : {}) } : {}),
      onProgress: (fraction: number): void => replayProgress(fraction, 1),
    } } : {}),
    // …and the whole solved policy: the Lab draws the route from any item a player might buy instead of
    // a white base without solving again, and Craft along follows the plan move by move — which a carved
    // item's craft needs as much as a white base's. Only a white base (or a rebuyable item) can restart.
    ...(fromWhite || req.rebuyable ? { restartCost: Math.max(0, baseCost - missSells) } : {}),
    keepRoutes: true,
    ...(req.fillOnFinish ? { fillOnFinish: true } : {}),
    ...(req.smallLattice ? { heuristicSeed: true } : {}),
    ...(mdpClock === undefined ? {} : { maxMillis: mdpClock }),
    ...(onProgress
      ? { onProgress: (pr: MarkovProgress): void => report(pr.phase, freeRan ? [split(), mdpSpan[1]] : rest(), pr, true) }
      : {}),
  }))), {
    // The solve without bones gets a clock of its own, the same as the one with them: its plan seeds
    // that solve, or answers as a ceiling if it runs out.
    ...(mdpClock === undefined ? {} : { maxMillis: mdpClock }),
    ...(bonesClock === undefined ? {} : { withBonesMillis: bonesClock }),
    ...(onProgress
      ? {
          onProgress: (pr: MarkovProgress): void => { freeRan = true; report('withoutBones', [rest()[0], split()], pr); },
          // Not through `report`: the end of the bar should read as the solve that finished, never as
          // these, which only seed it.
          smaller: {
            onLevel: (done: number, of: number): void => {
              builtUp = true;
              onProgress({ phase: 'smaller', fraction: within([mdpSpan[0], built], done, of) });
            },
          },
        }
      : {}),
  }, found || req.uses === true));
  // The starting-item table prices items a player could BUY instead of a white base — a market question.
  const markov: EngineMarkovResult = found ? withoutHoldings(model) : model;
  const basis = found ? { basis: priceBasis(sheet) } : {};

  if (!hasBudget) {
    // The MODEL finishes the bar now, not planning — planning is the first ~30% of it. Reporting
    // `plan: 1` here would jump the label backwards after the model had already reported done, and
    // `solve` after a replay would do the same.
    onProgress?.({ phase: watch ? replayPhase : lastPhase, fraction: 1 });
    return { kind: 'lab', result, alts: null, markov, ...basis };
  }

  // The slow half of a lab compute when a budget is set — every node it visits is a full Pareto run.
  const want = req.want ?? req.targets;
  const altOpts = spared(withNodeLimit(withPolicy(onProgress ? { onProgress: emit('alternatives', LAB_SEARCH) } : {})));
  // The near-miss search runs the SAME planner per relaxed target, so it throws on the same shapes.
  // There is nowhere to carry a message here — `alts: null` already means "that question went
  // unanswered" — and it needs none: whatever the planner objected to, `result.reason` above is
  // already saying it in the panel directly beside this one.
  const alts = ((): EngineAlternatives | null => {
    try {
      return 'item' in from
        ? alternativesForItem(eng, runed(from.item), want, budget, altOpts)
        : alternatives(eng, from.baseId, from.level, want, budget, runed({ ...altOpts, baseCost: req.baseCost ?? WHITE_BASE_COST }));
    } catch { return null; }
  })();
  // The search can stop just short of its node cap (196 of 200 is typical), which would leave the bar
  // sitting at 98% while the work is finished. Say so explicitly, as the MDP path does.
  onProgress?.({ phase: 'alternatives', fraction: 1 });
  return { kind: 'lab', result, alts, markov };
}

/** A model result without its starting-item table (`holdings`). */
function withoutHoldings(m: EngineMarkovResult): EngineMarkovResult {
  const { holdings: _holdings, ...rest } = m;
  return rest;
}
