// The pieces `craftCountsPage.ts` is drawn with: rows of bars, columns, a shaded grid and the page's style. HTML and CSS
// as text, with no script. EVERY WORD GOES THROUGH `esc`: the totals come from a route anybody can post to.

import type { Part } from './craftCountsCombos.ts';
import { sumOf, type Split } from './craftCountsStats.ts';

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const num = (n: number): string => n.toLocaleString('en');
export const plural = (n: number, one: string): string => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
export const share = (n: number, of: number): string => {
  const p = of === 0 ? 0 : (100 * n) / of;
  return p > 0 && p < 1 ? 'under 1%' : `${Math.round(p)}%`;
};
const width = (n: number, of: number): string => `${of === 0 ? 0 : ((100 * n) / of).toFixed(2)}%`;

/**
 * `on` is said after the name, softer. `was` is the count in the days before, when they were counted. `parts` are the
 * modifiers of a combination, each drawn as its own tag after the name.
 */
export interface Bar {
  readonly name: string; readonly count: number; readonly on?: string | undefined; readonly was?: number | undefined;
  readonly parts?: readonly Part[] | undefined;
  /** The craft on the site (`craftLink`). */
  readonly href?: string | undefined;
}

/** Rows past this many are a tail nobody reads; how many there are is said instead. */
const MOST_ROWS = 60;

export const card = (title: string, body: string, about = '', wide = ''): string => body === '' ? ''
  : `<section class="card${wide}"><h2>${esc(title)}</h2>${about === '' ? '' : `<p class="about">${esc(about)}</p>`}${body}</section>`;

/** The first `first` rows, and the rest one click away. */
function folded(rows: readonly string[], first: number): string {
  const list = (part: readonly string[]): string => `<ol>${part.map((r) => `<li>${r}</li>`).join('')}</ol>`;
  const rest = rows.slice(first, MOST_ROWS);
  const left = rows.length - first - rest.length;
  return `${list(rows.slice(0, first))}${rest.length === 0 ? '' : `<details class="more"><summary>${num(rows.length - first)} more</summary>${list(rest)}${
    left > 0 ? `<p class="about end">And ${num(left)} more, asked for less.</p>` : ''}</details>`}`;
}

const tags = (parts: readonly Part[]): string => parts.map((p) => ` <span class="mod ${p.side === 'prefix' ? 'pre' : 'suf'}">${esc(p.words)}</span>`).join('');
export const sides = (): string => '<p class="legend"><span><i class="pre"></i>Prefix</span><span><i class="suf"></i>Suffix</span></p>';
/** Opens a craft on the site, in another tab. The whole craft is in its name, for a reader who hears the links alone. */
export const openLink = (href: string, craft: string): string =>
  ` <a class="open" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`Open ${craft}`)}">Open</a>`;
const named = (b: Bar): string => `<span class="name">${esc(b.name)}${b.parts ? tags(b.parts) : ''}${b.on ? ` <span class="on">${esc(b.on)}</span>` : ''}${
  b.was === undefined ? '' : ` <span class="was">${b.was === 0 ? 'new' : `was ${num(b.was)}`}</span>`}${b.href === undefined ? '' : openLink(b.href, b.name)}</span>`;
/** With `of` 0 no share is said: the count is of something else than crafts. */
export const barRow = (b: Bar, most: number, of: number): string => `<span class="row">${named(b)}<span class="n">${num(b.count)}</span><span class="pc">${
  of === 0 ? '' : share(b.count, of)}</span><span class="bar">${b.count === 0 ? '' : `<i style="width:${width(b.count, most)}"></i>`}</span></span>`;

/** A list in time: the craft, then what is said of it and its link. No bar, and a count only where there is more than one. */
export const lines = (rows: readonly Bar[]): string => `<ol>${rows.map((r) => `<li class="late"><span class="name">${esc(r.name)}${tags(r.parts ?? [])}</span>${
  r.count > 1 ? ` <span class="was">${num(r.count)} times</span>` : ''}<div class="on">${esc(r.on ?? '')}${
  r.href === undefined ? '' : openLink(r.href, [r.name, ...(r.parts ?? []).map((p) => p.words)].join(', '))}</div></li>`).join('')}</ol>`;

/** Ranked bars: each count, and its share of `of`. */
export function bars(rows: readonly Bar[], of: number, first = 10): string {
  if (rows.length === 0) return '';
  const most = Math.max(...rows.map((r) => r.count));
  return folded(rows.map((r) => barRow(r, most, of)), first);
}

const PARTS = [['exact', 'Exact cost'], ['bound', '“At least” or “at most”'], ['none', 'No answer']] as const;
export const legend = (): string => `<p class="legend">${PARTS.map(([k, w]) => `<span><i class="${k}"></i>${w}</span>`).join('')}</p>`;
const splitWords = (s: Split): string => PARTS.map(([k, w]) => `${w}: ${num(s[k])}`).join(', ');
const segments = (s: Split): string => PARTS.map(([k]) => (s[k] === 0 ? '' : `<i class="${k}" style="flex-grow:${s[k]}"></i>`)).join('');

export interface SplitRow { readonly name: string; readonly split: Split; readonly on?: string | undefined }
/** Rows of how crafts ended: the bar is the whole of each row, the figure the share with an exact cost. */
export function splits(rows: readonly SplitRow[], first = 10): string {
  if (rows.length === 0) return '';
  return folded(rows.map((r) => `<span class="row" title="${esc(splitWords(r.split))}">${named({ ...r, count: 0 })}<span class="n">${
    share(r.split.exact, sumOf(r.split))}</span><span class="pc">of ${num(sumOf(r.split))}</span><span class="bar parts" role="img" aria-label="${esc(splitWords(r.split))}">${
    segments(r.split)}</span></span>`), first);
}

/** The top of the axis: the next 1, 2 or 5 of its power of ten, and even, so that its half is whole. */
export function topOf(most: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(1, most)));
  const top = [1, 2, 5, 10].map((k) => k * ten).find((t) => t >= most)!;
  return top % 2 === 0 ? top : top === 1 ? 2 : top + ten;
}

/** Columns over time, each split by how its crafts ended. `short` is the date under it. */
export function columns(cols: readonly { readonly name: string; readonly short: string; readonly split: Split }[], what: string): string {
  const top = topOf(Math.max(...cols.map((c) => sumOf(c.split))));
  const every = Math.ceil(cols.length / 8);
  return `${legend()}<div class="plot"><div class="axis"><span>${num(top)}</span><span>${num(top / 2)}</span><span>0</span></div><div class="cols">${
    cols.map((c, i) => {
      const n = sumOf(c.split);
      return `<div class="col" tabindex="0" aria-label="${esc(c.name)}: ${plural(n, 'craft')}. ${esc(splitWords(c.split))}"><span class="stack" style="height:${width(n, top)}">${
        segments(c.split)}</span><span class="tip${i > cols.length * 0.6 ? ' left' : ''}"><b>${esc(c.name)}</b><br>${plural(n, 'craft')}${
        PARTS.map(([k, w]) => `<br><i class="${k}"></i>${w}: ${num(c.split[k])}`).join('')}</span></div>`;
    }).join('')}</div><div class="days">${cols.map((c, i) => `<span${i % (2 * every) === 0 ? '' : ' class="odd"'}>${
    i % every === 0 ? `<b>${esc(c.short)}</b>` : ''}</span>`).join('')}</div></div><details><summary>As a table</summary><table><tr><th>${what}</th><th>Crafts</th>${
    PARTS.map(([, w]) => `<th>${w}</th>`).join('')}</tr>${cols.map((c) => `<tr><td>${esc(c.name)}</td><td>${num(sumOf(c.split))}</td>${
    PARTS.map(([k]) => `<td>${num(c.split[k])}</td>`).join('')}</tr>`).join('')}</table></details>`;
}

/**
 * Counts by two things at once, a stronger blue where there are more. `byRow` shades each row against itself, to compare rows of
 * very different sizes; the figures stay counts.
 */
export function grid(corner: string, across: readonly string[], rows: readonly { readonly name: string; readonly cells: readonly number[] }[], byRow: boolean): string {
  if (rows.length === 0) return '';
  const all = Math.max(...rows.flatMap((r) => r.cells));
  return `<div class="scroll" tabindex="0" role="group" aria-label="${esc(corner)}"><table class="grid"><tr><th>${esc(corner)}</th>${across.map((a) => `<th>${esc(a)}</th>`).join('')}</tr>${rows.map((r) => {
    const most = byRow ? Math.max(...r.cells) : all;
    return `<tr><th>${esc(r.name)}</th>${r.cells.map((n) => (n === 0 ? '<td class="zero">0</td>'
      : `<td style="background:rgb(51 140 237/${(0.08 + 0.52 * (n / most)).toFixed(2)})">${num(n)}</td>`)).join('')}</tr>`;
  }).join('')}</table></div>`;
}

export const tile = (value: string, label: string, about: string): string =>
  `<div class="card tile"><strong>${esc(value)}</strong><span>${esc(label)}</span><small>${esc(about)}</small></div>`;

/** One choice of several, as radio buttons: `name` groups them, and the page's style shows what is picked. */
export const picks = (choices: readonly { readonly id: string; readonly label: string }[], kind: string): string =>
  `<div class="picks ${kind}">${choices.map((c) => `<label for="${c.id}">${esc(c.label)}</label>`).join('')}</div>`;

export const CSS = `
:root{color-scheme:dark;--bg:#16181d;--card:#1f2228;--up:#292d35;--line:#4b505c;--grid:#33373f;--ink:#f0f1f5;--soft:#bcc1cd;--gold:#e9c26d;--on-gold:#291c07;--exact:#338ced;--bound:#00a888;--none:#e76624}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1200px;overflow-x:clip;margin:0 auto;padding:28px 20px 60px}header{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:18px}
h1{font-size:28px;line-height:1.2;margin:0}header p{margin:0;color:var(--soft);font-size:14px}h2{font-size:17px;line-height:1.35;margin:0 0 10px}h3{font-size:14px;margin:0 0 6px;color:var(--soft);font-weight:600}
.chip{border:1px solid var(--line);border-radius:99px;padding:1px 10px;font-size:14px;color:var(--soft)}
.pick{position:absolute;opacity:0;pointer-events:none}.picks{display:flex;flex-wrap:wrap;gap:4px;width:fit-content;border:1px solid var(--line);border-radius:10px;padding:4px;margin-bottom:14px}
.picks label{padding:6px 16px;border-radius:7px;cursor:pointer;color:var(--soft)}.picks label:hover{color:var(--ink)}
.views{border-width:0 0 1px;border-radius:0;width:auto;padding:0;gap:0 6px;margin-bottom:18px}.views label{border-radius:0;border-bottom:3px solid transparent;padding:8px 12px;margin-bottom:-1px}
.range,.view{display:none}.card{background:var(--card);border:1px solid var(--grid);border-radius:12px;padding:18px 20px;margin-bottom:16px;min-width:0}
.tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:0 12px}.tile{padding:14px 16px}.tile strong{display:block;font-size:30px;line-height:1.2;font-weight:650}
.tile span{display:block;line-height:1.3}.tile small,.about,.on,.pc,.foot,.was{color:var(--soft);font-size:14px}.tile small{display:block;line-height:1.35;margin-top:4px}.about{margin:-6px 0 10px}.about.end{margin:6px 0 0}.empty p{margin:0;color:var(--soft)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px;align-items:start}.two>div{min-width:0}
ol,ul{list-style:none;margin:0;padding:0}.row{display:grid;grid-template-columns:minmax(0,1fr) auto 4.6em;gap:2px 10px;padding:7px 6px;margin:0 -6px;border-radius:7px}
.row:hover{background:var(--up)}.name{overflow-wrap:anywhere}.was{border:1px solid var(--line);border-radius:99px;padding:0 8px;white-space:nowrap}.n{font-variant-numeric:tabular-nums;font-weight:600;text-align:right}
.pc{text-align:right;font-variant-numeric:tabular-nums;line-height:24px}.late{padding:9px 0;border-top:1px solid var(--grid)}.late:first-child{border:0;padding-top:0}.open{color:var(--gold);font-size:14px;padding:3px 6px;margin-left:2px}.open:focus-visible{outline:2px solid var(--gold);border-radius:5px}.bar{grid-column:1/-1;height:8px;border-radius:0 4px 4px 0;background:var(--grid)}
.bar>i{display:block;height:100%;min-width:3px;background:var(--exact);border-radius:0 4px 4px 0}.parts{display:flex;gap:2px;background:none}.parts>i{flex:0 0 0;border-radius:2px}
i.pre{background:#5c6377}i.suf{border:1px solid #8a92a6}.mod{display:inline-block;border:1px solid #5c6377;border-radius:6px;padding:1px 9px;margin:2px 3px 2px 0;line-height:1.45}.mod.pre{background:#3a404d}.lead .name{line-height:1.9}
i.exact{background:var(--exact)}i.bound{background:var(--bound)}i.none{background:var(--none)}
.legend{display:flex;flex-wrap:wrap;gap:2px 18px;margin:0 0 12px;color:var(--soft);font-size:14px}.legend i,.tip i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px}
summary{cursor:pointer;color:var(--soft);font-size:14px;padding:8px 0 2px}summary:hover{color:var(--ink)}
.found li{display:grid;grid-template-columns:5.6em 1fr;gap:0 12px;padding:9px 0;border-top:1px solid var(--grid)}.found li:first-child{border:0;padding-top:0}.found b{font-weight:600;display:block;overflow-wrap:anywhere}.found small{font-size:14px;color:var(--soft);display:block;overflow-wrap:anywhere}
.tag{font-size:14px;border:1px solid var(--line);border-radius:99px;padding:0 9px;height:23px;line-height:21px;justify-self:start;color:var(--soft)}.tag.fix{border-color:var(--none);color:var(--ink)}
.base{border-top:1px solid var(--grid)}.base:first-of-type{border:0}.base>summary{display:grid;grid-template-columns:14px minmax(0,1fr);gap:0 8px;color:var(--ink);font-size:16px;padding:2px 0;list-style:none}.base>summary::-webkit-details-marker{display:none}.base>summary:before{content:"▸";color:var(--soft);line-height:38px}.base[open]>summary:before{content:"▾"}
.inside{display:grid;grid-template-columns:1fr 1fr;gap:18px 28px;padding:8px 0 22px 22px}.inside>div{min-width:0}.inside .row{padding:4px 6px}.inside.wide{grid-template-columns:minmax(0,1fr)}.days-on{padding-left:22px;margin:-10px 0 18px}
.plot{display:grid;grid-template-columns:auto 1fr;gap:0 10px}.axis{display:flex;flex-direction:column;justify-content:space-between;margin:-9px 0;color:var(--soft);font-size:14px;text-align:right;height:198px;font-variant-numeric:tabular-nums}
.cols{display:flex;height:180px;border-bottom:1px solid var(--line);background:linear-gradient(var(--grid),var(--grid)) 0 0/100% 1px no-repeat,linear-gradient(var(--grid),var(--grid)) 0 50%/100% 1px no-repeat}
.col{position:relative;flex:1;display:flex;align-items:flex-end;justify-content:center;padding:0 1px;min-width:0}.stack{display:flex;flex-direction:column-reverse;gap:2px;width:100%;max-width:24px}.stack>i{flex:0 0 0;min-height:1px}.stack>i:last-child{border-radius:4px 4px 0 0}
.col:hover,.col:focus{background:#ffffff10;outline:none}.col:focus-visible{outline:2px solid var(--gold)}
.tip{display:none;position:absolute;z-index:2;top:0;left:100%;white-space:nowrap;background:var(--up);border:1px solid var(--line);border-radius:7px;padding:6px 11px;font-size:14px;pointer-events:none}.tip.left{left:auto;right:100%}
.col:hover .tip,.col:focus .tip{display:block}.days{grid-column:2;display:flex;color:var(--soft);font-size:14px;height:24px}.days span{flex:1;min-width:0;display:flex;justify-content:center;white-space:nowrap}.days b{font-weight:400}
table{border-collapse:collapse;font-size:14px;margin-top:6px}td,th{text-align:right;padding:3px 0 3px 24px;font-variant-numeric:tabular-nums}td:first-child,th:first-child{text-align:left;padding-left:0}
.scroll{overflow-x:auto}.grid{border-collapse:separate;border-spacing:2px;width:100%;margin:0}.grid th{font-weight:400;color:var(--soft);padding:4px 8px;text-align:center;white-space:nowrap}.grid th:first-child{padding-left:0;text-align:left}.grid tr>th:first-child{color:var(--ink);white-space:normal;min-width:9em}.grid tr:first-child>th:first-child{color:var(--soft)}.grid td{text-align:center;padding:6px 8px;border-radius:4px;min-width:3.4em}.grid .zero{color:var(--soft);opacity:.55}
label:focus-visible,summary:focus-visible,.scroll:focus-visible{outline:2px solid var(--gold);outline-offset:2px;border-radius:7px}
.notes li{margin:6px 0;color:var(--soft);font-size:14px}.names{color:var(--soft);font-size:14px;margin:0}
@media(max-width:1000px){.tiles{grid-template-columns:repeat(3,1fr)}}
@media(max-width:760px){.days .odd b{display:none}.card{padding:14px}.picks label{padding:7px 11px}.views label{padding:8px 7px}.two,.inside{grid-template-columns:minmax(0,1fr)}.inside{padding-left:0}.tiles{grid-template-columns:1fr 1fr;gap:0 8px}.tile{padding:12px}.tile strong{font-size:26px}.found li{grid-template-columns:1fr;gap:4px}main{padding:18px 12px 40px}}
`;
