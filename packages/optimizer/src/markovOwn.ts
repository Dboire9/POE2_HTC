// THE UNWANTED MODIFIERS A HELD ITEM CAME WITH (TODO 51): a second pass over a craft already solved.
//
// The lattice counts unwanted modifiers and never says which, so a roll's odds take an average one out of the pool
// (markovJunk.ts). But the ones on the player's own item are known. A held Dagger's two light prefixes take less out than an
// average pair does, its Exalts and bones looked better than they are, and the craft was shown 3.9% under what it costs to play.
//
// So this lays more states beside the lattice's: the same items, remembering which of the modifiers they came with are still on
// them. There each move is worked out as if those were part of the base, their families out of the pools and their places
// taken, which is exact. With the last of them gone the item is one the first pass knows. The moves not worked out again here
// (a Forgemark, a Fracturing Orb, an Essence that picks at random) lead there straight away.

import type { ItemState } from '../../engine/src/types.ts';
import { CURRENCY_FLOOR } from '../../engine/src/types.ts';
import { excluded, familiesOf, resolveMod } from '../../engine/src/pool.ts';
import { ANCIENT_BONE_FLOOR, bossOmenAllowed, essenceRivals } from '../../engine/src/probability.ts';
import type { ActionDef } from './markovActions.ts';
import { joinDraws, type Hands } from './markovBone.ts';
import { createActionSpace } from './markovActions.ts';
import { createCompiler, forEachOutcome, redirected, type CompiledAction } from './markovCompile.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import type { BuiltLattice, McLattice } from './markovLattice.ts';
import { ownLeft } from './markovLocate.ts';
import { offerValuer } from './markovOffer.ts';
import type { McProblem, Refuse } from './markovProblem.ts';
import type { Landing } from './markovRoll.ts';
import type { OwnMod } from './markovRoute.ts';
import type { McSolved } from './markovSolve.ts';
import { solveLattice } from './markovSolve.ts';
import type { Dist, McState, StateKey } from './markovState.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, addTo, bit, decodeState, flagMarkSide, has, markRemovals, markSideOf, ownKey, prefUsed, sufUsed,
} from './markovState.ts';

/** A craft of more states than this is left as it is: they are dear ones, which leave their start behind. */
export const MAX_OWN_LATTICE = 60_000;
/** How many states may be laid beside it. Past it the first answer stands (the most met in 200 held crafts was 5,076). */
export const MAX_OWN = 20_000;

type Side = 'prefix' | 'suffix';

export interface OwnPlan {
  readonly problem: McProblem;
  readonly lattice: McLattice;
  readonly solved: McSolved;
  readonly own: readonly OwnMod[];
  /** What the plan calls a real item still holding some of them; undefined for any other. */
  readonly keyOf: (s: McState, item: ItemState) => StateKey | undefined;
}

/** The start's unwanted modifiers, or undefined where there are none this pass can tell. */
function ownOf(p: McProblem): (OwnMod & { readonly side: Side })[] | undefined {
  const { start, s0, idxOf, siblings: { blocks } } = p;
  if (s0.rarity !== 'rare' || s0.forge || markSideOf(s0) !== undefined) return undefined;
  const loose = (side: Side, on: ItemState['prefixes']) => on.filter((m) => m.fractured !== true && !idxOf.has(m.modId) && !blocks.has(m.modId))
    .map(({ modId, tierName }) => ({ modId, tierName, side }));
  const [prefixes, suffixes] = [loose('prefix', start.prefixes), loose('suffix', start.suffixes)];
  return prefixes.length + suffixes.length > 0 && prefixes.length === s0.jp && suffixes.length === s0.js ? [...prefixes, ...suffixes] : undefined;
}

/** The craft again with the item's own unwanted modifiers told apart, from the plan without. Undefined where the first answer stands. */
export function ownPass(p: McProblem, l: BuiltLattice, solved: McSolved, opts: MarkovOptions, fail: Refuse): OwnPlan | undefined {
  if (opts.ownJunk !== true || opts.junkFamilies === false || opts.solver !== 'policy' || opts.iterativeEval) return undefined;
  // With no free place the item is cleaned before anything is rolled beside them: 96 held crafts moved by 0.1% at most.
  if (p.spare.prefixes + p.spare.suffixes === 0) return undefined;
  if (solved.bound !== 'exact' || l.N > MAX_OWN_LATTICE) return undefined;
  const own = ownOf(p);
  if (!own) return undefined;
  const { data, list, side, limits, pools, s0, encode } = p;
  /** The one a bone landed: the item takes no other bone while it is there. */
  const carved = own.findIndex((m) => s0.flagged === (m.side === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX)
    && [...p.start.prefixes, ...p.start.suffixes].some((x) => x.modId === m.modId && (x.desecrated === true || data.mods.get(x.modId)?.source === 'desecrated')));
  if (carved < 0 && (s0.flagged === FLAG_JUNK_PREFIX || s0.flagged === FLAG_JUNK_SUFFIX)) return undefined;

  /** The craft with those of them still there as part of the base. */
  const about = (left: number) => {
    const here = own.filter((_, j) => has(left, j));
    const [op, os] = (['prefix', 'suffix'] as const).map((sd) => here.filter((m) => m.side === sd).length) as [number, number];
    const families = new Set(here.flatMap((m) => [...familiesOf(resolveMod(data, m.modId))]));
    const free = <T extends { readonly prefixes: readonly string[]; readonly suffixes: readonly string[] }>(x: T): T => {
      const kept = (ids: readonly string[]): string[] => ids.filter((id) => !excluded(resolveMod(data, id), families));
      return { ...x, prefixes: kept(x.prefixes), suffixes: kept(x.suffixes) };
    };
    const flagged = carved >= 0 && has(left, carved);
    const deals = p.desecratable && !flagged;
    const space = createActionSpace({
      data, prices: p.prices, level: p.level, list, side, siblings: p.siblings, encode, desecratable: deals,
      pools: { ...pools, normal: free(pools.normal), desecrated: free(pools.desecrated) },
      limits: { ...limits, prefixes: limits.prefixes - op, suffixes: limits.suffixes - os },
      ...(p.catalysts ? { catalysts: { ...p.catalysts, slotMasks: p.goalMasks } } : {}),
      // What lands beside them is read as fresh, one roll after the other.
      junkFamilies: true, restart: { cost: 0, dist: new Map() }, fullSideRules: false,
      bossTargetable: bossOmenAllowed(p.start.base.category), ...(opts.policy ? { policy: opts.policy } : {}),
    });
    return {
      op, os, flagged, deals, space,
      less: (x: McState): McState => ({ ...x, jp: x.jp - op, js: x.js - os, flagged: flagged ? FLAG_NONE : x.flagged }),
      more: (x: McState): McState => ({ ...x, jp: x.jp + op, js: x.js + os, flagged: flagged ? s0.flagged : x.flagged }),
    };
  };
  const known: ReturnType<typeof about>[] = [];
  const at = (left: number): ReturnType<typeof about> => (known[left] ??= about(left));

  // ── The states, met from the start outwards ─────────────────────────────────────────────────────
  const plainKey = (x: McState): StateKey => encode(x.present, x.blocked, x.jp, x.js, x.flagged, x.rarity);
  const allStates: StateKey[] = [...l.allStates];
  const idxOfState = new Map(l.idxOfState);
  const base: { readonly plain: number; readonly left: number }[] = []; // by new state: the first pass's state it is, and which are left
  /** The name of an item with those of them left. A finished one, or one nothing finishes, needs no state of its own. */
  const keep = (x: McState, left: number): StateKey => {
    const key = plainKey(x);
    if (left === 0) return key;
    const plain = l.idxOfState.get(key)!;
    if (l.isGoalIdx[plain] === 1 || l.canReach[plain] !== 1) return key;
    const mine = ownKey(key, left);
    if (!idxOfState.has(mine)) {
      idxOfState.set(mine, allStates.length);
      allStates.push(mine);
      base.push({ plain, left });
    }
    return mine;
  };
  const landed = (x: McState, { as, i }: Landing): McState => ({
    ...x, present: as === 'present' ? x.present | bit(i) : x.present, blocked: as === 'blocked' ? x.blocked | bit(i) : x.blocked,
    jp: as === 'prefix' ? x.jp + 1 : x.jp, js: as === 'suffix' ? x.js + 1 : x.js,
  });

  // ── The moves ───────────────────────────────────────────────────────────────────────────────────
  /** A uniform removal: every item it can leave, and which of them are on it. */
  const removals = (x: McState, left: number, only: Side | undefined): { readonly y: McState; readonly left: number; readonly p: number }[] => {
    const { space, less, more } = at(left);
    const r = less(x);
    const others = list.reduce((k, t, i) => k + (only !== undefined && t.type !== only ? 0
      : (has(r.present, i) && !t.fractured ? 1 : 0) + (has(r.blocked, i) ? 1 : 0)), 0) + (only === 'suffix' ? 0 : r.jp) + (only === 'prefix' ? 0 : r.js);
    const mine = own.map((m, j) => ({ side: m.side, j })).filter(({ side: sd, j }) => has(left, j) && (only === undefined || sd === only));
    const total = others + mine.length;
    return [
      ...[...space.removalsOf(r, only)].map(([k, q]) => ({ y: more(decodeState(k)), left, p: (q * others) / total })),
      ...mine.map(({ side: sd, j }) => ({
        y: { ...x, jp: x.jp - (sd === 'prefix' ? 1 : 0), js: x.js - (sd === 'suffix' ? 1 : 0), flagged: j === carved ? FLAG_NONE : x.flagged },
        left: left & ~bit(j), p: 1 / total,
      })),
    ];
  };
  /** Where one modifier more lands on `x`. */
  const rolls = (x: McState, left: number, floor: number, only?: Side, catalyst?: Parameters<typeof l.landingsOf>[4], refill = false): readonly Landing[] =>
    (left === 0 ? l.landingsOf(x, floor, only, 'rare', catalyst, refill) : at(left).space.landingsOf(at(left).less(x), floor, only, 'rare', catalyst, refill));
  /** Where a first-pass move leads from here, or undefined where the first pass's own outcomes are to stand. */
  const lift = (x: McState, left: number, a: CompiledAction): Dist | undefined => {
    const act = a.def.action;
    const out: Dist = new Map();
    if (act.currency === 'exalt') {
      for (const to of rolls(x, left, CURRENCY_FLOOR.exalt[act.strength], act.side, act.catalyst)) addTo(out, keep(landed(x, to), left), to.p);
      return out;
    }
    if (act.currency === 'annul') {
      if (act.light) for (const t of a.to) addTo(out, keep(decodeState(l.allStates[t]!), at(left).flagged ? left & ~bit(carved) : left), 1);
      else for (const o of removals(x, left, act.side)) addTo(out, keep(o.y, o.left), o.p);
      return out;
    }
    if (act.currency === 'chaos') {
      for (const o of removals(x, left, act.side)) {
        const adds = rolls(o.y, o.left, 0, undefined, undefined, true);
        if (adds.length === 0) addTo(out, keep(o.y, o.left), o.p);
        for (const to of adds) addTo(out, keep(landed(o.y, to), o.left), o.p * to.p);
      }
      return out;
    }
    if (act.currency !== 'perfect-essence' || act.remover) return undefined;
    const room = (y: McState, sd: Side): boolean => (sd === 'prefix' ? prefUsed(y, side) < limits.prefixes : sufUsed(y, side) < limits.suffixes);
    if (act.mark) {
      const ways = markRemovals((sd) => room(x, sd), act.side).map((w) => ({ sd: w.sd, offs: removals(x, left, w.from) })).filter((w) => w.offs.length > 0);
      for (const { sd, offs } of ways) for (const o of offs) {
        addTo(out, keep({ ...o.y, jp: o.y.jp + (sd === 'prefix' ? 1 : 0), js: o.y.js + (sd === 'suffix' ? 1 : 0), flagged: flagMarkSide(sd) }, o.left), o.p / ways.length);
      }
      return out;
    }
    const mod = resolveMod(data, act.target);
    // One that picks its modifier at random is left to the first pass.
    if (essenceRivals(data, pools.essence, mod).length > 0) return undefined;
    for (const o of removals(x, left, room(x, mod.type) ? act.side : mod.type)) addTo(out, keep({ ...o.y, present: o.y.present | bit(p.idxOf.get(mod.id)!) }, o.left), o.p);
    return out;
  };
  const all = bit(own.length) - 1;
  const start = keep(s0, all);
  if (start === p.restartKey) return undefined;
  const joined = new Map<string, Hands>();
  const ids = new Map<Hands, number>();
  const handsId = (h: Hands): number => { if (!ids.has(h)) ids.set(h, ids.size); return ids.get(h)!; };
  const built: { readonly moves: CompiledAction[]; readonly defs: ActionDef[] }[] = [];
  for (let j = 0; j < base.length; j++) {
    if (base.length > MAX_OWN) return undefined;
    const { plain, left } = base[j]!;
    const x = decodeState(l.allStates[plain]!);
    const { space, less, more, deals } = at(left);
    const moves: CompiledAction[] = [];
    const defs: ActionDef[] = [];
    for (const a of l.compiled[plain]!) {
      const act = a.def.action;
      if (a.isRestart) { defs.push({ ...a.def, dist: new Map([[start, 1]]) }); continue; }
      if (act.currency === 'desecrate') {
        const room = (sd: Side): boolean => (sd === 'prefix' ? prefUsed(x, side) < limits.prefixes : sufUsed(x, side) < limits.suffixes);
        // Where there is room the bone is dealt again, below. On a full side it takes one off first, and is dealt onto what is left.
        // An omen throws the three back at a line for each of those; the plan shows one of them.
        if (act.marked || (act.side ? room(act.side) : room('prefix') || room('suffix'))) continue;
        const parts = removals(x, left, act.side).flatMap((o) => {
          const on = at(o.left);
          const draw = on.space.boneOn(on.less(o.y), act.side, act.ancient ? ANCIENT_BONE_FLOOR : 0, act.boss);
          return draw ? [{ p: o.p, draw, named: (k: StateKey) => keep(on.more(decodeState(k)), o.left) }] : [];
        });
        if (Math.abs(parts.reduce((s, o) => s + o.p, 0) - 1) < 1e-9) defs.push({ ...a.def, ...joinDraws(parts, joined, handsId) }); else moves.push(a);
        continue;
      }
      let dist = lift(x, left, a);
      if (!dist) { const same: Dist = new Map(); forEachOutcome(a, plain, (t, q) => { addTo(same, l.allStates[t]!, q); }); dist = same; }
      if (dist.size > 0) defs.push({ ...a.def, dist });
    }
    for (const d of deals ? space.actionsOf(less(x)) : []) {
      if (d.action.currency !== 'desecrate') continue;
      const dist: Dist = new Map();
      for (const [k, q] of d.dist) addTo(dist, keep(more(decodeState(k)), left), q);
      defs.push({ ...d, dist });
    }
    built.push({ moves, defs });
  }

  // ── The lattice, longer ─────────────────────────────────────────────────────────────────────────
  const N = allStates.length;
  const compiler = createCompiler(idxOfState);
  for (const [j, { moves, defs }] of built.entries()) {
    if (compiler.adopt(l.N + j, allStates[l.N + j]!, moves, defs)) return undefined;
  }
  const { widestOffer } = compiler.result();
  const startAt = l.idxOfState.get(p.restartKey)!;
  const from = idxOfState.get(start)!;
  const compiled = [
    // Starting over brings the same item back, with the same modifiers on it.
    ...l.compiled.map((acts) => (l.canRestart ? acts.map((a) => (a.isRestart ? redirected(a, a.to.map((t) => (t === startAt ? from : t))) : a)) : acts)),
    ...base.map((_, j) => compiler.movesOf(l.N + j) as CompiledAction[]),
  ];
  const grown = <T extends Uint8Array | Float64Array>(out: T, a: T): T => {
    out.set(a);
    base.forEach(({ plain }, j) => { out[l.N + j] = a[plain]!; });
    return out;
  };
  const lattice: McLattice = {
    ...l, allStates, idxOfState, N, compiled, widestOffer: Math.max(l.widestOffer, widestOffer),
    isGoalIdx: grown(new Uint8Array(N), l.isGoalIdx), finishCost: grown(new Float64Array(N), l.finishCost),
    canReach: grown(new Uint8Array(N), l.canReach), canReachPushForward: grown(new Uint8Array(N), l.canReachPushForward),
  };
  const costs = grown(new Float64Array(N), solved.V);
  const { valueOf } = offerValuer(costs, lattice.widestOffer);
  const moves = Int32Array.from(compiled, (acts, i) => {
    if (lattice.isGoalIdx[i] === 1) return -1;
    let best = Infinity;
    let k = -1;
    acts.forEach((a, j) => { const v = valueOf(a); if (v < best) { best = v; k = j; } });
    return k;
  });
  const problem: McProblem = { ...p, restartKey: start };
  const { replay: _replay, onProgress: _onProgress, seedFrom: _seedFrom, ...same } = opts;
  const again = solveLattice(problem, lattice, same, fail, { moves, costs });
  if ('answer' in again || again.bound !== 'exact') return undefined;
  return {
    problem, lattice, solved: again, own: own.map(({ modId, tierName }) => ({ modId, tierName })),
    keyOf: (s, item) => {
      const left = s.rarity !== 'rare' || s.forge ? 0 : ownLeft(item, own);
      const key = ownKey(plainKey(s), left);
      return left !== 0 && idxOfState.has(key) ? key : undefined;
    },
  };
}
