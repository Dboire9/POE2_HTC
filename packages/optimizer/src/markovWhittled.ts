// The Omen of Whittling in the average cost (TODO 12b): a second pass over a craft already solved without it.
//
// The first pass is today's solve, untouched. This one lays more states over its lattice: the same items, with the level
// BAND of every unwanted modifier remembered (markovLevels.ts), which is what the omen's choice depends on. In those states
// every move of the first pass is offered again, its outcomes split by band, and a Chaos Orb with the omen beside them, at
// each strength the sheet sells. Then the solver runs again from the first plan.
//
// IT CAN ONLY MAKE THE CRAFT CHEAPER. The new solve starts from the old plan, move for move, and improves on it. And a
// banded state that is not built is played as the state without its bands, whose best plan simply never uses the omen: so
// the pass may stop building wherever it likes, and what it answers is still what some plan really costs.
//
// Where the bands do not settle what the omen takes, the plan is costed against the worst it could be: solved, the worst
// picked again at those costs, solved again, until neither moves (`doubts`). Each round can only raise the cost, and where it
// stops no luck with the levels makes the plan dearer. So the cost can be a little high, never low.

import type { ItemState } from '../../engine/src/types.ts';
import { CURRENCY_FLOOR } from '../../engine/src/types.ts';
import { ANCIENT_BONE_FLOOR } from '../../engine/src/probability.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { cheapestEssenceLevel } from './cost.ts';
import { alchemyDraws } from './markovAlchemy.ts';
import type { McAction } from './markovActions.ts';
import type { CompiledAction } from './markovCompile.ts';
import { forEachOutcome, movePool, redirected } from './markovCompile.ts';
import { BANDED_BYTES, MOVE_BYTES, STATE_BYTES, listBytes, overRoom } from './markovRoom.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import type { BuiltLattice, McLattice } from './markovLattice.ts';
import type { Banded, Held, Levels, Removable } from './markovLevels.ts';
import { bandedKey, canonBands, createLevels, readBands } from './markovLevels.ts';
import { ceilingChoices, whittles } from './markovWhittling.ts';
import type { McProblem, Refuse } from './markovProblem.ts';
import type { KnownPlan, McSolved } from './markovSolve.ts';
import { solveLattice } from './markovSolve.ts';
import type { Hands } from './markovBone.ts';
import { splitHands } from './markovBone.ts';
import { markBoneFloor } from '../../engine/src/bone.ts';
import type { McState, StateKey } from './markovState.ts';
import {
  FLAG_NONE, bit, decodeState, encodeState, has, perSideCap, popcount, prefUsed,
  representative, seenKey, sufUsed, flagMarkSide, markRemovals, markSideOf,
} from './markovState.ts';

type Side = 'prefix' | 'suffix';

/** Where a move leads: each state once, in the order first met, and how likely. */
interface Outcomes { forEach(visit: (q: number, state: number) => void): void }

const compiledOf = (def: CompiledAction['def'], out: Outcomes, self: number, moveOf: ReturnType<typeof movePool>): CompiledAction => {
  let selfProb = 0;
  let selfAt = -1;
  const at: number[] = [];
  const prob: number[] = [];
  out.forEach((q, t) => { if (t === self) { selfProb = q; selfAt = at.length; } else { at.push(t); prob.push(q); } });
  return moveOf(def, at, Float64Array.from(prob), prob.length, selfProb, selfAt);
};

/** One move's outcomes added up at a time, in arrays it keeps: a table made for each of a million moves was a fifth of the building. */
function createTally(states: number) {
  const sum = new Float64Array(states);
  const metIn = new Int32Array(states);
  let met: number[] = [];
  let move = 0;
  return {
    /** Forget the last move's: what was read of them has to be kept by whoever read it. */
    begin(): void { move++; met = []; },
    add(state: number, q: number): void {
      if (!(q > 0)) return;
      if (metIn[state] === move) { sum[state]! += q; return; }
      metIn[state] = move;
      sum[state] = q;
      met.push(state);
    },
    has: (state: number): boolean => metIn[state] === move && move > 0,
    states: (): readonly number[] => met,
    forEach(visit: (q: number, state: number) => void): void { for (const t of met) visit(sum[t]!, t); },
  };
}

/** Each state's cheapest move against the values as they stand. */
const greedy = (l: McLattice, valueOf: (a: CompiledAction) => number): Int32Array => Int32Array.from(l.compiled, (acts, i) => {
  if (l.isGoalIdx[i] === 1) return -1;
  let best = Infinity;
  let k = -1;
  acts.forEach((a, j) => { const v = valueOf(a); if (v < best) { best = v; k = j; } });
  return k;
});

/**
 * The most the omen could ever save, state by state: the first pass's lattice with an omen whose removal the player NAMES,
 * any one unwanted modifier (`ceilingChoices`). No real omen beats it, so where it saves nothing no band is worth remembering.
 * Undefined where there is nothing to gain at all, `cut` where the clock or the room ran out first.
 */
export function bestCase(p: McProblem, l: BuiltLattice, solved: McSolved, opts: MarkovOptions, fail: Refuse): BestCase | 'cut' | undefined {
  const omened = whittles(p.prices, opts.policy, p.level);
  if (omened.length === 0) return undefined;
  let bytes = l.bytes;
  const moveOf = movePool((b) => { bytes += b; });
  /** What a Chaos Orb puts on the item a removal left: every state that removal leads from shares the one list. */
  const refills = new Map<string, { readonly to: readonly number[]; readonly odds: Float64Array }>();
  const refill = (mid: StateKey, floor: number) => {
    const name = `${mid}|${floor}`;
    let known = refills.get(name);
    if (known) return known;
    const out = new Map<number, number>();
    const s = decodeState(mid);
    for (const { as, i, p: q } of l.landingsOf(s, floor, undefined, s.rarity, undefined, true)) {
      const to = l.idxOfState.get(p.encode(as === 'present' ? s.present | bit(i) : s.present, as === 'blocked' ? s.blocked | bit(i) : s.blocked,
        as === 'prefix' ? s.jp + 1 : s.jp, as === 'suffix' ? s.js + 1 : s.js, s.flagged, s.rarity))!;
      out.set(to, (out.get(to) ?? 0) + q);
    }
    if (out.size === 0) out.set(l.idxOfState.get(mid)!, 1);
    refills.set(name, known = { to: [...out.keys()], odds: Float64Array.from(out.values()) });
    bytes += listBytes(out.size);
    return known;
  };
  const defs = new Map<string, CompiledAction['def']>();
  /** The omen on `choice`: one description for all the states it is played from. */
  const defOf = (o: (typeof omened)[number], choice: ReturnType<typeof ceilingChoices>[number]['choice']): CompiledAction['def'] => {
    const name = `${o.floor}|${JSON.stringify(choice)}`;
    let def = defs.get(name);
    if (!def) defs.set(name, def = { action: { ...o.action, named: choice } as McAction, cost: o.cost });
    return def;
  };
  /** The move from state `i`, its "nothing changed" taken out of the list where the refill can bring the same item back. */
  const named = (def: CompiledAction['def'], { to, odds }: ReturnType<typeof refill>, i: number): CompiledAction => {
    const self = to.indexOf(i);
    if (self < 0) return moveOf(def, to, odds, odds.length, 0, -1);
    const others = to.filter((_, j) => j !== self);
    bytes += listBytes(others.length);
    return moveOf(def, others, odds.filter((_, j) => j !== self), others.length, odds[self]!, self);
  };
  // An object, so the closure's write is visible to the check below.
  const gains = { any: false };
  const { valueOf } = solved.offers;
  const compiled = l.compiled.map((acts, i) => {
    if (overRoom(opts.room, bytes)) return acts;
    if (l.isGoalIdx[i] === 1 || l.canReach[i] !== 1 || !(solved.V[i]! > omened[0]!.cost)) return acts;
    const s = decodeState(l.allStates[i]!);
    if (s.rarity !== 'rare' || s.forge) return acts;
    const more = ceilingChoices(s, p.list, p.encode).flatMap(({ choice, mid }) => omened.map((o) =>
      named(defOf(o, choice), refill(mid, o.floor), i)));
    gains.any ||= more.some((a) => valueOf(a) < solved.V[i]! * (1 - WORTH));
    if (more.length === 0) return acts;
    bytes += STATE_BYTES + MOVE_BYTES * (acts.length + more.length);
    return [...acts, ...more];
  });
  if (overRoom(opts.room, bytes)) return 'cut';
  refills.clear();
  if (!gains.any) return undefined;
  const lattice: McLattice = { ...l, compiled };
  const best = solveLattice(p, lattice, opts, fail, { moves: greedy(l, valueOf), costs: solved.V });
  if ('answer' in best || best.bound !== 'exact') return 'cut';
  const start = l.idxOfState.get(p.restartKey)!;
  return best.V[start]! < solved.V[start]! * (1 - WORTH)
    ? { cost: best.V[start]!, moves: (i) => compiled[i]!.map((a) => ({ a, least: best.offers.valueOf(a) })) } : undefined;
}
/** A saving smaller than this share of the cost is not worth another plan. */
const WORTH = 2e-3;

export interface BestCase {
  /** What the craft would cost. */
  readonly cost: number;
  /** A state's moves, the named omens after its own, each with the least it could ever cost to finish by. */
  readonly moves: (i: number) => readonly { readonly a: CompiledAction; readonly least: number }[];
}

/** How many banded states may be built. Past it, what is left is played as the first pass plays it. */
export const MAX_BANDED = 150_000;
/**
 * …and how many states the first pass may have for there to be a second at all. A Ring of 224,776 fills 1.5 GB by itself; banded
 * beside them it ran out of memory at 2 GB, and at 4 GB was not laid out in a minute.
 */
const MAX_FIRST = 150_000;

/** How long the building runs before its pace says how long the whole will take, in milliseconds. */
const JUDGED_AFTER = 3_000;

/** `bands` and `most` are for measuring; `deadline` is a time, past which no more states are built. */
export type WhittledOptions = MarkovOptions & { readonly bands?: number; readonly most?: number; readonly deadline?: number };

export interface Whittled {
  /** It ran out of room: some states are played without their bands. */
  readonly full: boolean;
  readonly problem: McProblem;
  readonly lattice: McLattice;
  /** The first plan, in the new lattice's moves: where the solver starts. */
  readonly seed: KnownPlan;
  readonly levels: Levels;
  /** Wherever the bands leave open what the omen takes, take what is worst at these costs. How many moves that changed. */
  readonly worst: (costs: Float64Array) => number;
}

/** The level of a modifier as it sits on a real item. */
const levelOn = (p: McProblem, m: ItemState['prefixes'][number]): number | undefined => {
  const mod = p.data.mods.get(m.modId);
  return (mod?.tiers.find((t) => t.name === m.tierName) ?? mod?.tiers[0])?.ilvl;
};

/** What the omen could take off the item the craft starts from: the levels of what it should keep, and of what it should lose. */
function heldLevels(p: McProblem): Held {
  const keep: number[] = [];
  const lose: number[] = [];
  for (const m of [...p.start.prefixes, ...p.start.suffixes]) {
    const level = levelOn(p, m);
    if (m.fractured === true || level === undefined) continue;
    const i = p.idxOf.get(m.modId);
    (i !== undefined && has(p.s0.present, i) && p.list[i]!.obstacle !== true ? keep : lose).push(level);
  }
  return { keep, lose };
}

/** The unwanted modifiers no roll explains, with their levels: the item's own, and what a remover's essence leaves. */
function oddOnes(p: McProblem, l: BuiltLattice): { readonly on: number | Side; readonly level: number }[] {
  const { data, start, idxOf, siblings: { blocks } } = p;
  const own = ([['prefix', start.prefixes], ['suffix', start.suffixes]] as const).flatMap(([side, mods]) => mods.flatMap((m) => {
    const level = levelOn(p, m);
    return m.fractured === true || level === undefined ? [] : [{ on: idxOf.get(m.modId) ?? blocks.get(m.modId) ?? side, level }];
  }));
  const forced = new Set(l.compiled.flatMap((acts) => acts.flatMap(({ def: { action: a } }) => (a.currency === 'perfect-essence' && (a.remover || a.mark) ? [a.target] : []))));
  return [...own, ...[...forced].map((id) => { const mod = resolveMod(data, id); return { on: mod.type, level: mod.tiers[0]?.ilvl ?? 0 }; })];
}

/** How the levels are cut for this craft: as ever, or with `held` at what the held item should keep (`cutsOf`). */
function levelsFor(p: McProblem, l: BuiltLattice, opts: WhittledOptions, held?: Held): Levels {
  const { data, list, level, pools, siblings, prices } = p;
  return createLevels({
    data, level, pools, list, sameSide: siblings.sameSide, ...(opts.bands ? { maxBands: opts.bands } : {}),
    forcedTier: (i) => {
      const t = list[i]!;
      const mod = representative(t);
      return mod.source === 'essence' ? cheapestEssenceLevel(prices, mod, t.mods[0]!.minIndex, level, opts.policy) : t.mods[0]!.minIndex;
    },
    odd: oddOnes(p, l), ...(held ? { held } : {}),
  });
}

export function whittledLattice(p: McProblem, l: BuiltLattice, solved: McSolved, best: BestCase, opts: WhittledOptions, levels = levelsFor(p, l, opts)): Whittled | undefined {
  const omened = whittles(p.prices, opts.policy, p.level);
  if (omened.length === 0) return undefined;
  const { data, list, siblings, classes, side, limits } = p;
  const n = list.length;
  const { V, offers: { valueOf } } = solved;

  const RARITIES = { normal: 0, magic: 1, rare: 2 } as const;

  // ── Naming an item ──────────────────────────────────────────────────────────────────────────────
  const canon = (x: Banded): Banded => canonBands(x, classes);
  const sum = (xs: readonly number[]): number => { let t = 0; for (const x of xs) t += x; return t; };
  const stateOf = (x: Banded): McState => ({ present: x.present, blocked: x.blocked, jp: sum(x.jp), js: sum(x.js), flagged: x.flagged, rarity: x.rarity });
  /** The first pass's name for it. */
  const plainKey = (x: Banded): StateKey => encodeState(x.present, x.blocked, sum(x.jp), sum(x.js), x.flagged, x.rarity);

  // ── The states ──────────────────────────────────────────────────────────────────────────────────
  const allStates: StateKey[] = [...l.allStates];
  const idxOfState = new Map(l.idxOfState);
  const compiled: CompiledAction[][] = [...l.compiled];
  let full = false;
  const base: number[] = []; // by new state: the first pass's state it refines
  const most = opts.most ?? MAX_BANDED;
  const known = new Set<number>(); // states of the first pass already given their banded moves
  /**
   * An item, once: every move that leads to it, from wherever, finds the same one, with where its own next modifiers lead
   * already worked out. Naming them afresh for each move was most of the building.
   */
  interface Node {
    readonly x: Banded;
    readonly s: McState;
    readonly key: StateKey;
    /** The state it is played in, once asked. */
    at: number;
    /** By place, band and rarity: the item with one more modifier there. */
    readonly adds: (Node | undefined)[];
    offs?: readonly { readonly left: Node; readonly p: number }[];
    /** What can come off it, with the item each leaves. */
    groups?: readonly Removable[];
    lefts?: Map<Banded, Node>;
    /** By level floor: where a Chaos Orb's add leads from it. */
    fills?: Fill[];
  }
  interface Fill { readonly floor: number; readonly at: readonly number[]; readonly p: readonly number[] }
  const nodes = new Map<number, Map<number, Node>>(); // by what is on it, then by the bands of that
  const items: { readonly i: number; readonly plain: number; readonly node: Node }[] = [];
  const nodeOf = (raw: Banded): Node => {
    const x = canon(raw);
    // Numbers, not the names the states go by: spelling one out for each time an item is met was as much work again.
    const plain = ((((x.present * 2 ** n + x.blocked) * 8 + sum(x.jp)) * 8 + sum(x.js)) * 32 + x.flagged + 8) * 4 + RARITIES[x.rarity];
    let alike = nodes.get(plain);
    if (!alike) nodes.set(plain, alike = new Map<number, Node>());
    const { at, p: jp, s: js } = levels.tagOf(x);
    const bands = (at * 4096 + jp) * 4096 + js;
    let node = alike.get(bands);
    if (!node) alike.set(bands, node = { x, s: stateOf(x), key: plainKey(x), at: -1, adds: [] });
    return node;
  };
  const place = (node: Node): number => (node.at >= 0 ? node.at : (node.at = placeNew(node)));
  /**
   * The moves of a first-pass state that could be worth playing: a move that costs more in its best case than the first plan
   * does already is no move of any better plan. Where only starting over is left, the bands say nothing.
   */
  const judged: { readonly keep: readonly number[]; readonly omens: readonly boolean[]; readonly goesOn: boolean }[] = [];
  const worth = (plain: number): (typeof judged)[number] => {
    if (judged[plain]) return judged[plain];
    const own = l.compiled[plain]!.length;
    const keep: number[] = [];
    const omens = omened.map(() => false);
    let goesOn = false;
    let lowest = Infinity;
    best.moves(plain).forEach(({ a, least }, k) => {
      lowest = Math.min(lowest, least);
      if (least > V[plain]! * (1 + 1e-9)) return;
      if (k < own) keep.push(k);
      else omens[(k - own) % omened.length] = true;
      goesOn ||= !a.isRestart;
    });
    // Playing the first plan from here on costs at most this share more than the best there could be, once and not per state.
    goesOn &&= lowest < V[plain]! * (1 - WORTH / 2);
    return judged[plain] = { keep, omens, goesOn };
  };
  /** The state an item is played in: its own with its bands, built now if there is room, or the first pass's. */
  const placeNew = (node: Node): number => {
    const { x, key } = node;
    const plain = l.idxOfState.get(key)!;
    // A finished item needs no memory, nor one no plan finishes from, nor one cheaper to finish than one omen.
    if (l.isGoalIdx[plain] === 1 || l.canReach[plain] !== 1) return plain;
    if (levels.isPlain(x)) {
      if (!known.has(plain)) { known.add(plain); items.push({ i: plain, plain, node }); }
      return plain;
    }
    if (!worth(plain).goesOn) return plain;
    const own = seenKey(key, levels.tagOf(x));
    const at = idxOfState.get(own);
    if (at !== undefined) return at;
    if (base.length >= most) { full = true; return plain; }
    const i = allStates.length;
    allStates.push(own);
    idxOfState.set(own, i);
    base.push(plain);
    items.push({ i, plain, node });
    return i;
  };

  // ── The moves ───────────────────────────────────────────────────────────────────────────────────
  // One move at a time: `fresh` starts the next, and nothing reads the one before it any more.
  const tally = createTally(l.N + most);
  const fresh = (): typeof tally => { tally.begin(); return tally; };
  const to = (out: typeof tally, i: number, q: number): void => { out.add(i, q); };
  type Boost = { readonly tag: string; readonly times: number };
  const K = levels.bands;
  /** `from` with one more modifier: at position `i`, wanted or in the way, or junk on a side, in band `k`. */
  const withOne = (from: Node, as: 'present' | 'blocked' | Side, i: number, k: number, into: McState['rarity']): Node => {
    const where = as === 'present' ? i : as === 'blocked' ? n + i : as === 'prefix' ? 2 * n : 2 * n + 1;
    const slot = (where * K + k) * 3 + RARITIES[into];
    return from.adds[slot] ??= nodeOf({
      ...(as === 'present' ? levels.onPresent(from.x, i, k) : as === 'blocked' ? levels.onBlocked(from.x, i, k) : levels.onJunk(from.x, as, k)), rarity: into,
    });
  };
  /** One modifier added, wherever it can land and whatever band it lands in. */
  const added = (from: Node, floor: number, only: Side | undefined, into: McState['rarity'], catalyst: Extract<McAction, { currency: 'exalt' }>['catalyst'], visit: (y: Node, q: number) => void, refill = false): boolean => {
    const boost: Boost | undefined = catalyst === undefined ? undefined : { tag: catalyst, times: p.catalysts!.times };
    let any = false;
    for (const { as, i, p: q } of l.landingsOf(from.s, floor, only, into, catalyst, refill)) {
      any = true;
      if (as === 'present' && !levels.tracked[i]) { visit(withOne(from, as, i, 0, into), q); continue; }
      const split = as === 'present' ? levels.obstacleShares(i, floor, boost) : as === 'blocked' ? levels.blockedShares(i, floor, boost) : levels.junkShares(as, floor, boost);
      for (let k = 0; k < split.length; k++) if (split[k]! > 0) visit(withOne(from, as, i, k, into), q * split[k]!);
    }
    return any;
  };
  /** A Chaos Orb's add on what a removal left; where nothing can roll, the removal stands alone. */
  const refill = (out: typeof tally, left: Node, q: number, floor: number): void => {
    if (!added(left, floor, undefined, left.x.rarity, undefined, (y, r) => { to(out, place(y), q * r); }, true)) to(out, place(left), q);
  };
  const fillOf = (left: Node, floor: number): Fill => {
    left.fills ??= [];
    let fill = left.fills.find((f) => f.floor === floor);
    if (!fill) {
      const out = fresh();
      refill(out, left, 1, floor);
      const p: number[] = [];
      out.forEach((q) => { p.push(q); });
      left.fills.push(fill = { floor, at: out.states(), p });
    }
    return fill;
  };
  const named = (offs: readonly { readonly left: Banded; readonly p: number }[]): { readonly left: Node; readonly p: number }[] => offs.map((o) => ({ left: nodeOf(o.left), p: o.p }));
  /** …of what comes off `from`, whichever way it is chosen: the items left are the same, so each is looked for once. */
  const without = (from: Node, offs: readonly { readonly left: Banded; readonly p: number }[]): { readonly left: Node; readonly p: number }[] => {
    const lefts = from.lefts ??= new Map<Banded, Node>();
    return offs.map((o) => { let left = lefts.get(o.left); if (!left) lefts.set(o.left, left = nodeOf(o.left)); return { left, p: o.p }; });
  };
  const groupsOf = (from: Node): readonly Removable[] => from.groups ??= levels.removable(from.x);
  const offAny = (from: Node): readonly { readonly left: Node; readonly p: number }[] => from.offs ??= without(from, levels.offAtRandom(from.x, undefined, groupsOf(from)));
  const sideFull = (x: Banded, sd: Side): boolean => (sd === 'prefix' ? prefUsed(stateOf(x), side) >= perSideCap(x.rarity, 'prefix', limits)
    : sufUsed(stateOf(x), side) >= perSideCap(x.rarity, 'suffix', limits));
  let alchemised: readonly (readonly [Node, number])[] | undefined;

  /**
   * Where one outcome of the first pass's move sits here: `from` with what that outcome says was added, in band `bandHere`, or
   * in `at` where it is a position's.
   */
  const placed = (from: Banded, t: McState, bandHere: number, at?: number): Banded => {
    let y: Banded = { ...from, rarity: t.rarity };
    for (let i = 0; i < n; i++) {
      if (has(t.present, i) && !has(from.present, i)) y = levels.onPresent(y, i, at ?? Math.max(bandHere, levels.lowestBand(i)));
      if (has(t.blocked, i) && !has(from.blocked, i)) y = levels.onBlocked(y, i, at ?? bandHere);
    }
    for (const sd of ['prefix', 'suffix'] as const) {
      if ((sd === 'prefix' ? t.jp : t.js) > sum(sd === 'prefix' ? from.jp : from.js)) y = levels.onJunk(y, sd, bandHere);
    }
    return { ...y, flagged: t.flagged };
  };

  /** The outcomes of a first-pass move from a banded item, or undefined to keep them unbanded. */
  const lift = (from: Node, plain: number, a: CompiledAction): Outcomes | undefined => {
    const act = a.def.action;
    const { x } = from;
    const out = fresh();
    switch (act.currency) {
      case 'transmute': case 'augment': case 'regal': case 'exalt': {
        const into = act.currency === 'regal' || act.currency === 'exalt' ? 'rare' : 'magic';
        const exalt = act.currency === 'exalt' ? act : undefined;
        added(from, CURRENCY_FLOOR[act.currency][act.strength], exalt?.side, into, exalt?.catalyst, (y, q) => { to(out, place(y), q); });
        return out;
      }
      case 'annul': {
        if (act.light) { const left = levels.offFlagged(x); if (left) to(out, place(nodeOf(left)), 1); return out; }
        for (const { left, p: q } of act.side ? named(levels.offAtRandom(x, act.side)) : offAny(from)) to(out, place(left), q);
        return out;
      }
      case 'chaos': {
        for (const { left, p: q } of act.side ? named(levels.offAtRandom(x, act.side)) : offAny(from)) refill(out, left, q, 0);
        return out;
      }
      case 'alchemy': {
        alchemised ??= alchemyDraws<Node>(
          nodeOf({ ...x, present: 0, blocked: 0, flagged: FLAG_NONE, rarity: 'rare', at: x.at.map(() => 0), jp: x.jp.map(() => 0), js: x.js.map(() => 0), boned: undefined }),
          (y, visit) => added(y, 0, undefined, 'rare', undefined, visit));
        for (const [y, q] of alchemised) to(out, place(y), q);
        return out;
      }
      case 'essence': {
        const lvl = resolveMod(data, act.target).tiers[act.tierIndex]?.ilvl ?? 0;
        forEachOutcome(a, plain, (t, q) => { to(out, place(nodeOf(placed(x, decodeState(allStates[t]!), levels.bandOf(lvl)))), q); });
        return out;
      }
      case 'perfect-essence': {
        const mod = resolveMod(data, act.target);
        const mine = levels.bandOf(mod.tiers[0]?.ilvl ?? 0);
        if (act.remover) { const left = levels.offFlagged(x); if (left) to(out, place(nodeOf({ ...levels.onJunk(left, mod.type, mine), flagged: decodeState(allStates[a.to[0]!]!).flagged })), 1); return out; }
        if (act.mark) {
          const ways = markRemovals((sd) => !sideFull(x, sd), act.side).map((w) => ({ sd: w.sd, offs: named(levels.offAtRandom(x, w.from)) })).filter((w) => w.offs.length > 0);
          for (const { sd, offs } of ways) for (const { left, p: q } of offs) {
            to(out, place(nodeOf({ ...levels.onJunk(left.x, sd, mine), flagged: flagMarkSide(sd), boned: undefined })), q / ways.length);
          }
          return out;
        }
        const full = sideFull(x, mod.type);
        const offs = named(levels.offAtRandom(x, full ? mod.type : act.side));
        const mids = offs.map(({ left, p: q }) => ({ left: left.x, q, s: left.s }));
        forEachOutcome(a, plain, (t, q) => {
          const s = decodeState(allStates[t]!);
          const from = mids.filter((m) => m.s.blocked === s.blocked && m.s.jp === s.jp && m.s.js === s.js && m.s.flagged === s.flagged
            && (m.s.present & s.present) === m.s.present && popcount(s.present ^ m.s.present) === 1);
          const all = from.reduce((w, m) => w + m.q, 0);
          if (all === 0) { to(out, offs.length === 0 ? place(nodeOf(placed(x, s, mine))) : t, q); return; }
          for (const m of from) to(out, place(nodeOf(placed(m.left, s, mine))), (q * m.q) / all);
        });
        return out;
      }
      default:
        return undefined;
    }
  };

  /**
   * A bone's outcomes, place for place, since its hands name places. A modifier it fills or blocks a position with is an
   * ordinary one at any level or a desecrated one, and the place cannot say which: every state it could be, for the worst of
   * them to be played (`worst`). An unwanted one that can only be ordinary is told apart by band, like any roll (`split`).
   */
  const bonePlaces = (x: Banded, a: CompiledAction): { readonly a: CompiledAction; readonly ways: readonly (readonly number[])[] } | undefined => {
    const act = a.def.action;
    if (act.currency !== 'desecrate') return undefined;
    const full = act.side ? sideFull(x, act.side) : sideFull(x, 'prefix') && sideFull(x, 'suffix');
    let onto = x;
    if (act.marked) onto = levels.offMark(x, levels.bandOf(p.data.mods.get(p.mark!.id)?.tiers[0]?.ilvl ?? 0));
    else if (full) {
      const offs = levels.offAtRandom(x, act.side);
      if (offs.length !== 1) return undefined; // which one goes is not certain here: the first pass's outcomes stand
      onto = offs[0]!.left;
    }
    onto = canon(onto);
    const from = onto;
    const floor = act.marked ? markBoneFloor(p.level) : act.ancient ? ANCIENT_BONE_FLOOR : 0;
    const parts: Parts[] = [];
    const ways = a.to.map((t, j) => {
      const s = decodeState(allStates[t]!);
      const sd = s.jp > sum(from.jp) ? 'prefix' : s.js > sum(from.js) ? 'suffix' : undefined;
      const shares = sd && levels.boneShares(sd, floor);
      if (shares) {
        const into = new Map<number, number>(); // bands may share a state, where they are not worth telling apart
        shares.forEach((q, k) => { if (q > 0) { const at = place(nodeOf({ ...placed(from, s, k), boned: k })); into.set(at, (into.get(at) ?? 0) + q); } });
        if (into.size > 1) parts.push({ at: j, shares: [...into.values()], states: [...into.keys()] });
        return [into.keys().next().value!];
      }
      const [filled, blocked] = [s.present & ~from.present, s.blocked & ~from.blocked];
      const bands = (filled | blocked) === 0 ? [undefined]
        : levels.boneBands(31 - Math.clz32(filled | blocked), filled !== 0 ? 'present' : 'blocked', floor, act.boss !== undefined);
      return [...new Set(bands.map((k) => place(nodeOf(placed(from, s, levels.carvedBand, k)))))];
    });
    if (parts.length === 0) return { a, ways };
    const apart = split(a, parts);
    return { a: apart, ways: [...ways, ...parts.flatMap(({ states }) => states.slice(1).map((t) => [t]))] };
  };
  /** Places to be told apart: which, how likely each part is, and the state it leads to. */
  interface Parts { readonly at: number; readonly shares: readonly number[]; readonly states: readonly number[] }
  const splits = new Map<Hands, Map<string, Hands>>();
  let widest = l.widestOffer;
  /** The bone `a` with those places in parts: the first where it was, the others after all the rest. */
  const split = (a: CompiledAction, parts: readonly Parts[]): CompiledAction => {
    const prob = [...a.prob];
    const cut = parts.map(({ at, shares }) => {
      const whole = prob[at]!;
      return { at, parts: shares.map((q, j) => {
        if (j === 0) { prob[at] = whole * q; return [at, q] as const; }
        return [prob.push(whole * q) - 1, q] as const;
      }) };
    });
    let same = splits.get(a.hands!);
    if (!same) splits.set(a.hands!, same = new Map<string, Hands>());
    const id = JSON.stringify(cut);
    let hands = same.get(id);
    if (!hands) same.set(id, hands = cut.reduce((h, c) => splitHands(h, c.at, c.parts), a.hands!));
    widest = Math.max(widest, prob.length);
    return moveOf(a.def, prob.map((_, j) => a.to[j] ?? -1), Float64Array.from(prob), prob.length, 0, -1, hands);
  };

  const moveOf = movePool();
  const build = (def: CompiledAction['def'], out: Outcomes, self: number): CompiledAction => compiledOf(def, out, self, moveOf);

  const chaosDefs = omened.map((o): CompiledAction['def'] => ({ action: o.action, cost: o.cost }));
  const erasing = (['prefix', 'suffix'] as const).map((sd) => {
    const sided = whittles(p.prices, opts.policy, p.level, sd);
    return { side: sd, defs: omened.map((o) => sided.find((s) => s.floor === o.floor)).map((s) => s && { action: s.action, cost: s.cost }) };
  }).filter((e) => e.defs.some((d) => d !== undefined));
  /** Where the craft starts, and starts over: with its bands known, the start is a state of its own. */
  const s0 = readBands(levels.info, data, p.s0, p.start, p.idxOf, siblings.blocks);
  const from = l.idxOfState.get(p.restartKey)!;
  const start = s0 ? place(nodeOf(s0)) : from;
  const redo = (a: CompiledAction): CompiledAction => (a.isRestart ? redirected(a, a.to.map((t) => (t === from ? start : t))) : a);
  const again: CompiledAction[][] = compiled.map((acts) => (start === from ? acts : acts.map(redo)));

  /** A whittle, with every way the bands say it could go: which one is played is settled between solves. */
  interface Doubt { readonly i: number; readonly k: number; readonly def: CompiledAction['def']; readonly ways: readonly (readonly { readonly fill: Fill; readonly p: number }[])[]; way: number }
  const doubts: Doubt[] = [];
  const play = (d: Doubt, way: number): CompiledAction => {
    d.way = way;
    const out = fresh();
    for (const { fill, p: q } of d.ways[way]!) fill.at.forEach((t, j) => { to(out, t, q * fill.p[j]!); });
    const a = build(d.def, out, d.i);
    return d.ways.length < 2 ? a
      : redirected(a, a.to, () => [...new Set(d.ways.flatMap((w) => w.flatMap(({ fill }) => fill.at)))].filter((t) => t !== d.i && !a.to.includes(t)));
  };
  /** A bone whose places leave a level open, the same way. */
  interface BoneDoubt { readonly i: number; readonly k: number; readonly ways: readonly (readonly number[])[]; readonly now: number[] }
  const boneDoubts: BoneDoubt[] = [];
  const dealt = (a: CompiledAction, d: Pick<BoneDoubt, 'ways' | 'now'>): CompiledAction => redirected(a, [...d.now],
    d.ways.some((w) => w.length > 1) ? () => [...new Set(d.ways.flat())].filter((t) => !d.now.includes(t)) : undefined);
  const worst = (costs: Float64Array): number => {
    const known = new Map<Fill, number>();
    const costOf = (f: Fill): number => {
      let v = known.get(f);
      if (v === undefined) known.set(f, v = f.at.reduce((t, s, j) => t + f.p[j]! * costs[s]!, 0));
      return v;
    };
    let changed = 0;
    for (const d of doubts) {
      const v = d.ways.map((w) => w.reduce((t, { fill, p: q }) => t + q * costOf(fill), 0));
      const now = v[d.way]!;
      const most = v.reduce((a, b) => Math.max(a, b), now);
      if (!(most > now * (1 + 1e-9))) continue;
      changed++;
      again[d.i]![d.k] = play(d, v.indexOf(most));
    }
    for (const d of boneDoubts) {
      const dearest = d.ways.map((w, j) => w.reduce((at, t) => (costs[t]! > costs[at]! * (1 + 1e-9) ? t : at), d.now[j]!));
      if (dearest.every((t, j) => t === d.now[j])) continue;
      changed++;
      d.now.splice(0, d.now.length, ...dearest);
      again[d.i]![d.k] = dealt(again[d.i]![d.k]!, d);
    }
    return changed;
  };

  const first = greedy(l, valueOf);
  const seed: number[] = [...first];

  const since = Date.now();
  /** Past its time; or sure to be, at this pace, with only the items met so far: the rest is not waited for. */
  const late = (done: number, deadline: number): boolean => {
    const now = Date.now();
    return now > deadline || (done > 0 && now - since > JUDGED_AFTER && ((now - since) / done) * items.length > (deadline - since) * 1.25);
  };
  for (let q = 0; q < items.length; q++) {
    if (opts.deadline !== undefined && q % 256 === 0 && late(q, opts.deadline)) return undefined;
    const { i, plain, node } = items[q]!;
    const { x } = node;
    const { keep, omens } = worth(plain);
    const acts = keep.map((k) => l.compiled[plain]![k]!).map((a, k): CompiledAction => {
      if (a.isRestart) return build(a.def, new Map([[start, 1]]), i);
      const bone = bonePlaces(x, a);
      if (bone) {
        const { ways } = bone;
        const d: BoneDoubt = { i, k, ways, now: ways.map((w) => w[0]!) };
        if (ways.some((w) => w.length > 1)) boneDoubts.push(d);
        return dealt(bone.a, d);
      }
      const out = lift(node, plain, a);
      if (out) return build(a.def, out, i);
      if (a.hands) return a;
      // Unbanded outcomes: the move's own, whose "nothing changed" is the first pass's state, not this one.
      const kept = fresh();
      forEachOutcome(a, plain, (t, r) => { to(kept, t, r); });
      return build(a.def, kept, i);
    });
    if (x.rarity === 'rare' && markSideOf(x) === undefined) {
      const whittle = (groups: readonly Removable[], defs: readonly (CompiledAction['def'] | undefined)[]): void => {
        if (groups.length === 0) return;
        const lowest = levels.offLowest(x, groups).map((way) => without(node, way));
        omened.forEach((o, k) => {
          if (!omens[k] || defs[k] === undefined) return;
          const d: Doubt = { i, k: acts.length, def: defs[k], ways: lowest.map((w) => w.map(({ left, p: r }) => ({ fill: fillOf(left, o.floor), p: r }))), way: 0 };
          if (d.ways.length > 1) doubts.push(d);
          acts.push(play(d, 0));
        });
      };
      const groups = groupsOf(node);
      whittle(groups, chaosDefs);
      // An Omen of Erasure beside it: that side's lowest. Nothing new where the other side could not have held the lowest.
      for (const { side: sd, defs } of erasing) {
        const ceiling = Math.min(...groups.map((g) => g.dist.levels.at(-1)!));
        if (groups.some((g) => g.side !== sd && g.dist.levels[0]! <= ceiling)) whittle(groups.filter((g) => g.side === sd), defs);
      }
    }
    delete node.groups; // its own moves are built: only what leads to it is asked for again
    delete node.lefts;
    again[i] = acts;
    seed[i] = keep.indexOf(first[plain]!);
  }

  // ── The lattice, longer ─────────────────────────────────────────────────────────────────────────
  const N = allStates.length;
  const grown = <T extends Uint8Array | Float64Array>(out: T, a: T): T => {
    out.set(a);
    base.forEach((b, j) => { out[l.N + j] = a[b]!; });
    return out;
  };
  const lattice: McLattice = {
    ...l, allStates, idxOfState, N, compiled: again, widestOffer: widest,
    isGoalIdx: grown(new Uint8Array(N), l.isGoalIdx), finishCost: grown(new Float64Array(N), l.finishCost),
    canReach: grown(new Uint8Array(N), l.canReach), canReachPushForward: grown(new Uint8Array(N), l.canReachPushForward),
  };
  const costs = grown(new Float64Array(N), V);
  worst(costs);
  return { full, problem: { ...p, restartKey: allStates[start]! }, lattice, seed: { moves: Int32Array.from(seed), costs }, levels, worst };
}

/** The name the second pass gives a real item, where it built that state; undefined where it did not. */
export function whittledKeyOf(w: Whittled): (s: McState, item: ItemState) => StateKey | undefined {
  const { levels: { info }, lattice, problem: { data, classes, idxOf, siblings } } = w;
  return (s, item) => {
    const key = bandedKey(info, classes, data, s, item, idxOf, siblings.blocks);
    return key !== undefined && lattice.idxOfState.has(key) ? key : undefined;
  };
}

/**
 * The craft again, with the omen in play. `none`: it saves nothing worth having. `untried`: the clock, or the room for states,
 * ran out before that was settled and nothing cheaper had turned up. Either way the first answer stands, exact but for the
 * omen; only the second has to say so.
 */
export type SecondPass = { readonly kind: 'none' | 'untried' } | { readonly kind: 'plan'; readonly w: Whittled; readonly solved: McSolved; readonly atBest: number };

export function secondPass(p: McProblem, l: BuiltLattice, solved: McSolved, opts: MarkovOptions, fail: Refuse): SecondPass {
  if (opts.whittling !== true || whittles(p.prices, opts.policy, p.level).length === 0) return { kind: 'none' };
  const got = opts.solver === 'policy' && !opts.iterativeEval && solved.bound === 'exact' ? pass(p, l, solved, opts, fail) : { kind: 'none' as const };
  opts.onProgress?.({ phase: 'omen', done: 1000, total: 1000 });
  return got;
}

function pass(p: McProblem, l: BuiltLattice, solved: McSolved, opts: WhittledOptions, fail: Refuse): SecondPass {
  const clock = opts.whittlingMillis ?? opts.maxMillis;
  const deadline = clock === undefined ? undefined : Date.now() + clock;
  const best = bestCase(p, l, solved, slice(opts, deadline, 0, 200), fail);
  if (best === undefined) return { kind: 'none' };
  if (best === 'cut' || l.N > MAX_FIRST) return { kind: 'untried' };
  const levels = levelsFor(p, l, opts);
  const byItem = levelsFor(p, l, opts, heldLevels(p));
  // Beside the first pass's states, in what is left of the room.
  const most = Math.min(opts.most ?? MAX_BANDED, opts.room === undefined ? Infinity : Math.floor((opts.room - l.bytes) / BANDED_BYTES));
  if (most <= 0) return { kind: 'untried' };
  if (byItem.info.cuts.join() === levels.info.cuts.join()) return tried(p, l, solved, best, levels, opts, fail, { deadline, most, bar: [200, 1000] });
  // A held item whose own levels ask for another cut: both, and the cheaper of the two. The new cut tells more apart, so it
  // builds more states and needs longer. Neither cut is always the better one, so the usual one is never given up for it.
  const usual = tried(p, l, solved, best, levels, opts, fail, { deadline, most, bar: [200, 500] });
  const room = most - (usual.kind === 'plan' ? usual.w.lattice.N - l.N : 0);
  const own = tried(p, l, solved, best, byItem, opts, fail, { deadline: clock === undefined ? undefined : Date.now() + 2 * clock, most: room, bar: [500, 1000] });
  if (own.kind !== 'plan') return usual.kind === 'plan' ? usual : own;
  return usual.kind === 'plan' && !(startCost(own) < startCost(usual)) ? usual : own;
}

/** What the craft costs by a plan with the omen. */
const startCost = ({ w, solved }: Extract<SecondPass, { kind: 'plan' }>): number => solved.V[w.lattice.idxOfState.get(w.problem.restartKey)!]!;

/** The options for one step of the pass: what is left of its clock, and its slice of the bar. */
function slice(opts: MarkovOptions, deadline: number | undefined, lo: number, hi: number): MarkovOptions {
  const { replay: _replay, onProgress, seedFrom: _seedFrom, ...same } = opts;
  return {
    ...same,
    ...(deadline === undefined ? {} : { maxMillis: Math.max(1, deadline - Date.now()) }),
    ...(onProgress ? { onProgress: (e) => { onProgress({ phase: 'omen', done: Math.round(lo + ((hi - lo) * e.done) / Math.max(1, e.total)), total: 1000 }); } } : {}),
  };
}

/** The pass with the levels cut one way. */
function tried(
  p: McProblem, l: BuiltLattice, solved: McSolved, best: BestCase, levels: Levels, opts: MarkovOptions, fail: Refuse,
  { deadline, most, bar: [lo, hi] }: { readonly deadline: number | undefined; readonly most: number; readonly bar: readonly [number, number] },
): SecondPass {
  const { replay: _replay, onProgress: _onProgress, seedFrom: _seedFrom, ...same } = opts;
  const w = whittledLattice(p, l, solved, best, { ...same, most, ...(deadline === undefined ? {} : { deadline }) }, levels);
  if (!w) return { kind: 'untried' };
  let { seed } = w;
  let second: ReturnType<typeof solveLattice>;
  for (let from = lo + (hi - lo) / 4; ; from += (hi - from) / 2) {
    second = solveLattice(w.problem, w.lattice, slice(opts, deadline, from, from + (hi - from) / 2), fail, seed);
    if ('answer' in second) return { kind: 'untried' };
    const next: KnownPlan = { moves: greedy(w.lattice, second.offers.valueOf), costs: second.V };
    if (w.worst(second.V) === 0) break;
    // Out of time with the worst still moving: this plan could turn out dearer than its cost says.
    if (second.bound !== 'exact') return { kind: 'untried' };
    seed = next;
  }
  const was = solved.V[l.idxOfState.get(p.restartKey)!]!;
  const is = second.V[w.lattice.idxOfState.get(w.problem.restartKey)!]!;
  const settled = second.bound === 'exact' && !w.full;
  // Next to nothing: not worth sending a player after the omen for.
  if (!(is < was * (1 - WORTH))) return { kind: settled ? 'none' : 'untried' };
  // Stopped part-way down, or short of room: still what a plan costs, but not the least one could.
  return { kind: 'plan', w, atBest: best.cost, solved: settled ? second : { ...second, converged: false, bound: 'upper' } };
}

export const isWhittledMove = (a: McAction): boolean => a.currency === 'chaos' && a.whittling === true;
