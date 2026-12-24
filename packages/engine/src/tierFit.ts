import type { Mod, Tier } from './types.ts';

/**
 * Which tier produced a roll — the one place that decides it.
 *
 * Two resolvers need this answer and must never disagree about it: `resolveMods` reads the printed
 * text a player pastes, and `statLookup` reads the structured stat values a profile API serves. They
 * differ entirely in how they find the MOD and not at all in how they pin the TIER, so the tier half
 * lives here rather than being written twice. Two copies of "did this roll come from this tier" is
 * exactly the shape of the D8 pricing bug: one mechanic, two implementations, quietly diverging.
 */

/**
 * Is a value inside a tier's range?
 *
 * A "reduced" mod stores its range NEGATIVE — `#% reduced Attribute Requirements` keeps `[-35,-35]` —
 * and the two readers meet it with opposite signs: pasted text prints the magnitude (`35`; the wording
 * carries the sign), while a profile API sends the signed stat value (`-35`). So a negative range is
 * judged by MAGNITUDE, which reads both, as `aboveEveryTier` below always did. This used to flip the
 * sign unconditionally — right for text, wrong for stats — so the gear reader could place none of the
 * 52 shipped "reduced" mods, while pasting the same item read them fine.
 *
 * A positive range compares raw. No shipped range spans zero, so the two cases never meet.
 */
export function within(range: readonly number[], v: number): boolean {
  const lo = Math.min(...range);
  const hi = Math.max(...range);
  if (hi <= 0 && lo < 0) {
    const magnitude = Math.abs(v);
    return magnitude >= -hi && magnitude <= -lo;
  }
  return v >= lo && v <= hi;
}

/**
 * Could this tier have produced these values?
 *
 * A tier is ruled OUT only by evidence. Where the counts disagree the roll says nothing about the
 * tier and the tier stays a candidate: `Loads an additional bolt` prints no number at all yet stores
 * a range per tier, so demanding a match would rule out every tier of it and claim the mod could not
 * exist — which is the opposite of what an unnumbered line means.
 */
export const fitsTier = (t: Tier, values: readonly number[]): boolean =>
  t.ranges.length !== values.length || t.ranges.every((r, i) => within(r, values[i]!));

/**
 * Which tiers of `mod` could have produced `values`.
 *
 * A single-tier mod returns that tier whatever the values say — there is nothing to choose between,
 * and 144 shipped mods (flat desecrated and perfect-essence lines) carry no ranges at all to check.
 * The consequence is worth knowing: a single-tier mod can never be reported Sanctified, because it
 * never fails to fit. That costs only the label, since there is one tier either way.
 */
export function tiersFitting(mod: Mod, values: readonly number[], level: number | undefined): readonly Tier[] {
  const rollable = level === undefined ? mod.tiers : mod.tiers.filter((t) => t.ilvl <= level);
  if (rollable.length <= 1) return rollable;
  return rollable.filter((t) => fitsTier(t, values));
}

/**
 * Is this roll above everything the mod can produce? Then it was Sanctified.
 *
 * Sanctification raises a modifier's value past what any tier of it rolls (user ruling, 2026-09-09).
 * It is NOT modelled as a mechanic and nothing here tries to reproduce it — the only claim made is
 * about READING: a roll over the top is at least the best tier, so that is what it reports.
 *
 * Judged against the BEST tier rather than against "no tier fits", because those are different
 * claims: a roll can fit no tier by being too small, by being read as the wrong mod, or by two
 * printed lines having been grouped as one modifier they are not. Only "at or above the top, and
 * below none of it" is evidence of the mechanic — two of the nine over-range lines on a real
 * character were a misread, and labelling those Sanctified would have buried the bug.
 */
export function aboveEveryTier(mod: Mod, values: readonly number[]): boolean {
  const best = mod.tiers.at(-1);
  if (!best || best.ranges.length !== values.length || values.length === 0) return false;
  let higher = false;
  for (const [i, range] of best.ranges.entries()) {
    // MAGNITUDES, which makes one comparison serve both directions. A "reduced" mod stores its range
    // negative and the game prints the magnitude, so "more than the mod can roll" is a bigger number
    // on screen either way; comparing raw would need the sign flip `within` does, and would then have
    // to flip the direction of the comparison as well, since more negative is BETTER there. No
    // shipped range spans zero (checked: 0 of them), so magnitude never loses information.
    const lo = Math.min(...range.map(Math.abs));
    const hi = Math.max(...range.map(Math.abs));
    const v = Math.abs(values[i]!);
    if (v < lo) return false;
    if (v > hi) higher = true;
  }
  return higher;
}

/** What a roll says about the tier: the candidates, and whether it sits above them all. */
export interface TierFit {
  /** Every tier the roll allows, in the data's order. A Sanctified roll yields the best tier alone. */
  readonly names: readonly string[];
  readonly sanctified: boolean;
}

/** The whole tier question in one call, so a caller cannot get half of it right. */
export function tierFit(mod: Mod, values: readonly number[], level?: number): TierFit {
  const fitting = tiersFitting(mod, values, level).map((t) => t.name);
  if (fitting.length > 0) return { names: fitting, sanctified: false };
  if (!aboveEveryTier(mod, values)) return { names: [], sanctified: false };
  return { names: [mod.tiers.at(-1)!.name], sanctified: true };
}

/**
 * The name the game gives a tier. A rune-pool modifier's tiers all share one, so the data numbers them to tell
 * them apart (`uniqueTierNames`, tools/refresh/modText.mjs); a player already sees the tier beside the name.
 */
export const gameTierName = (name: string): string => name.replace(/, tier \d+$/, '');

/**
 * A tier's number as every picker in the app shows it: 1 is the BEST.
 *
 * The engine stores tiers ascending by ilvl, so `tiers[0]` is the worst and the last is the best —
 * the exact inverse of what a player reads. Two readers needed this conversion (a pasted item and a
 * fetched profile) and a second copy of an inversion is a coin-flip waiting to land wrong, so it
 * lives here beside the rest of the tier question.
 *
 * An unknown tier name yields the worst position rather than throwing: it means "any tier", which is
 * the safe reading for a target and the honest one for a held mod.
 */
export function tierDisplay(mod: Mod, tierName: string): number {
  const i = mod.tiers.findIndex((t) => t.name === tierName);
  return i < 0 ? mod.tiers.length : mod.tiers.length - i;
}
