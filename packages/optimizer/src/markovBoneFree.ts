// A craft with bones solved from a plan without them (TODO 20).
//
// With a bone in play, a craft carries the Desecration flag axis — about three times the states — and the
// two-phase solve spends 92–98% of its time in phase A, computing a value to seed phase B from. Policy
// iteration only needs that seed to be some PROPER plan's value (one that finishes), and a plan without
// Desecration is one: the flag gates only bones, so such a plan plays in the lattice with them, and its
// closed-form value is a valid phase-B start. Policy iteration then only has to find where a bone pays.
//
// Two kinds of craft take this path:
//
//   • OPTIONAL bones — only a priced bone put them in the model (`boneRole`). The same targets are solved
//     without bones first (2026-09-24). Measured: identical exact costs, 2.5–9x faster.
//   • REQUIRED bones — a desecrated ("carved") target. There is no plan without bones for THAT craft, so
//     the first solve drops the carved targets (2026-11-12). Its plan has no move once the rest is done;
//     there the solver's own guessed policy (`heuristicPolicy`, under every seed) plays the Desecration,
//     and the closed form checks the whole plan finishes before it is used. Measured: identical exact
//     costs on eight crafts, 3–20x faster, and a six-mod Ring that gave no number in 2,400 s settles in 8 s.
//
// If the solve with bones still runs out, the plan without them answers as a CEILING — but only where it
// finishes THIS craft: always for optional bones, and for required ones only when every slot keeps a
// member that is not carved (a carved mod named as an alternative), since otherwise that plan never
// places the carved mod.
//
// The solve without bones — and a craft that takes no bone path at all — is itself built up from
// smaller crafts where it is big enough (markovBuildUp.ts): one target at a time, cheapest first, each
// level seeding the next. The solve with bones is still seeded from the full plan without them, so it is
// in effect the top level of that build-up.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import { slotIndexGroups } from './slots.ts';
import {
  BONE_KEYS, boneRole, markovFromItem, type MarkovOptions, type MarkovProgress, type MarkovResult,
} from './markovFromItem.ts';
import { markovBuiltUp, type BuildUpOptions } from './markovBuildUp.ts';
import { lockCeilingOf, markovLocksLast } from './markovLockFree.ts';

export { BONE_KEYS };

/** With a ceiling in hand, the building of the solve with bones may take at least this long, whatever the Search effort. */
export const BUILD_MILLIS = 60_000;

export interface BoneFreeOptions {
  /** The clock the solve without bones gets, apart from the one with them (`MarkovOptions.maxMillis`). */
  readonly maxMillis?: number;
  /**
   * The clock the solve WITH bones gets when the plan without them settled exactly and finishes this
   * craft — so a ceiling is already in hand (TODO 34). It never shortens: the solve keeps the larger of
   * this and `MarkovOptions.maxMillis`. Absent ⇒ the solve with bones keeps `MarkovOptions.maxMillis`,
   * which is what the tests rely on. A craft that settles sooner is unaffected; only one that would
   * have fallen back to the ceiling waits longer.
   */
  readonly withBonesMillis?: number;
  /** Its progress, apart from the solve with bones: they are two solves, each from nothing. */
  readonly onProgress?: (p: MarkovProgress) => void;
  /**
   * The smaller crafts a big solve is built up from (markovBuildUp.ts): their shared clock and their
   * progress. They serve the solve without bones, or — for a craft that takes no bone path — the one
   * solve there is. Absent ⇒ that module's defaults.
   */
  readonly smaller?: BuildUpOptions;
}

/**
 * The targets the first solve (without bones) is for, and whether its plan also finishes the full craft —
 * or undefined when this craft is solved once, as it always was: no bones, a craft that cannot start
 * over, an item that already carries a carved mod, or nothing left once the carved targets are dropped.
 */
export function boneFreeCraft(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
): { readonly targets: readonly TierTarget[]; readonly finishes: boolean } | undefined {
  if (opts.restartCost === undefined) return undefined;
  const role = boneRole(data, prices, start, targets, opts.policy);
  if (role === 'optional') return { targets, finishes: true };
  if (role !== 'required') return undefined;
  const carved = (modId: string): boolean => data.mods.get(modId)?.source === 'desecrated';
  // Required by what the item already holds, not by a target: the craft without bones is not a craft.
  if ([...start.prefixes, ...start.suffixes].some((p) => p.desecrated === true || carved(p.modId))) return undefined;
  const rest = targets.filter((t) => !carved(t.modId));
  // A shortcut, not a rule: a first solve with no targets is refused at once, leaving nothing to seed.
  if (rest.length === 0) return undefined;
  // Grouped as the solver groups them (slots.ts): a slot with a member left is a slot the plan fills.
  const finishes = slotIndexGroups(targets).every((g) => g.some((i) => !carved(targets[i]!.modId)));
  return { targets: rest, finishes };
}

/**
 * `markovFromItem` — for a craft with bones that can start over, solved without bones first (the carved
 * targets dropped, where there are any) and seeded from that plan; answered by that plan, marked
 * `withoutBones` with `bound: 'upper'`, when the solve with bones still runs out, reaches nothing lower,
 * and that plan finishes this craft. Any other craft is solved as it was.
 */
export function markovBoneFreeFirst(
  data: PatchData, prices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
  first: BoneFreeOptions = {},
): MarkovResult {
  const craft = boneFreeCraft(data, prices, start, targets, opts);
  if (!craft) return markovBuiltUp(data, prices, start, targets, opts, first.smaller);
  // A play-out is for the answer, and the solve with bones has its own clock and progress.
  const { replay: _replay, onProgress: _onProgress, maxMillis: _maxMillis, ...same } = opts;
  const free = markovLocksLast(data, prices, start, craft.targets, {
    ...same,
    keepRoutes: true,
    whittling: false, // only the answer takes the second pass (markovWhittled.ts)
    policy: { excluded: new Set([...(opts.policy?.excluded ?? []), ...BONE_KEYS]) },
    ...(first.maxMillis === undefined ? {} : { maxMillis: first.maxMillis }),
    ...(first.onProgress ? { onProgress: first.onProgress } : {}),
  }, first.smaller);
  const seed = free.feasible && free.bound === 'exact' ? free.routes : undefined;
  // A ceiling in hand — the plan without bones settled (it seeds) and finishes this craft — is what makes
  // waiting longer for the solve with bones safe: if it still runs out, that ceiling answers as always.
  const longer = craft.finishes && first.withBonesMillis !== undefined
    ? { maxMillis: Math.max(opts.maxMillis ?? 0, first.withBonesMillis), buildMillis: Math.max(BUILD_MILLIS, first.withBonesMillis),
      ...(opts.maxMillis === undefined ? {} : { whittlingMillis: opts.maxMillis }) } : {};
  // What the plan without bones costs also says which locks can pay in this one, where it finishes this craft.
  const lockCeiling = opts.lockCeiling ?? (craft.finishes ? lockCeilingOf(free, opts.restartCost) : undefined);
  const given = lockCeiling === undefined ? opts : { ...opts, lockCeiling };
  const res = markovFromItem(data, prices, start, targets, seed ? { ...given, ...longer, seedFrom: seed } : given);
  if (!craft.finishes) return res;
  // Nothing, or a ceiling: what a solve that can start over leaves when it runs out.
  const unsettled = res.stoppedEarly === true || (res.feasible && res.bound === 'upper');
  return unsettled ? lowerCeiling(res, free) : res;
}

/**
 * Which of the two to give: the plan without bones, as a ceiling, when it settled and the solve with
 * bones reached nothing lower — one that ran out on a ceiling of its own may already be under it.
 */
export function lowerCeiling(withBones: MarkovResult, withoutBones: MarkovResult): MarkovResult {
  if (!withoutBones.feasible || withoutBones.bound !== 'exact') return withBones;
  if (withBones.feasible && withBones.expectedCost <= withoutBones.expectedCost) return withBones;
  return { ...withoutBones, converged: false, bound: 'upper', withoutBones: true, ...(withBones.outOfRoom ? { outOfRoom: true } : {}) };
}
