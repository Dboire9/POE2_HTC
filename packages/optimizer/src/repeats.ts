// THE SAME CHOICE ASKED TWICE — "any two of Fire, Cold and Lightning Resistance" (TODO 53).
//
// A target names it as two slots with the same alternatives, so whatever counts slots (the three a side holds, a share link, a
// saved craft) is right without knowing. Only a solver has to know that one modifier cannot fill both.
//
//   - The MDP keeps the alternatives once and asks for `need` of them. "At least 2 of these 3" is "at least one of every pair of
//     them", and "at least one of these" is what its goal already tests: `goalMasksOf` writes the one as the other.
//   - The linear planners expand a slot into one craft per alternative (slots.ts): a repeat takes only the ones after its twin's.
//
// Two slots that share a modifier and are NOT the same choice stay refused (markovProblem.ts): which one a roll fills would
// depend on what lands later.

import type { TierTarget } from './optimize.ts';
import { firstAlike, slotIndexGroups } from './slots.ts';

export interface Folded {
  /** The targets with every repeated slot left out: the list as given where nothing repeats. */
  readonly targets: readonly TierTarget[];
  /** For each slot of `targets`, how many of its modifiers the finished item holds. */
  readonly needs: readonly number[];
  /** For each slot as ASKED, which slot of `targets` it is. */
  readonly slotOf: readonly number[];
}

export function foldRepeats(targets: readonly TierTarget[]): Folded {
  const groups = slotIndexGroups(targets);
  const alike = firstAlike(targets, groups);
  const kept = [...new Set(alike)];
  const slotOf = alike.map((s) => kept.indexOf(s));
  const needs = kept.map((_, k) => slotOf.filter((x) => x === k).length);
  if (kept.length === groups.length) return { targets, needs, slotOf };
  const out = new Set(groups.flatMap((g, s) => (alike[s] === s ? [] : g)));
  return { targets: targets.filter((_, i) => !out.has(i)), needs, slotOf };
}

/**
 * Masks that are ALL touched exactly when at least `need` of `choices` are: every way of taking `choices.length - need + 1` of
 * them. A choice is the mask of the positions only one of which can be on the item (a rolled modifier and its Essence).
 */
export function goalMasksOf(choices: readonly number[], need: number): number[] {
  const size = choices.length - need + 1;
  const out: number[] = [];
  const take = (from: number, left: number, mask: number): void => {
    if (left === 0) { out.push(mask); return; }
    for (let i = from; i + left <= choices.length; i++) take(i + 1, left - 1, mask | choices[i]!);
  };
  take(0, size, 0);
  return out;
}
