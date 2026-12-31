// The totals `/api/craft` kept, read back into crafts, bases and modifiers. What they add up to is worked out in
// `craftCountsStats.ts` and drawn by `craftCountsPage.ts`, for `scripts/craft-counts.mts`; nothing in the app imports it.
//
// THE DATA IS THE FILTER. Anybody can post to that route, and the server cannot tell an id that exists from one that
// does not, so every base and modifier is looked up here and what is unknown is left out, and counted as left out.

import type { AffixType, Mod, PatchData } from '../../packages/engine/src/types.ts';
import { modWords } from './modWords.ts';

/** One day's hash, as the store gives it back: field, then count. */
export type DayTotals = Readonly<Record<string, number>>;

const KIND_WORDS: Readonly<Record<string, string>> = {
  str: 'Armour', dex: 'Evasion', int: 'Energy Shield', cold: 'Cold', fire: 'Fire', lightning: 'Lightning', chaos: 'Chaos', physical: 'Physical',
};
/** `Boots_dex_int` as "Boots, Evasion and Energy Shield", `Amulets_p4s2` as "Amulets, 4 prefixes and 2 suffixes". */
export function baseWords(id: string): string {
  const slots = /^(.*)_p(\d)s(\d)$/.exec(id);
  if (slots) {
    const of = (n: string, word: string): string => `${n} ${word}${n === '1' ? '' : 'es'}`;
    return `${baseWords(slots[1]!)}, ${of(slots[2]!, 'prefix')} and ${of(slots[3]!, 'suffix')}`;
  }
  const parts = id.split('_');
  const at = parts.findIndex((p, i) => i > 0 && /^[a-z]/.test(p));
  const name = (at < 0 ? parts : parts.slice(0, at)).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  const kinds = at < 0 ? [] : parts.slice(at).map((p) => KIND_WORDS[p] ?? p[0]!.toUpperCase() + p.slice(1));
  return kinds.length === 0 ? name : `${name}, ${kinds.join(' and ')}`;
}
/** A modifier somebody asked for. */
export interface Wanted {
  readonly id: string;
  /** Its words with where it comes from and its tier, for a list of one base's: "Mana (Essence, T1)". */
  readonly label: string;
  /** Its words alone, the same on every base that has it. */
  readonly words: string;
  readonly side: AffixType;
  readonly from: ModFrom;
  /** 1 is the best. */
  readonly tier: number;
}
export type ModFrom = 'Rolled' | 'Essence' | 'Perfect Essence' | 'Alloy' | 'Desecrated' | 'Rune';

/** A modifier on an item somebody already held. */
export interface HeldMod extends Wanted {
  readonly fractured: boolean;
  /** Put there by a bone. */
  readonly desecrated: boolean;
}
export interface Held {
  readonly rarity: 'normal' | 'magic' | 'rare';
  readonly mods: readonly HeldMod[];
}

/** What was asked for on one base, how it ended, and how many times. */
export interface Craft {
  readonly base: string;
  readonly outcome: string;
  /** What else its total says. Undefined for one counted before 2026-12-25's second version, which kept these apart. */
  readonly tab?: string;
  readonly band?: string;
  readonly cost?: string;
  readonly time?: string;
  /** One entry per position; several modifiers in one are "any one of these". */
  readonly slots: readonly (readonly Wanted[])[];
  /** The item it started from. Undefined from a white base, and for one counted before 2026-12-27. */
  readonly held?: Held;
  readonly count: number;
}
/** A craft whose cost and time were counted with it. */
export type Run = Craft & { readonly cost: string; readonly time: string };
export interface Totals {
  /** Every craft, whatever could be read of it. */
  readonly crafts: number;
  readonly ends: readonly { readonly tab: string; readonly outcome: string; readonly count: number }[];
  readonly sizes: readonly { readonly cost: string; readonly time: string; readonly count: number }[];
  readonly bases: readonly { readonly base: string; readonly band: string; readonly count: number }[];
  /** Crafts whose base and modifiers are all in the data. */
  readonly wanted: readonly Craft[];
  /** Those of `wanted` whose cost and time are known: fewer over older days. */
  readonly runs: readonly Run[];
  /** Visits that used a part of the site, by its name. */
  readonly uses: readonly { readonly use: string; readonly count: number }[];
  /** Crafts naming a base or a modifier that is not in the data. */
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

const fromOf = (mod: Mod): ModFrom => mod.source === 'essence' ? 'Essence' : mod.source === 'desecrated' ? 'Desecrated'
  : mod.source === 'perfect_essence' ? (mod.alloy ? 'Alloy' : 'Perfect Essence') : mod.rune === undefined ? 'Rolled' : 'Rune';

/** What players built, or with `ready` the crafts the site offered ready-made: the server names the two apart. */
export function readTotals(data: PatchData, totals: DayTotals, ready = false): Totals {
  // `id@tier`; null when the data has no such modifier or it has no such tier. The base's name is left off its own ids.
  const wantedOf = (at: string, base: string): Wanted | null => {
    const cut = at.lastIndexOf('@');
    const id = at.slice(0, cut);
    const tier = Number(at.slice(cut + 1));
    const mod = data.mods.get(`${base}/${id}`) ?? data.mods.get(id);
    if (!mod || !Number.isInteger(tier) || tier < 1 || tier > mod.tiers.length) return null;
    const words = modWords(mod.text ?? mod.id);
    const from = fromOf(mod);
    // An Essence's and a rolled one can share their words, so where it comes from is said unless it is rolled.
    return { id: mod.id, words, side: mod.type, from, tier, label: `${words} (${from === 'Rolled' ? '' : `${from}, `}T${tier})` };
  };
  const RARITY: Readonly<Record<string, Held['rarity']>> = { n: 'normal', m: 'magic', r: 'rare' };
  // `r~id@tier+id@tierfd`: null when any of it is not in the data.
  const heldOf = (text: string, base: string): Held | null => {
    const rarity = RARITY[text[0] ?? ''];
    if (!rarity || text[1] !== '~') return null;
    const mods = text.slice(2).split('+').filter((m) => m !== '').map((m): HeldMod | null => {
      const marks = /[fd]*$/.exec(m)![0];
      const mod = wantedOf(m.slice(0, m.length - marks.length), base);
      return mod && { ...mod, fractured: marks.includes('f'), desecrated: marks.includes('d') };
    });
    return mods.includes(null) ? null : { rarity, mods: mods as HeldMod[] };
  };
  const out = {
    ends: [] as Totals['ends'][number][], sizes: [] as Totals['sizes'][number][], bases: [] as Totals['bases'][number][],
    wanted: [] as Craft[], runs: [] as Run[], uses: [] as Totals['uses'][number][],
  };
  let crafts = 0;
  let unknown = 0;
  const addCraft = (base: string, whole: string, said: Pick<Craft, 'outcome' | 'tab' | 'band' | 'cost' | 'time'>, count: number): Craft | null => {
    const cut = whole.indexOf('~');
    const craft = cut < 0 ? whole : whole.slice(0, cut);
    const held = cut < 0 ? undefined : heldOf(whole.slice(cut + 1), base);
    const slots = craft.split('+').map((slot) => slot.split('|').map((m) => wantedOf(m, base)));
    if (!data.bases.has(base) || held === null || slots.some((s) => s.includes(null))) { unknown += count; return null; }
    const c = { base, ...said, slots: slots as Wanted[][], ...(held ? { held } : {}), count };
    out.wanted.push(c);
    return c;
  };
  for (const [field, count] of Object.entries(totals)) {
    if (!Number.isFinite(count) || count <= 0 || field.startsWith('ready-') !== ready) continue;
    const [kind = '', a = '', b = '', ...rest] = (ready ? field.slice('ready-'.length) : field).split(':');
    if (kind === 'end') { crafts += count; out.ends.push({ tab: a, outcome: b, count }); }
    if (kind === 'size') out.sizes.push({ cost: a, time: b, count });
    if (kind === 'base' && data.bases.has(a)) out.bases.push({ base: a, band: b, count });
    if (kind === 'use') out.uses.push({ use: a, count });
    if (kind === 'craft') addCraft(b, rest.join(':'), { outcome: a }, count);
    if (kind !== 'ask') continue;
    const [band = '', outcome = '', cost = '', time = '', ...craft] = rest;
    if (data.bases.has(b)) out.bases.push({ base: b, band, count });
    const c = addCraft(b, craft.join(':'), { tab: a, band, outcome, cost, time }, count);
    if (c) out.runs.push({ ...c, cost, time });
  }
  return { crafts, unknown, ...out };
}
