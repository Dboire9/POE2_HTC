import type { AffixType, ItemBase, ItemLimits, ItemState, PlacedMod, Rarity, SlotChange } from './types.ts';

/**
 * What an item holds when nothing says otherwise: three modifiers a side, and ONE crafted modifier
 * (0.5.0: "items can only have 1 crafted modifier at a time" — Essences, Perfect Essences and Alloys
 * count together, see `isEssenceMod`).
 *
 * Read these through `limitsOf` rather than reaching for the constant below: a socketed rune raises
 * one of them, and a limit read from a constant is a limit a rune cannot reach.
 */
export const DEFAULT_LIMITS: ItemLimits = { prefixes: 3, suffixes: 3, crafted: 1 };

/** The default per-side limit, for the few callers that have no base in hand. */
export const MAX_AFFIXES_PER_SIDE = DEFAULT_LIMITS.prefixes;

/** What this base can hold: its own limits, or the game's defaults. */
export function limitsOf(base: ItemBase | undefined): ItemLimits {
  return base?.limits ?? DEFAULT_LIMITS;
}

/** The part of the limits a side's room is read from. */
export type SideLimits = Pick<ItemLimits, 'prefixes' | 'suffixes' | 'change'>;

/**
 * How many modifiers one side holds at a rarity: the ONE place that knows a Magic item holds one a side.
 *
 * The game's glossary ("Changes to Allowed Modifier Count"): *"changes to the number of Prefixes or Suffixes allowed on
 * an item are applied to the base limit imposed by the item's Rarity"* — so "+1 Suffix" is 1 + 2 when Magic and 3 + 4
 * when Rare, and an Absent Amulet (-1 and -1) holds nothing while Magic. No side goes below none.
 */
export function sideLimit(rarity: Rarity, side: AffixType, limits: SideLimits = DEFAULT_LIMITS): number {
  const key = side === 'prefix' ? 'prefixes' : 'suffixes';
  if (rarity === 'normal') return 0;
  return rarity === 'rare' ? limits[key] : Math.max(0, 1 + (limits.change?.[key] ?? 0));
}

/** Both sides at once. A white item is asked about what it turns into, a Rare, as it always was. */
export const slotLimitsAt = (rarity: Rarity, limits: SideLimits): Pick<ItemLimits, 'prefixes' | 'suffixes'> =>
  (rarity === 'magic' ? { prefixes: sideLimit('magic', 'prefix', limits), suffixes: sideLimit('magic', 'suffix', limits) } : limits);

/** What the item itself has room for a side, at its own rarity. */
export const slotLimitsOf = (item: ItemState): Pick<ItemLimits, 'prefixes' | 'suffixes'> => slotLimitsAt(item.rarity, limitsOf(item.base));

/** The limits of a base whose own text changes them. */
export const changedLimits = (change: SlotChange): ItemLimits => ({
  prefixes: DEFAULT_LIMITS.prefixes + change.prefixes, suffixes: DEFAULT_LIMITS.suffixes + change.suffixes,
  crafted: DEFAULT_LIMITS.crafted, change,
});

/** A fresh white (normal, unmodified) item on `base` at `level` (default 100, matching Java). */
export function whiteItem(base: ItemBase, level = 100): ItemState {
  return { base, level, rarity: 'normal', prefixes: [], suffixes: [] };
}

export function prefixCount(item: ItemState): number {
  return item.prefixes.length;
}

export function suffixCount(item: ItemState): number {
  return item.suffixes.length;
}

export function prefixesFull(item: ItemState): boolean {
  return item.prefixes.length >= limitsOf(item.base).prefixes;
}

export function suffixesFull(item: ItemState): boolean {
  return item.suffixes.length >= limitsOf(item.base).suffixes;
}

/** Immutable add — returns a new item with `placed` on the given side. */
export function withAffix(item: ItemState, type: 'prefix' | 'suffix', placed: PlacedMod, rarity?: Rarity): ItemState {
  const next: ItemState = {
    base: item.base,
    level: item.level,
    rarity: rarity ?? item.rarity,
    prefixes: type === 'prefix' ? [...item.prefixes, placed] : item.prefixes,
    suffixes: type === 'suffix' ? [...item.suffixes, placed] : item.suffixes,
  };
  return next;
}
