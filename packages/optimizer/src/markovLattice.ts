// The true-cost solve, phase 2 of 4: the LATTICE. Every state the craft can occupy, which of them finish
// it, every action from each with its outcomes compiled to dense arrays, and which states can reach a goal
// at all. Split out of markovFromItem.ts unchanged (2026-11-12); see that file's header.

import { bossOmenAllowed, forgemarkMaterialFor } from '../../engine/src/probability.ts';
import type { ActionDef } from './markovActions.ts';
import { createActionSpace } from './markovActions.ts';
import type { ForgeTag, McRarity, McState, StateKey } from './markovState.ts';
import { BRICK_KEY, FLAG_NONE, bit, decodeState, enumerateStates, forgedKey, has, markSideOf, popcount } from './markovState.ts';
import { createForgemark, loopSides } from './markovForgemark.ts';
import { fractureActions } from './markovFracture.ts';
import type { CompiledAction } from './markovCompile.ts';
import { createCompiler } from './markovCompile.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import type { McProblem, Refuse } from './markovProblem.ts';
import { removerSideOf } from './removerPick.ts';
import { OUT_OF_ROOM, STATE_BYTES, overRoom } from './markovRoom.ts';

/** How often the O(states) loops report. Frequent enough to animate, rare enough to cost nothing. */
const PROGRESS_STRIDE = 64;

/** How long a building runs before its pace says how long the whole will take, in milliseconds. */
const JUDGED_AFTER = 10_000;

/** A craft of more states than this has only those its item can turn into built. A smaller one is laid out whole, in a second or two. */
const WHOLE_BELOW = 20_000;

/** The share of the building that finding the forged classes takes, where there are any: about a tenth on a six-modifier Amulet. */
const FORGING_SHARE = 0.1;

/** The craft already built without locks (markovFromItem.ts): its moves are taken over, and `fits` says whether this many states are worth building. */
export interface WithoutLocks { readonly lattice: BuiltLattice; readonly fits: (states: number) => boolean }

export function buildLattice(p: McProblem, opts: MarkovOptions, fail: Refuse, free?: WithoutLocks) {
  const {
    data, start, prices, level, limits, spare, pools, list, n, siblings, desecratedBit, conflicts, side,
    fillCostOf, encode, isGoal, onlyCanonical, restartKey, desecratable, forgemarkGrades, fracturing, exaltPrice, remover, mark, fillers, catalysts,
  } = p;
  const spaceParams = {
    data, prices, level, pools, list, side, desecratable, limits, siblings,
    ...(remover ? { remover } : {}),
    ...(mark ? { mark } : {}),
    ...(catalysts ? { catalysts: { ...catalysts, slotMasks: p.goalMasks } } : {}),
    ...(fillers ? { fillers } : {}),
    junkFamilies: opts.junkFamilies !== false,
    fullSideRules: opts.fullSideRules !== false,
    alchemy: ![...start.prefixes, ...start.suffixes].some((m) => m.fractured),
    bossTargetable: bossOmenAllowed(start.base.category),
    ...(opts.policy ? { policy: opts.policy } : {}),
    ...(opts.restartCost === undefined
      ? {}
      : { restart: { cost: opts.restartCost, dist: new Map([[restartKey, 1]]) } }),
  };
  const { actionsOf, rolls, landingsOf } = createActionSpace({ ...spaceParams, encode });
  // Only enumerate the rarities the craft can actually occupy. A from-item craft is Rare throughout,
  // so it keeps exactly the state space (and solve time) it had before rarity existed; a craft that
  // starts lower has to carry the rungs it climbs through.
  const rarities: McRarity[] = start.rarity === 'rare' ? ['rare']
    : start.rarity === 'magic' ? ['magic', 'rare']
    : ['normal', 'magic', 'rare'];
  /** Where the loop's Alloy has to be told from other junk, with this locked in (`removerSideOf`, as the moves ask it). */
  const alloysWith = (tag: ForgeTag, lim: typeof limits) => {
    if (!mark?.buy || !remover || opts.fullSideRules === false) return undefined;
    const locked = list.reduce((m, t, i) => (t.fractured ? m | bit(i) : m), tag.fp);
    const on = removerSideOf(remover, lim, (sd) => list.filter((t, i) => t.type === sd && has(locked, i)).length);
    return on && { on, locked };
  };
  const allStates = enumerateStates(n, side, desecratable, rarities, conflicts, onlyCanonical, limits, mark !== undefined,
    alloysWith({ fp: 0, fjp: 0, fjs: 0 }, limits));
  const unforgedCount = allStates.length;

  /*
   * The goal states — found by TESTING the lattice, not by naming keys.
   *
   * This used to construct `present === (1<<n)-1` directly and add one key per value of the flag axis
   * (a finished item is finished whether or not a Desecration placed one of its mods; keying only
   * FLAG_NONE once left bone-ending crafts with no terminal to work back from, and VI ground through
   * its whole budget on a problem with no fixed point).
   *
   * Naming keys cannot express slot alternatives. With `slot 3 = {Cold, Lightning, Chaos}` the state
   * holding all three has four prefixes, so `enumerateStates` never emits it — the old goal named a
   * state that does not exist while missing every state that actually finishes the craft, and the
   * solve reported the target unreachable. Filtering the lattice instead has both properties for free:
   * it can only ever name states that exist, and it accepts any one member per slot.
   *
   * `isGoal` still demands every slot met and Rare (or Magic, with `magicCounts`), and no more junk than `spare` allows, so this is
   * the same standard of "finished" as before — with every slot a singleton and no free slots it
   * reproduces the old set exactly, which the test suite asserts against a from-white craft.
   */
  // A state holding TWO carved targets is never a goal, though it is in the lattice. No action reaches it
  // (a bone needs an item with no bone-placed mod, and a carved mod only arrives by bone — see above),
  // but the goal box is DRAWN from the first finished state below, and on a two-slot carved craft that
  // was this impossible item: `never finishes on an item holding two carved mods` caught it once the
  // free orbs it had been routing through stopped being free (TODO 12d). Excluding it from the goal set
  // moves no reachable value, and makes the game rule hold in the state space rather than on one path.
  const carvedMask = list.reduce((m, _, i) => (desecratedBit(i) ? m | bit(i) : m), 0);
  /** A forged class's states, unforged, as they are numbered. */
  const statesOf = (tag: ForgeTag): StateKey[] => {
    const left = { ...limits, prefixes: limits.prefixes - tag.fjp, suffixes: limits.suffixes - tag.fjs };
    return enumerateStates(n, side, desecratable, ['rare'], conflicts, undefined, left, mark !== undefined, alloysWith(tag, left)).filter((base) => {
      const st = decodeState(base);
      return (st.present & tag.fp) === tag.fp && (st.blocked & tag.fp) === 0;
    });
  };
  const finishedIn = (base: StateKey, tag: ForgeTag): boolean => {
    const s: McState = { ...decodeState(base), forge: tag };
    return popcount(s.present & carvedMask) <= 1 && isGoal(s);
  };
  /** No item with this locked in is a finished one. More junk locked in never makes room for one. */
  const strands = (tag: ForgeTag): boolean => !statesOf(tag).some((base) => finishedIn(base, tag));
  // Built only where a Forgemark or a Fracturing Orb is in play, so every other craft keeps its lattice to the state.
  const material = forgemarkMaterialFor(start.base.category);
  const forge = (forgemarkGrades.length === 0 && !fracturing) || material === undefined ? undefined
    : createForgemark({ ...spaceParams, rolls, grades: forgemarkGrades, material,
      ...(opts.restartCost === undefined ? { noJunkOn: { prefix: strands({ fp: 0, fjp: 1, fjs: 0 }), suffix: strands({ fp: 0, fjp: 0, fjs: 1 }) } } : {}),
      twoMarks: loopSides(remover, opts.fullSideRules, spare, list),
      ...(fracturing && opts.markedFracture !== false ? { orbBelow: opts.lockCeiling ?? Infinity } : {}) });

  const goalKeys = new Set<StateKey>();
  /** What finishing costs in a forged goal: its fractured junk fills slots `fillCostOf` counts as empty. */
  const forgedFill = new Map<StateKey, number>();
  for (const k of allStates) {
    const st = decodeState(k);
    if (popcount(st.present & carvedMask) > 1) continue;
    if (isGoal(st)) goalKeys.add(k);
  }
  if (goalKeys.size === 0) return fail('no legal item satisfies every slot of this target');
  // The canonical goal for DISPLAY: the *barest* finished item — the one that fills each slot once and
  // carries nothing more. `allStates` is enumerated present-ascending with FLAG_NONE first, which used
  // to make the first FLAG_NONE hit that item by itself. Free slots break that: they admit goal states
  // holding junk, and those sort no later than the clean one, so the empty junk fields are now asked for
  // rather than relied upon. A junk-carrying goal is a perfectly good place to STOP — it just isn't the
  // one to draw as "the item you're aiming at".
  const bareGoal = (k: StateKey): boolean => {
    const s = decodeState(k);
    return s.flagged === FLAG_NONE && s.blocked === 0 && s.jp === 0 && s.js === 0;
  };
  const barest = (keys: readonly StateKey[]): StateKey | undefined =>
    keys.find(bareGoal) ?? keys.find((k) => decodeState(k).flagged === FLAG_NONE) ?? keys[0];
  // The Rare one first: with `magicCounts` a finished Magic item is drawn as a box of its own.
  const [magicGoals, rareGoals] = [true, false].map((magic) =>
    [...goalKeys].filter((k) => (decodeState(k).rarity === 'magic') === magic)) as [StateKey[], StateKey[]];
  const magicGoalKey = barest(magicGoals);
  const goalKey = (barest(rareGoals) ?? magicGoalKey)!;
  const report = opts.onProgress;
  const giveUpAt = opts.buildMillis === undefined ? Infinity : Date.now() + opts.buildMillis;
  const late = (i: number): boolean => giveUpAt !== Infinity && i % PROGRESS_STRIDE === 0 && Date.now() > giveUpAt;
  const tooSlow = (): ReturnType<Refuse> => fail('the clock ran out before every move of this craft was worked out', { stoppedEarly: true });
  const tooBig = (): ReturnType<Refuse> => fail(OUT_OF_ROOM, { stoppedEarly: true, outOfRoom: true });
  /** The states alone, with not a move worked out: a craft with a seventh place can have a million. */
  const crowded = (): boolean => overRoom(opts.room, allStates.length * STATE_BYTES);
  if (crowded()) return tooBig();
  const idxOfState = new Map<StateKey, number>();
  for (let i = 0; i < unforgedCount; i++) idxOfState.set(allStates[i]!, i);

  // Every forged class a reveal or a Fracturing Orb reaches is numbered whole BEFORE any move is compiled: a move then always
  // knows where it leads, and how much there is to build is known when the building starts, which is what lets the bar move
  // evenly through it. A class is closed — a fractured mod never leaves — so nothing in one leads anywhere but itself and a restart.
  const forging: (ActionDef[] | undefined)[] = []; // by unforged state: its moves that lock a modifier, added after its others
  const classes: { readonly first: number; readonly end: number; readonly actionsOf: (s: McState) => ActionDef[] }[] = [];
  let brickAt = -1;
  const restartOnly: ActionDef[] | undefined = opts.restartCost === undefined ? undefined
    : [{ action: { currency: 'restart', cost: opts.restartCost }, cost: opts.restartCost, dist: new Map([[restartKey, 1]]) }];
  if (forge) {
    const perSlot = opts.fillOnFinish ? exaltPrice ?? 0 : 0;
    const tags = new Map<string, ForgeTag>();
    const idOf = (t: ForgeTag): string => `${t.fp}.${t.fjp}.${t.fjs}`;
    let brick = false;
    for (let i = 0; i < unforgedCount; i++) {
      // How many forged states there will be is what this finds out, so until then the bar is given a fixed share.
      if (report && i % PROGRESS_STRIDE === 0) report({ phase: 'actions', done: FORGING_SHARE * i, total: unforgedCount });
      if (late(i)) return tooSlow();
      const key = allStates[i]!;
      if (goalKeys.has(key)) continue;
      const s = decodeState(key);
      if (markSideOf(s) !== undefined) continue; // its next move is the bone
      const defs = [...forge.forgemarkActions(s), ...(fracturing ? fractureActions(s, list, prices, opts.restartCost !== undefined) : [])];
      if (defs.length === 0) continue;
      forging[i] = defs;
      for (const def of defs) {
        for (const k of def.dist.keys()) {
          const t = decodeState(k).forge!;
          if (t.fp < 0) brick = true;
          else tags.set(idOf(t), t);
        }
      }
    }
    // An item there is only one of is never locked where a lock may strand it: a class with no finished item costs Infinity, and
    // so does any move that can land there. So neither is built. They were 58% of the states of a held Ring (2026-12-30).
    if (!restartOnly) {
      const stranded = new Set([...tags].filter(([, t]) => strands(t)).map(([id]) => id));
      if (stranded.size > 0) {
        const reached = new Set<string>();
        forging.forEach((defs, i) => {
          const safe = defs!.filter((d) => ![...d.dist.keys()].some((k) => stranded.has(idOf(decodeState(k).forge!))));
          forging[i] = safe.length > 0 ? safe : undefined;
          for (const d of safe) for (const k of d.dist.keys()) reached.add(idOf(decodeState(k).forge!));
        });
        for (const id of [...tags.keys()]) if (!reached.has(id)) tags.delete(id);
      }
    }
    // In a class with no finished item (fractured junk where the target leaves no free slot) every move only delays the
    // restart, so the restart is the one move built there (2026-12-26: a sixth of the building on a big Ring). Its states
    // stay apart from the BRICK, so the plan still says what was locked.
    for (const tag of tags.values()) {
      if (crowded()) return tooBig();
      const cls = forge.classOf(tag);
      const first = allStates.length;
      let finishes = false;
      for (const base of statesOf(tag)) {
        const key = forgedKey(base, tag);
        const s: McState = { ...decodeState(base), forge: tag };
        idxOfState.set(key, allStates.length);
        allStates.push(key);
        if (finishedIn(base, tag)) { finishes = true; goalKeys.add(key); forgedFill.set(key, Math.max(0, fillCostOf(s) - (tag.fjp + tag.fjs) * perSlot)); }
      }
      classes.push({ first, end: allStates.length, actionsOf: finishes || !restartOnly ? cls.actionsOf : () => restartOnly });
    }
    if (brick) {
      brickAt = allStates.length;
      idxOfState.set(BRICK_KEY, brickAt);
      allStates.push(BRICK_KEY);
    }
  }

  // The dominant cost of building: one full action set, with its outcome distribution, per state.
  const N = allStates.length;
  // The moves taken over from the craft without locks are there already, and a locked state has fewer than one of those.
  const taken: number = free?.lattice.bytes ?? 0;
  if (free && overRoom(opts.room, taken, free.lattice.N, N)) return tooBig();
  if (free && !free.fits(N)) return tooSlow();
  const compiler = createCompiler(idxOfState);
  const found = forge ? FORGING_SHARE : 0;
  const buildingSince = Date.now();
  /**
   * An item there is only one of has smaller crafts to turn to (markovNarrowed.ts), and how much there is to build is known by
   * now: once it is plain that the clock will not do, the rest of it is not waited for. A held pair of Boots took 75 s to find out.
   */
  const hopeless = (done: number, of: number): boolean => {
    if (opts.restartCost !== undefined || giveUpAt === Infinity || done === 0 || done % PROGRESS_STRIDE !== 0) return false;
    const spent = Date.now() - buildingSince;
    return spent > JUDGED_AFTER && spent * (of / done) > opts.buildMillis! * 1.25;
  };
  const clock = { ranOut: false };
  const memory = { ranOut: false };
  /** Whether to stop here: out of time or of room, or sure to be. */
  const stops = (done: number, of: number): boolean => {
    clock.ranOut = clock.ranOut || late(done) || hopeless(done, of);
    // What is taken over is counted whole from the start, so how far the building has come says nothing of what is left.
    memory.ranOut = memory.ranOut || (free ? overRoom(opts.room, taken + compiler.bytes()) : overRoom(opts.room, compiler.bytes(), done, of));
    return clock.ranOut || memory.ranOut;
  };
  /** One state's moves, built and compiled. Says what is wrong with them, or nothing. */
  const buildOne = (i: number, movesOf: (s: McState, i: number) => ActionDef[]): string | undefined => {
    const key = allStates[i]!;
    return compiler.add(i, key, goalKeys.has(key) ? [] : movesOf(decodeState(key), i));
  };
  const lockingAt = (i: number): ActionDef[] => {
    const locking = forging[i];
    forging[i] = undefined; // each holds a table of outcomes: not kept once compiled
    return locking ?? [];
  };
  const unforgedMoves = (s: McState, i: number): ActionDef[] => [...actionsOf(s), ...lockingAt(i)];
  /** The moves the craft without locks has there, and after them those that lock. One it never met is worked out here. */
  const takenOver = (i: number, { compiled: had }: McLattice): string | undefined => (had[i]!.length === 0 ? buildOne(i, unforgedMoves)
    : compiler.adopt(i, allStates[i]!, had[i]!, lockingAt(i)));
  const progress = (done: number): void => {
    if (report && done % PROGRESS_STRIDE === 0) report({ phase: 'actions', done: found * N + (1 - found) * done, total: N });
  };
  const everything = (): string | undefined => {
    const parts = [
      { first: 0, end: unforgedCount, actionsOf: unforgedMoves }, ...classes,
      ...(brickAt >= 0 ? [{ first: brickAt, end: N, actionsOf: () => restartOnly ?? [] }] : []),
    ];
    for (const { first, end, actionsOf: movesOf } of parts) {
      for (let i = first; i < end; i++) {
        if (stops(i, N)) return undefined;
        const wrong = i < unforgedCount && free ? takenOver(i, free.lattice) : buildOne(i, movesOf);
        if (wrong) return wrong;
        progress(i);
      }
    }
    return undefined;
  };
  /**
   * An item there is only one of: only what it can turn into is built, outwards from it. The rest keeps its number and no
   * move. No move leads there from here, so the answer is the same without it: 56,000 of 68,000 states on a Ring with a
   * modifier fractured, 33,000 of 94,000 on another (2026-12-30).
   */
  const fromTheItem = (): string | undefined => {
    const known = new Uint8Array(N);
    const queue: number[] = [];
    const meet = (i: number): void => { if (known[i] === 0) { known[i] = 1; queue.push(i); } };
    meet(idxOfState.get(restartKey)!);
    // …and from every clean item, whose costs the page shows beside this one's (`holdings`, `bareCost`): nearly free, but where
    // a WANTED modifier is fractured. It is on everything this item can become, so the clean items without it are a craft of their
    // own: with it a held Ring went from 16 s and exact to 37 s and "at most". Where an unwanted one is, the item turns
    // into every clean item by itself.
    if (![...start.prefixes, ...start.suffixes].some((m) => m.fractured)) {
      for (let i = 0; i < unforgedCount; i++) { const s = decodeState(allStates[i]!); if (s.blocked === 0 && s.jp === 0 && s.js === 0) meet(i); }
    }
    let part = 0;
    for (let done = 0; done < queue.length; done++) {
      if (stops(done, queue.length)) return undefined;
      const i = queue[done]!;
      if (i >= unforgedCount && !(i >= classes[part]!.first && i < classes[part]!.end)) part = classes.findIndex((c) => i >= c.first && i < c.end);
      const wrong = i >= unforgedCount ? buildOne(i, classes[part]!.actionsOf) : free ? takenOver(i, free.lattice) : buildOne(i, unforgedMoves);
      if (wrong) return wrong;
      for (const a of compiler.movesOf(i)) for (const t of a.to) meet(t);
      progress(done);
    }
    for (let i = 0; i < N; i++) if (known[i] === 0) compiler.none(i);
    return undefined;
  };
  const wrong = restartOnly || N <= WHOLE_BELOW ? everything() : fromTheItem();
  if (wrong) return fail(wrong);
  if (memory.ranOut) return tooBig();
  if (clock.ranOut) return tooSlow();
  const { compiled, cheapestAction, widestOffer } = compiler.result();
  report?.({ phase: 'actions', done: N, total: N });

  // ── Can the goal actually be reached? ───────────────────────────────────────
  // Computed BEFORE value iteration, because VI cannot discover it and is actively harmed by it. A
  // state with no route to the goal has no finite value, but nothing stops VI backing one up: each
  // sweep adds another action's cost, so its V climbs without bound. That never settles, `delta` never
  // falls under `tolerance`, and the solve reports `converged: false` however long it runs — measured
  // on a 2-target armour craft as E growing 11.4M → 113.6M ex when the sweep cap rose 10x. The start's
  // own value had stabilised the whole time; the flag was being poisoned by states the answer does not
  // depend on. Dead states are pinned at Infinity instead, which is both true and useful: an action
  // with any chance of landing in one is then correctly worth Infinity.
  //
  // "Reaches" means ALMOST SURELY, not "with some chance". The weaker reading is only adequate while
  // every action can be retried — a one-in-a-million shot you may take again forever still has a
  // finite expected cost. This is the standard Prob1 fixpoint: shrink the candidate set S until every
  // state in it can reach the goal without any action escaping S.
  //
  // Computed TWICE, because the two solve phases have different action sets and so different dead
  // ends. Phase A runs push-forward only; a state only a restart can rescue is Infinity to phase A,
  // and it must know that or it grinds its budget converging on a value with no finite limit.
  const isGoalIdx = new Uint8Array(N); // a flag rather than a Set: this is read in the innermost loop
  /** A goal's value is what finishing there costs — 0 unless `fillOnFinish`. Every solve below seeds it. */
  const finishCost = new Float64Array(N);
  for (const k of goalKeys) {
    const gi = idxOfState.get(k);
    if (gi !== undefined) { isGoalIdx[gi] = 1; finishCost[gi] = forgedFill.get(k) ?? fillCostOf(decodeState(k)); }
  }
  const canRestart = opts.restartCost !== undefined;
  const canReachPushForward = prob1(N, compiled, isGoalIdx, false);
  const canReach = canRestart ? prob1(N, compiled, isGoalIdx, true) : canReachPushForward;

  return {
    rarities, allStates, goalKeys, goalKey, magicGoalKey, idxOfState, N, compiled, cheapestAction, widestOffer,
    isGoalIdx, finishCost, canRestart, canReachPushForward, canReach, landingsOf, bytes: taken + compiler.bytes(),
  };
}

/** The almost-sure reachability fixpoint (Prob1), lifted out of `buildLattice` unchanged so the ladder planner
 *  can run it over its own lattice: the states from which some policy reaches a goal with probability 1. */
export function prob1(
  N: number, compiled: readonly (readonly CompiledAction[])[], isGoalIdx: Uint8Array, withRestart: boolean,
): Uint8Array {
  const inS = new Uint8Array(N).fill(1);
  const reachable = new Uint8Array(N);
  for (let round = 0; round < N; round++) {
    reachable.fill(0);
    for (let i = 0; i < N; i++) if (isGoalIdx[i] === 1 && inS[i] === 1) reachable[i] = 1;
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < N; i++) {
        if (reachable[i] === 1 || inS[i] !== 1) continue;
        for (const act of compiled[i]!) {
          if (act.isRestart && !withRestart) continue;
          let escapes = false;
          let touches = false;
          for (let j = 0; j < act.to.length; j++) {
            const to = act.to[j]!;
            if (inS[to] !== 1) { escapes = true; break; }
            if (reachable[to] === 1) touches = true;
          }
          // Every outcome stays inside S, and at least one of them already reaches the goal.
          if (!escapes && touches) { reachable[i] = 1; changed = true; break; }
        }
      }
    }
    let shrank = false;
    for (let i = 0; i < N; i++) {
      if (inS[i] === 1 && reachable[i] !== 1) { inS[i] = 0; shrank = true; }
    }
    if (!shrank) break;
  }
  return inS;
}

/** …with where a roll lands, which only the build knows (markovWhittled.ts), and what it all takes (markovRoom.ts). */
export type BuiltLattice = Exclude<ReturnType<typeof buildLattice>, { answer: unknown }>;
export type McLattice = Omit<BuiltLattice, 'landingsOf' | 'bytes'>;
