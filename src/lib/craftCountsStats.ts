// What the craft counts add up to: the figures behind `craftCountsPage.ts`, and what they let one conclude.
//
// A CONCLUSION IS SAID ONLY WHEN THE COUNT CARRIES IT. A few players move any share of a small count, so each one has a
// smallest count, and "worse than the others" or "more than before" also has to be past what chance does. Below that
// the figures are still drawn; only the sentence is withheld.

import { TIMES } from '../../api/craft.ts';
import type { Combo, Core } from './craftCountsCombos.ts';
import { baseWords, type Craft, type Run, type Totals, type Wanted } from './craftCountsReport.ts';

/** How a craft ended, in the three kinds a player would tell apart. */
export interface Split { readonly exact: number; readonly bound: number; readonly none: number }
export const sumOf = (s: Split): number => s.exact + s.bound + s.none;

export function splitOf(rows: Iterable<{ readonly outcome: string; readonly count: number }>): Split {
  const s = { exact: 0, bound: 0, none: 0 };
  for (const { outcome, count } of rows) s[outcome === 'solved' ? 'exact' : outcome === 'bound' ? 'bound' : 'none'] += count;
  return s;
}

/** Rows by a key, in the order first met. */
export function groupBy<T>(rows: Iterable<T>, keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = keyOf(r);
    const group = groups.get(key);
    if (group) group.push(r); else groups.set(key, [r]);
  }
  return groups;
}
export const countOf = (rows: Iterable<{ readonly count: number }>): number => {
  let n = 0;
  for (const r of rows) n += r.count;
  return n;
};

/** A name and its count, most first. */
export type Tally = readonly (readonly [name: string, count: number])[];
/** How many crafts have each name. A craft that has one twice has it once. */
export function tally<T extends { readonly count: number }>(rows: Iterable<T>, namesOf: (row: T) => Iterable<string>): Tally {
  const sum = new Map<string, number>();
  for (const r of rows) for (const name of new Set(namesOf(r))) sum.set(name, (sum.get(name) ?? 0) + r.count);
  return [...sum].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}

export const modsOf = (c: Craft): Wanted[] => c.slots.flat();
export const craftWords = (c: Craft): string => c.slots.map((s) => s.map((m) => m.label).join(' or ')).join(' + ');
/** The same craft whatever its ending. */
export const craftKey = (c: Craft): string => `${c.base}\n${craftWords(c)}`;

/** Two modifiers asked for on one item, in words. Two choices for one position are not a pair. */
export function pairsOf(c: Craft): string[] {
  const out: string[] = [];
  c.slots.forEach((slot, i) => {
    for (const a of slot) for (const b of c.slots.slice(i + 1).flat()) if (a.words !== b.words) out.push([a.words, b.words].sort().join(' + '));
  });
  return out;
}

export const sizeWords = (n: number): string => `${n} modifier${n === 1 ? '' : 's'}`;

/** The low end of where a share truly lies, 95 times in 100, when `k` of `n` were seen (Wilson's interval). */
export function atLeast(k: number, n: number): number {
  if (n === 0) return 0;
  const z = 1.96;
  const p = k / n;
  return (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n);
}
/** Whether a share went up by more than chance does (two proportions, 95 in 100). */
export function wentUp(k: number, n: number, k0: number, n0: number): boolean {
  if (n === 0 || n0 === 0) return false;
  const p = (k + k0) / (n + n0);
  const sd = Math.sqrt(p * (1 - p) * (1 / n + 1 / n0));
  return sd > 0 && (k / n - k0 / n0) / sd > 1.96;
}

/** Crafts below which no share of the whole is worth a sentence, and below which none of one base or size is. */
export const ENOUGH = 30;
export const ENOUGH_OF_ONE = 10;
/** Answers a player waits for: past the first two ranges, 5 seconds. */
export const SLOW: ReadonlySet<string> = new Set(TIMES.slice(2));

export interface Finding {
  readonly text: string;
  /** The counts it rests on. */
  readonly why: string;
  /** Something to fix, rather than something to know. */
  readonly fix?: true;
}

const num = (n: number): string => n.toLocaleString('en');
const pct = (k: number, n: number): string => `${Math.round((100 * k) / n)}%`;
const list = (names: readonly string[]): string => names.length < 2 ? names.join('') : `${names.slice(0, -1).join('; ')} and ${names[names.length - 1]}`;

/** The groups whose share of `bad` rows is above the whole's by more than chance, worst first. */
function worseThanAll<T extends { readonly count: number }>(rows: readonly T[], nameOf: (row: T) => string, bad: (row: T) => boolean): { name: string; k: number; n: number }[] {
  const all = countOf(rows);
  const share = countOf(rows.filter(bad)) / Math.max(1, all);
  return [...groupBy(rows, nameOf)].map(([name, g]) => ({ name, k: countOf(g.filter(bad)), n: countOf(g) }))
    .filter(({ k, n }) => n >= ENOUGH_OF_ONE && atLeast(k, n) > share).sort((a, b) => b.k / b.n - a.k / a.n);
}

/** What the counts say in words, what to fix first. `before` is the days before of the same length, when they were counted. */
export function findingsOf(now: Totals, ready: Totals, before: Totals | null, beforeWords: string, top?: Combo, core?: Core): Finding[] {
  const out: Finding[] = [];
  const failed = now.wanted.filter((c) => c.outcome === 'failed');
  const errors = countOf(now.ends.filter((e) => e.outcome === 'failed'));
  // An error is worth reading at any count.
  if (errors > 0) {
    const [first] = [...failed].sort((a, b) => b.count - a.count);
    out.push({ fix: true, text: `${num(errors)} craft${errors === 1 ? '' : 's'} ended in an error.`, why: first ? `For one: ${baseWords(first.base)}, ${craftWords(first)}` : `Of ${num(now.crafts)}` });
  }
  if (now.crafts < ENOUGH) return out;

  const noAnswer = (c: { readonly outcome: string }): boolean => splitOf([{ outcome: c.outcome, count: 1 }]).none === 1;
  const lost = countOf(now.wanted.filter(noAnswer));
  const seen = countOf(now.wanted);
  for (const w of worseThanAll(now.wanted, (c) => baseWords(c.base), noAnswer).slice(0, 3)) {
    out.push({ fix: true, text: `${w.name}: ${pct(w.k, w.n)} end without an answer.`, why: `${num(w.k)} of ${num(w.n)}, against ${pct(lost, seen)} over all bases` });
  }
  for (const w of worseThanAll(now.wanted, (c) => sizeWords(c.slots.length), noAnswer).slice(0, 1)) {
    out.push({ fix: true, text: `Crafts of ${w.name}: ${pct(w.k, w.n)} end without an answer.`, why: `${num(w.k)} of ${num(w.n)}, against ${pct(lost, seen)} over all sizes` });
  }
  const slow = countOf(now.sizes.filter((s) => SLOW.has(s.time)));
  const timed = countOf(now.sizes);
  if (timed > 0 && slow / timed >= 0.1) out.push({ fix: true, text: `${pct(slow, timed)} of crafts take over 5 seconds.`, why: `${num(slow)} of ${num(timed)}` });
  const isSlow = (r: Run): boolean => SLOW.has(r.time);
  for (const w of worseThanAll(now.runs, (r) => baseWords(r.base), isSlow).slice(0, 2)) {
    out.push({ fix: true, text: `${w.name}: ${pct(w.k, w.n)} take over 5 seconds.`, why: `${num(w.k)} of ${num(w.n)}, against ${pct(countOf(now.runs.filter(isSlow)), countOf(now.runs))} over all bases` });
  }
  const ended = (o: string): number => countOf(now.ends.filter((e) => e.outcome === o));
  const [cannot, left, many] = [ended('impossible'), ended('cancelled'), ended('toomany')];
  if (many / now.crafts >= 0.05) {
    out.push({ fix: true, text: `${pct(many, now.crafts)} name more modifiers than the solver takes.`, why: `${num(many)} of ${num(now.crafts)}, counting every “or” choice` });
  }
  if (cannot / now.crafts >= 0.05) {
    const [most] = tally(now.wanted.filter((c) => c.outcome === 'impossible'), (c) => [`${baseWords(c.base)}, ${craftWords(c)}`]);
    out.push({ fix: true, text: `${pct(cannot, now.crafts)} ask for something that can’t be made.`, why: `${num(cannot)} of ${num(now.crafts)}${most ? `; most often ${most[0]}` : ''}` });
  }
  if (left / now.crafts >= 0.1) out.push({ fix: true, text: `${pct(left, now.crafts)} are cancelled before the answer.`, why: `${num(left)} of ${num(now.crafts)}` });

  const joined = (parts: Combo['parts']): string => parts.map((p) => p.words).join(' + ');
  if (top && top.count >= 3) out.push({ text: `The most wanted combination: ${top.item} with ${joined(top.parts)}.`, why: `Asked for ${num(top.count)} times. If it is not offered ready-made yet, it could be` });
  if (core && core.count >= ENOUGH_OF_ONE) out.push({ text: `${core.item} are most often built around ${joined(core.parts)}.`, why: `In ${num(core.count)} of ${num(core.of)} ${core.item} crafts` });
  if (before !== null && before.crafts >= ENOUGH) {
    const had = new Map(tally(before.bases, (b) => [baseWords(b.base)]));
    const [n, n0] = [countOf(now.bases), countOf(before.bases)];
    const up = tally(now.bases, (b) => [baseWords(b.base)]).filter(([name, k]) => k >= ENOUGH_OF_ONE && wentUp(k, n, had.get(name) ?? 0, n0));
    for (const [name, k] of up.slice(0, 2)) out.push({ text: `${name} are asked for more than before.`, why: `${pct(k, n)} of crafts, ${pct(had.get(name) ?? 0, n0)} in ${beforeWords}` });
  }
  const bases = tally(now.bases, (b) => [baseWords(b.base)]);
  const asked = countOf(now.bases);
  let half = 0;
  const names: string[] = [];
  for (const [name, k] of bases) { if (half * 2 >= asked) break; half += k; names.push(name); }
  if (names.length > 0 && names.length <= 6) out.push({ text: `Half of all crafts are on ${names.length === 1 ? 'one base' : `${names.length} bases`}: ${list(names)}.`, why: `${num(half)} of ${num(asked)}; ${bases.length} bases were asked for` });
  const [mod] = tally(now.wanted, (c) => modsOf(c).map((m) => m.words));
  if (mod && mod[1] >= ENOUGH_OF_ONE) out.push({ text: `The most wanted modifier is ${mod[0]}.`, why: `In ${num(mod[1])} of ${num(seen)} crafts, over every base` });
  const wanted = now.wanted.flatMap((c) => modsOf(c).map((m) => ({ tier: m.tier, count: c.count })));
  const [best, tiers] = [countOf(wanted.filter((w) => w.tier === 1)), countOf(wanted)];
  if (tiers > 0) out.push({ text: `${pct(best, tiers)} of modifiers are asked for at tier 1, the best.`, why: `${num(best)} of ${num(tiers)}` });
  const all = now.crafts + ready.crafts;
  if (ready.crafts / all >= 0.2) out.push({ text: `${pct(ready.crafts, all)} of answers are for a ready-made craft.`, why: `${num(ready.crafts)} of ${num(all)}` });
  return out;
}
