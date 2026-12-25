// The totals `/api/craft` kept, read back into lists: which bases, modifiers and crafts players look for, and which
// crafts end badly. Used by `scripts/craft-counts.mts` and its page
// (`craftCountsPage.ts`) only; nothing in the app imports it.
//
// THE DATA IS THE FILTER. Anybody can post to that route, and the server cannot tell an id that exists from one that
// does not, so every base and modifier is looked up here and what is unknown is left out, and counted as left out.

import type { PatchData } from '../../packages/engine/src/types.ts';
import { modWords } from './modWords.ts';

/** Said beside a modifier that is not rolled: an Essence's and a rolled one can share their words, and one item. */
const SOURCE_WORDS: Readonly<Record<string, string>> = {
  essence: 'Essence, ', perfect_essence: 'Perfect Essence, ', desecrated: 'Desecrated, ',
};

/** One day's hash, as the store gives it back: field, then count. */
export type DayTotals = Readonly<Record<string, number>>;
/** `on` is the base a modifier or a craft is for, or the item levels a base was asked at. */
export interface Row { readonly name: string; readonly count: number; readonly on?: string }

const KIND_WORDS: Readonly<Record<string, string>> = {
  str: 'Armour', dex: 'Evasion', int: 'Energy Shield', cold: 'Cold', fire: 'Fire', lightning: 'Lightning', chaos: 'Chaos', physical: 'Physical',
};
/** `Boots_dex_int` as "Boots, Evasion and Energy Shield". */
export function baseWords(id: string): string {
  const parts = id.split('_');
  const at = parts.findIndex((p, i) => i > 0 && /^[a-z]/.test(p));
  const name = (at < 0 ? parts : parts.slice(0, at)).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  const kinds = at < 0 ? [] : parts.slice(at).map((p) => KIND_WORDS[p] ?? p[0]!.toUpperCase() + p.slice(1));
  return kinds.length === 0 ? name : `${name}, ${kinds.join(' and ')}`;
}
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

/** The totals kept on disk, or null for a file that is not one: a day, then its fields and counts. */
export function readKept(text: string): Record<string, DayTotals> | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const good = Object.entries(raw).every(([d, t]: [string, unknown]) => /^\d{4}-\d\d-\d\d$/.test(d)
    && typeof t === 'object' && t !== null && Object.values(t).every((n) => typeof n === 'number'));
  return good ? raw as Record<string, DayTotals> : null;
}

/** What was kept and what the store says now, of full days with a count. A day the store has dropped stays as kept. */
export function keepDays(kept: Readonly<Record<string, DayTotals>>, read: Readonly<Record<string, DayTotals>>, today: string): Record<string, DayTotals> {
  const some = Object.entries(read).filter(([d, t]) => d < today && Object.keys(t).length > 0);
  return Object.fromEntries(Object.entries({ ...kept, ...Object.fromEntries(some) }).sort(([a], [b]) => a.localeCompare(b)));
}

export function reportOf(data: PatchData, totals: DayTotals): CraftReport {
  const lists = {
    tabs: new Map<string, number>(), outcomes: new Map<string, number>(), times: new Map<string, number>(),
    costs: new Map<string, number>(), bases: new Map<string, number>(), mods: new Map<string, number>(),
    combinations: new Map<string, number>(), trouble: new Map<string, number>(),
  };
  /** A row is its words and what they are on, joined by a character neither can hold. */
  const add = (list: keyof typeof lists, name: string, n: number, on = ''): void => {
    const key = `${name}\n${on}`;
    lists[list].set(key, (lists[list].get(key) ?? 0) + n);
  };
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
    return `${modWords(mod.text ?? mod.id)} (${SOURCE_WORDS[mod.source] ?? ''}T${tier})`;
  };
  for (const [field, n] of Object.entries(totals)) {
    if (!Number.isFinite(n) || n <= 0) continue;
    const [kind = '', a = '', b = '', ...rest] = field.split(':');
    if (kind === 'ready-end') { ready += n; continue; }
    if (kind === 'end') { crafts += n; add('tabs', a, n); add('outcomes', b, n); continue; }
    if (kind === 'size') { add('costs', a, n); add('times', b, n); continue; }
    if (kind === 'base') {
      if (data.bases.has(a)) add('bases', baseWords(a), n, `item level ${b}`); else unknown += n;
      continue;
    }
    if (kind === 'mod') {
      const name = modName(a);
      if (name === null) unknown += n; else add('mods', name, n, baseWords(a.split('/')[0]!));
      continue;
    }
    if (kind !== 'craft') continue;
    const names = rest.join(':').split('+').map((slot) => slot.split('|').map((m) => modName(m, b)));
    if (!data.bases.has(b) || names.some((s) => s.includes(null))) { unknown += n; continue; }
    const craft = names.map((s) => s.join(' or ')).join(' + ');
    add('combinations', craft, n, baseWords(b));
    if (a !== 'solved') add('trouble', `${a}: ${craft}`, n, baseWords(b));
  }
  const rows = (list: keyof typeof lists): Row[] =>
    [...lists[list]].map(([key, count]): Row => {
      const [name = '', on = ''] = key.split('\n');
      return { name, count, ...(on === '' ? {} : { on }) };
    }).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
  return {
    crafts, ready, unknown, tabs: rows('tabs'), outcomes: rows('outcomes'), times: rows('times'), costs: rows('costs'),
    bases: rows('bases'), mods: rows('mods'), combinations: rows('combinations'), trouble: rows('trouble'),
  };
}
