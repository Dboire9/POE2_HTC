// Every order of a held item's removals and adds, searched by ITEM instead of by order.
//
// THE PROBLEM. A step route from a held item takes each unwanted modifier off and puts each missing one on, in some
// order. Listing the orders is a factorial: a full Rare with nothing wanted on it and four modifiers to add has over
// 20 million of them, and building that list ran the browser out of memory before the search began.
//
// WHAT DISSOLVES IT. A route's cost reads backwards (leverDp.ts): what is left to pay and the odds of getting there
// depend on the steps still to come, and those only on what is on the item now. However the item was reached, the best
// ways on from it are the same. So each item is solved once, and that same Craft has about a thousand of them.
//
// WHY IT IS EXACT. A path through these items is one (choice of swaps, order) pair of the old list and the other way
// round, and dominance survives every step put in front (the proof in leverDp.ts), so a beaten way on can be dropped at
// the item it starts from. `routeStates.test.ts` checks both against every order written out: the routes and their count.

import type { AffixType, ForgemarkMaterial, ItemState, PatchData } from '../../engine/src/types.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import { applyStep } from '../../engine/src/plan.ts'; // not the index — it re-exports node:fs users
import type { Prices } from './cost.ts';
import { combinations } from './combinatorics.ts';
import { boneFor, bonesOffered } from './boneAdds.ts';
import { GREATER_EXALTATION_OMEN, fuse } from './doubleExalt.ts';
import type { LeverCandidate, SkeletonSearch, SkeletonSearchOptions } from './leverDp.ts';
import { MAX_FRONTIER, PROGRESS_REPORTS, prune, thin, usable } from './leverDp.ts';
import { leverOptions } from './levers.ts';

type Exalt = Extract<PlanStep, { currency: 'exalt' }>;
type Forge = Extract<PlanStep, { currency: 'forgemark' }>;

/** Steps that travel together, always first, and what they put on the item. */
export interface RouteOpener {
  readonly steps: readonly PlanStep[];
  readonly adds: readonly string[];
}

export interface RouteTask {
  readonly start: ItemState;
  /** Modifiers to take off, prefixes first. */
  readonly junk: readonly string[];
  readonly missingRollable: readonly string[];
  readonly missingPerfect: readonly string[];
  /** The Desecration that adds each missing desecrated modifier. */
  readonly desecrations: readonly Extract<PlanStep, { currency: 'desecrate' }>[];
  readonly tierOf: ReadonlyMap<string, number>;
  readonly openers: readonly RouteOpener[];
  /** Junk a Forgemark may mark; empty where no Forgemark is in play. */
  readonly markable: readonly string[];
  readonly material?: ForgemarkMaterial | undefined;
  /** A unit every route of this task plays once, somewhere (a loop unit, loopUnits.ts). */
  readonly fixed?: readonly PlanStep[];
}

/**
 * Most marks one Forgemark step of a route spends. A pruning, as `FORGEMARK_MAX_MARKS` is for the true
 * cost: a route that must land two named mods on one reveal is rarely the cheap end of a frontier.
 * Measured in docs/validation.md (2026-12-20).
 */
export const FORGEMARK_ROUTE_MAX_MARKS = 2;

/** A way on from an item: the odds of finishing, the cost from here, and the steps. */
interface Way {
  readonly t: number;
  readonly e: number;
  readonly step: PlanStep | null;
  readonly next: Way | null;
}

/** An item on the way: what is still to come off and go on, as bits, and what else the next step can read. */
interface Item {
  readonly state: ItemState;
  readonly junk: number;
  readonly missing: number;
  /** Which Forgemark step was played (0: none yet). It locks what it reveals, so items after different ones differ. */
  readonly forged: number;
  readonly fixedLeft: boolean;
}

/** One unit playable on an item. `options` is what is worth buying for each of its steps, `offered` how many ways there were in all. */
interface Move {
  readonly options: ReturnType<typeof leverOptions>[];
  readonly offered: number;
  readonly to: Item;
  /** This move is two Exalts bought as one orb, which a route does at most once. */
  readonly fused: boolean;
  /** This move is a bone for an ordinary modifier. A route does that at most once too: the item is then desecrated. */
  readonly boned: boolean;
}

interface Solved { readonly ways: Way[]; readonly count: number }

const DONE: Way = { t: 1, e: 0, step: null, next: null };
const NOTHING: Solved = { ways: [], count: 0 };

/** Every step a Forgemark of this craft could be: `k` marks on junk, each reveal aimed at a missing modifier. */
function forgesOf(task: RouteTask): Forge[] {
  const out: Forge[] = [];
  const most = Math.min(FORGEMARK_ROUTE_MAX_MARKS, task.markable.length, task.missingRollable.length);
  for (let k = 1; k <= most; k++) {
    for (const marks of combinations(task.markable, k)) {
      for (const aims of combinations(task.missingRollable, k)) {
        const adds = aims.map((modId) => ({ modId, minTierIndex: task.tierOf.get(modId) ?? 0 }));
        out.push({ currency: 'forgemark', marks, adds, ...(task.material ? { material: task.material } : {}) });
      }
    }
  }
  return out;
}

/** The best ways to finish `task`, over every order of its steps and every orb strength and omen on each. */
export function searchRoutes(
  data: PatchData, prices: Prices, task: RouteTask, opts: SkeletonSearchOptions = {},
): SkeletonSearch {
  const deadline = opts.maxMillis === undefined ? Infinity : Date.now() + opts.maxMillis;
  const missing = [...task.missingRollable, ...task.missingPerfect, ...task.desecrations.map((d) => d.add)];
  const junkBit = new Map(task.junk.map((id, i) => [id, 1 << i]));
  const missingBit = new Map(missing.map((id, i) => [id, 1 << i]));
  const bits = (of: ReadonlyMap<string, number>, ids: readonly string[]): number =>
    ids.reduce((n, id) => n | (of.get(id) ?? 0), 0);
  const forges = forgesOf(task);
  // Unpriced is unavailable: `stepCost` reads a missing omen as free, and it would win every route.
  const canFuse = prices.omens[GREATER_EXALTATION_OMEN] !== undefined;
  // The craft's one bone, unless a desecrated modifier or the unit of its own needs it.
  const canBone = task.desecrations.length === 0 && task.fixed === undefined && bonesOffered(prices, opts.policy);
  const exalts = new Map(task.missingRollable.map((add): [string, Exalt] =>
    [add, { currency: 'exalt', add, minTierIndex: task.tierOf.get(add) ?? 0 }]));

  const most = 2 ** (task.junk.length + missing.length);
  const stride = Math.max(1, Math.floor(most / PROGRESS_REPORTS));
  const solved = new Map<string, Solved>();
  const moves = new Map<string, Move[]>();
  let items = 0;
  let truncated = false;

  /** `steps` played on `from`, or nothing when one of them cannot happen or cannot be bought. */
  const move = (
    from: Item, steps: readonly PlanStep[], junk: number, gone: number,
    also: { readonly forged?: number; readonly fixed?: true; readonly fused?: true; readonly boned?: true } = {},
  ): Move | undefined => {
    let { state } = from;
    const options: Move['options'] = [];
    let ways = 1;
    for (const step of steps) {
      const offered = leverOptions(data, prices, state, step, opts.policy);
      if (offered.length === 0) return undefined;
      ways *= offered.length;
      options.push(usable(offered));
      state = applyStep(data, state, step);
    }
    return {
      options, offered: ways, fused: also.fused === true, boned: also.boned === true,
      to: {
        state, junk: from.junk & ~junk, missing: from.missing & ~gone,
        forged: also.forged ?? from.forged, fixedLeft: from.fixedLeft && also.fixed !== true,
      },
    };
  };

  const movesFrom = (at: Item): Move[] => {
    const out: Move[] = [];
    const play = (...args: Parameters<typeof move> extends [Item, ...infer R] ? R : never): void => {
      const m = move(at, ...args);
      if (m) out.push(m);
    };
    const junk = task.junk.filter((id) => at.junk & junkBit.get(id)!);
    const wanted = (id: string): boolean => (at.missing & missingBit.get(id)!) !== 0;
    const rollable = task.missingRollable.filter(wanted);

    // A Perfect Essence takes one random modifier off as it adds: junk already there, or a THROWAWAY rolled for it on
    // either side. A throwaway lives exactly one step (`Throwaway`, types.ts), so the two travel together.
    task.missingPerfect.forEach((add, i) => {
      if (!wanted(add)) return;
      for (const remove of junk) play([{ currency: 'perfect-essence', add, remove }], junkBit.get(remove)!, missingBit.get(add)!);
      for (const side of ['prefix', 'suffix'] as const satisfies readonly AffixType[]) {
        const throwaway = { id: `throwaway:${i}`, side, for: add };
        play([{ currency: 'throwaway', orb: 'exalt', throwaway }, { currency: 'perfect-essence', add, remove: throwaway.id }],
          0, missingBit.get(add)!);
      }
    });
    if (at.forged === 0) {
      forges.forEach((forge, i) => {
        const [marks, adds] = [bits(junkBit, forge.marks), bits(missingBit, forge.adds.map((a) => a.modId))];
        if ((at.junk & marks) === marks && (at.missing & adds) === adds) play([forge], marks, adds, { forged: i + 1 });
      });
    }
    if (at.fixedLeft) play(task.fixed!, 0, 0, { fixed: true });
    for (const step of task.desecrations) if (wanted(step.add)) play([step], 0, missingBit.get(step.add)!);
    for (const remove of junk) {
      for (const add of rollable) {
        play([{ currency: 'chaos', remove, add, minTierIndex: task.tierOf.get(add) ?? 0 }], junkBit.get(remove)!, missingBit.get(add)!);
      }
    }
    for (const remove of junk) play([{ currency: 'annul', remove }], junkBit.get(remove)!, 0);
    for (const add of rollable) play([exalts.get(add)!], 0, missingBit.get(add)!);
    if (canBone) for (const add of rollable) play([boneFor(exalts.get(add)!)], 0, missingBit.get(add)!, { boned: true });
    if (canFuse) {
      for (const a of rollable) {
        for (const b of rollable) {
          const both = fuse(exalts.get(a)!, exalts.get(b)!);
          if (both) play([both], 0, missingBit.get(a)! | missingBit.get(b)!, { fused: true });
        }
      }
    }
    return out;
  };

  /** `m` put in front of every way on from the item it leads to. */
  const inFront = (m: Move, ways: readonly Way[], into: Way[]): void => {
    let tails = ways;
    for (let k = m.options.length - 1; k >= 0; k--) {
      const next: Way[] = [];
      for (const o of m.options[k]!) {
        for (const tail of tails) {
          const t = o.prob * tail.t;
          next.push({ t, e: tail.e + o.cost / t, step: o.step, next: tail });
        }
      }
      tails = next;
    }
    for (const w of tails) into.push(w);
  };

  const join = (from: readonly Move[], fuseLeft: boolean, boneLeft: boolean): Solved => {
    const ways: Way[] = [];
    let count = 0;
    for (const m of from) {
      if ((m.fused && !fuseLeft) || (m.boned && !boneLeft)) continue;
      const rest = solve(m.to, fuseLeft && !m.fused, boneLeft && !m.boned);
      if (rest.count === 0) continue;
      count += m.offered * rest.count;
      inFront(m, rest.ways, ways);
    }
    let best = prune(ways);
    if (best.length > MAX_FRONTIER) {
      best = thin(best, MAX_FRONTIER);
      truncated = true;
    }
    return { ways: best, count };
  };

  const solve = (at: Item, fuseLeft: boolean, boneLeft: boolean): Solved => {
    if (at.junk === 0 && at.missing === 0 && !at.fixedLeft) return { ways: [DONE], count: 1 };
    // Everything else a step can read off the item follows from these: it holds what it started with, less the junk
    // gone, plus what is no longer missing. A bone's modifier is desecrated, which only a second bone would read.
    const item = `${at.junk}|${at.missing}|${at.forged}|${at.fixedLeft ? 1 : 0}|${at.state.rarity}`;
    const key = `${item}|${fuseLeft ? 1 : 0}|${boneLeft ? 1 : 0}`;
    const known = solved.get(key);
    if (known) return known;
    if (deadline !== Infinity && Date.now() >= deadline) {
      truncated = true;
      return NOTHING;
    }
    let from = moves.get(item);
    if (!from) {
      moves.set(item, from = movesFrom(at));
      if (opts.onProgress && ++items % stride === 0 && items < most) opts.onProgress(items, most);
    }
    const answer = join(from, fuseLeft, boneLeft);
    solved.set(key, answer);
    return answer;
  };

  const first: Item = {
    state: task.start, junk: bits(junkBit, task.junk), missing: bits(missingBit, missing), forged: 0,
    fixedLeft: (task.fixed?.length ?? 0) > 0,
  };
  const opened: Move[] = [];
  let [straight, count]: [Way[], number] = [[], 0];
  for (const opener of task.openers) {
    if (opener.steps.length === 0) {
      const s = solve(first, canFuse, canBone);
      [straight, count] = [s.ways, s.count];
      continue;
    }
    const m = move(first, opener.steps, 0, bits(missingBit, opener.adds));
    if (m) opened.push(m);
  }
  const others = join(opened, canFuse, canBone);
  opts.onProgress?.(most, most);
  const candidates = prune([...straight, ...others.ways]).map((way): LeverCandidate => {
    const steps: PlanStep[] = [];
    for (let w: Way | null = way; w?.step; w = w.next) steps.push(w.step);
    return { steps, probability: way.t, expected: way.e };
  });
  return { candidates, searched: count + others.count, truncated };
}
