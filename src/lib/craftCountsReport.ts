// The totals `/api/craft` kept, read back into a list: which bases, modifiers and crafts players look for, and which
// crafts end badly. Used by `scripts/craft-counts.mts` only; nothing in the app imports it.
//
// THE DATA IS THE FILTER. Anybody can post to that route, and the server cannot tell an id that exists from one that
// does not, so every base and modifier is looked up here and what is unknown is left out, and counted as left out.

import type { PatchData } from '../../packages/engine/src/types.ts';

/** Said beside a modifier that is not rolled: an Essence's and a rolled one can share their words, and one item. */
const SOURCE_WORDS: Readonly<Record<string, string>> = {
  essence: 'Essence, ', perfect_essence: 'Perfect Essence, ', desecrated: 'Desecrated, ',
};

/** One day's hash, as the store gives it back: field, then count. */
export type DayTotals = Readonly<Record<string, number>>;
export interface Row { readonly name: string; readonly count: number }
export interface CraftReport {
  readonly crafts: number;
  /** Crafts the site offered ready-made, kept out of every list below. */
  readonly ready: number;
  readonly tabs: readonly Row[];
  readonly outcomes: readonly Row[];
  readonly times: readonly Row[];
  readonly costs: readonly Row[];
  readonly bases: readonly Row[];
  readonly mods: readonly Row[];
  readonly combinations: readonly Row[];
  /** Crafts that ended without an exact answer, by how. */
  readonly trouble: readonly Row[];
  /** Counts naming a base or a modifier that is not in the data. */
  readonly unknown: number;
}

export function addDays(days: readonly DayTotals[]): DayTotals {
  const sum = new Map<string, number>();
  for (const d of days) for (const [k, n] of Object.entries(d)) sum.set(k, (sum.get(k) ?? 0) + n);
  return Object.fromEntries(sum);
}

export function reportOf(data: PatchData, totals: DayTotals): CraftReport {
  const lists = {
    tabs: new Map<string, number>(), outcomes: new Map<string, number>(), times: new Map<string, number>(),
    costs: new Map<string, number>(), bases: new Map<string, number>(), mods: new Map<string, number>(),
    combinations: new Map<string, number>(), trouble: new Map<string, number>(),
  };
  const add = (list: keyof typeof lists, name: string, n: number): void => { lists[list].set(name, (lists[list].get(name) ?? 0) + n); };
  let crafts = 0;
  let ready = 0;
  let unknown = 0;
  // `id@tier`, in words; null when the data has no such modifier or it has no such tier.
  const modName = (at: string, base?: string): string | null => {
    const cut = at.lastIndexOf('@');
    const id = at.slice(0, cut);
    const tier = Number(at.slice(cut + 1));
    const mod = data.mods.get(base === undefined ? id : `${base}/${id}`) ?? data.mods.get(id);
    if (!mod || !(tier >= 1 && tier <= mod.tiers.length)) return null;
    return `${(mod.text ?? mod.id).replace(/\n/g, ', ')} (${SOURCE_WORDS[mod.source] ?? ''}T${tier})`;
  };
  for (const [field, n] of Object.entries(totals)) {
    if (!Number.isFinite(n) || n <= 0) continue;
    const [kind = '', a = '', b = '', ...rest] = field.split(':');
    if (kind === 'ready-end') { ready += n; continue; }
    if (kind === 'end') { crafts += n; add('tabs', a, n); add('outcomes', b, n); continue; }
    if (kind === 'size') { add('costs', a, n); add('times', b, n); continue; }
    if (kind === 'base') {
      if (data.bases.has(a)) add('bases', `${a}, item level ${b}`, n); else unknown += n;
      continue;
    }
    if (kind === 'mod') {
      const name = modName(a);
      if (name === null) unknown += n; else add('mods', `${a.split('/')[0]}: ${name}`, n);
      continue;
    }
    if (kind !== 'craft') continue;
    const names = rest.join(':').split('+').map((slot) => slot.split('|').map((m) => modName(m, b)));
    if (!data.bases.has(b) || names.some((s) => s.includes(null))) { unknown += n; continue; }
    const craft = `${b}: ${names.map((s) => s.join(' or ')).join(' + ')}`;
    add('combinations', craft, n);
    if (a !== 'solved') add('trouble', `${a}: ${craft}`, n);
  }
  const rows = (list: keyof typeof lists): Row[] =>
    [...lists[list]].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
  return {
    crafts, ready, unknown, tabs: rows('tabs'), outcomes: rows('outcomes'), times: rows('times'), costs: rows('costs'),
    bases: rows('bases'), mods: rows('mods'), combinations: rows('combinations'), trouble: rows('trouble'),
  };
}
