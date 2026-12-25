// The craft counts as one page to read (`npm run craft-counts`): written to the maintainer's own disk and opened there.
//
// NO SCRIPT AND NO REQUEST: the page is plain HTML and CSS, and its policy forbids both, so what it shows cannot leave
// the machine and a strange name in the totals cannot run. The ranges are radio buttons, the figures under a column
// show on hover and on Tab, and every chart has its figures in words beside it or in a table.

import { COSTS, OUTCOMES, TIMES } from '../../api/craft.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { addDays, reportOf, type CraftReport, type DayTotals, type Row } from './craftCountsReport.ts';

export type Days = Readonly<Record<string, DayTotals>>;

const TAB_WORDS: Readonly<Record<string, string>> = { plan: 'Plan from scratch', item: 'I have an item', tablets: 'Tablets' };
const OUTCOME_WORDS: Readonly<Record<string, string>> = {
  solved: 'Exact cost', bound: 'Only “at least” or “at most”', ranout: 'Stopped before an answer',
  impossible: 'Can’t be made', failed: 'An error', cancelled: 'Cancelled by the player',
};
const COST_WORDS: Readonly<Record<string, string>> = { none: 'No cost shown' };

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n: number): string => n.toLocaleString('en');
const plural = (n: number, one: string): string => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const share = (n: number, of: number): string => {
  const p = of === 0 ? 0 : (100 * n) / of;
  return p > 0 && p < 1 ? 'under 1%' : `${Math.round(p)}%`;
};
/** "25 Dec", read as the UTC day it is. */
const dayWords = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The dates from `first` to `last`, both in. */
export function datesBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

const row = (r: Row, most: number, of: number): string => `<li class="row"><span class="name">${esc(r.name)}${
  r.on === undefined ? '' : ` <span class="on">${esc(r.on)}</span>`}</span><span class="bar"><i style="width:${
  (100 * r.count / most).toFixed(1)}%"></i></span><span class="n">${num(r.count)}</span><span class="pc">${share(r.count, of)}</span></li>`;

/** A list of bars, its first `first` open and the rest one click away. */
function bars(title: string, rows: readonly Row[], of: number, first: number, about = ''): string {
  if (rows.length === 0) return '';
  const most = Math.max(...rows.map((r) => r.count));
  const list = (part: readonly Row[]): string => `<ol>${part.map((r) => row(r, most, of)).join('')}</ol>`;
  const rest = rows.slice(first);
  return `<section class="card"><h2>${esc(title)}</h2>${about === '' ? '' : `<p class="about">${esc(about)}</p>`}${list(rows.slice(0, first))}${
    rest.length === 0 ? '' : `<details><summary>${num(rest.length)} more</summary>${list(rest)}</details>`}</section>`;
}

/** Rows named by the server's words, said in ours; in the server's order where that order means something. */
const said = (rows: readonly Row[], words: Readonly<Record<string, string>>, order?: readonly string[]): Row[] => {
  const named = order === undefined ? rows : order.flatMap((o) => rows.filter((r) => r.name === o));
  return named.map((r) => ({ ...r, name: words[r.name] ?? r.name }));
};

/** The top of the axis: the next 1, 2 or 5 of its power of ten, and even, so that its half is whole. */
export function topOf(most: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(1, most)));
  const top = [1, 2, 5, 10].map((k) => k * ten).find((t) => t >= most)!;
  return top % 2 === 0 ? top : top === 1 ? 2 : top + ten;
}

function perDay(days: readonly { readonly day: string; readonly to: string; readonly crafts: number }[], today: string): string {
  if (days.length < 2) return '';
  const top = topOf(Math.max(...days.map((d) => d.crafts)));
  const weekly = days.some((d) => d.day !== d.to);
  const name = (d: { day: string; to: string }): string =>
    `${dayWords(d.day)}${d.to === d.day ? '' : ` to ${dayWords(d.to)}`}${d.to === today ? ', so far' : ''}`;
  const every = Math.ceil(days.length / 8);
  return `<section class="card"><h2>Crafts per ${weekly ? 'week' : 'day'}</h2><div class="plot"><div class="axis"><span>${num(top)}</span><span>${
    num(top / 2)}</span><span>0</span></div><div class="cols">${days.map((d, i) => `<div class="col" tabindex="0" aria-label="${
    esc(name(d))}: ${plural(d.crafts, 'craft')}"><i style="height:${(100 * d.crafts / top).toFixed(1)}%"></i><b class="tip${
    i > days.length * 0.7 ? ' left' : ''}">${esc(name(d))}<br>${plural(d.crafts, 'craft')}</b></div>`).join('')}</div><div class="days">${
    days.map((d, i) => `<span${i % (2 * every) === 0 ? '' : ' class="odd"'}>${i % every === 0 ? `<b>${esc(dayWords(d.day))}</b>` : ''}</span>`).join('')}</div></div><details><summary>As a table</summary><table><tr><th>${
    weekly ? 'Week' : 'Day'}</th><th>Crafts</th></tr>${days.map((d) => `<tr><td>${esc(name(d))}</td><td>${num(d.crafts)}</td></tr>`).join('')}</table></details></section>`;
}

function range(r: CraftReport, columns: string): string {
  const exact = r.outcomes.find((o) => o.name === 'solved')?.count ?? 0;
  const tile = (value: string, label: string, about: string): string => `<div class="card tile"><strong>${value}</strong><span>${label}</span><small>${about}</small></div>`;
  const left = r.unknown === 0 ? '' : `<p class="foot">${plural(r.unknown, 'count')} left out: a base or a modifier that is not in the game data.</p>`;
  const tiles = `<div class="tiles">${tile(num(r.crafts), r.crafts === 1 ? 'craft' : 'crafts', 'built by players')}${
    tile(r.crafts === 0 ? '–' : share(exact, r.crafts), 'got an exact cost', `${num(exact)} of ${num(r.crafts)}`)}${
    tile(num(r.ready), 'ready-made', 'examples opened, in no list below')}</div>`;
  if (r.crafts === 0) return `${tiles}<section class="card empty"><h2>No craft yet</h2><p>None was counted in these days.</p></section>${left}`;
  const trouble = r.trouble.map((t) => {
    const cut = t.name.indexOf(': ');
    return { ...t, on: `${t.on ?? ''} · ${OUTCOME_WORDS[t.name.slice(0, cut)] ?? t.name.slice(0, cut)}`, name: t.name.slice(cut + 2) };
  });
  return `${tiles}${columns}<div class="two">${bars('Bases', r.bases, r.crafts, 10)}${bars('Modifiers', r.mods, r.crafts, 10, 'The share of crafts that ask for each')
  }</div>${bars('Crafts', r.combinations, r.crafts, 10)}${bars('Without an exact cost', trouble, r.crafts, 10, 'What to improve first')
  }<div class="two">${bars('How they ended', said(r.outcomes, OUTCOME_WORDS, OUTCOMES), r.crafts, 9)}${
    bars('Average cost, in Exalted Orbs', said(r.costs, COST_WORDS, COSTS), r.crafts, 9)}${
    bars('Time to an answer', said(r.times, {}, TIMES), r.crafts, 9)}${bars('Tab', said(r.tabs, TAB_WORDS), r.crafts, 9)}</div>${left}`;
}

const CSS = `
:root{color-scheme:dark;--bg:#16181d;--card:#1f2228;--line:#4b505c;--grid:#33373f;--ink:#f0f1f5;--soft:#bcc1cd;--gold:#e9c26d;--on-gold:#291c07;--mark:#4f9fd6}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1160px;overflow-x:clip;margin:0 auto;padding:28px 20px 60px}header{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:18px}
h1{font-size:28px;line-height:1.2;margin:0}header p{margin:0;color:var(--soft);font-size:14px}h2{font-size:17px;margin:0 0 10px}
.chip{border:1px solid var(--line);border-radius:99px;padding:1px 10px;font-size:14px;color:var(--soft)}
.pick{position:absolute;opacity:0;pointer-events:none}.picks{display:inline-flex;flex-wrap:wrap;gap:4px;border:1px solid var(--line);border-radius:10px;padding:4px;margin-bottom:18px}
.picks label{padding:7px 16px;border-radius:7px;cursor:pointer;color:var(--soft)}.picks label:hover{color:var(--ink)}
.range{display:none}.card{background:var(--card);border:1px solid var(--grid);border-radius:12px;padding:18px 20px;margin-bottom:16px;min-width:0}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.tile strong{display:block;font-size:36px;line-height:1.15;font-weight:650}
.tile span{display:block}.tile small,.about,.on,.pc,.foot{color:var(--soft);font-size:14px}.about{margin:-6px 0 10px}.empty p{margin:0;color:var(--soft)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px;align-items:start}
ol{list-style:none;margin:0;padding:0}.row{display:grid;grid-template-columns:1fr auto 5.2em;gap:2px 10px;padding:7px 6px;margin:0 -6px;border-radius:7px}
.row:hover{background:#292d35}.name{grid-column:1/2;overflow-wrap:anywhere}.on{white-space:normal}.n{grid-column:2;grid-row:1;font-variant-numeric:tabular-nums;font-weight:600;text-align:right}
.pc{grid-column:3;grid-row:1;text-align:right;font-variant-numeric:tabular-nums;line-height:24px}.bar{grid-column:1/-1;height:8px;border-radius:0 4px 4px 0;background:var(--grid)}
.bar i{display:block;height:100%;min-width:3px;background:var(--mark);border-radius:0 4px 4px 0}
summary{cursor:pointer;color:var(--soft);font-size:14px;padding:8px 0 2px}summary:hover{color:var(--ink)}
.plot{display:grid;grid-template-columns:auto 1fr;gap:0 10px}.axis{display:flex;flex-direction:column;justify-content:space-between;height:180px;margin:-9px 0;padding:0;color:var(--soft);font-size:14px;text-align:right;height:198px;font-variant-numeric:tabular-nums}
.cols{display:flex;height:180px;border-bottom:1px solid var(--line);background:linear-gradient(var(--grid),var(--grid)) 0 0/100% 1px no-repeat,linear-gradient(var(--grid),var(--grid)) 0 50%/100% 1px no-repeat}
.col{position:relative;flex:1;display:flex;align-items:flex-end;justify-content:center;padding:0 1px;min-width:0}.col i{display:block;width:100%;max-width:24px;background:var(--mark);border-radius:4px 4px 0 0}
.col:hover,.col:focus{background:#ffffff10;outline:none}.col:focus-visible{outline:2px solid var(--gold)}
.tip{display:none;position:absolute;z-index:2;top:0;left:100%;white-space:nowrap;background:#292d35;border:1px solid var(--line);border-radius:7px;padding:5px 10px;font-weight:400;font-size:14px;pointer-events:none}.tip.left{left:auto;right:100%}
.col:hover .tip,.col:focus .tip{display:block}.days{grid-column:2;display:flex;color:var(--soft);font-size:14px;height:24px}.days span{flex:1;min-width:0;display:flex;justify-content:center;white-space:nowrap}.days b{font-weight:400}
table{border-collapse:collapse;font-size:14px;margin-top:6px}td,th{text-align:left;padding:3px 24px 3px 0}td:last-child,th:last-child{text-align:right;padding-right:0;font-variant-numeric:tabular-nums}
label:focus-visible,summary:focus-visible{outline:2px solid var(--gold);outline-offset:2px;border-radius:7px}
@media(max-width:760px){.days .odd b{display:none}.card{padding:14px}.picks label{padding:7px 11px}.row{grid-template-columns:1fr auto 4.6em}.two{grid-template-columns:1fr}.tiles{gap:8px}.tile{padding:12px 10px}.tile strong{font-size:26px}.tile span{font-size:14px}main{padding:18px 12px 40px}}
`;

export interface CountsPage {
  readonly days: Days;
  /** The day still being counted, and when the totals were read, as the reader's clock says it. */
  readonly today: string;
  readonly readAt: string;
  readonly beta: boolean;
}

export function countsPage(data: PatchData, { days, today, readAt, beta }: CountsPage): string {
  const some = Object.keys(days).filter((d) => Object.keys(days[d]!).length > 0).sort();
  const first = some[0] ?? today;
  const back = (n: number): string => new Date(Date.parse(today) - (n - 1) * 86_400_000).toISOString().slice(0, 10);
  const ranges = [
    { id: 'today', label: 'Today', from: today }, { id: 'week', label: '7 days', from: back(7) },
    { id: 'month', label: '30 days', from: back(30) }, { id: 'all', label: 'All', from: first < today ? first : today },
  ].map((r) => {
    const dates = datesBetween(r.from, today);
    const size = dates.length > 92 ? 7 : 1;
    const columns = Array.from({ length: Math.ceil(dates.length / size) }, (_, i) => dates.slice(i * size, (i + 1) * size)).map((g) => ({
      day: g[0]!, to: g[g.length - 1]!, crafts: reportOf(data, addDays(g.map((d) => days[d] ?? {}))).crafts,
    }));
    return { ...r, html: range(reportOf(data, addDays(dates.map((d) => days[d] ?? {}))), perDay(columns, today)) };
  });
  const shown = 'week';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>What players look for</title><style>${CSS}${ranges.map((r) => `#${r.id}:checked~.${r.id}{display:block}#${r.id}:checked~.picks label[for=${
  r.id}]{background:var(--gold);color:var(--on-gold);font-weight:600}#${r.id}:focus-visible~.picks label[for=${r.id}]{outline:2px solid var(--ink);outline-offset:2px}`).join('')}</style></head>
<body><main><header><h1>What players look for</h1><span class="chip">${beta ? 'beta' : 'poe2htc.com'}</span><p>Read ${esc(readAt)}. Days are UTC; counting since ${esc(dayWords(first))}.</p></header>
${ranges.map((r) => `<input class="pick" type="radio" name="range" id="${r.id}"${r.id === shown ? ' checked' : ''}>`).join('')}
<div class="picks">${ranges.map((r) => `<label for="${r.id}">${r.label}</label>`).join('')}</div>
${ranges.map((r) => `<div class="range ${r.id}">${r.html}</div>`).join('\n')}
</main></body></html>
`;
}
