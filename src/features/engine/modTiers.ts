import type { EngineMod } from '../../lib/engine';

/** The best tier (lowest number) the item level can roll, or null when the level reaches none of them. */
export const bestTier = (mod: EngineMod, level: number): number | null =>
  mod.tiers.find((t) => t.ilvl <= level)?.display ?? null;

/** The lowest item level that can roll the modifier at all. */
export const firstLevel = (mod: EngineMod): number => Math.min(...mod.tiers.map((t) => t.ilvl));
