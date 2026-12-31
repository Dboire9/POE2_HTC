// FAMILY SIBLINGS — the other mods a target shares a family with, and what rolling one does to it.
//
// A family is an exclusion group: an item holds at most one mod of it. For most targets the family IS
// the target — one mod at several tiers — and the lattice's `blocked` bit ("the family is taken by an
// off-tier roll") covers every collision there is. But a family can hold DIFFERENT mods. A Wand's Fire,
// Cold, Lightning, Chaos and Physical spell-damage prefixes are one family, and so are its six "+level
// to … spell skills" suffixes; a Precursor Tablet's "additional Essence" prefix shares a family with its
// "chance to contain Essences" suffix. Rolling any of them blocks the target exactly as an off-tier roll
// does, until it is removed. The lattice used to count them as junk that blocks nothing, which made the
// true expected cost too LOW — measured at 2.8 standard errors on a Wand wanting +Fire spell levels.
//
// Two treatments, by what the sibling can be told apart from:
//
//   - SAME SIDE, blocking ONE target: it is `blocked`, full stop. It sits in the target's family on the
//     target's side, one pick of a removal takes it, and after that the family is free — every property
//     an off-tier roll has. Its weight joins the target's below-tier weight and no state changes shape.
//     A carved hybrid ("+Str +Dex" against a Strength target) qualifies too: its other family touches no
//     target, and the lattice never tracks a family no target is in — the same approximation it makes
//     for every junk mod. Several positions of ONE family on that side ("rolled Cast Speed, or the Essence's")
//     are one case too: it is `blocked` on the first rolled one, and the shared family keeps the rest off.
//   - The OTHER side, or two targets of DIFFERENT families blocked at once: `blocked` counts a slot on the target's side and
//     marks one target, so it cannot say this. The sibling becomes a position of its own, an OBSTACLE:
//     in no slot, never wanted, tracked like a target and conflicting with whatever it blocks.
//     `isAccepting` treats one on the item as junk.
//
//   - Same side, but the target has TWO families and a different mod can hold each ("+Dexterity and Intelligence" beside a
//     Dexterity and an Intelligence): `blocked` is one modifier in one slot, so with both on the item it saw a free place where
//     there was none (random craft 67, 2026-12-31). Every sibling of such a target is an obstacle, where the positions that takes
//     fit (`MAX_POSITIONS`); past that they are `blocked` as ever, and the cost may read a little low. Only the three carved
//     pairs of attributes are like this on the shipped data.
//
// A third kind of obstacle is no sibling: the other attributes a wanted Perfect Essence of the Infinite can
// give (`essenceRivals`, passed in as `rivals`). One of them on the item is a crafted mod in the way of the next
// try, which plain junk could not say. A REGULAR Essence's wrong attribute needs none: that Essence is never
// played twice on an item, so it lands as junk (markovActions.ts `essenceOutcomes`). A rolled attribute blocks
// the crafted one of its family, so it is `blocked` on that rival's position, which takes it out of the next pick.
//
// Crafts whose targets share a family with nothing the base can roll get no siblings and no obstacles,
// and every number they produce is unchanged — `siblings.test.ts` holds that to the byte.

import type { ItemBase, Mod, PatchData } from '../../engine/src/types.ts';
import { familiesOf, resolveMod } from '../../engine/src/pool.ts';
import type { McTarget, ObstacleMasks } from './markovState.ts';
import { bit, representative } from './markovState.ts';

/** The most positions the MDP models: `resolveProblem` refuses past it. */
export const MAX_POSITIONS = 9;

export interface Siblings {
  /** The targets, then any obstacle positions — the list the lattice indexes. */
  readonly list: readonly McTarget[];
  readonly obstacles: ObstacleMasks;
  /** Per position: the same-side siblings whose roll lands it as `blocked`. Empty for an obstacle but a rival. */
  readonly sameSide: readonly (readonly Mod[])[];
  /** Mod id → the position a same-side sibling blocks, for reading a real item and a boss's draw. */
  readonly blocks: ReadonlyMap<string, number>;
}

/**
 * Whether two of `others` can stand in the way of a target of families `fams` AT ONCE: one through each family, sharing none
 * between them, and not both a bone's (an item takes one). "+Dexterity and Intelligence" beside a Dexterity and an Intelligence.
 */
function canBlockTwice(fams: readonly string[], others: readonly Mod[]): boolean {
  if (fams.length < 2) return false;
  const inTheWay = others.map((mod) => ({ mod, fams: familiesOf(mod) })).filter((o) => o.fams.some((f) => fams.includes(f)));
  return inTheWay.some((a, k) => inTheWay.slice(k + 1).some((b) =>
    !a.fams.some((f) => b.fams.includes(f)) && !(a.mod.source === 'desecrated' && b.mod.source === 'desecrated')));
}

/**
 * Find every mod the base can roll — normal pool, and the desecrated one when a Desecration is in play —
 * that shares a family with a target without being one, and sort it into a same-side block or an
 * obstacle position. With no Desecration a carved mod can never land, so it is not looked at: an
 * obstacle nothing can place would only double the lattice.
 */
export function resolveSiblings(
  data: PatchData, pools: ItemBase['pools'], targets: readonly McTarget[], desecratable: boolean,
  rivals: readonly Mod[] = [],
  /** Mods the item STARTS with that no pool can roll — crafted ones — and that may block a target all the same. */
  held: readonly Mod[] = [],
  /** Track apart the mods that can block one target two at a time, where that fits. False counts the fewest positions a craft takes. */
  apart = true,
): Siblings {
  const members = new Set([...targets.flatMap((t) => t.mods.map((m) => m.mod.id)), ...rivals.map((m) => m.id)]);
  const famsOf = targets.map((t) => familiesOf(representative(t)));
  const sameSide: Mod[][] = targets.map(() => []);
  /** Rivals no target wants: obstacles in the end, but a rolled mod of a rival's family is told apart (above). */
  const wantedIds = new Set(targets.flatMap((t) => t.mods.map((m) => m.mod.id)));
  const loneRivals = rivals.filter((m) => !wantedIds.has(m.id));
  const rivalBlocks = new Map<string, Mod[]>();
  const blocks = new Map<string, number>();
  // Obstacles are grouped by side, source and their FULL family set: members then exclude each other
  // (they share a family), are removed and re-added by the same actions, and occupy the same families
  // once on the item — the conditions `mergeSlots` asks of a merged position.
  const groups = new Map<string, Mod[]>();

  const rollable = [...new Set([
    ...pools.normal.prefixes, ...pools.normal.suffixes,
    ...(desecratable ? [...pools.desecrated.prefixes, ...pools.desecrated.suffixes] : []),
  ])];
  /** The one position to write a block on, when every position it hits shares one family set on one side; else -1. */
  const oneBlock = (hit: readonly number[]): number => {
    const key = (i: number): string => `${targets[i]!.type}|${[...famsOf[i]!].sort().join('+')}`;
    if (hit.some((i) => key(i) !== key(hit[0]!))) return -1;
    return hit.find((i) => representative(targets[i]!).source === 'normal') ?? hit[0]!;
  };
  const others = [...rollable.map((id) => resolveMod(data, id)), ...held].filter((mod) => !members.has(mod.id));
  const twice = targets.map((t, i) => apart && canBlockTwice(famsOf[i]!, others.filter((m) => m.type === t.type)));
  for (const mod of others) {
    const { id } = mod;
    const fams = familiesOf(mod);
    const hit = famsOf.flatMap((f, i) => (f.some((x) => fams.includes(x)) ? [i] : []));
    if (hit.length === 0) {
      const of = loneRivals.filter((m) => m.type === mod.type && familiesOf(m).some((x) => fams.includes(x)));
      // One that takes two rivals out at once (a carved "+Str +Dex") stays plain junk: a pick slightly too wide.
      if (of.length === 1) (rivalBlocks.get(of[0]!.id) ?? rivalBlocks.set(of[0]!.id, []).get(of[0]!.id)!).push(mod);
      continue;
    }
    const only = oneBlock(hit);
    if (only >= 0 && mod.type === targets[only]!.type && !twice[only]) {
      sameSide[only]!.push(mod);
      blocks.set(id, only);
      continue;
    }
    const key = `${mod.type}|${mod.source}|${[...fams].sort().join('+')}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(mod);
  }

  for (const mod of loneRivals) groups.set(mod.id, [mod]);

  const list: McTarget[] = [...targets];
  let prefix = 0;
  let suffix = 0;
  for (const mods of groups.values()) {
    const type = mods[0]!.type;
    if (type === 'prefix') prefix |= bit(list.length); else suffix |= bit(list.length);
    // Any tier of an obstacle blocks, so every tier "fills" it: it is present or absent, never blocked.
    const over = rivalBlocks.get(mods[0]!.id) ?? [];
    for (const m of over) blocks.set(m.id, list.length);
    list.push({ mods: mods.map((mod) => ({ mod, minIndex: 0 })), type, fractured: false, obstacle: true });
    sameSide.push(over);
  }
  if (list.length > MAX_POSITIONS && twice.some(Boolean)) return resolveSiblings(data, pools, targets, desecratable, rivals, held, false);
  const onPrefix = list.reduce((m, t, i) => (t.type === 'prefix' ? m | bit(i) : m), 0);
  return { list, obstacles: { prefix, suffix, onPrefix }, sameSide, blocks };
}
