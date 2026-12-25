import type { ItemState, Mod, PatchData, Tier } from './types.ts';

export function resolveMod(data: PatchData, id: string): Mod {
  const m = data.mods.get(id);
  if (!m) throw new Error(`unknown mod id: ${id}`);
  return m;
}

/**
 * The minimum level that really applies to `mod`. poe2db `/us/Minimum_Modifier_Level`: *"Added random Modifiers are
 * at least this level or higher, except if a specific Modifier type would be excluded entirely from being able to
 * roll"*. So a mod with no rollable tier at or above `floor` keeps its best rollable tier, and only that one. An item
 * below the minimum refuses the currency altogether (same page): the floor stays, above every tier it can roll.
 */
export function floorFor(mod: Mod, floor: number, cap: number): number {
  if (floor <= 0 || floor > cap) return floor;
  let best = -1;
  for (const t of mod.tiers) if (t.ilvl <= cap && t.weight > 0 && t.ilvl > best) best = t.ilvl;
  return best >= 0 && best < floor ? best : floor;
}

/**
 * Sum of tier weights of a mod within [floor, cap] ilvl, from tier index `minIndex` upward.
 * - `floor` = currency-strength minimum ilvl (`CURRENCY_FLOOR`), never removing a mod entirely (`floorFor`).
 * - `cap`   = item level (a tier can only roll if its ilvl <= item level).
 * - `minIndex` = only count this tier and better ones (higher ilvl); default 0 = any tier.
 *
 * Mirrors ExaltAndRegalProbability.NormalCompute's weight accumulation.
 */
export function modTierWeight(mod: Mod, floor: number, cap: number, minIndex = 0): number {
  let w = 0;
  floor = floorFor(mod, floor, cap);
  for (let i = minIndex; i < mod.tiers.length; i++) {
    const t: Tier = mod.tiers[i]!;
    if (t.ilvl >= floor && t.ilvl <= cap) w += t.weight;
  }
  return w;
}

/**
 * Total weight of a pool (list of mod ids) within [floor, cap] ilvl.
 * With `exclude`, mods whose family is already on the item are dropped — the real game can't roll a
 * family it already carries, so the denominator shrinks as the item fills (family exclusion, D6).
 * Omit `exclude` for the Java-parity denominator (Crafting_Item.get_Base_Affixes_Total_Weight_By_Tier,
 * which does NOT exclude).
 */
export function poolTotalWeight(
  data: PatchData, modIds: readonly string[], floor: number, cap: number, exclude?: ReadonlySet<string>,
): number {
  let total = 0;
  for (const id of modIds) {
    const mod = resolveMod(data, id);
    if (exclude && excluded(mod, exclude)) continue;
    total += modTierWeight(mod, floor, cap);
  }
  return total;
}

/**
 * EVERY exclusion group a mod belongs to. Usually one, but some mods legitimately span several — a
 * desecrated "+Str +Int" rolls in both the Strength and Intelligence groups and must be blocked by,
 * and block, mods in either. `families` carries the full list when there's more than one; `family`
 * stays the primary (it keys the poe2db weight join and is what the UI labels).
 *
 * An empty family means "no exclusion group" and yields none, so unrelated blank-family mods can
 * never collide.
 */
export function familiesOf(mod: Mod): readonly string[] {
  // Whatever put the mod on the item. A CRAFTED modifier (Essence, Perfect Essence or Alloy) had groups of its own
  // from 2026-09-16 to 2026-12-25, because three real items carried a rolled and a crafted modifier of one family;
  // no item of the 1.0 league does (docs/engineering-notes.md).
  return mod.families && mod.families.length > 0 ? mod.families : mod.family ? [mod.family] : [];
}

/** The sources of a CRAFTED modifier: what an item's crafted cap counts (`isEssenceMod`, probability.ts). */
export const CRAFTED_SOURCES: ReadonlySet<Mod['source']> = new Set(['essence', 'perfect_essence']);

/**
 * Does `mod` collide with a set of already-occupied families? True if ANY of its groups is taken.
 * This is the single place exclusion is decided — call it rather than testing `.family` directly,
 * or multi-family mods silently lose the groups beyond the first.
 */
export function excluded(mod: Mod, occupied: ReadonlySet<string>): boolean {
  return familiesOf(mod).some((f) => occupied.has(f));
}

/** Families currently present on the item (used for family-exclusion). A mod with no family has no
 * exclusion group and contributes none; a multi-family mod contributes all of its groups. */
export function itemFamilies(data: PatchData, item: ItemState): Set<string> {
  const fams = new Set<string>();
  for (const p of [...item.prefixes, ...item.suffixes]) {
    // A throwaway names no mod, so it has no family to contribute — and none is needed: it is never of the
    // family the one step that sees it adds (`Throwaway.for`).
    if (p.throwaway) continue;
    for (const f of familiesOf(resolveMod(data, p.modId))) fams.add(f);
  }
  return fams;
}

/** True if `mod` may still be added to `item` (none of its families is already present). A mod with
 * no family has no exclusion group and is always available. */
export function familyAvailable(data: PatchData, item: ItemState, mod: Mod): boolean {
  return !excluded(mod, itemFamilies(data, item));
}
