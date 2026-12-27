// The craft counts as one page to read (`npm run craft-counts`): written to the maintainer's own disk and opened there.
//
// NO SCRIPT AND NO REQUEST: the page is plain HTML and CSS, and its policy forbids both, so what it shows leaves the
// machine only when a craft's "Open" is pressed, and a strange name in the totals cannot run. The days and the views are radio buttons, the figures under
// a column show on hover and on Tab, and every chart has its figures in words beside it or in a table.
//
// Every range is drawn whole for each view, so the figures of one page always agree. What they are is worked out in
// `craftCountsStats.ts`; the pieces they are drawn with are in `craftCountsCharts.ts`.

import { COSTS, OUTCOMES, TIMES } from '../../api/craft.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { barRow, bars, card, columns, CSS, esc, grid, legend, lines, num, picks, plural, share, sides, splits, tile, type Bar } from './craftCountsCharts.ts';
import { addDays, baseWords, readTotals, type Craft, type DayTotals, type Totals } from './craftCountsReport.ts';
import { formatIn, priceUnits, type Rates } from './currency.ts';
import { craftLink } from './craftCountsLinks.ts';
import { combosOf, coresOf, isCombo, type Combo, type Core } from './craftCountsCombos.ts';
import {
  countOf, craftKey, craftWords, ENOUGH, findingsOf, groupBy, modsOf, pairsOf, sizeWords, SLOW, splitOf, sumOf, tally, type Tally,
} from './craftCountsStats.ts';

export type Days = Readonly<Record<string, DayTotals>>;

const TAB_WORDS: Readonly<Record<string, string>> = { plan: 'Plan from scratch', item: 'I have an item', tablets: 'Tablets' };
const OUTCOME_WORDS: Readonly<Record<string, string>> = {
  solved: 'Exact cost', bound: 'Only “at least” or “at most”', ranout: 'Stopped before an answer',
  toomany: 'More modifiers than the solver takes',
  impossible: 'Can’t be made', failed: 'An error', cancelled: 'Cancelled by the player',
};
const COST_WORDS: Readonly<Record<string, string>> = { none: 'No cost shown' };
/**
 * A cost range in the other two orbs: "0.76 to 7.6 chaos". The ranges are counted in Exalted Orbs, and players speak of
 * the bigger crafts in Divine Orbs. An orb the whole range is under one of is left out.
 */
function otherOrbs(cost: string, rates: Rates | undefined): string[] {
  const ends = [...cost.matchAll(/(\d+)(k?)/g)].map(([, n, k]) => Number(n) * (k ? 1_000 : 1));
  const low = ends[0];
  if (low === undefined) return [];
  return priceUnits(rates).filter((u) => u.key !== 'exalt' && ends.at(-1)! / u.perExalt >= 1).map((u) => {
    const [from, to] = ends.map((x) => formatIn(u, x).replace(` ${u.label}`, ''));
    return `${cost.startsWith('over') ? 'over ' : cost.startsWith('under') ? 'under ' : ''}${from}${to === undefined ? '' : ` to ${to}`} ${u.label}`;
  });
}
const costIn = (cost: string, rates: Rates | undefined): string => {
  const others = otherOrbs(cost, rates);
  return `${cost} ex${others.length === 0 ? '' : ` (${others.join(', ')})`}`;
};
/** The rows of a cost list, each range with the other two orbs under it. */
const costBars = (rows: readonly Bar[], rates: Rates | undefined): Bar[] =>
  rows.map((b) => ({ ...b, name: said(COST_WORDS, b.name), on: otherOrbs(b.name, rates).join(' · ') || undefined }));
const USE_WORDS: Readonly<Record<string, string>> = {
  along: 'Craft along', lists: 'Fixed step lists', situations: 'Every situation', headstart: 'Buy a head start', sell: 'Sell it',
  method: 'Check my method', trade: 'Search on trade', share: 'Copy link', prices: 'Typed a price', paste: 'Pasted an item',
};
const said = (words: Readonly<Record<string, string>>, key: string): string => (Object.prototype.hasOwnProperty.call(words, key) ? words[key]! : key);

/** What a base is, for the widest view of what players make. */
const KINDS: readonly (readonly [string, readonly string[]])[] = [
  ['Jewellery', ['Amulets', 'Belts', 'Rings']],
  ['Armour', ['Body_Armours', 'Boots', 'Gloves', 'Helmets']],
  ['Off-hand', ['Bucklers', 'Crest_Shields', 'Foci', 'Quivers', 'Targes', 'Tower_Shields']],
  ['Tablets', ['Tablets']],
];
export const kindOf = (category: string): string => KINDS.find(([, all]) => all.includes(category))?.[0] ?? 'Weapons';

/** "25 Dec", read as the UTC day it is. */
const dayWords = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const back = (from: string, n: number): string => new Date(Date.parse(from) - n * 86_400_000).toISOString().slice(0, 10);

/** The dates from `first` to `last`, both in. */
export function datesBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

interface Range {
  readonly data: PatchData;
  readonly rates: Rates | undefined;
  readonly now: Totals;
  readonly ready: Totals;
  /** The days before, of the same length: null when counting had not started by then. */
  readonly before: Totals | null;
  readonly beforeWords: string;
  /** Ready-made crafts opened in those days. */
  readonly readyBefore: number;
  /** Each day of the range by itself. */
  readonly byDay: readonly { readonly day: string; readonly totals: Totals }[];
  readonly today: string;
}

const barsOf = (t: Tally, was?: Tally, nameOf = (key: string): string => key, onOf = (_key: string): string | undefined => undefined): Bar[] => {
  const had = was && new Map(was);
  return t.map(([key, count]) => ({ name: nameOf(key), on: onOf(key), count, was: had && (had.get(key) ?? 0) }));
};
/** Every name in its own order, the ones nobody chose too. */
const inOrder = (names: readonly string[], t: Tally): Bar[] => {
  const counts = new Map(t);
  return [...names, ...[...counts.keys()].filter((k) => !names.includes(k))].map((name) => ({ name, count: counts.get(name) ?? 0 }));
};
const outcomeBars = (rows: Iterable<{ readonly outcome: string; readonly count: number }>): Bar[] =>
  inOrder(OUTCOMES, tally(rows, (r) => [r.outcome])).map((b) => ({ ...b, name: said(OUTCOME_WORDS, b.name) }));

const craftBars = (t: Tally, was?: Tally): Bar[] => barsOf(t, was, (key) => key.slice(key.indexOf('\n') + 1), (key) => baseWords(key.slice(0, key.indexOf('\n'))));
/** Rows of whole crafts, each with its link: `keyOf` is what they were counted by. */
const linked = (data: PatchData, t: Tally, crafts: readonly Craft[], keyOf: (c: Craft) => string, rows: readonly Bar[]): Bar[] => {
  const its = new Map(crafts.map((c) => [keyOf(c), c]));
  return rows.map((b, i) => ({ ...b, href: craftLink(data, its.get(t[i]![0])!) }));
};

// ---- The views -------------------------------------------------------------------------------------------------------

function overview({ data, rates, now, ready, before, beforeWords, readyBefore, byDay, today }: Range): string {
  const split = splitOf(now.ends);
  const was = (words: string | null): string => (words === null ? '' : ` · was ${words}`);
  const quick = countOf(now.sizes.filter((s) => !SLOW.has(s.time)));
  const old = before && before.crafts > 0 ? before : null;
  const oldSplit = old && splitOf(old.ends);
  const different = combosOf(now.wanted, itemIn(data)).length;
  const tiles = `<div class="tiles">${tile(num(now.crafts), now.crafts === 1 ? 'craft' : 'crafts', before === null ? 'built by players' : `was ${num(before.crafts)} in ${beforeWords}`)}${
    tile(share(split.exact, now.crafts), 'got an exact cost', `${num(split.exact)} of ${num(now.crafts)}${was(old && oldSplit && share(oldSplit.exact, old.crafts))}`)}${
    tile(share(split.none, now.crafts), 'got no answer', `${num(split.none)} of ${num(now.crafts)}${was(old && oldSplit && share(oldSplit.none, old.crafts))}`)}${
    tile(share(quick, countOf(now.sizes)), 'took under 5 seconds', `${num(quick)} of ${num(countOf(now.sizes))}${
      was(old && share(countOf(old.sizes.filter((s) => !SLOW.has(s.time))), countOf(old.sizes)))}`)}${
    tile(num(different), different === 1 ? 'combination' : 'different combinations', `on ${plural(tally(now.bases, (b) => [b.base]).length, 'base')} of ${data.bases.size}`)}${
    tile(num(ready.crafts), 'ready-made opened', `counted apart${was(before && num(readyBefore))}`)}</div>`;

  const found = findingsOf(now, ready, before, beforeWords, combosOf(now.wanted, itemIn(data))[0], coresOf(now.wanted, itemIn(data))[0]);
  const few = now.crafts < ENOUGH ? `<p class="about">${plural(now.crafts, 'craft')} so far. Under ${ENOUGH}, one or two players move every share here, so read the lists as examples.</p>` : '';
  const stands = card('What stands out', few + (found.length === 0 ? '' : `<ul class="found">${found.map((f) => `<li><span class="tag${f.fix ? ' fix">To look at' : '">To know'}</span><div><b>${
    esc(f.text)}</b><small>${esc(f.why)}</small></div></li>`).join('')}</ul>`));

  const size = byDay.length > 92 ? 7 : 1;
  const cols = Array.from({ length: Math.ceil(byDay.length / size) }, (_, i) => byDay.slice(i * size, (i + 1) * size)).map((g) => {
    const [first, last] = [g[0]!.day, g[g.length - 1]!.day];
    return {
      name: `${dayWords(first)}${last === first ? '' : ` to ${dayWords(last)}`}${last === today ? ', so far' : ''}`,
      short: dayWords(first), split: splitOf(g.flatMap((d) => d.totals.ends)),
    };
  });
  const perDay = cols.length < 2 ? '' : card(size === 7 ? 'Crafts per week' : 'Crafts per day', columns(cols, size === 7 ? 'Week' : 'Day'));

  const full = byDay.filter((d) => d.day < today);
  const weekdays = full.length < 14 ? [] : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((name, i) => {
    const its = full.filter((d) => (new Date(`${d.day}T00:00:00Z`).getUTCDay() + 6) % 7 === i);
    return { name, on: `${plural(its.length, 'day')}`, count: Math.round(countOf(its.map((d) => ({ count: d.totals.crafts }))) / its.length) };
  });
  const kinds = barsOf(tally(now.bases, (b) => [kindOf(data.bases.get(b.base)!.category)]), before ? tally(before.bases, (b) => [kindOf(data.bases.get(b.base)!.category)]) : undefined);
  const bases = tally(now.bases, (b) => [baseWords(b.base)]);
  const itemOf = itemIn(data);
  const uses = barsOf(tally(now.uses, (u) => [said(USE_WORDS, u.use)]), before && before.uses.length > 0 ? tally(before.uses, (u) => [said(USE_WORDS, u.use)]) : undefined);
  const combos = combosOf(now.wanted, itemOf).slice(0, 8).map((c) => comboBar(c, rates));
  return `${tiles}${card('Most wanted combinations', combos.length === 0 ? '' : sides() + bars(combos, countOf(now.wanted.filter(isCombo))), 'At any tier. More under Combinations', ' lead')}${stands}${
    perDay}<div class="two"><div>${card('Top bases', bars(barsOf(bases.slice(0, 5)), countOf(now.bases)))}${
    card('Parts of the site used', bars(uses, 0), 'Visits that used each at least once')}</div><div>${
    card('Kind of item', bars(kinds, countOf(now.bases)))}${card('Tab', bars(barsOf(tally(now.ends, (e) => [said(TAB_WORDS, e.tab)]), before ? tally(before.ends, (e) => [said(TAB_WORDS, e.tab)]) : undefined), now.crafts))}</div></div>${
    weekdays.length === 0 ? '' : card('Crafts by day of the week', bars(weekdays, countOf(weekdays)), 'The average of its full days, UTC')}`;
}

function baseView({ data, rates, now, before }: Range): string {
  const all = countOf(now.bases);
  const crafts = groupBy(now.wanted, (c) => c.base);
  const runs = groupBy(now.runs, (r) => r.base);
  const had = before && new Map(tally(before.bases, (b) => [b.base]));
  const asked = tally(now.bases, (b) => [b.base]);
  const most = asked[0]?.[1] ?? 0;
  const rows = asked.map(([id, count]) => {
    const its = crafts.get(id) ?? [];
    const whole = tally(its, (c) => [craftWords(c)]);
    const n = countOf(its);
    const ran = runs.get(id) ?? [];
    const part = (title: string, html: string): string => (html === '' ? '' : `<div><h3>${title}</h3>${html}</div>`);
    const priced = ran.filter((r) => r.cost !== 'none');
    return `<details class="base"><summary>${
      barRow({ name: baseWords(id), count, was: had ? had.get(id) ?? 0 : undefined }, most, all)}</summary><div class="inside">${
      part('Modifiers wanted', bars(barsOf(tally(its, (c) => modsOf(c).map((m) => m.label))), n, 8))}${
      part('Crafts', bars(linked(data, whole, its, craftWords, barsOf(whole)), n, 5))}${
      part('How they ended', bars(outcomeBars(its).filter((b) => b.count > 0), n))}${
      part('Item level', bars(barsOf(tally(now.bases.filter((b) => b.base === id), (b) => [b.band])), count))}${
      part('Average cost, in Exalted Orbs', bars(costBars(inOrder(COSTS.slice(1), tally(priced, (r) => [r.cost])).filter((b) => b.count > 0), rates), countOf(priced)))}${
      part('Time to an answer', bars(inOrder(TIMES, tally(ran, (r) => [r.time])).filter((b) => b.count > 0), countOf(ran)))}</div></details>`;
  });
  const never = [...data.bases.keys()].filter((id) => !asked.some(([a]) => a === id)).map(baseWords).sort();
  const bands = inOrder(['82+', '75-81', '65-74', 'under 65'], tally(now.bases, (b) => [b.band]));
  return `${card('Bases', rows.join(''), 'Open one for its modifiers, its crafts and how they ended')}<div class="two">${
    card('Item level', bars(bands, all))}${
    never.length === 0 ? '' : card(`Nobody asked for ${plural(never.length, 'base')}`, `<details><summary>Which</summary><p class="names">${esc(never.join('; '))}</p></details>`)}</div>`;
}

function modView({ now, before }: Range): string {
  const n = countOf(now.wanted);
  const words = (c: Craft): string[] => modsOf(c).map((m) => m.words);
  const on = groupBy(now.wanted.flatMap((c) => modsOf(c).map((m) => ({ words: m.words, base: c.base }))), (m) => m.words);
  const basesOf = (key: string): string => {
    const names = [...new Set((on.get(key) ?? []).map((m) => baseWords(m.base)))];
    return names.length > 2 ? `${names.length} bases` : names.join('; ');
  };
  const onBase = (c: Craft): string[] => modsOf(c).map((m) => `${c.base}\n${m.label}`);
  const each = now.wanted.flatMap((c) => modsOf(c).map((m) => ({ m, count: c.count })));
  const sizes = tally(now.wanted, (c) => [sizeWords(c.slots.length)]);
  const either = countOf(now.wanted.filter((c) => c.slots.some((s) => s.length > 1)));
  return `<div class="two"><div>${card('Modifiers, every base together', bars(barsOf(tally(now.wanted, words), before ? tally(before.wanted, words) : undefined, undefined, basesOf), n, 15), 'The share of crafts that ask for each, at any tier')}${
    card('Wanted together', bars(barsOf(tally(now.wanted, pairsOf)), n), 'Two modifiers on the same item, every base together')}</div><div>${
    card('Modifiers, base by base', bars(craftBars(tally(now.wanted, onBase), before ? tally(before.wanted, onBase) : undefined), n, 15), 'With the tier asked for')}${
    card('Modifiers per craft', bars([...sizes].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ name, count })), n),
      `${num(either)} of ${num(n)} accept one modifier or another in a place`)}${
    card('Tier asked for', bars([...tally(each, (e) => [`T${e.m.tier}`])].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).map(([name, count]) => ({ name, count })), countOf(each), 6), 'T1 is the best')}${
    card('Where the modifiers come from', bars(barsOf(tally(each, (e) => [e.m.from])), countOf(each)))}</div></div>`;
}

function resultView({ data, now, rates }: Range): string {
  const splitRows = (groups: Map<string, readonly { readonly outcome: string; readonly count: number }[]>): { name: string; split: ReturnType<typeof splitOf> }[] =>
    [...groups].map(([name, g]) => ({ name, split: splitOf(g) }));
  const bySize = splitRows(groupBy(now.wanted, (c) => sizeWords(c.slots.length))).sort((a, b) => a.name.localeCompare(b.name));
  const byTab = splitRows(groupBy(now.ends, (e) => said(TAB_WORDS, e.tab)));
  // Worst first, but a base with a handful of crafts would top the list by chance: those come after.
  const some = (s: { split: ReturnType<typeof splitOf> }): number => (sumOf(s.split) >= 5 ? 0 : 1);
  const lost = (s: { split: ReturnType<typeof splitOf> }): number => 1 - s.split.exact / sumOf(s.split);
  const byBase = splitRows(groupBy(now.wanted, (c) => baseWords(c.base))).sort((a, b) => some(a) - some(b) || lost(b) - lost(a) || sumOf(b.split) - sumOf(a.split));
  const enough = byBase.filter((b) => some(b) === 0).length;
  const costs = COSTS.filter((c) => c !== 'none');
  const costTime = COSTS.map((cost) => ({ name: said(COST_WORDS, cost), cells: TIMES.map((time) => countOf(now.sizes.filter((s) => s.cost === cost && s.time === time))) })).filter((r) => r.cells.some((c) => c > 0));
  const byRun = (what: 'cost' | 'time', names: readonly string[], keyOf: (r: Totals['runs'][number]) => string, most: number): { name: string; cells: number[] }[] =>
    tally(now.runs, (r) => [keyOf(r)]).slice(0, most).map(([name]) => {
      const its = now.runs.filter((r) => keyOf(r) === name);
      return { name, cells: names.map((n) => countOf(its.filter((r) => r[what] === n))) };
    }).filter((r) => r.cells.some((c) => c > 0));
  const byName = (rows: { name: string; cells: number[] }[]): { name: string; cells: number[] }[] => rows.sort((a, b) => a.name.localeCompare(b.name));
  const size = (r: Totals['runs'][number]): string => sizeWords(r.slots.length);
  const base = (r: Totals['runs'][number]): string => baseWords(r.base);
  const ran = countOf(now.runs);
  const about = ran < now.crafts ? `${num(ran)} of ${num(now.crafts)} crafts: this is counted since a later version of the site` : 'A stronger blue is more, row by row';
  const runs = ran === 0 ? card('Cost and time, by base and by number of modifiers', '<p class="names">No craft in these days was counted this way: it needs the version of the site from after 25 December 2026.</p>')
    : `${card('Cost by base', grid('In Exalted Orbs', costs, byRun('cost', costs, base, 15), true), about)}${
      card('Cost by number of modifiers', grid('In Exalted Orbs', costs, byName(byRun('cost', costs, size, 8)), true), about)}${
      card('Time by number of modifiers', grid('Time to an answer', TIMES, byName(byRun('time', TIMES, size, 8)), true), about)}${
      card('Time by base', grid('Time to an answer', TIMES, byRun('time', TIMES, base, 15), true), about)}`;
  const trouble = now.wanted.filter((c) => c.outcome !== 'solved');
  const troubleKey = (c: Craft): string => `${c.outcome}\n${craftKey(c)}`;
  const missed = tally(trouble, (c) => [troubleKey(c)]);
  const bad = linked(data, missed, trouble, troubleKey, barsOf(missed, undefined, (k) => k.split('\n')[2]!,
    (k) => `${baseWords(k.split('\n')[1]!)} · ${said(OUTCOME_WORDS, k.split('\n')[0]!)}`));
  return `<div class="two"><div>${card('How they ended', bars(outcomeBars(now.ends), now.crafts))}${
    card('By tab', legend() + splits(byTab), 'The share with an exact cost')}</div><div>${
    card('By number of modifiers', legend() + splits(bySize), 'The share with an exact cost')}</div></div>${
    card('By base, worst first', byBase.length === 0 ? '' : legend() + splits(byBase, Math.min(12, Math.max(enough, 5))), `The share with an exact cost, ${share(splitOf(now.ends).exact, now.crafts)} over all. Bases with under 5 crafts come last`)}<div class="two">${
    card('Average cost, in Exalted Orbs', bars(costBars(inOrder(COSTS, tally(now.sizes, (s) => [s.cost])), rates), countOf(now.sizes)))}${
    card('Time to an answer', bars(inOrder(TIMES, tally(now.sizes, (s) => [s.time])), countOf(now.sizes)))}</div>${
    card('Cost against time', grid('Average cost', TIMES, costTime, false), 'A stronger blue is more crafts')}${runs}${
    card('Without an exact cost', bars(bad, now.crafts), 'What to improve first')}`;
}

/** "Boots" for each of the six kinds of Boots. */
const itemIn = (data: PatchData) => (base: string): string => baseWords(data.bases.get(base)?.category ?? base);
const costsOf = (c: Combo): Tally => tally(c.crafts.filter((x) => x.cost !== undefined && x.cost !== 'none'), (x) => [x.cost!]);
/** The range its crafts cost: the one range, the one most of them fell in, or that there is none. */
function costWords(c: Combo, rates: Rates | undefined): string | undefined {
  const costs = costsOf(c);
  const [first] = costs;
  if (!first) return undefined;
  const all = countOf(costs.map(([, count]) => ({ count })));
  return first[1] === all ? costIn(first[0], rates) : first[1] * 2 > all ? `mostly ${costIn(first[0], rates)}` : 'costs vary';
}
/** A combination as a row: its item, its modifiers, and what it costs when that was counted. */
const comboBar = (c: Combo, rates: Rates | undefined, item = true, was?: ReadonlyMap<string, number>): Bar => {
  return { name: item ? c.item : '', parts: c.parts, count: c.count, on: costWords(c, rates), was: was && (was.get(c.key) ?? 0) };
};
const coreBar = (c: Core, item = true): Bar => ({
  name: item ? c.item : '', parts: c.parts, count: c.count,
  on: `${item ? `in ${share(c.count, c.of)} of ${c.item} crafts` : ''}${c.besides.length === 0 ? '' : `${item ? '; ' : ''}besides: ${c.besides.slice(0, 3).map(([w, n]) => `${w} (${num(n)})`).join(', ')}`}`,
});

function comboView({ data, rates, now, ready, before, byDay }: Range): string {
  const itemOf = itemIn(data);
  const combos = combosOf(now.wanted, itemOf);
  const had = before && new Map(combosOf(before.wanted, itemOf).map((c) => [c.key, c.count]));
  const n = countOf(combos);
  const top = combos[0]?.count ?? 0;
  const days = new Map<string, number>();
  for (const d of byDay) for (const c of combosOf(d.totals.wanted, itemOf)) days.set(c.key, (days.get(c.key) ?? 0) + 1);
  const part = (title: string, rows: readonly Bar[], of: number): string => (rows.length === 0 ? '' : `<div><h3>${esc(title)}</h3>${bars(rows, of, 8)}</div>`);
  const opened = (c: Combo): string => {
    const timed = c.crafts.filter((x) => x.time !== undefined);
    const costs = costsOf(c);
    const bases = tally(c.crafts, (x) => [baseWords(x.base)]);
    const whole = tally(c.crafts, (x) => [craftKey(x)]);
    return `<details class="base"><summary>${barRow(comboBar(c, rates, true, had ?? undefined), top, n)}</summary><div class="inside">${
      part('Crafts', linked(data, whole, c.crafts, craftKey, craftBars(whole)), c.count)}${
      part('At which tiers', barsOf(tally(c.crafts, (x) => modsOf(x).map((m) => m.label))), c.count)}${
      part('Average cost, in Exalted Orbs', costBars(inOrder(COSTS.slice(1), costs).filter((b) => b.count > 0), rates), countOf(costs.map(([, count]) => ({ count }))))}${
      part('How they ended', outcomeBars(c.crafts).filter((b) => b.count > 0), c.count)}${
      part('Time to an answer', inOrder(TIMES, tally(timed, (x) => [x.time!])).filter((b) => b.count > 0), countOf(timed))}${
      bases.length < 2 ? '' : part('On which base', barsOf(bases), c.count)}${
      part('From which tab', barsOf(tally(timed.filter((x) => x.tab !== undefined), (x) => [said(TAB_WORDS, x.tab!)])), countOf(timed))}</div>${
      days.size > 0 && byDay.length > 1 ? `<p class="about end days-on">Asked for on ${plural(days.get(c.key) ?? 0, 'day')} of ${num(byDay.length)}.</p>` : ''}</details>`;
  };
  const [first, more] = [combos.slice(0, 20), combos.slice(20, 80)];
  const again = combos.filter((c) => c.count > 1).length;
  const list = combos.length === 0 ? '<p class="names">Every craft in these days asks for one modifier only.</p>' : `${sides()}${first.map(opened).join('')}${
    more.length === 0 ? '' : `<details class="more"><summary>${num(combos.length - 20)} more</summary>${more.map(opened).join('')}${
      combos.length > 80 ? `<p class="about end">And ${num(combos.length - 80)} more, asked for less.</p>` : ''}</details>`}`;
  const alone = countOf(now.wanted) - n;
  const cores = coresOf(now.wanted, itemOf);
  const byItem = tally(combos, (c) => [c.item]);
  const items = byItem.map(([item, count]) => {
    const its = combos.filter((c) => c.item === item);
    const shared = cores.filter((c) => c.item === item);
    return `<details class="base"><summary>${barRow({ name: item, count, on: its.length === 1 ? 'one combination' : `${num(its.length)} combinations` }, byItem[0]![1], n)}</summary><div class="inside wide">${
      part('Combinations', its.slice(0, 30).map((c) => comboBar(c, rates, false)), count)}${part('What they share', shared.slice(0, 12).map((c) => coreBar(c, false)), count)}</div></details>`;
  }).join('');
  const missed = new Map([...groupBy(ready.wanted, craftKey)].map(([k, its]) => [k, countOf(its.filter((c) => c.outcome !== 'solved'))]));
  const readyRows = tally(ready.wanted, (c) => [craftKey(c)]).map(([k, count]) => {
    const [b] = craftBars([[k, count]]);
    return { ...b!, on: `${b!.on}${missed.get(k) ? ` · ${num(missed.get(k)!)} without an exact cost` : ''}` };
  });
  return `${now.wanted.length === 0 ? '' : card('Most wanted combinations', list, `The modifiers wanted on one kind of item, at any tier. Open one for its tiers, cost and results.${
    combos.length === 0 ? '' : ` ${num(again)} of ${num(combos.length)} were asked for more than once.`}${alone > 0 ? ` ${plural(alone, 'craft')} of one modifier ${alone === 1 ? 'is' : 'are'} not in here.` : ''}`, ' lead')}${
    card('What combinations share', cores.length === 0 ? '' : sides() + bars(cores.slice(0, 40).map((c) => coreBar(c)), 0, 12), 'Modifiers that several different combinations have in common, and what comes with them. A longer group ranks above a pair as common', ' lead')}${
    card('Item by item', items, 'Open one for its combinations and what they share', ' lead')}${
    ready.crafts === 0 ? '' : card('Ready-made crafts opened', bars(readyRows, countOf(ready.wanted), 15), 'What the site offers. In no other list')}`;
}

/** The item a craft started from, in words: "Held, rare: Mana (T3), Fire Resistance (T2), fractured". */
export function heldWords(c: Craft): string {
  if (!c.held) return '';
  const mods = c.held.mods.map((m) => `${m.label}${m.fractured ? ', fractured' : ''}${m.desecrated ? ', from a bone' : ''}`).sort();
  return `Held, ${c.held.rarity}: ${mods.length === 0 ? 'no modifiers' : mods.join('; ')}`;
}

/** The most crafts *Latest* lists. Past it the page grows for rows nobody scrolls to. */
const MOST_LATEST = 300;
/** What is kept says the day and no more, so the crafts of one day are in no order of time. */
function latestView({ data, rates, byDay, today }: Range): string {
  let room = MOST_LATEST;
  let left = 0;
  const cards = [...byDay].reverse().map(({ day, totals }) => {
    // The same craft from the same tab is one line, whatever its endings.
    const all = [...groupBy(totals.wanted, (c) => `${c.tab ?? ''}\n${c.band ?? ''}\n${craftKey(c)}\n${heldWords(c)}`).values()]
      .sort((a, b) => countOf(b) - countOf(a) || craftKey(a[0]!).localeCompare(craftKey(b[0]!)));
    const its = all.slice(0, room);
    room -= its.length;
    left += all.length - its.length;
    const rows = its.map((same): Bar => {
      const c = same[0]!;
      const ends = [...new Set(same.map((x) => [
        x.cost === undefined || x.cost === 'none' ? '' : costIn(x.cost, rates), x.outcome === 'solved' && x.cost !== 'none' ? '' : said(OUTCOME_WORDS, x.outcome), x.time ?? '',
      ].filter((w) => w !== '').join(', ')))];
      return {
        name: baseWords(c.base), count: countOf(same), href: craftLink(data, c),
        parts: c.slots.map((s) => ({ words: s.map((m) => m.label).join(' or '), side: s[0]!.side })).sort((a, b) => a.side.localeCompare(b.side)),
        on: [c.band === undefined ? '' : `Item level ${c.band}`, ...ends, c.tab === undefined || c.tab === 'plan' ? '' : said(TAB_WORDS, c.tab), heldWords(c)].filter((w) => w !== '').join(' · '),
      };
    });
    return rows.length === 0 ? '' : card(`${dayWords(day)}${day === today ? ', so far' : ''}`, lines(rows), plural(countOf(totals.wanted), 'craft'), ' lead');
  }).join('');
  return `<p class="about">Newest day first. Only the day of a craft is kept, so those of one day are in no order of time.</p>${sides()}${cards}${
    left === 0 ? '' : `<p class="about end">And ${num(left)} older ones.</p>`}`;
}

const VIEWS = [
  { id: 'v-over', label: 'Overview', draw: overview }, { id: 'v-latest', label: 'Latest', draw: latestView }, { id: 'v-combos', label: 'Combinations', draw: comboView }, { id: 'v-bases', label: 'Bases', draw: baseView },
  { id: 'v-ends', label: 'Results', draw: resultView }, { id: 'v-mods', label: 'Single modifiers', draw: modView },
] as const;

// ---- The page --------------------------------------------------------------------------------------------------------

export interface CountsPage {
  readonly days: Days;
  /** The day still being counted, and when the totals were read, as the reader's clock says it. */
  readonly today: string;
  readonly readAt: string;
  readonly beta: boolean;
  /** What a Chaos and a Divine Orb cost, to say each range in those too. */
  readonly rates?: Rates | undefined;
}

export function countsPage(data: PatchData, { days, today, readAt, beta, rates }: CountsPage): string {
  const some = Object.keys(days).filter((d) => Object.keys(days[d]!).length > 0).sort();
  const first = some[0] !== undefined && some[0] < today ? some[0] : today;
  const each = new Map(datesBetween(first, today).map((d) => [d, readTotals(data, days[d] ?? {})]));
  const none = readTotals(data, {});
  const added = (dates: readonly string[], ready = false): Totals => readTotals(data, addDays(dates.map((d) => days[d] ?? {})), ready);
  const ranges = [
    { id: 'today', label: 'Today', length: 1, beforeWords: 'all of yesterday' }, { id: 'week', label: '7 days', length: 7, beforeWords: 'the 7 days before' },
    { id: 'month', label: '30 days', length: 30, beforeWords: 'the 30 days before' }, { id: 'all', label: 'All', length: 0, beforeWords: '' },
  ].map((r) => {
    const from = r.length === 0 ? first : back(today, r.length - 1);
    const dates = datesBetween(from, today);
    const start = back(from, r.length);
    const old = r.length > 0 && start >= first ? datesBetween(start, back(from, 1)) : null;
    const before = old && added(old);
    const range: Range = {
      data, rates, now: added(dates), ready: added(dates, true), before, beforeWords: r.beforeWords, readyBefore: old ? added(old, true).crafts : 0, today,
      byDay: dates.map((day) => ({ day, totals: each.get(day) ?? none })),
    };
    const { now, ready } = range;
    const left = now.unknown === 0 ? '' : `<p class="foot">${plural(now.unknown, 'craft')} left out of the lists: a base or a modifier that is not in the game data.</p>`;
    const nothing = `<div class="tiles">${tile('0', 'crafts', 'built by players')}${tile(num(ready.crafts), 'ready-made opened', 'counted apart')}</div><section class="card empty"><h2>No craft yet</h2><p>None was counted in these days.</p></section>`;
    return { ...r, html: `${VIEWS.map((v) => `<div class="view ${v.id}">${now.crafts > 0 || (v.id === 'v-combos' && ready.crafts > 0) ? v.draw(range) : nothing}</div>`).join('\n')}${left}` };
  });
  const radios = (all: readonly { readonly id: string }[], name: string, on: string): string =>
    all.map((r) => `<input class="pick" type="radio" name="${name}" id="${r.id}"${r.id === on ? ' checked' : ''}>`).join('');
  const ring = (id: string): string => `#${id}:focus-visible~.picks label[for=${id}]{outline:2px solid var(--ink);outline-offset:2px}`;
  const style = ranges.map((r) => `#${r.id}:checked~.${r.id}{display:block}#${r.id}:checked~.picks label[for=${r.id}]{background:var(--gold);color:var(--on-gold);font-weight:600}${ring(r.id)}`).join('')
    + VIEWS.map((v) => `#${v.id}:checked~.range .${v.id}{display:block}#${v.id}:checked~.picks label[for=${v.id}]{color:var(--ink);font-weight:600;border-color:var(--gold)}${ring(v.id)}`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>What players look for</title><style>${CSS}${style}</style></head>
<body><main><header><h1>What players look for</h1><span class="chip">${beta ? 'beta' : 'poe2htc.com'}</span><p>Read ${esc(readAt)}. Days are UTC; counting since ${esc(dayWords(first))}.</p></header>
${radios(ranges, 'range', 'week')}${radios(VIEWS, 'view', 'v-over')}
${picks(ranges, 'days-shown')}${picks(VIEWS, 'views')}
${ranges.map((r) => `<div class="range ${r.id}">${r.html}</div>`).join('\n')}
<details class="notes"><summary>What these numbers are</summary><ul><li>One visit counts a craft once, on its first ending. Someone who comes back tomorrow counts again, so these are crafts, not players.</li>
<li>Players who switched counting off, or whose browser asks sites not to share, are not in here.</li>
<li>A combination is what was asked for, at any tier. For an item a player already holds, its other modifiers are not counted.</li><li>“Was” is the count in the days before, of the same length, shown once those days were counted from start to end. The range still running today compares a little low.</li>
<li>“Open” shows the craft on poe2htc.com as somebody building it from scratch would see it. Currency they left out, a base cost, free places and what a held item had on it are not kept, so the cost can differ. A tablet craft opens the Tablets tab only.</li>
<li>A craft you open and solve is counted too, unless you pressed “Don’t count mine” at the foot of the site in that browser.</li>
<li>“To look at” and “more than before” are said only past what chance does in a count that size, 95 times in 100.</li></ul></details>
</main></body></html>
`;
}
