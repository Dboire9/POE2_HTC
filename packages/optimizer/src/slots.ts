// SLOTS — the one place that knows which targets are alternatives for each other.
//
// A target carries an optional `slot`. Candidates sharing a slot fill it interchangeably ("Extra Cold
// or Extra Lightning, I don't care which"), so a target list may name more candidates than the six mods
// an item holds. A target with no `slot` is a slot of its own, which is what every target meant before
// slots existed — so a caller that has never heard of them gets one slot per target and every helper
// here reduces to the identity it replaced.
//
// TWO CONSUMERS, AND THEY NEED OPPOSITE THINGS:
//
//   - The MDP (`markovFromItem`) needs `slotIndexGroups`, because it solves the disjunction DIRECTLY.
//     Its goal accepts any one member per slot, so a bad roll on the way to Cold that lands Lightning
//     is simply a finish. That is the whole value of a slot, and it is why the MDP must not be handed
//     an expansion.
//
//   - The linear planners (`optimizePareto`, `optimizeFromItem`, `alternatives`) need `expandSlots`,
//     because what they produce is a FIXED SEQUENCE. A route has to commit to a mod to name it in a
//     step, so a slot becomes one concrete route per member and the frontier carries them all. That is
//     honest for a route, and it also sidesteps the factorial: those planners permute their target
//     list, so nine candidates in one list would be 9! = 362,880 orderings against 6! = 720 for each
//     of three expansions.
//
// Expanding for the MDP would be WRONG, not merely slower: min(cost(Cold), cost(Lightning)) over
// separate solves throws away exactly the option value a slot buys.
//
// What the MDP then does with a slot's members — merge the same-family ones into a single bit, and
// stop distinguishing interchangeable cross-family ones — lives in markovSymmetry.ts. That is a
// SOLVER optimisation and deliberately not here: it changes how a craft is represented, never which
// candidates are alternatives, and the linear planners must not see any of it.

import type { TierTarget } from './optimize.ts';

/**
 * FREE SLOTS — positions on the finished item whose contents are not checked.
 *
 * "Three prefixes I want, and I don't care what the last suffix is." A free slot may hold any mod or
 * nothing at all, which is the whole difference from a slot with alternatives: alternatives enumerate
 * what would satisfy you, a free slot says nothing has to.
 *
 * It is a COUNT PER SIDE and never a target, and that distinction is the reason this feature is cheap.
 * A candidate costs a bit in `present`/`blocked` and doubles the lattice; the junk counters `jp`/`js`
 * are already state axes that `enumerateStates` fills in, so a free slot adds no states at all — it
 * only widens the accepting set, which makes the solve easier rather than harder. Naming every mod
 * that would do instead costs the opposite: nine candidates is ~20,952 states against ~2,916 at six,
 * and `MAX_CANDIDATES` refuses past that.
 *
 * Nothing else about the craft changes. `blocked` still has to be empty (see `isAccepting`), the side
 * caps still bound what an item can hold, and a free slot the side has no room for is simply
 * unreachable — `enumerateStates` never emits the state, so no caller has to check for it.
 */
export interface Spare {
  readonly prefixes: number;
  readonly suffixes: number;
}

/** No free slots — the finished item is exactly what was named, which is every craft that predates them. */
export const NO_SPARE: Spare = { prefixes: 0, suffixes: 0 };

/**
 * Indices of `targets`, grouped into slots, in order of first appearance.
 *
 * Keyed on `slot === undefined ? unique : slot` so an unslotted target can never collide with a
 * slotted one — including with a caller that numbers its slots 0, 1, 2 while leaving others bare.
 */
export function slotIndexGroups(targets: readonly TierTarget[]): number[][] {
  const groups: number[][] = [];
  const at = new Map<number, number>();
  for (let i = 0; i < targets.length; i++) {
    const slot = targets[i]!.slot;
    if (slot === undefined) { groups.push([i]); continue; }
    const found = at.get(slot);
    if (found === undefined) { at.set(slot, groups.length); groups.push([i]); } else groups[found]!.push(i);
  }
  return groups;
}

const keyOf = (group: readonly number[], targets: readonly TierTarget[]): string =>
  group.map((i) => `${targets[i]!.modId}@${targets[i]!.minTierIndex ?? 0}`).sort().join('|');

/**
 * For each slot of `slotIndexGroups(targets)`, the first slot asking the same choice: itself, but for a repeat. One modifier
 * asked twice is no choice, and is left for the planners to refuse.
 */
export function firstAlike(targets: readonly TierTarget[], groups: readonly (readonly number[])[] = slotIndexGroups(targets)): number[] {
  const seen = new Map<string, number>();
  return groups.map((g, s) => {
    if (g.length < 2) return s;
    const key = keyOf(g, targets);
    return seen.get(key) ?? (seen.set(key, s), s);
  });
}

/** Does any slot hold more than one candidate? False for every target list that predates slots. */
export function hasAlternatives(targets: readonly TierTarget[]): boolean {
  return slotIndexGroups(targets).some((g) => g.length > 1);
}

/** How many concrete target lists `expandSlots` produces: the product of the slot sizes, where no choice is asked twice. */
export function expansionCount(targets: readonly TierTarget[]): number {
  return expandSlots(targets).length;
}

/**
 * Every concrete target list: one candidate from each slot, `slot` stripped since nothing downstream
 * of the expansion has a disjunction left to resolve.
 *
 * A list with no alternatives expands to itself, so the callers' single-combination path stays exactly
 * the one they had — same objects, same order, same answer.
 *
 * A choice asked twice (repeats.ts) gives each PAIR of its modifiers once: a repeat takes only what comes after the pick before it.
 */
export function expandSlots<T extends TierTarget>(targets: readonly T[]): T[][] {
  const groups = slotIndexGroups(targets);
  const strip = (t: T): T => (t.slot === undefined ? t : ({ ...t, slot: undefined }));
  const alike = firstAlike(targets, groups);
  let out: { readonly list: T[]; readonly picked: readonly number[] }[] = [{ list: [], picked: [] }];
  groups.forEach((group, s) => {
    const before = alike.lastIndexOf(alike[s]!, s - 1);
    const inOrder = alike[s] === s ? group : [...group].sort((a, b) => (targets[a]!.modId < targets[b]!.modId ? -1 : 1));
    const first = alike[s] === s ? [] : [...groups[before]!].sort((a, b) => (targets[a]!.modId < targets[b]!.modId ? -1 : 1));
    const next: typeof out = [];
    for (const p of out) {
      const after = alike[s] === s ? -1 : first.indexOf(p.picked[before]!);
      inOrder.forEach((i, at) => { if (at > after) next.push({ list: [...p.list, strip(targets[i]!)], picked: [...p.picked, i] }); });
    }
    out = next;
  });
  if (out.length === 0) throw new Error(`the same choice is asked more often than it has modifiers: ${targets.map((t) => t.modId).join(', ')}`);
  return out.map((p) => p.list);
}

/**
 * Drop the expansions that could never be an item, keeping the ones that can.
 *
 * A per-item rule is not a per-target rule once slots exist. "Carved Cast Speed, or failing that a
 * normal one" in two slots is a fine ask — only one carved mod ever lands — but the ONE combination
 * that takes the carved member of both is not an item, and the linear planners rightly throw on it.
 * Throwing there would kill the whole merged search, so the illegal combinations are dropped before
 * they are run and the legal ones still produce routes.
 *
 * Returns every combination unchanged when there is nothing to drop, which is every craft without
 * alternatives — those planners keep exactly the validation, and the exact error messages, they had.
 */
export function itemLegalCombinations<T extends TierTarget>(
  combos: readonly T[][], isDesecrated: (modId: string) => boolean,
  /** The same rule for CRAFTED mods, against the base's cap — what essence twins (essenceTwins.ts) need:
   *  two slots each offering an Essence is a fine ask, the combination taking both is not an item. */
  crafted?: { readonly is: (modId: string) => boolean; readonly cap: number },
): T[][] {
  const legal = combos.filter((c) => c.filter((t) => isDesecrated(t.modId)).length <= 1
    && (!crafted || c.filter((t) => crafted.is(t.modId)).length <= crafted.cap));
  // Never return nothing: with no combination left, the caller must run one anyway so the planner's
  // own validator produces the real message rather than the caller inventing an empty frontier.
  return legal.length > 0 ? legal : [...combos];
}
