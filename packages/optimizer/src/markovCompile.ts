// Each state's moves as dense arrays, made as soon as they are built (`buildLattice`, markovLattice.ts).
//
// Value iteration is arithmetic, but the natural representation (string StateKeys in Maps) makes it arithmetic THROUGH A
// HASH TABLE: at 6 targets the inner loop did ~3.5 billion string-keyed lookups and took ~51 s. Compiled once to integer
// indices and typed arrays it is indexed maths. Entry order is kept exactly as the Maps iterated, so the floating-point sums
// are the Map version's to the bit.
//
// WHAT IS KEPT IS KEPT ONCE (validation.md, "A six-modifier Amulet's memory"). That craft has 1.35 million moves, and:
//
//  - A move's Map is dropped once it is compiled. Every Map of every state used to be held until the last one was built.
//  - It has 119 different `def`s and 41,000 different sets of odds, so each is stored once and shared: never write to one.
//  - `to` is a plain array. A typed array of five numbers takes about 200 bytes, a plain one 90, and it reads as fast.

import type { ActionDef } from './markovActions.ts';
import type { StateKey } from './markovState.ts';

/** One action, ready for the solver: its self-loop hoisted out and outcomes as parallel arrays. */
export interface CompiledAction {
  readonly def: Omit<ActionDef, 'dist'>;
  readonly cost: number;
  /** P(this action leaves the state unchanged) — divided out rather than iterated. */
  readonly selfProb: number;
  /** Where the self-loop stood among the outcomes, to read them back in the order they were built; -1 for none. */
  readonly selfAt: number;
  /** Destination indices, self-loop EXCLUDED — its probability lives in `selfProb`.
   *  For an OFFER action nothing is hoisted: see `offer`. */
  readonly to: readonly number[];
  /** Shared with every other move of the same odds. */
  readonly prob: Float64Array;
  /** "Bin it and buy another base" — the one action phase A of the solve leaves out. */
  readonly isRestart: boolean;
  /** Draws shown to the player, of which they keep the best; 1 for an ordinary action. See `valueOf`. */
  readonly offer: number;
  /** What throwing the whole offer back once costs — an Omen of Abyssal Echoes, spent only on the
   *  throw. Infinity for an offer with no reroll, and for every ordinary action. */
  readonly rerollCost: number;
  /** An offer's outcomes, KEPT sorted by V between calls, so re-sorting is near-linear. Empty otherwise. */
  readonly order: Int32Array;
}

const NO_ORDER = new Int32Array(0);

/** One stored copy of each set of odds: `share(p)` is the first array seen with exactly those numbers, in that order. */
export function oddsPool(): (prob: readonly number[]) => Float64Array {
  const buckets = new Map<number, Float64Array[]>();
  const number = new Float64Array(1);
  const halves = new Uint32Array(number.buffer);
  return (prob) => {
    let h = prob.length;
    for (const p of prob) {
      number[0] = p;
      h = Math.imul(h ^ halves[0]!, 16_777_619);
      h = Math.imul(h ^ halves[1]!, 16_777_619) ^ (h >>> 15);
    }
    const bucket = buckets.get(h);
    const found = bucket?.find((known) => known.length === prob.length && prob.every((p, j) => p === known[j]));
    if (found) return found;
    const kept = Float64Array.from(prob);
    if (bucket) bucket.push(kept); else buckets.set(h, [kept]);
    return kept;
  };
}

/** Compiles moves against `idxOfState`, which may still grow: a move into a state not numbered yet waits for `finish`. */
export function createCompiler(idxOfState: ReadonlyMap<StateKey, number>) {
  const compiled: CompiledAction[][] = [];
  const waiting = new Map<number, { readonly k: number; readonly def: ActionDef }[]>();
  const share = oddsPool();
  const defs = new Map<string, CompiledAction['def']>();
  let cheapestAction = Infinity;
  let widestOffer = 0; // biggest outcome count among offer actions, to size the sort scratch once

  /** The move compiled, or the first state it leads to that has no number. */
  const compile = (key: StateKey, def: ActionDef): CompiledAction | StateKey => {
    const offer = def.offer ?? 1;
    const isRestart = def.action.currency === 'restart';
    const to: number[] = [];
    const prob: number[] = [];
    let selfProb = 0;
    let selfAt = -1;
    for (const [toKey, p] of def.dist) {
      // The self-loop is hoisted out and divided away — but only for a single-draw action, where
      // "the state did not change" is a fixed probability. Under an offer it is whichever share of
      // the offers the player would keep, which moves with V, so there is nothing constant to hoist.
      if (toKey === key && offer === 1) { selfProb = p; selfAt = to.length; continue; }
      const toIdx = idxOfState.get(toKey);
      if (toIdx === undefined) return toKey;
      to.push(toIdx);
      prob.push(p);
    }
    if (to.length > widestOffer && offer > 1) widestOffer = to.length;
    // The cheapest thing the craft can do, restart excluded — it sets both the default tolerance and
    // the factor that repairs the seed. Restart is left out because it is not in phase A, and because
    // a white base is free: a zero would make both meaningless.
    if (!isRestart && def.cost > 0 && def.cost < cheapestAction) cheapestAction = def.cost;
    const { dist: _dist, ...rest } = def;
    const id = JSON.stringify(rest);
    let kept = defs.get(id);
    if (!kept) { kept = rest; defs.set(id, kept); }
    return {
      def: kept, cost: def.cost, selfProb, selfAt, offer, rerollCost: def.reroll?.cost ?? Infinity, isRestart,
      to: to.slice(), prob: share(prob), // `slice`: a pushed-to array keeps room to grow
      order: offer > 1 ? Int32Array.from(to, (_, j) => j) : NO_ORDER,
    };
  };
  const placeholder = {} as CompiledAction; // stands in a waiting move's position, so the order never changes

  return {
    /** The next moves of state `i`, after any already added. */
    add(i: number, key: StateKey, defs: readonly ActionDef[]): void {
      const out = (compiled[i] ??= []);
      for (const def of defs) {
        const c = compile(key, def);
        if (typeof c !== 'string') { out.push(c); continue; }
        const w = waiting.get(i);
        if (w) w.push({ k: out.length, def }); else waiting.set(i, [{ k: out.length, def }]);
        out.push(placeholder);
      }
    },
    /** Once every state is numbered: the waiting moves of state `i`. Says what is wrong if one still leads nowhere. */
    finish(i: number, key: StateKey): string | undefined {
      for (const { k, def } of waiting.get(i) ?? []) {
        const c = compile(key, def);
        // The lattice must be CLOSED under the action space. It always was, but the assertion was a
        // `!` — and `Int32Array.from([undefined])` is 0, so an action escaping the lattice would have
        // silently rewired itself to state 0 and quietly changed the answer. That became worth
        // guarding once `enumerateStates` started PRUNING states (mutually-exclusive families): the
        // pruning is only sound because no action can reach what it removes, and this is what makes
        // that claim fail loudly instead of invisibly.
        //
        // It now guards a second, sharper claim. CANONICALISATION keeps one spelling of each
        // interchangeable arrangement and drops the rest, so `canonicalFilterFor` (which decides what
        // the lattice holds) and `encoderFor` (which decides where an outcome points) must agree
        // exactly. They are built from the same function for that reason — and if they ever stop
        // agreeing, the very next outcome lands here rather than on a state that merely looks fine.
        if (typeof c === 'string') return `internal: ${def.action.currency} from ${key} leads to ${c}, which is not in the lattice`;
        compiled[i]![k] = c;
      }
      waiting.delete(i);
      return undefined;
    },
    result: () => ({ compiled, cheapestAction, widestOffer }),
  };
}

/** Every outcome of a single-draw move as (state, chance), in the order it was built, the self-loop back in its place. */
export function forEachOutcome(a: CompiledAction, self: number, visit: (to: number, p: number) => void): void {
  for (let j = 0; j <= a.to.length; j++) {
    if (j === a.selfAt) visit(self, a.selfProb);
    if (j < a.to.length) visit(a.to[j]!, a.prob[j]!);
  }
}
