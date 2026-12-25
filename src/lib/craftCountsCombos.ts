// What players want TOGETHER on one item, read from the craft counts: the whole combinations, and the smaller ones many
// of them share. Used by `craftCountsPage.ts` only.
//
// A COMBINATION IS ITS MODIFIERS ON A KIND OF ITEM, whatever their tiers, where they come from, or which of the item's
// bases it was: somebody after Life and Fire Resistance on Boots wants one thing, and counted by tier and base nearly
// every craft would be the only one of its kind. The tiers and the bases are read inside each combination instead.

import type { AffixType } from '../../packages/engine/src/types.ts';
import type { Craft } from './craftCountsReport.ts';
import { countOf, groupBy, tally, type Tally } from './craftCountsStats.ts';

/** One position of a combination: its words, or "A or B" where either will do. */
export interface Part { readonly words: string; readonly side: AffixType }
export interface Combo {
  readonly key: string;
  readonly item: string;
  /** Prefixes first. */
  readonly parts: readonly Part[];
  readonly crafts: readonly Craft[];
  readonly count: number;
}

const inOrder = (parts: readonly Part[]): Part[] =>
  [...parts].sort((a, b) => a.side.localeCompare(b.side) || a.words.localeCompare(b.words));
const partsOf = (c: Craft): Part[] => inOrder(c.slots.map((s) => ({ words: [...new Set(s.map((m) => m.words))].sort().join(' or '), side: s[0]!.side })));
const wordsOf = (parts: readonly Part[]): string => parts.map((p) => p.words).join('\n');

/** A craft of two positions or more: one modifier alone is no combination. */
export const isCombo = (c: Craft): boolean => c.slots.length > 1;
export const comboKey = (c: Craft, itemOf: (base: string) => string): string => `${itemOf(c.base)}\n${wordsOf(partsOf(c))}`;

/** Every combination, most wanted first; of equals, the one of more modifiers. */
export function combosOf(crafts: readonly Craft[], itemOf: (base: string) => string): Combo[] {
  return [...groupBy(crafts.filter(isCombo), (c) => comboKey(c, itemOf))].map(([key, its]) => ({
    key, item: itemOf(its[0]!.base), parts: partsOf(its[0]!), crafts: its, count: countOf(its),
  })).sort((a, b) => b.count - a.count || b.parts.length - a.parts.length || a.key.localeCompare(b.key));
}

/** Modifiers that several different combinations of an item share. */
export interface Core {
  readonly item: string;
  readonly parts: readonly Part[];
  readonly count: number;
  /** Crafts of that item, of two modifiers or more. */
  readonly of: number;
  /** What the crafts holding it ask for besides, most first. */
  readonly besides: Tally;
}

/** Past this many ways to choose from one craft, only its first choices are read: anybody can post a craft of many. */
const MOST_WAYS = 1024;

/** Every group of two or more positions of a craft, one choice each. */
function groupsOf(c: Craft): Part[][] {
  const choices = c.slots.map((s) => [...new Map(s.map((m) => [m.words, { words: m.words, side: m.side }])).values()]);
  const ways = choices.reduce((n, s) => n * (s.length + 1), 1);
  let groups: Part[][] = [[]];
  for (const slot of ways > MOST_WAYS ? choices.map((s) => s.slice(0, 1)) : choices) {
    groups = groups.flatMap((g) => [g, ...slot.filter((p) => !g.some((q) => q.words === p.words)).map((p) => [...g, p])]);
  }
  return groups.filter((g) => g.length > 1).map(inOrder);
}

/**
 * The groups of modifiers that most crafts of an item are built around. A group is left out when a bigger one is in
 * exactly as many crafts (it says more), and when only one combination holds it (it is that combination).
 * Ranked by crafts times the modifiers past the first, so that three shared by five comes before two shared by six.
 */
export function coresOf(crafts: readonly Craft[], itemOf: (base: string) => string): Core[] {
  const out: Core[] = [];
  for (const [item, its] of groupBy(crafts.filter(isCombo), (c) => itemOf(c.base))) {
    const groups = new Map<string, { parts: Part[]; crafts: Craft[] }>();
    for (const c of its) {
      const seen = new Set<string>();
      for (const parts of groupsOf(c)) {
        const key = wordsOf(parts);
        if (seen.has(key)) continue;
        seen.add(key);
        const g = groups.get(key);
        if (g) g.crafts.push(c); else groups.set(key, { parts, crafts: [c] });
      }
    }
    const said = new Set<string>();
    for (const g of groups.values()) {
      const n = countOf(g.crafts);
      if (g.parts.length > 2) g.parts.forEach((_, i) => {
        const less = wordsOf(g.parts.filter((_p, j) => j !== i));
        if (countOf(groups.get(less)!.crafts) === n) said.add(less);
      });
    }
    const of = countOf(its);
    for (const [key, g] of groups) {
      if (said.has(key) || new Set(g.crafts.map((c) => comboKey(c, itemOf))).size < 2) continue;
      const names = new Set(g.parts.map((p) => p.words));
      out.push({ item, parts: g.parts, count: countOf(g.crafts), of, besides: tally(g.crafts, (c) => c.slots.flat().map((m) => m.words).filter((w) => !names.has(w))) });
    }
  }
  const worth = (c: Core): number => c.count * (c.parts.length - 1);
  return out.sort((a, b) => worth(b) - worth(a) || b.parts.length - a.parts.length || a.item.localeCompare(b.item) || wordsOf(a.parts).localeCompare(wordsOf(b.parts)));
}
