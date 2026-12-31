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
//  - What a move costs, whether it starts over and its own share of "nothing changed" are read off those two (`moveOf`): as
//    fields of its own they were two thirds of it, and 4 million moves is what a held item with a seventh place has (2026-12-31).
//  - `to` is a plain array. A typed array of five numbers takes about 200 bytes, a plain one 90, and it reads as fast.

import type { ActionDef, McAction } from './markovActions.ts';
import type { Hands } from './markovBone.ts';
import type { StateKey } from './markovState.ts';
import { MOVE_BYTES, STATE_BYTES, listBytes, oddsBytes } from './markovRoom.ts';

/** One action, ready for the solver: its self-loop hoisted out and outcomes as parallel arrays. */
export interface CompiledAction {
  readonly def: Omit<ActionDef, 'dist' | 'hands'>;
  readonly cost: number;
  /** P(this action leaves the state unchanged) — divided out rather than iterated. */
  readonly selfProb: number;
  /** Where the self-loop stood among the outcomes, to read them back in the order they were built; -1 for none. */
  readonly selfAt: number;
  /** Destination indices, self-loop EXCLUDED — its probability lives in `selfProb`.
   *  For a Desecration nothing is hoisted: see `hands`. */
  readonly to: readonly number[];
  /** Shared with every other move of the same odds. */
  readonly prob: Float64Array;
  /** "Bin it and buy another base" — the one action phase A of the solve leaves out. */
  readonly isRestart: boolean;
  /** Where else it could lead, on a move costed at its worst (markovWhittled.ts): states with no odds of their own. */
  readonly others?: () => readonly number[];
  /** The hands of three a bone deals, each card a place in `to`: the player keeps the best. Undefined for an ordinary action. */
  readonly hands: Hands | undefined;
  /** What throwing the whole offer back once costs — an Omen of Abyssal Echoes, spent only on the
   *  throw. Infinity for an offer with no reroll, and for every ordinary action. */
  readonly rerollCost: number;
}

/** What several moves share: where the outcomes go is their own, how likely each is seldom. */
interface Odds { readonly prob: Float64Array; readonly selfProb: number; readonly selfAt: number }

/** A move as it is kept, by the million: its own fields are the four that differ, the rest is read off what it shares. */
class Move implements CompiledAction {
  readonly def: CompiledAction['def'];
  readonly odds: Odds;
  readonly to: readonly number[];
  readonly hands: Hands | undefined;
  constructor(def: CompiledAction['def'], odds: Odds, to: readonly number[], hands: Hands | undefined) {
    this.def = def;
    this.odds = odds;
    this.to = to;
    this.hands = hands;
  }
  get cost(): number { return this.def.cost; }
  get rerollCost(): number { return this.def.reroll?.cost ?? Infinity; }
  get isRestart(): boolean { return this.def.action.currency === 'restart'; }
  get prob(): Float64Array { return this.odds.prob; }
  get selfProb(): number { return this.odds.selfProb; }
  get selfAt(): number { return this.odds.selfAt; }
}

/** The shared part of a move, however it was made (the ladder's are plain objects). */
const oddsOf = (a: CompiledAction): Odds => (a instanceof Move ? a.odds : a);

/** …and one that says where else it could lead (`CompiledAction.others`). */
class OpenMove extends Move {
  readonly others: () => readonly number[];
  constructor(a: CompiledAction, to: readonly number[], others: () => readonly number[]) {
    super(a.def, oddsOf(a), to, a.hands);
    this.others = others;
  }
}

/** `a` leading to `to` at the same odds. Never spread a move: what it shares would not come along. */
export const redirected = (a: CompiledAction, to: readonly number[], others?: () => readonly number[]): CompiledAction =>
  (others ? new OpenMove(a, to, others) : new Move(a.def, oddsOf(a), to, a.hands));

/** `a` as another action with the same outcomes. */
export const renamed = (a: CompiledAction, def: CompiledAction['def']): CompiledAction => new Move(def, oddsOf(a), a.to, a.hands);

/**
 * Makes moves that share their odds: `n` numbers of `prob` are read, and may be written over afterwards. `took` is told the bytes
 * each set of odds takes the first time it is met.
 */
export function movePool(took?: (bytes: number) => void) {
  const share = oddsPool();
  const known = new Map<Float64Array, Odds[]>();
  return (
    def: CompiledAction['def'], to: readonly number[], prob: Float64Array, n: number, selfProb: number, selfAt: number, hands?: Hands,
  ): CompiledAction => {
    const kept = share(prob, n);
    let same = known.get(kept);
    if (!same) { known.set(kept, same = []); took?.(oddsBytes(n)); }
    let odds = same.find((o) => o.selfProb === selfProb && o.selfAt === selfAt);
    if (!odds) same.push(odds = { prob: kept, selfProb, selfAt });
    return new Move(def, odds, to, hands);
  };
}

/** One stored copy of each set of odds: `share(p, n)` is the first array seen with exactly the first `n` numbers of `p`, in that order. */
export function oddsPool(): (prob: Float64Array, n?: number) => Float64Array {
  const buckets = new Map<number, Float64Array[]>();
  let read: Float64Array | undefined; // the array `halves` looks into: the caller hands over the same one each time
  let halves: Uint32Array = new Uint32Array(0);
  return (prob, n = prob.length) => {
    if (read !== prob) { read = prob; halves = new Uint32Array(prob.buffer, prob.byteOffset, prob.length * 2); }
    let h = n;
    for (let j = 0; j < 2 * n; j += 2) {
      h = Math.imul(h ^ halves[j]!, 16_777_619);
      h = Math.imul(h ^ halves[j + 1]!, 16_777_619) ^ (h >>> 15);
    }
    const bucket = buckets.get(h);
    if (bucket) {
      next: for (const known of bucket) {
        if (known.length !== n) continue;
        for (let j = 0; j < n; j++) if (known[j] !== prob[j]) continue next;
        return known;
      }
    }
    const kept = prob.slice(0, n);
    if (bucket) bucket.push(kept); else buckets.set(h, [kept]);
    return kept;
  };
}

/** The same action, field by field: every field is a plain value but `material`, one object a base. */
function sameAction(a: McAction, b: McAction): boolean {
  if (a === b) return true;
  let fields = 0;
  for (const k in a) { if (a[k as keyof McAction] !== b[k as keyof McAction]) return false; fields++; }
  for (const _ in b) fields--;
  return fields === 0;
}

/** Everything but the outcomes. Compared rather than spelt out: a string for each of a million moves took a second. */
function sameDef(a: CompiledAction['def'], b: CompiledAction['def']): boolean {
  return a.cost === b.cost && a.reroll?.cost === b.reroll?.cost && sameAction(a.action, b.action)
    && (a.aliases?.length ?? 0) === (b.aliases?.length ?? 0) && (a.aliases ?? []).every((x, i) => sameAction(x, b.aliases![i]!));
}

const NO_MOVES: CompiledAction[] = [];

/** Compiles moves against `idxOfState`, which must number every state they lead to (`buildLattice` numbers them all first). */
export function createCompiler(idxOfState: ReadonlyMap<StateKey, number>) {
  const compiled: CompiledAction[][] = [];
  /** What the states and moves kept so far take (markovRoom.ts). */
  let bytes = 0;
  const moveOf = movePool((b) => { bytes += b; });
  const defs = new Map<number, CompiledAction['def'][]>(); // by cost
  // The move being compiled: written over by each.
  const keys: StateKey[] = [];
  let odds = new Float64Array(64);
  let cheapestAction = Infinity;
  let widestOffer = 0; // biggest outcome count among Desecrations, to size the scratch once

  // Every Exalt from one state leads to the same few items at other odds: they share one list, found without asking
  // the table of all states again.
  let near: { readonly keys: readonly StateKey[]; readonly to: readonly number[] }[] = [];
  const sameTo = (n: number): readonly number[] | undefined => {
    next: for (const known of near) {
      if (known.keys.length !== n) continue;
      for (let j = 0; j < n; j++) if (known.keys[j] !== keys[j]) continue next;
      return known.to;
    }
    return undefined;
  };

  /** The move compiled, or the first state it leads to that has no number. */
  const compile = (key: StateKey, def: ActionDef): CompiledAction | StateKey => {
    const isRestart = def.action.currency === 'restart';
    let selfProb = 0;
    let selfAt = -1;
    let n = 0;
    if (def.dist.size > odds.length) odds = new Float64Array(2 * def.dist.size);
    for (const [toKey, p] of def.dist) {
      // The self-loop is hoisted out and divided away — but only for an ordinary action, where
      // "the state did not change" is a fixed probability. Under a hand it is whichever share of
      // the offers the player would keep, which moves with V, so there is nothing constant to hoist.
      if (toKey === key && !def.hands) { selfProb = p; selfAt = n; continue; }
      keys[n] = toKey;
      odds[n++] = p;
    }
    let to: readonly number[] | undefined = sameTo(n);
    if (!to) {
      const found = new Array<number>(n);
      for (let j = 0; j < n; j++) {
        const toIdx = idxOfState.get(keys[j]!);
        if (toIdx === undefined) return keys[j]!;
        found[j] = toIdx;
      }
      near.push({ keys: keys.slice(0, n), to: to = found });
      bytes += listBytes(n);
    }
    if (n > widestOffer && def.hands) widestOffer = n;
    // The cheapest thing the craft can do, restart excluded — it sets both the default tolerance and
    // the factor that repairs the seed. Restart is left out because it is not in phase A, and because
    // a white base is free: a zero would make both meaningless.
    if (!isRestart && def.cost > 0 && def.cost < cheapestAction) cheapestAction = def.cost;
    let priced = defs.get(def.cost);
    if (!priced) defs.set(def.cost, priced = []);
    let kept = priced.find((d) => sameDef(d, def));
    if (!kept) { const { dist: _dist, hands: _hands, ...rest } = def; priced.push(kept = rest); }
    return moveOf(kept, to, odds, n, selfProb, selfAt, def.hands);
  };

  return {
    /** The moves of state `i`, in this order. Says what is wrong if one leads to no state there is. */
    add(i: number, key: StateKey, defs: readonly ActionDef[]): string | undefined {
      const out: CompiledAction[] = [];
      near = [];
      for (const def of defs) {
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
        out.push(c);
      }
      compiled[i] = out.slice(); // no longer than it is: a list that grew keeps room to spare
      bytes += STATE_BYTES + MOVE_BYTES * out.length;
      return undefined;
    },
    /** State `i`'s moves as another lattice of this craft has them, compiled there against the same numbers, before what `add` puts after. */
    adopt(i: number, key: StateKey, moves: readonly CompiledAction[], defs: readonly ActionDef[]): string | undefined {
      const wrong = this.add(i, key, defs);
      if (wrong) return wrong;
      compiled[i] = compiled[i]!.length === 0 ? [...moves] : [...moves, ...compiled[i]!];
      for (const a of moves) {
        if (a.hands && a.to.length > widestOffer) widestOffer = a.to.length;
        if (!a.isRestart && a.cost > 0 && a.cost < cheapestAction) cheapestAction = a.cost;
      }
      return undefined;
    },
    movesOf: (i: number): readonly CompiledAction[] => compiled[i]!,
    /** State `i` is never met: no move is worked out for it. */
    none(i: number): void { compiled[i] = NO_MOVES; },
    bytes: () => bytes,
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
