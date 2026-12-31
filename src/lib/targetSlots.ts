// TARGET SLOTS — the app-side rules for a target whose slots may hold alternatives.
//
// A slot is one position on the finished item. It usually holds one mod; it may hold several, any one
// of which fills it ("Extra Cold or Extra Lightning, I don't care which"). So a target can name more
// candidates than the six mods an item holds, and the LIMIT MOVED: three prefixes and three suffixes
// are limits on SLOTS, not on candidates.
//
// Both planner tabs need these rules and used to hold their own copy — with different wording and, on
// the item tab, a target picker that enforced no cap at all. One module, so they cannot drift again.

import type { EngineMod, TargetInput } from './engineTypes.ts';
import { modFamilies } from './engineTypes.ts';
import { isTwin } from './heldTwins.ts';
import type { ItemLimits } from '../../packages/engine/src/types.ts';
import { sideLimit } from '../../packages/engine/src/item.ts';
import type { Spare } from '../../packages/optimizer/src/slots.ts';
import { NO_SPARE } from '../../packages/optimizer/src/slots.ts';

/** Most slots one side of an item can hold. The item's own limit, unchanged by alternatives. */
export const MAX_PER_SIDE = 3;

/** One position on the finished item, and the candidates any one of which fills it. */
export interface Slot {
  /** The shared `slot` id, or undefined for a lone target that has never been grouped. */
  readonly id: number | undefined;
  readonly type: 'prefix' | 'suffix';
  /** Indices into the target array, in the order they were added. Never empty. */
  readonly members: readonly number[];
}

/**
 * Group a target list into slots, in order of first appearance.
 *
 * An unslotted target is a slot of its own and can never join a numbered one — including slot 0, which
 * `slot ?? 0` would silently merge it into. Mirrors `slotIndexGroups` in the optimizer deliberately:
 * the two must agree about which candidates are alternatives or the app will show one craft and solve
 * another.
 */
export function slotsOf(targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>): Slot[] {
  const slots: Slot[] = [];
  const mutable: { id: number | undefined; type: 'prefix' | 'suffix'; members: number[] }[] = [];
  const at = new Map<number, number>();
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    const type = modById.get(t.modId)?.type ?? 'prefix';
    if (t.slot === undefined) { mutable.push({ id: undefined, type, members: [i] }); continue; }
    const found = at.get(t.slot);
    if (found === undefined) { at.set(t.slot, mutable.length); mutable.push({ id: t.slot, type, members: [i] }); }
    else mutable[found]!.members.push(i);
  }
  for (const s of mutable) slots.push(s);
  return slots;
}

/** What makes two slots the same choice: the same modifiers at the same tiers. A lone modifier is no choice, so it is its own. */
const choiceKey = (slot: Slot, targets: readonly TargetInput[]): string => (slot.members.length < 2 ? `alone ${slot.members[0]}`
  : slot.members.map((i) => `${targets[i]!.modId}@${targets[i]!.tierDisplay}`).sort().join('|'));

/** A slot as the target list draws it: one asked twice is one row, "any two of" (repeats.ts in the optimizer). */
export interface Place extends Slot {
  /** How many of its modifiers the finished item holds. */
  readonly need: number;
}
export function placesOf(slots: readonly Slot[], targets: readonly TargetInput[]): Place[] {
  const at = new Map<string, Place>();
  for (const s of slots) {
    const key = choiceKey(s, targets);
    const before = at.get(key);
    at.set(key, before ? { ...before, need: before.need + 1 } : { ...s, need: 1 });
  }
  return [...at.values()];
}

/** The ids of the slots asking the same choice as slot `id`, itself first. */
export function sameChoice(targets: readonly TargetInput[], id: number): number[] {
  const slots = slotsOf(targets, new Map());
  const mine = slots.find((s) => s.id === id);
  if (!mine) return [id];
  const key = choiceKey(mine, targets);
  return [id, ...slots.flatMap((s) => (s.id !== undefined && s.id !== id && choiceKey(s, targets) === key ? [s.id] : []))];
}

/** The target with slot `id` asked `need` times over: two of its modifiers instead of one, or back. */
export function askedTimes(targets: readonly TargetInput[], id: number, need: number): TargetInput[] {
  const [, ...copies] = sameChoice(targets, id);
  const extra = new Set(copies.slice(need - 1));
  let out = targets.filter((t) => t.slot === undefined || !extra.has(t.slot));
  for (let n = 1 + copies.length; n < need; n++) {
    const slot = nextSlotId(out);
    out = [...out, ...targets.filter((t) => t.slot === id).map((t) => ({ ...t, slot }))];
  }
  return out;
}

/** The target with these modifiers added: to a new slot of their own, or as alternatives to slot `into` wherever it is asked. */
export function withPicked(targets: readonly TargetInput[], modIds: readonly string[], tierDisplay: number, into: number | null): TargetInput[] {
  const slots = into !== null ? sameChoice(targets, into) : modIds.length > 1 ? [nextSlotId(targets)] : [undefined];
  return [...targets, ...slots.flatMap((slot) => modIds.map((modId) => (slot === undefined ? { modId, tierDisplay } : { modId, tierDisplay, slot })))];
}

/**
 * The target without these modifiers. A slot down to its last candidate is no longer a choice and loses its id, or it would
 * read as a one-item "any one of"; so does a choice asked as often as it has modifiers left, which is all of them.
 */
export function withoutMods(targets: readonly TargetInput[], modIds: readonly string[]): TargetInput[] {
  const left = targets.filter((t) => !modIds.includes(t.modId));
  const all = placesOf(slotsOf(left, new Map()), left).filter((p) => p.id !== undefined && p.need >= p.members.length);
  const alone = new Set(all.flatMap((p) => p.members));
  const copies = new Set(all.flatMap((p) => sameChoice(left, p.id!).slice(1)));
  return left.flatMap((t, i) => (alone.has(i) ? [{ modId: t.modId, tierDisplay: t.tierDisplay }]
    : t.slot !== undefined && copies.has(t.slot) ? [] : [t]));
}

/**
 * How the `nth` place (0 first) of a choice stands against an item, given how each of its modifiers does: what is good enough
 * fills the first places, a modifier held too low the next.
 */
export function nthState(states: readonly ('have' | 'reroll' | 'add')[], nth: number): 'have' | 'reroll' | 'add' {
  const have = states.filter((s) => s === 'have').length;
  return have > nth ? 'have' : have + states.filter((s) => s === 'reroll').length > nth ? 'reroll' : 'add';
}

/**
 * Whether a Magic item can hold the whole target: one prefix and one suffix at most, give or take what
 * the base or a rune changes (`sideLimit`), alternatives counting once.
 * Reads the mods from the patch data, not a base's list, so it also answers for a craft about to be loaded.
 */
export function fitsOnMagic(targets: readonly TargetInput[], mods: ReadonlyMap<string, { readonly type: 'prefix' | 'suffix' }>, limits?: ItemLimits): boolean {
  const positions = { prefix: new Set<string>(), suffix: new Set<string>() };
  for (const t of targets) {
    const type = mods.get(t.modId)?.type;
    // A modifier this patch does not have: say no, so nothing is promised about it.
    if (!type) return false;
    positions[type].add(t.slot === undefined ? t.modId : `slot ${t.slot}`);
  }
  return positions.prefix.size <= sideLimit('magic', 'prefix', limits) && positions.suffix.size <= sideLimit('magic', 'suffix', limits);
}

/**
 * Every place on the finished item the target does not name, as free slots: what "Other modifiers are fine" asks
 * the planner for. Worked out from the target each time, so it follows as modifiers are added and removed.
 * Reads the patch data, like `fitsOnMagic`, so it also answers for a craft another base's list does not hold.
 */
export function unnamedSlots(
  targets: readonly TargetInput[], mods: ReadonlyMap<string, { readonly type: 'prefix' | 'suffix' }>,
  limits: { readonly prefixes: number; readonly suffixes: number },
): Spare {
  const named = { prefix: new Set<string>(), suffix: new Set<string>() };
  for (const t of targets) named[mods.get(t.modId)?.type ?? 'prefix'].add(t.slot === undefined ? t.modId : `slot ${t.slot}`);
  return {
    prefixes: Math.max(0, limits.prefixes - named.prefix.size),
    suffixes: Math.max(0, limits.suffixes - named.suffix.size),
  };
}

/** Slots in use per side — what the 3-per-side limit actually counts. */
export function slotCounts(
  targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>,
): { prefix: number; suffix: number } {
  const slots = slotsOf(targets, modById);
  return {
    prefix: slots.filter((s) => s.type === 'prefix').length,
    suffix: slots.filter((s) => s.type === 'suffix').length,
  };
}

/** The per-side limits a base imposes, which a socketed rune may have raised. */
export interface SideLimits {
  readonly prefixes: number;
  readonly suffixes: number;
  readonly crafted?: number;
}

/**
 * Positions `side` has left, counting NAMED slots and FREE slots together.
 *
 * One definition, because two callers ask the same question for opposite reasons: `whyNotAdd` refuses
 * a mod when the answer is 0, and the picker's "Any" row is offered while it is above it. They used to
 * be one expression inlined in the guard, and the moment free slots existed that expression had to be
 * read from two places — a free slot fills a position just as a named one does, so a side holding three
 * named suffixes has no room for a free one and a side holding two has room for exactly one.
 */
export function roomOnSide(
  side: 'prefix' | 'suffix',
  targets: readonly TargetInput[],
  modById: ReadonlyMap<string, EngineMod>,
  opts: { readonly limits?: SideLimits; readonly spare?: Spare } = {},
): number {
  const counts = slotCounts(targets, modById);
  const spare = opts.spare ?? NO_SPARE;
  const used = side === 'prefix' ? counts.prefix + spare.prefixes : counts.suffix + spare.suffixes;
  const cap = (side === 'prefix' ? opts.limits?.prefixes : opts.limits?.suffixes) ?? MAX_PER_SIDE;
  return Math.max(0, cap - used);
}

/** A slot id no existing slot uses, for the next group. Ids are opaque — only equality matters. */
export function nextSlotId(targets: readonly TargetInput[]): number {
  let max = -1;
  for (const t of targets) if (t.slot !== undefined && t.slot > max) max = t.slot;
  return max + 1;
}

/**
 * Do two of this slot's alternatives sit in different families AND ask different tiers?
 *
 * A PLANNER fact, not a game rule: nothing here stops the craft, and the answer the app gives is the
 * same either way. It is about how long the answer takes.
 *
 * The solver has two ways to make a slot's alternatives cheap. Same-family alternatives merge outright
 * — only one can ever be on the item, so they share a single bit, and their tiers are irrelevant to
 * that. Different-family alternatives cannot merge (both can land, and each takes a different mod out
 * of the pool), so the most the solver can do is stop tracking WHICH of them is in which state — and
 * that needs them to be indistinguishable, which asking different tiers of them destroys.
 *
 * So this is exactly the case the player can do something about, and the only one worth a line: the
 * data conditions (matching weights, no shared family) are not theirs to change.
 *
 * Matching the tiers is NECESSARY, not sufficient — the copy must not promise a speed-up it cannot
 * guarantee, only name what is standing in the way.
 */
/**
 * The one line the app says about it, kept here so both tabs say it identically — the reason this
 * module exists at all. Names the mechanism and the fix, promises no number: matching the tiers is
 * necessary for the solver to fold these together, not sufficient.
 */
export const MIXED_TIER_NOTE =
  'These alternatives ask different tiers, so the solver tracks them separately — slower to compute, '
  + 'same answer. Asking the same tier of each lets it treat them as one.';

export function mixedTierAlternatives(
  slot: Slot, targets: readonly TargetInput[], modById: ReadonlyMap<string, EngineMod>,
): boolean {
  // Worst acceptable tier index, exactly as `minTierIndexOf` computes it for the engine: display is
  // 1-based from the best, the engine counts up from the worst.
  const floorOf = (t: TargetInput): number => {
    const n = modById.get(t.modId)?.tiers.length ?? 0;
    return Math.max(0, Math.min(n - 1, n - t.tierDisplay));
  };
  for (let a = 0; a < slot.members.length; a++) {
    for (let b = a + 1; b < slot.members.length; b++) {
      const ta = targets[slot.members[a]!]!;
      const tb = targets[slot.members[b]!]!;
      if (floorOf(ta) === floorOf(tb)) continue;
      const fa = modFamilies(modById.get(ta.modId));
      const fb = modFamilies(modById.get(tb.modId));
      if (!fa.some((f) => fb.includes(f))) return true;
    }
  }
  return false;
}

/** Why a mod cannot be added, in the user's words — or `null` when it can. */
export type AddBlock = string | null;

/**
 * Can `mod` be added — as a new slot, or as an alternative to the slot at `intoSlot`?
 *
 * The two differ in exactly two rules, and both differences are the point of the feature:
 *
 *  - **The side cap does not apply** when joining a slot. No new slot is created, so a fourth prefix
 *    CANDIDATE on a target that has three prefix slots is legal — only one of them ends up on the item.
 *  - **Family collision is allowed inside the slot.** Siblings are the ordinary alternative
 *    (`#% increased Fire / Cold / Lightning Damage` are one family), and they collide by definition.
 *    Across slots it stays forbidden: two slots wanting one family could never both be filled.
 *
 * The one-desecrated and one-essence caps are counted over CANDIDATES, not over slots, which is
 * stricter than the game needs — two slots could each offer a desecrated alternative and no single
 * finished item would hold two. The solver rejects that list outright, so the UI refuses it here where
 * the reason can be said plainly rather than surfacing later as an unreachable target.
 */
export function whyNotAdd(
  mod: EngineMod,
  targets: readonly TargetInput[],
  modById: ReadonlyMap<string, EngineMod>,
  opts: {
    readonly intoSlot?: number;
    readonly hasFractured?: boolean;
    /**
     * The item's own limits, which a socketed rune may have raised: three a side and one crafted
     * modifier when absent. `crafted` counts Essences, Perfect Essences and Alloys together.
     */
    readonly limits?: SideLimits;
    /**
     * Free slots the player has already asked for, per side (`Spare`).
     *
     * They occupy positions on the finished item exactly as a named slot does, so they count toward the
     * side cap — three named suffix slots plus a free one is four suffixes on a three-suffix base. The
     * solver would make that free slot silently INERT (`enumerateStates` never emits a state past the
     * cap), which is the right answer for a solver and the wrong one for a picker: the player would add
     * a fourth thing, see it listed, and get a plan that ignored it. Refusing here is where the reason
     * can be read.
     */
    readonly spare?: Spare;
  } = {},
): AddBlock {
  const slots = slotsOf(targets, modById);
  const joining = opts.intoSlot === undefined ? undefined : slots.find((s) => s.id === opts.intoSlot);
  if (targets.some((t) => t.modId === mod.id)) return 'Already in the target';

  if (joining) {
    if (mod.type !== joining.type) {
      return `This slot holds ${joining.type}es — an alternative has to sit on the same side`;
    }
  } else {
    if (roomOnSide(mod.type, targets, modById, opts) === 0) {
      const cap = (mod.type === 'prefix' ? opts.limits?.prefixes : opts.limits?.suffixes) ?? MAX_PER_SIDE;
      return `This side is full (max ${cap})`;
    }
  }

  // Families held by every OTHER slot. The slot being joined is exempt: its members are alternatives,
  // so they are meant to be mutually exclusive. So is its repeat, which the modifier joins with it.
  const joins = new Set(joining?.id === undefined ? [] : sameChoice(targets, joining.id));
  const taken = new Map<string, string>();
  for (const s of slots) {
    if (s.id !== undefined && joins.has(s.id)) continue;
    for (const i of s.members) {
      const held = modById.get(targets[i]!.modId);
      for (const f of modFamilies(held)) taken.set(f, held!.text);
    }
  }
  // Named by the modifier that holds the family: the family's own id is the data's, not a word the game shows.
  const clash = modFamilies(mod).find((f) => taken.has(f));
  if (clash !== undefined) return `Can’t be on one item with “${taken.get(clash)}”`;

  // A CRAFTED modifier is an Essence, a Perfect Essence or an Alloy: the engine's source for the last
  // two is `perfect_essence`, and `isEssenceMod` counts all three together. 0.5.0 states the cap —
  // "items can only have 1 crafted modifier at a time" — and a socketed Astrid's Creativity ("Can have
  // 1 additional Crafted Modifier") raises it, which is what `limits.crafted` carries here.
  const isCrafted = (m: EngineMod | undefined): boolean =>
    m?.source === 'essence' || m?.source === 'perfect' || m?.source === 'alloy';
  const craftedCap = opts.limits?.crafted ?? 1;
  if (isCrafted(mod) && new Set(targets.filter((t) => isCrafted(modById.get(t.modId))).map((t) => t.modId)).size >= craftedCap) {
    return craftedCap === 1
      ? 'An item holds one crafted modifier — Essence, Perfect Essence or Alloy. Socket Astrid’s Creativity to allow a second.'
      : `An item holds ${craftedCap} crafted modifiers, and this target already names that many`;
  }
  if (mod.source === 'essence' && opts.hasFractured) {
    return 'Can’t use a regular essence with a fractured mod — it needs a Magic start, a fracture forces a Rare';
  }
  /*
   * At most one desecrated mod on the FINISHED ITEM — which stopped meaning "at most one in the target"
   * the moment slots existed.
   *
   * "Carved Cast Speed, or failing that a normal one" is an ordinary ask, and a second slot may say the
   * same thing: however they resolve, only one carved mod ends up on the item. What cannot be satisfied
   * is a target where two slots offer NOTHING BUT carved mods — then every way of filling them lands
   * two. So the test is on the slots that are FORCED, not on how many carved candidates exist.
   */
  if (mod.source === 'desecrated') {
    const carvedOnly = (s: Slot, extra: boolean): boolean => {
      const members = s.members.map((i) => modById.get(targets[i]!.modId));
      return (members.length > 0 || extra) && members.every((m) => m?.source === 'desecrated');
    };
    const forced = slots.filter((s) => carvedOnly(s, false)).length
      // The mod being added: joining a slot can only keep it forced, never make it so; a NEW slot is
      // forced by definition, since this mod would be its only member.
      + (joining ? 0 : 1);
    if (forced > 1) {
      return 'Another slot can only be filled by a desecrated mod, and an item holds one — give one of them a non-desecrated alternative';
    }
  }
  return null;
}

/**
 * The fractured modifiers of an item that the target neither names nor leaves a free place for — what stops the solver, since
 * the finished item keeps them (`resolveProblem`, markovProblem.ts). None where one of them could not be added to the target
 * either: a side already full, or a family it wants another modifier of.
 */
export function lockedWithoutPlace(
  locked: readonly EngineMod[], targets: readonly TargetInput[], spare: Spare, modById: ReadonlyMap<string, EngineMod>, limits: SideLimits,
): readonly EngineMod[] {
  // Named under its own id, or as the same modifier rolled or from an Essence (heldTwins.ts).
  const unnamed = locked.filter((m) => !targets.some((t) => { const w = modById.get(t.modId); return t.modId === m.id || (w !== undefined && isTwin(m, w)); }));
  const over = [
    ...unnamed.filter((m) => m.type === 'prefix').slice(spare.prefixes),
    ...unnamed.filter((m) => m.type === 'suffix').slice(spare.suffixes),
  ];
  let wanted = targets;
  for (const m of over) {
    if (whyNotAdd(m, wanted, modById, { spare, limits }) !== null) return [];
    wanted = [...wanted, { modId: m.id, tierDisplay: 1 }];
  }
  return over;
}
