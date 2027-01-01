// "Check my method": a player's own strategy, costed exactly and compared with the best plan.
//
// A METHOD is a short list of rules read top to bottom — "if ⟨the item looks like this⟩, play ⟨this move⟩"
// — then an "otherwise". It is plain JSON (it crosses the worker boundary and sits in localStorage), and
// it speaks only of what a state really holds: per SLOT (one target row, any of its alternatives), never
// per alternative, because the state cannot tell same-family alternatives apart (they share one bit) nor
// interchangeable ones (one spelling is kept) — markovSymmetry.ts.
//
// Checking it is three steps over the same lattice the solve used (markovLattice.ts):
//   • COMPILE: walk the states the method reaches from the start and, at each, find its move among the
//     moves the solve itself could play there — by exact spelling, or through a FOLD ALIAS (`pusher` in
//     markovActions.ts keeps one spelling of each outcome distribution, and records the dearer ones it
//     dropped against it: same outcomes, the player's own price). A move that is not there is NOT
//     POSSIBLE there, and the check stops on the first such state and says why. It never substitutes a
//     move (the maintainer's ruling, 2026-11-26).
//   • EVALUATE: the method as a `RouteTable`, its expected visits per state from `markovVisits`
//     (markovUses.ts — exact, a renewal over strongly connected pieces), so its cost is Σ visits × what
//     each play costs. A method that can loop forever is caught BEFORE that, by reachability, and
//     reported where it loses its progress: of the states it reaches that cannot finish, the one nearest
//     the finished item by V* (`MethodStop`, 'never-finishes') — never simply the first, which, when
//     nothing finishes, is always the start.
//   • COMPARE: where the method's move differs from the best plan's, what that costs per finished item:
//     loss(s) = visits(s) × (Q*(s, your move) − V*(s)), Q* = cost + Σ p·V* over every outcome, the
//     self-loop included. These add up to the whole gap — the performance-difference identity, asserted
//     in markovMethod.test.ts — so "where it costs you" accounts for every currency of it.
//
// A Desecration shows three modifiers and the player keeps one. Which one a player keeps is not a rule
// here: the method keeps the offer the BEST plan would keep (the one cheapest to finish from by V*), and
// throws an Omen of Abyssal Echoes offer back where the best plan's line says to. The result says so.
//
// Never `evaluateClosedForm` (markovSolve.ts): it treats a state the optimum cannot finish from as worth 0,
// which is right for the optimum and wrong for an arbitrary method.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { SideLimits } from '../../engine/src/item.ts';
import { bossOmenAllowed, type DesecrationBossOmen } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { ECHOES_OMEN, cheapestEssenceLevel, essenceLevelOf, stepIsPriced } from './cost.ts';
import type { CatalystTag } from './markovCatalyst.ts';
import type { ExaltStrength, McAction } from './markovActions.ts';
import { actionCostOf, allowsAction, pricedStepOf } from './markovActions.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { BONE_KEYS, boneRole } from './markovFromItem.ts';
import type { CompiledAction } from './markovCompile.ts';
import { renamed } from './markovCompile.ts';
import type { McLattice } from './markovLattice.ts';
import { buildLattice } from './markovLattice.ts';
import { oddEssenceAction, oddEssenceSpec, whyNoOddEssence, type OddEssenceSpec, type OddEssenceWhy } from './markovMethodEssences.ts';
import { isLock, lockAction, lockSpec, locksOf, lostFor, whyNoLock, type LockSpec, type LockWhy } from './markovMethodLocks.ts';
import { offerValuer, type OfferValuer } from './markovOffer.ts';
import type { McProblem, Why } from './markovProblem.ts';
import { alloysOf, resolveProblem } from './markovProblem.ts';
import { planTable, tableFrame } from './markovReadout.ts';
import type { ReplayOptions, ReplayReport } from './markovReplay.ts';
import { replayPolicy } from './markovReplay.ts';
import type { RouteTable } from './markovRoute.ts';
import { flagFieldsOf } from './markovRoute.ts';
import { solveLattice } from './markovSolve.ts';
import type { McRarity, McState, ObstacleMasks, SideIndex, StateKey } from './markovState.ts';
import {
  decodeState, hasDesecrated, markSideOf, perSideCap, popcount, sameBefore, prefUsed, representative, sufUsed,
} from './markovState.ts';
import { markovVisits } from './markovUses.ts';
import type { TierTarget } from './optimize.ts';

type Side = 'prefix' | 'suffix';
export type Compare = '=' | '>=' | '<=';

/** What a Desecration placed, or the Mark of the Abyssal Lord and its side: a state has exactly one of these. */
export type BoneReading = 'none' | 'junk' | 'wanted' | 'mark-prefix' | 'mark-suffix';

/**
 * One test on the item. A SLOT is an index into the craft's slots in the order their first target
 * appears (`slotIndexGroups` over the targets as asked — the Plan tab's rows), which is also the order of
 * `RouteTable.slotMasks`. Its three readings are exclusive: `present` when any of its alternatives is on
 * the item at the asked tier; else `blocked` when one is below that tier or another mod of its family
 * holds the place; else `missing`. `fractured` holds beside `present`, where the one on the item is locked.
 * JUNK counts the mods nobody asked for on a side, a sibling that blocks a target and a locked one included; OPEN counts the free places on a side at the item's rarity.
 */
export type Condition =
  | { readonly kind: 'slot'; readonly slot: number; readonly is: 'present' | 'missing' | 'blocked' | 'fractured' }
  | { readonly kind: 'junk'; readonly side: Side | 'total'; readonly op: Compare; readonly n: number }
  | { readonly kind: 'open'; readonly side: Side; readonly op: Compare; readonly n: number }
  | { readonly kind: 'rarity'; readonly is: McRarity }
  /**
   * The modifier a Desecration placed (an item holds at most one): none on the item, a mod nobody asked
   * for (`junk` — "bone junk is on the item"), or one of the mods asked for (`wanted`). Or the Mark of the Abyssal Lord is on
   * it, for a bone to replace, on either side (`mark`) or on the one named: then it is none of the other three.
   */
  | { readonly kind: 'bone'; readonly is: BoneReading | 'mark' }
  /** What a Fracturing Orb or a Forgemark locked: nothing, a mod nobody asked for, or one asked for. Both can be, and then both hold. */
  | { readonly kind: 'fractured'; readonly is: 'none' | 'junk' | 'wanted' };

/** A move, as the player names it — everything the true cost plays but Whittling and the essence cycle's Alloy. */
export type MoveSpec =
  | { readonly currency: 'transmute' | 'augment' | 'regal'; readonly strength: ExaltStrength }
  /** With `catalyst`: 20% quality from that tag's catalysts first, and an Omen of Catalysing Exaltation (markovCatalyst.ts). */
  | { readonly currency: 'exalt'; readonly strength: ExaltStrength; readonly side?: Side; readonly catalyst?: CatalystTag }
  | { readonly currency: 'alchemy' }
  | { readonly currency: 'chaos'; readonly side?: Side }
  | { readonly currency: 'annul'; readonly side?: Side; readonly light?: true }
  /** The regular Essence that gives this slot's modifier, at the level the solve buys. */
  | { readonly currency: 'essence'; readonly slot: number }
  | { readonly currency: 'perfect-essence'; readonly slot: number; readonly side?: Side }
  | {
    readonly currency: 'desecrate'; readonly ancient?: true; readonly boss?: DesecrationBossOmen;
    readonly side?: Side; readonly echoes?: true;
  }
  | OddEssenceSpec
  | LockSpec
  | { readonly currency: 'restart' };

/** "If every condition holds, play this move" — an empty `when` always holds. */
export interface MethodRule {
  readonly when: readonly Condition[];
  readonly move: MoveSpec;
}

/** Rules read top to bottom, the first that holds wins; `otherwise` where none does. */
export interface Method {
  readonly rules: readonly MethodRule[];
  readonly otherwise: MoveSpec;
}

/** Which rule chose a move: its index in `rules`, or the otherwise row. */
export type RuleRef = number | 'otherwise';

/** Why a move cannot be played at a state — each one a reason the action space leaves it out. */
export type NotPossibleWhy =
  | 'excluded' | 'unpriced' | 'needs-normal' | 'needs-magic' | 'needs-below-rare' | 'needs-rare' | 'no-room' | 'nothing-to-remove'
  | 'no-desecrated-mod' | 'already-desecrated' | 'no-desecration' | 'boss-not-here' | 'boss-not-modelled'
  | 'no-essence' | 'no-perfect-essence' | 'cannot-start-over' | 'no-effect' | LockWhy | OddEssenceWhy
  /** A Desecration, on a craft checked without bones: the best plan on screen is the one without them. */
  | 'without-desecration'
  /** Catalysts whose tag no modifier still to land carries. */
  | 'catalyst-no-use';

export type MethodStop =
  /** The rule's move is not one the item can take at `state` (an index into the table's `keys`). */
  | {
    readonly kind: 'not-possible'; readonly rule: RuleRef; readonly state: number; readonly spec: MoveSpec;
    /** The move as an action, when the spec names one in this craft (an Essence slot may not). */
    readonly action?: McAction; readonly why: NotPossibleWhy;
  }
  /**
   * The method can play forever without finishing. `state` is where it LOSES its progress: of the states it
   * reaches that cannot finish, the one nearest the finished item — the cheapest for the best plan to
   * finish from (lowest V*), the first reached among ties — and `rule` is the row that plays there. Every
   * outcome of that move is a stuck state no nearer, so it is the move the craft never gets past. `then`
   * says what follows it: the move IS a start over (`restart`); every path from its outcomes comes back to
   * the start (`starts-over`); or some go round a loop that never reaches the start (`loops`). `always`:
   * no craft finishes (the start itself cannot); false when some finish and others get caught.
   */
  | {
    readonly kind: 'never-finishes'; readonly rule: RuleRef; readonly state: number;
    readonly then: 'restart' | 'starts-over' | 'loops'; readonly always: boolean;
  }
  /** The method finishes, but its chain is too large to settle (`markovVisits`). */
  | { readonly kind: 'unsettled' }
  /** The method names a slot this craft does not have. */
  | { readonly kind: 'invalid'; readonly rule: RuleRef; readonly slot: number };

/** One state where the method's move differs from the best plan's, and what that costs per finished item. */
export interface MethodLoss {
  readonly state: number;
  readonly rule: RuleRef;
  readonly move: McAction;
  readonly best: McAction;
  /** How often a finished item passes this state under the method, on average. */
  readonly visits: number;
  /** visits × (Q*(state, move) − V*(state)) — this state's share of the gap. */
  readonly loss: number;
}

export interface MethodChecked {
  readonly ok: true;
  /** The method as a plan over the lattice — only the states it reaches carry a move. `value` is V*. */
  readonly table: RouteTable;
  /** The method's exact expected cost from the start. */
  readonly cost: number;
  /** The best plan's: V*(start), with its bound. */
  readonly bestCost: number;
  readonly bound: 'exact' | 'lower' | 'upper';
  /** cost − bestCost; only when the best plan is exact. Σ `losses[].loss` equals it. */
  readonly gap?: number;
  /**
   * Every state where the method's move costs more than the best plan's, largest first; empty unless the
   * best plan is exact. They sum to `gap` (to ~1e-12 of the cost at a tight tolerance).
   */
  readonly losses: readonly MethodLoss[];
  /** Expected visits per state (index into `table.keys`) — Σ over goals is 1. */
  readonly visits: Float64Array;
  /** The method played on real items, when asked. */
  readonly replay?: ReplayReport;
  /** The method plays a Desecration somewhere it goes, keeping the offer the best plan would keep. */
  readonly keepsOffers: boolean;
  /** Moves the method plays that the solve folds into a cheaper spelling — each priced at its own price. */
  readonly folded: readonly McAction[];
  /** It goes through an item a lock left with no way to finish, and starts over there whatever its rules say. */
  readonly lost: boolean;
}

export type MethodCheck = MethodChecked | { readonly ok: false; readonly table: RouteTable; readonly stop: MethodStop };

// ── Reading a state ────────────────────────────────────────────────────────────────────────────────

/** What a condition needs to read a state. `side` and `limits` only for `open`. */
export interface MethodFrame {
  readonly slotMasks: readonly number[];
  readonly obstacles: ObstacleMasks;
  readonly side?: SideIndex;
  readonly limits?: SideLimits;
  /** The craft can lock a modifier (`exactly` then says what is locked), and the positions fractured by what places them. */
  readonly locks?: boolean;
  readonly own?: number;
}

const compare = (op: Compare, a: number, b: number): boolean => (op === '=' ? a === b : op === '>=' ? a >= b : a <= b);

/**
 * A slot's one reading in `st` — see `Condition`. A choice asked twice (repeats.ts) is two slots with one mask: what is on the
 * item fills the first, then the second, and what is stuck comes after.
 */
export function slotIs(st: McState, slotMasks: readonly number[], slot: number): 'present' | 'missing' | 'blocked' {
  const mask = slotMasks[slot] ?? 0;
  const before = sameBefore(slotMasks, slot);
  const present = popcount(st.present & mask);
  if (present > before) return 'present';
  return present + popcount(st.blocked & mask) > before ? 'blocked' : 'missing';
}

/** Junk per side as the player counts it: the junk counters plus any sibling on the item that blocks a target. */
export function junkOf(st: McState, obstacles: ObstacleMasks): { prefix: number; suffix: number } {
  return {
    prefix: st.jp + popcount(st.present & obstacles.prefix) + (st.forge?.fjp ?? 0),
    suffix: st.js + popcount(st.present & obstacles.suffix) + (st.forge?.fjs ?? 0),
  };
}

/** Where the Desecration's mark sits — `flagFieldsOf`'s reading, so a marked sibling counts as junk as it reads — or that the Mark is on. */
export function boneOf(st: McState, obstacles: ObstacleMasks): BoneReading {
  const mark = markSideOf(st);
  if (mark !== undefined) return `mark-${mark}`;
  if (!hasDesecrated(st)) return 'none';
  return flagFieldsOf(st, [], obstacles).desecratedJunk !== undefined ? 'junk' : 'wanted';
}

/** Whether what fills this slot is locked. */
export const slotLocked = (st: McState, f: MethodFrame, slot: number): boolean =>
  popcount(locksOf(st, f.own).wanted & (f.slotMasks[slot] ?? 0)) > sameBefore(f.slotMasks, slot);

export function holds(c: Condition, st: McState, f: MethodFrame): boolean {
  switch (c.kind) {
    case 'slot': return c.is === 'fractured' ? slotLocked(st, f, c.slot) : slotIs(st, f.slotMasks, c.slot) === c.is;
    case 'junk': {
      const j = junkOf(st, f.obstacles);
      return compare(c.op, c.side === 'total' ? j.prefix + j.suffix : j[c.side], c.n);
    }
    case 'open': {
      if (!f.side || !f.limits) throw new Error('an open-slot condition needs the craft’s sides and limits');
      const open = c.side === 'prefix'
        ? perSideCap(st.rarity, 'prefix', f.limits) - prefUsed(st, f.side)
        : perSideCap(st.rarity, 'suffix', f.limits) - sufUsed(st, f.side);
      return compare(c.op, open, c.n);
    }
    case 'rarity': return st.rarity === c.is;
    case 'bone': return c.is === 'mark' ? markSideOf(st) !== undefined : boneOf(st, f.obstacles) === c.is;
    case 'fractured': {
      const { wanted, junk } = locksOf(st, f.own);
      return c.is === 'none' ? wanted === 0 && !junk : c.is === 'junk' ? junk : wanted !== 0;
    }
  }
}

/** The first rule that holds in `st`, or the otherwise row. */
export function ruleFor(method: Method, st: McState, f: MethodFrame): { rule: RuleRef; move: MoveSpec } {
  for (let r = 0; r < method.rules.length; r++) {
    const rule = method.rules[r]!;
    if (rule.when.every((c) => holds(c, st, f))) return { rule: r, move: rule.move };
  }
  return { rule: 'otherwise', move: method.otherwise };
}

/** One spelling per move, whatever order its fields were written in. */
export function actionId(a: McAction): string {
  const x = a as Partial<Record<string, unknown>>;
  return ['currency', 'strength', 'catalyst', 'side', 'light', 'whittling', 'boss', 'ancient', 'marked', 'echoes', 'target', 'tierIndex',
    'markJp', 'markJs', 'markBlocked', 'markFlagged', 'fracture', 'mark', 'remover', 'filler']
    .map((k) => (x[k] === undefined ? '' : JSON.stringify(x[k]))).join('|');
}

// ── Setting the craft up ───────────────────────────────────────────────────────────────────────────

/** The craft a method is checked on: the solve's own problem and lattice, rebuilt from the same inputs. */
export interface MethodCraft {
  readonly problem: McProblem;
  readonly lattice: McLattice;
  /** The options the lattice was built with — with the bones excluded on a craft rebuilt `withoutBones`. */
  readonly opts: MarkovOptions;
  /**
   * Rebuilt without bones, as the solve without them was (markovBoneFree.ts): the best plan on screen is
   * that solve's, given as a ceiling. `asked` is the player's own exclusions, without the bones.
   */
  readonly withoutBones?: { readonly asked: CurrencyPolicy | undefined };
}

/**
 * Resolve and build the lattice exactly as `markovFromItem` does for these inputs — or the reason it
 * cannot be (the same refusal the solve gives, or a finished item, where there is nothing to check).
 * `withoutBones`: as the solve without bones built it (`markovBoneFreeFirst`), the bones excluded.
 */
export function methodCraft(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], given: MarkovOptions,
  withoutBones = false,
): MethodCraft | { readonly refused: string } {
  const opts: MarkovOptions = withoutBones
    ? { ...given, policy: { excluded: new Set([...(given.policy?.excluded ?? []), ...BONE_KEYS]) } }
    : given;
  const bones = boneRole(data, prices, start, targets, opts.policy);
  const refuse = (reason: string): { answer: MarkovResult } => ({
    answer: { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact', reason, nodes: [], edges: [], policy: new Map() },
  });
  const problem = resolveProblem(data, prices, start, targets, opts, bones, refuse);
  if ('answer' in problem) {
    return { refused: problem.answer.feasible ? 'the item already is the target' : problem.answer.reason ?? 'no plan' };
  }
  const lattice = buildLattice(problem, opts, refuse);
  if ('answer' in lattice) return { refused: lattice.answer.reason ?? 'no plan' };
  return { problem, lattice, opts, ...(withoutBones ? { withoutBones: { asked: given.policy } } : {}) };
}

/** Whether a solved table is over exactly this lattice — the same states in the same order. */
export function sameLattice(routes: RouteTable, lattice: McLattice): boolean {
  const a = routes.keys;
  const b = lattice.allStates;
  // A plan with the Omen of Whittling adds states of its own after the craft's.
  if ((routes.without?.length ?? a.length) !== b.length) return false;
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The best plan's values over the craft: the table already solved when it is this lattice's, else one
 * solve — on the craft's own clock (`opts.maxMillis`), reporting through `onProgress` when given.
 */
export function bestValues(
  craft: MethodCraft, best?: { readonly routes: RouteTable; readonly bound: 'exact' | 'lower' | 'upper' },
  onProgress?: MarkovOptions['onProgress'],
): { readonly V: Float64Array; readonly bound: 'exact' | 'lower' | 'upper'; readonly reused: boolean } | { readonly refused: string } {
  if (best && sameLattice(best.routes, craft.lattice)) {
    // Against the best plan WITHOUT the Omen of Whittling, which no rule names yet: that one was solved to the end.
    return best.routes.without ? { V: best.routes.without, bound: 'exact', reused: true } : { V: best.routes.value, bound: best.bound, reused: true };
  }
  const refuse = (reason: string, why: Why = {}): { answer: MarkovResult } => ({
    answer: { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact', reason, ...why, nodes: [], edges: [], policy: new Map() },
  });
  const { onProgress: _built, ...opts } = craft.opts;
  const solved = solveLattice(craft.problem, craft.lattice, onProgress ? { ...opts, onProgress } : opts, refuse);
  if ('answer' in solved) return { refused: solved.answer.reason ?? 'no plan' };
  return { V: solved.V, bound: solved.bound, reused: false };
}

// ── The check ──────────────────────────────────────────────────────────────────────────────────────

/** A move found among a state's moves: what it is, what one play costs, where it lands. */
export interface Resolved {
  readonly action: McAction;
  readonly cost: number;
  readonly to: readonly number[];
  readonly prob: readonly number[];
  /** Q*: cost + Σ prob × V*. */
  readonly q: number;
  readonly folded: boolean;
  readonly rerollAbove: { readonly prefix: number; readonly suffix: number };
}
/** A move a state cannot take, and why. */
export interface Unresolved { readonly spec: MoveSpec; readonly action?: McAction; readonly why: NotPossibleWhy }

export function methodFrame(p: McProblem): MethodFrame {
  const own = p.list.reduce((m, t, i) => (t.fractured ? m | (1 << i) : m), 0);
  return {
    slotMasks: p.slotMasks, obstacles: p.siblings.obstacles, side: p.side, limits: p.limits, own,
    locks: p.fracturing || p.forgemarkGrades.length > 0,
  };
}

/**
 * Moves played at the craft's states against the best plan's values V*. Each (state, move) is worked out
 * once — keyed by the move OBJECT, so a caller that walks many methods sharing their moves (the prefill's
 * shortening, markovMethodPrefill.ts) resolves each pair only once.
 */
export interface MethodPlayer {
  readonly craft: MethodCraft;
  readonly V: Float64Array;
  readonly frame: MethodFrame;
  /** The start's index in the lattice. */
  readonly start: number;
  readonly valuer: OfferValuer;
  /** State `i`, decoded once. */
  state(i: number): McState;
  play(i: number, move: MoveSpec): Resolved | Unresolved;
}

export function methodPlayer(craft: MethodCraft, V: Float64Array): MethodPlayer {
  const { problem: p, lattice: l } = craft;
  const policy = craft.opts.policy;
  const valuer = offerValuer(V, l.widestOffer);
  const decoded = new Array<McState | undefined>(l.N);
  const state = (i: number): McState => (decoded[i] ??= decodeState(l.allStates[i]!));
  const start = l.idxOfState.get(p.restartKey)!;
  /** What starting over and finishing costs: a lock as dear never pays. */
  const ceiling = craft.opts.restartCost === undefined ? undefined : V[start]! + craft.opts.restartCost;
  const work = (i: number, move: MoveSpec): Resolved | Unresolved => {
    const action = toAction(p, craft.opts, policy, move, state(i));
    if ('why' in action) return { spec: move, why: action.why };
    const found = resolve(l.compiled[i]!, action, p.prices);
    if (!found) return { spec: move, action, why: whyNot(p, l, policy, state(i), action, ceiling, craft.withoutBones) };
    const { ca, cost: own, folded } = found;
    const to: number[] = [];
    const prob: number[] = [];
    let cost = own;
    let rerollAbove = { prefix: NaN, suffix: NaN };
    if (ca.hands) {
      const w = new Float64Array(ca.to.length);
      // Ties on V* are kept as the replay keeps them — the first drawn — since the method may treat
      // states the best plan values alike quite differently (`keepWeights`).
      valuer.keepWeights(ca, w, true);
      if (valuer.last.throw > 0) { cost += valuer.last.throw * ca.rerollCost; rerollAbove = { ...valuer.last.bar }; }
      for (let j = 0; j < ca.to.length; j++) if (w[j]! > 0) { to.push(ca.to[j]!); prob.push(w[j]!); }
    } else {
      for (let j = 0; j < ca.to.length; j++) { to.push(ca.to[j]!); prob.push(ca.prob[j]!); }
      if (ca.selfProb > 0) { to.push(i); prob.push(ca.selfProb); }
    }
    let q = cost;
    for (let j = 0; j < to.length; j++) q += prob[j]! * V[to[j]!]!;
    return { action, cost, to, prob, q, folded, rerollAbove };
  };
  const cache = new WeakMap<MoveSpec, Map<number, Resolved | Unresolved>>();
  const lost = new Map<number, Resolved>();
  const play = (i: number, move: MoveSpec): Resolved | Unresolved => {
    const over = lostFor(state(i), l.compiled[i]!);
    if (over) {
      // Nothing to choose: one answer, whatever the rule.
      let only = lost.get(i);
      if (!only) { only = work(i, { currency: 'restart' }) as Resolved; lost.set(i, only); }
      return only;
    }
    let at = cache.get(move);
    if (!at) { at = new Map(); cache.set(move, at); }
    let got = at.get(i);
    if (got === undefined) { got = work(i, move); at.set(i, got); }
    return got;
  };
  return { craft, V, frame: methodFrame(p), start, valuer, state, play };
}

/** A method walked over the lattice: the move and rule at every state it reaches (by index), in reach order. */
export interface MethodWalk {
  readonly moves: readonly (Resolved | undefined)[];
  readonly rules: readonly (RuleRef | undefined)[];
  /** The states it reaches from the start, breadth first, goals included. */
  readonly order: readonly number[];
}
type NotPossible = Extract<MethodStop, { readonly kind: 'not-possible' }>;

/** Walk the states `method` reaches from the start, breadth first — stopping at the first move it cannot play. */
export function walkMethod(pl: MethodPlayer, method: Method): MethodWalk & { readonly stop?: NotPossible } {
  const l = pl.craft.lattice;
  const moves = new Array<Resolved | undefined>(l.N);
  const rules = new Array<RuleRef | undefined>(l.N);
  const reached = new Uint8Array(l.N);
  const order: number[] = [pl.start];
  reached[pl.start] = 1;
  for (let k = 0; k < order.length; k++) {
    const i = order[k]!;
    if (l.isGoalIdx[i] === 1) continue;
    const { rule, move } = ruleFor(method, pl.state(i), pl.frame);
    const got = pl.play(i, move);
    if (!('q' in got)) {
      const stop: NotPossible = { kind: 'not-possible', rule, state: i, spec: got.spec, ...(got.action ? { action: got.action } : {}), why: got.why };
      return { moves, rules, order, stop };
    }
    moves[i] = got;
    rules[i] = rule;
    for (const j of got.to) if (reached[j] === 0) { reached[j] = 1; order.push(j); }
  }
  return { moves, rules, order };
}

/**
 * Where a walked method gets stuck, if it can — `MethodStop` 'never-finishes' says what is reported and
 * why. Backward reachability from the goals over the method's own moves marks what can finish.
 */
export function stuckIn(pl: MethodPlayer, walk: MethodWalk): Extract<MethodStop, { readonly kind: 'never-finishes' }> | undefined {
  const { lattice: l } = pl.craft;
  const { moves, rules, order } = walk;
  const V = pl.V;
  const into = new Array<number[] | undefined>(l.N);
  for (const i of order) for (const j of moves[i]?.to ?? []) (into[j] ??= []).push(i);
  /** Every state that can reach one of `from` over the method's moves. */
  const reaching = (from: readonly number[]): Uint8Array => {
    const mark = new Uint8Array(l.N);
    const queue = [...from];
    for (const i of queue) mark[i] = 1;
    for (let k = 0; k < queue.length; k++) {
      for (const u of into[queue[k]!] ?? []) if (mark[u] === 0) { mark[u] = 1; queue.push(u); }
    }
    return mark;
  };
  const finishes = reaching(order.filter((i) => l.isGoalIdx[i] === 1));
  let at = -1;
  for (const i of order) if (finishes[i] === 0 && (at < 0 || V[i]! < V[at]!)) at = i;
  if (at < 0) return undefined;
  const move = moves[at]!;
  let then: 'restart' | 'starts-over' | 'loops' = 'restart';
  if (move.action.currency !== 'restart') {
    // What follows the move: everything the method reaches from its outcomes.
    const seen = new Uint8Array(l.N);
    const after: number[] = [];
    for (const j of move.to) if (seen[j] === 0) { seen[j] = 1; after.push(j); }
    for (let k = 0; k < after.length; k++) {
      for (const j of moves[after[k]!]?.to ?? []) if (seen[j] === 0) { seen[j] = 1; after.push(j); }
    }
    const back = reaching([pl.start]);
    then = seen[pl.start] === 1 && after.every((j) => back[j] === 1) ? 'starts-over' : 'loops';
  }
  return { kind: 'never-finishes', rule: rules[at]!, state: at, then, always: finishes[pl.start] === 0 };
}

/**
 * Check `method` on a craft against the best plan's values `V` (`bestValues`). Stops on the first state
 * the method reaches where its move is not possible, or where it loses its progress for good when it can
 * never finish; otherwise costs it.
 */
export function checkMethod(
  craft: MethodCraft, V: Float64Array, bound: 'exact' | 'lower' | 'upper', method: Method,
  opts: { readonly replay?: ReplayOptions } = {},
): MethodCheck {
  return checkWith(methodPlayer(craft, V), bound, method, opts);
}

/** `checkMethod` on a player already set up — one that may have played other methods on this craft. */
export function checkWith(
  pl: MethodPlayer, bound: 'exact' | 'lower' | 'upper', method: Method, opts: { readonly replay?: ReplayOptions } = {},
): MethodCheck {
  const { craft, V, start } = pl;
  const { problem: p, lattice: l } = craft;
  const { N, compiled, isGoalIdx, finishCost } = l;

  /** The method's moves as a `RouteTable` over the whole lattice (V* as its values). */
  const tableOf = (moves: readonly (Resolved | undefined)[]): RouteTable => {
    const act = new Int32Array(N).fill(-1);
    const actCost = new Float64Array(N);
    const rerollAbove = new Float64Array(2 * N).fill(NaN);
    const outStart = new Int32Array(N + 1);
    const outTo: number[] = [];
    const outProb: number[] = [];
    const actions: McAction[] = [];
    const ids = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      outStart[i] = outTo.length;
      const mv = moves[i];
      if (!mv) continue;
      const id = actionId(mv.action);
      let a = ids.get(id);
      if (a === undefined) { a = actions.length; actions.push(mv.action); ids.set(id, a); }
      act[i] = a;
      actCost[i] = mv.cost;
      rerollAbove[2 * i] = mv.rerollAbove.prefix;
      rerollAbove[2 * i + 1] = mv.rerollAbove.suffix;
      for (let j = 0; j < mv.to.length; j++) { outTo.push(mv.to[j]!); outProb.push(mv.prob[j]!); }
    }
    outStart[N] = outTo.length;
    return planTable(tableFrame(p, l), {
      value: V, act, actions, actCost, outStart, outTo: Int32Array.from(outTo), outProb: Float64Array.from(outProb), rerollAbove,
    });
  };

  // A slot the method names must exist; checked once, up front, rather than at whichever state reads it.
  const slots = p.slotMasks.length;
  const badSlot = (s: number): boolean => !Number.isInteger(s) || s < 0 || s >= slots;
  const rows: { rule: RuleRef; rr: MethodRule }[] = [
    ...method.rules.map((rr, r) => ({ rule: r, rr })), { rule: 'otherwise', rr: { when: [], move: method.otherwise } },
  ];
  for (const { rule, rr } of rows) {
    const invalid = (slot: number): MethodCheck => ({ ok: false, table: tableOf([]), stop: { kind: 'invalid', rule, slot } });
    for (const c of rr.when) if (c.kind === 'slot' && badSlot(c.slot)) return invalid(c.slot);
    const m = rr.move;
    if ((m.currency === 'essence' || m.currency === 'perfect-essence') && badSlot(m.slot)) return invalid(m.slot);
    if (m.currency === 'forgemark') for (const k of m.marks) if (typeof k === 'number' && badSlot(k)) return invalid(k);
  }

  // ── Compile: the states the method reaches, stopping at the first move it cannot play. ──
  const walk = walkMethod(pl, method);
  const table = tableOf(walk.moves);
  if (walk.stop) return { ok: false, table, stop: walk.stop };

  // ── A method that can loop forever: reported where it loses its progress. ──
  const stuck = stuckIn(pl, walk);
  if (stuck) return { ok: false, table, stop: stuck };

  const counted = markovVisits(table);
  if (!counted) return { ok: false, table, stop: { kind: 'unsettled' } };
  const { visits } = counted;

  // ── Its cost, and where it differs from the best plan. ──
  let cost = 0;
  const tiny = 1e-12 * Math.max(1, Math.abs(V[start]!));
  const losses: MethodLoss[] = [];
  const folded = new Map<string, McAction>();
  let keepsOffers = false;
  let lost = false;
  for (const i of counted.order) {
    const v = visits[i]!;
    if (isGoalIdx[i] === 1) { cost += v * finishCost[i]!; continue; }
    const mv = walk.moves[i]!;
    cost += v * mv.cost;
    if (mv.folded) folded.set(actionId(mv.action), mv.action);
    if (mv.action.currency === 'desecrate') keepsOffers = true;
    if (lostFor(pl.state(i), compiled[i]!)) lost = true;
    if (bound !== 'exact') continue;
    // Where the method plays the plan's own move this is ≤ 0 up to rounding: an exact V* is that plan's
    // value (policy iteration costs it in closed form; value iteration's phase B descends, T(V) ≤ V). That
    // rounding is not a row: with a free base, V* is consistent only to ~1e-11 a play, and a state passed
    // fifteen times read "your move Transmute · the best move Transmute" (2026-11-26).
    const loss = v * (mv.q - V[i]!);
    if (loss <= tiny) continue;
    const best = bestMove(compiled[i]!, pl.valuer);
    if (actionId(best) !== actionId(mv.action)) losses.push({ state: i, rule: walk.rules[i]!, move: mv.action, best, visits: v, loss });
  }
  losses.sort((a, b) => b.loss - a.loss);
  const bestCost = V[start]!;

  // The play-out says it has begun: its first report comes only once a craft is played, and one long
  // craft can take seconds.
  opts.replay?.onProgress?.(0);
  const replay = opts.replay ? replayMethod(pl, method, walk.moves, opts.replay) : undefined;
  return {
    ok: true, table, cost, bestCost, bound, ...(bound === 'exact' ? { gap: cost - bestCost } : {}),
    losses, visits, ...(replay ? { replay } : {}), keepsOffers, folded: [...folded.values()], lost,
  };
}

/** The move a spec names on this item — or why it names none: an Essence slot with no Essence modelled, nothing to mark. */
function toAction(
  p: McProblem, opts: MarkovOptions, policy: CurrencyPolicy | undefined, m: MoveSpec, st: McState,
): McAction | { readonly why: NotPossibleWhy } {
  switch (m.currency) {
    case 'restart': return { currency: 'restart', cost: opts.restartCost ?? 0 };
    case 'essence': {
      const i = p.list.findIndex((t, k) => (p.slotMasks[m.slot]! & (1 << k)) !== 0 && representative(t).source === 'essence');
      if (i < 0) return { why: 'no-essence' };
      const mod = representative(p.list[i]!);
      const tierIndex = cheapestEssenceLevel(p.prices, mod, p.list[i]!.mods[0]!.minIndex, p.level, policy);
      return { currency: 'essence', target: mod.id, tierIndex, level: essenceLevelOf(mod.tiers[tierIndex]?.name) };
    }
    case 'perfect-essence': {
      const i = p.list.findIndex((t, k) => (p.slotMasks[m.slot]! & (1 << k)) !== 0 && representative(t).source === 'perfect_essence');
      if (i < 0) return { why: 'no-perfect-essence' };
      return { currency: 'perfect-essence', target: representative(p.list[i]!).id, ...(m.side ? { side: m.side } : {}) };
    }
    case 'fracture': case 'forgemark': return lockAction(p, st, m);
    case 'abyss': case 'filler': return oddEssenceAction(p, m);
    // On the Mark it is the bone that takes the Mark off. The solve has no Ancient one there and no side omen (`on-the-mark`).
    case 'desecrate': return markSideOf(st) !== undefined ? { ...m, marked: true } : m;
    default: return m;
  }
}

/**
 * The compiled move that plays `action` here, and what one play costs: the move itself; a dearer spelling
 * the solve folded into a cheaper one (same outcomes, the player's price); or — where every Desecration is
 * offered with an Omen of Abyssal Echoes — the plain draw, which is that move with no reroll.
 */
function resolve(
  acts: readonly CompiledAction[], action: McAction, prices: Prices,
): { ca: CompiledAction; cost: number; folded: boolean } | undefined {
  const id = actionId(action);
  for (const ca of acts) if (actionId(ca.def.action) === id) return { ca, cost: ca.cost, folded: false };
  for (const ca of acts) {
    if (ca.def.aliases?.some((a) => actionId(a) === id)) return { ca, cost: actionCostOf(prices, action), folded: true };
  }
  if (action.currency === 'desecrate' && !action.echoes) {
    const omened = actionId({ ...action, echoes: true });
    for (const ca of acts) {
      const exact = actionId(ca.def.action) === omened;
      if (!exact && !ca.def.aliases?.some((a) => actionId(a) === omened)) continue;
      const plain = renamed(ca, { action, cost: actionCostOf(prices, action) });
      return { ca: plain, cost: plain.cost, folded: !exact };
    }
  }
  return undefined;
}

/** Why the action space has no such move at `st` — the first of its gates the move fails. */
function whyNot(
  p: McProblem, l: McLattice, policy: CurrencyPolicy | undefined, st: McState, a: McAction,
  ceiling: number | undefined, withoutBones?: MethodCraft['withoutBones'],
): NotPossibleWhy {
  if (a.currency === 'restart') return l.canRestart ? 'no-effect' : 'cannot-start-over';
  if (withoutBones && a.currency === 'desecrate' && allowsAction(withoutBones.asked, a)) return 'without-desecration';
  if (!allowsAction(policy, a)) return 'excluded';
  if (!stepIsPriced(p.prices, pricedStepOf(a))) return 'unpriced';
  if (markSideOf(st) !== undefined) return 'on-the-mark';
  if (isLock(a)) return whyNoLock(p, st, a, ceiling);
  if (a.currency === 'alchemy') return st.rarity === 'rare' ? 'needs-below-rare' : 'no-effect';
  const needs: McRarity = a.currency === 'transmute' ? 'normal'
    : a.currency === 'augment' || a.currency === 'regal' || a.currency === 'essence' ? 'magic'
    : a.currency === 'annul' ? st.rarity : 'rare';
  if (st.rarity !== needs) return needs === 'normal' ? 'needs-normal' : needs === 'magic' ? 'needs-magic' : 'needs-rare';
  const used = { prefix: prefUsed(st, p.side), suffix: sufUsed(st, p.side) };
  const cap = { prefix: perSideCap(st.rarity, 'prefix', p.limits), suffix: perSideCap(st.rarity, 'suffix', p.limits) };
  const room = (sd?: Side): boolean => (sd ? used[sd] < cap[sd] : used.prefix < cap.prefix || used.suffix < cap.suffix);
  const held = (sd?: Side): boolean => (sd ? used[sd] > 0 : used.prefix + used.suffix > 0);
  const odd = whyNoOddEssence(p, st, a, held(a.currency === 'perfect-essence' ? a.side : undefined));
  if (odd) return odd;
  switch (a.currency) {
    case 'exalt': return !room(a.side) ? 'no-room' : a.catalyst !== undefined ? 'catalyst-no-use' : 'no-effect';
    case 'augment': return room() ? 'no-effect' : 'no-room';
    case 'annul':
      if (a.light) return st.flagged === 0 ? 'no-desecrated-mod' : 'no-effect';
      return held(a.side) ? 'no-effect' : 'nothing-to-remove';
    case 'chaos': return held(a.side) ? 'no-effect' : 'nothing-to-remove';
    case 'desecrate':
      if (!p.desecratable) return 'no-desecration';
      if (hasDesecrated(st)) return 'already-desecrated';
      if (a.boss && !bossOmenAllowed(p.start.base.category)) return 'boss-not-here';
      // A boss omen is offered only where its pool holds a modifier the craft asks for (`bossesWanted`).
      if (a.boss) return 'boss-not-modelled';
      return room(a.side) ? 'no-effect' : 'no-room';
    default: return 'no-effect';
  }
}

/** The best plan's move at a state: the cheapest by V*, an Echoes offer that never rerolls named plain. */
export function bestMove(acts: readonly CompiledAction[], valuer: OfferValuer): McAction {
  let best: CompiledAction | undefined;
  let bestVal = Infinity;
  for (const a of acts) {
    const v = valuer.valueOf(a);
    if (v < bestVal) { bestVal = v; best = a; }
  }
  const d = best!.def.action;
  if (!best!.hands || best!.rerollCost === Infinity || d.currency !== 'desecrate') return d;
  valuer.keepWeights(best!, valuer.scratch);
  if (valuer.last.throw > 0) return d;
  const { echoes: _echoes, ...plain } = d;
  return plain;
}

/** The method played on real items: every state it can play gets its move, the keep rule reads V*. */
function replayMethod(
  pl: MethodPlayer, method: Method, played: readonly (Resolved | undefined)[], opts: ReplayOptions,
): ReplayReport {
  const { craft, V } = pl;
  const { problem: p, lattice: l, opts: mo } = craft;
  // The lattice walk reached what the abstraction can; a real item may stray further, so every state the
  // method can play is in the table the replay reads, not only the ones the walk met.
  const moves = new Map<StateKey, McAction>();
  const reroll = new Map<StateKey, Resolved['rerollAbove']>();
  for (let i = 0; i < l.N; i++) {
    if (l.isGoalIdx[i] === 1) continue;
    const got = played[i] ?? pl.play(i, ruleFor(method, pl.state(i), pl.frame).move);
    if (!('q' in got)) continue;
    moves.set(l.allStates[i]!, got.action);
    if (!Number.isNaN(got.rerollAbove.prefix)) reroll.set(l.allStates[i]!, got.rerollAbove);
  }
  const echoes = p.prices.omens[ECHOES_OMEN];
  return replayPolicy({
    data: p.data, start: p.start, list: p.list, idxOf: p.idxOf, blocks: p.siblings.blocks, encode: p.encode, policy: moves,
    isGoal: p.isGoal,
    valueOf: (key) => { const i = l.idxOfState.get(key); return i === undefined ? undefined : V[i]; },
    ...(mo.restartCost === undefined ? {} : { restartCost: mo.restartCost }),
    ...(mo.fillOnFinish ? { finishCost: (item: ItemState) =>
      ((p.baseLimits.prefixes - item.prefixes.length) + (p.baseLimits.suffixes - item.suffixes.length)) * p.exaltPrice! } : {}),
    costOf: (a) => actionCostOf(p.prices, a),
    ...(p.catalysts ? { catalystTimes: p.catalysts.times } : {}), ...(p.mark ? { marks: true, alloys: alloysOf(p) } : {}),
    ...(echoes !== undefined ? { reroll: { cost: echoes, above: (key: StateKey, side: 'prefix' | 'suffix') => reroll.get(key)?.[side] } } : {}),
  }, opts);
}

// ── A method from the best plan ────────────────────────────────────────────────────────────────────

/** Every state the table's plan reaches from `root`, breadth first, goals included. */
export function reachedFrom(t: RouteTable, root: number): number[] {
  const seen = new Uint8Array(t.keys.length);
  const order = [root];
  seen[root] = 1;
  for (let k = 0; k < order.length; k++) {
    const i = order[k]!;
    for (let o = t.outStart[i]!; o < t.outStart[i + 1]!; o++) {
      const j = t.outTo[o]!;
      if (seen[j] === 0) { seen[j] = 1; order.push(j); }
    }
  }
  return order;
}

/**
 * Tests that name state `st` as closely as a rule can: every slot's reading, the junk on each side, the
 * rarity, on a craft with bones where the Desecration's mark sits, and on one that can lock a modifier what is locked.
 */
export function exactly(st: McState, f: MethodFrame, bones: boolean): Condition[] {
  const junk = junkOf(st, f.obstacles);
  const locked = f.locks ? locksOf(st, f.own) : undefined;
  return [
    { kind: 'rarity', is: st.rarity },
    ...f.slotMasks.map((_, slot): Condition => ({ kind: 'slot', slot, is: locked && slotLocked(st, f, slot) ? 'fractured' : slotIs(st, f.slotMasks, slot) })),
    { kind: 'junk', side: 'prefix', op: '=', n: junk.prefix },
    { kind: 'junk', side: 'suffix', op: '=', n: junk.suffix },
    ...(bones ? [{ kind: 'bone', is: boneOf(st, f.obstacles) } as const] : []),
    // A wanted one is said by its slot.
    ...(locked?.junk ? [{ kind: 'fractured', is: 'junk' } as const] : locked?.wanted === 0 ? [{ kind: 'fractured', is: 'none' } as const] : []),
  ];
}

/** The spec a player would write for a move the plan plays — undefined for one no spec names. */
export function specOf(t: Pick<RouteTable, 'positions' | 'slotMasks'>, a: McAction): MoveSpec | undefined {
  const slotOfMod = (id: string): number => {
    const pos = t.positions.findIndex((ids) => ids.includes(id));
    return t.slotMasks.findIndex((m) => pos >= 0 && (m & (1 << pos)) !== 0);
  };
  const odd = oddEssenceSpec(a);
  if (odd) return odd;
  switch (a.currency) {
    case 'restart': return { currency: 'restart' };
    case 'chaos': return a.whittling ? undefined : { currency: 'chaos', ...(a.side ? { side: a.side } : {}) };
    case 'forgemark': case 'fracture': return lockSpec(a, t.slotMasks);
    case 'exalt':
      return { currency: 'exalt', strength: a.strength, ...(a.side ? { side: a.side } : {}), ...(a.catalyst ? { catalyst: a.catalyst } : {}) };
    case 'essence': { const slot = slotOfMod(a.target); return slot < 0 ? undefined : { currency: 'essence', slot }; }
    case 'perfect-essence': {
      const slot = slotOfMod(a.target);
      return slot < 0 ? undefined : { currency: 'perfect-essence', slot, ...(a.side ? { side: a.side } : {}) };
    }
    case 'desecrate': { const { marked: _marked, ...plain } = a; return plain; } // on the Mark, `toAction` says so again
    default: return a;
  }
}

/**
 * Rules that play the best plan's move at each of `keys` (its states, e.g. every state it reaches) — one
 * EXACT rule per state, the tests' oracle; the app's "Start from the best plan" is `methodFromBest`
 * (markovMethodPrefill.ts), which shortens such rules over the states the method reaches.
 *
 * Each rule names its state `exactly`: every slot's reading, the junk on each side, the rarity, and — on a
 * craft with bones — where the Desecration's mark sits. `otherwise` is a start over where the craft
 * can start over, else the move the plan plays most often.
 *
 * FAITHFUL when every one of `keys` is then played the plan's move: conditions cannot name which
 * alternative of a slot landed (or that two did), a sibling against junk, or WHICH wanted mod a Desecration
 * marked, so two states the plan treats differently can read alike — and then the earlier rule wins at
 * both. The same holds for a state off `keys` that reads like one on it: it plays that rule's move, which
 * there may not be possible — the check then says so, as it would for a rule the player wrote.
 */
export function methodFromPlan(t: RouteTable, keys: readonly string[]): { readonly method: Method; readonly faithful: boolean } {
  const frame: MethodFrame = { slotMasks: t.slotMasks, obstacles: t.obstacles, locks: t.keys.some((k) => decodeState(k).forge !== undefined) };
  const at = new Map(t.keys.map((k, i) => [k as string, i]));
  const bones = t.keys.some((k) => decodeState(k).flagged !== 0);
  const rules: MethodRule[] = [];
  const seen = new Set<string>();
  const wanted: { st: McState; move: MoveSpec }[] = [];
  for (const key of keys) {
    const i = at.get(key);
    if (i === undefined || t.goal[i] === 1 || t.act[i]! < 0) continue;
    const move = specOf(t, t.actions[t.act[i]!]!);
    if (!move) continue;
    const st = decodeState(t.keys[i]!);
    const when = exactly(st, frame, bones);
    wanted.push({ st, move });
    const id = JSON.stringify(when);
    if (seen.has(id)) continue;
    seen.add(id);
    rules.push({ when, move });
  }
  const counts = new Map<string, { n: number; move: MoveSpec }>();
  for (let i = 0; i < t.keys.length; i++) {
    if (t.goal[i] === 1 || t.act[i]! < 0) continue;
    const move = specOf(t, t.actions[t.act[i]!]!);
    if (!move) continue;
    const id = JSON.stringify(move);
    const c = counts.get(id);
    if (c) c.n++; else counts.set(id, { n: 1, move });
  }
  const common = [...counts.values()].sort((a, b) => b.n - a.n)[0]?.move ?? { currency: 'chaos' as const };
  const method: Method = { rules, otherwise: t.canRestart ? { currency: 'restart' } : common };
  const faithful = wanted.every(({ st, move }) => JSON.stringify(ruleFor(method, st, frame).move) === JSON.stringify(move));
  return { method, faithful };
}
