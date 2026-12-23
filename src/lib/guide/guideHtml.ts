import type { GuideList, GuideNode, Inline } from './guideTypes.ts';
import { PAGES, pageUrl, type Page } from './pages.ts';

/**
 * A page of `pages.ts` as HTML of its own, for search engines and for anyone sent a link to it.
 *
 * BUILD TIME ONLY: `vitePlugin.ts` writes the string to `dist/<slug>/index.html`. In the app the guide sits behind
 * `#guide`, and what follows a `#` is not a page to a search engine, so 13,000 words about PoE2 crafting could not be
 * found (2026-12-23). A string is safe here and only here: nothing in the browser parses it as anything but the served
 * document, and every text goes through `escape`.
 */

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const inline = (xs: readonly Inline[]): string => xs.map((x) => {
  switch (x.k) {
    case 'text': return escape(x.v);
    case 'code': return `<code>${escape(x.v)}</code>`;
    case 'strong': return `<strong>${inline(x.v)}</strong>`;
    case 'em': return `<em>${inline(x.v)}</em>`;
    case 'link': return `<a href="${escape(x.href)}">${inline(x.v)}</a>`;
  }
}).join('');

const list = (l: GuideList): string =>
  `<${l.k}>${l.items.map((i) => `<li>${inline(i.v)}${i.sub ? list(i.sub) : ''}</li>`).join('')}</${l.k}>`;

const row = (cells: readonly (readonly Inline[])[], tag: 'th' | 'td'): string =>
  `<tr>${cells.map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;

const block = (n: GuideNode): string => {
  switch (n.k) {
    case 'h': return `<h${n.level} id="${escape(n.id)}">${inline(n.v)}</h${n.level}>`;
    case 'p': return `<p>${inline(n.v)}</p>`;
    case 'hr': return '<hr>';
    case 'quote': return `<blockquote>${n.v.map(block).join('')}</blockquote>`;
    case 'ul':
    case 'ol': return list(n);
    // The table scrolls, not the page, on a phone.
    case 'table': return `<div class="table"><table><thead>${row(n.head, 'th')}</thead><tbody>${n.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>`;
  }
};

const STYLE = `
*{box-sizing:border-box}
body{margin:0;background:hsl(var(--background));color:hsl(var(--muted-foreground));font:1rem/1.65 system-ui,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.6rem 1rem;background:hsl(var(--card));border-bottom:1px solid hsl(var(--border))}
main{max-width:46rem;margin:0 auto;padding:1.5rem 1rem 3rem}
a{color:hsl(var(--primary));text-underline-offset:2px}
a:focus-visible{outline:2px solid hsl(var(--ring));outline-offset:2px}
.brand{color:hsl(var(--foreground));font-size:1.25rem;font-weight:700;text-decoration:none}
.open{background:hsl(var(--primary));color:hsl(var(--primary-foreground));border-radius:var(--radius);padding:.5rem .9rem;font-weight:600;text-decoration:none}
h1,h2,h3,strong,th,code{color:hsl(var(--foreground))}
h1{font-size:1.7rem;line-height:1.25}h2{font-size:1.3rem;margin-top:2.5rem}h3{font-size:1.05rem;margin-top:1.75rem}
hr{border:0;border-top:1px solid hsl(var(--border));margin:2rem 0}
code{background:hsl(var(--muted));border-radius:.25rem;padding:.1rem .3rem;font-size:.9em}
blockquote{margin:1rem 0;padding:.25rem 1rem;border-left:3px solid hsl(var(--info));background:hsl(var(--card))}
.table{overflow-x:auto;border:1px solid hsl(var(--border));border-radius:var(--radius)}
table{border-collapse:collapse;width:100%;font-size:.9rem;text-align:left}
th,td{padding:.5rem .75rem;vertical-align:top}td{border-top:1px solid hsl(var(--border))}
`;

/** The colours the app uses, read from its stylesheet so the two pages cannot drift apart. */
export function rootTokens(css: string): string {
  const root = /:root\s*\{[^}]*\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  if (!root) throw new Error('src/index.css has no :root block for the guide page to take its colours from');
  return root[0];
}

export function guideHtml(nodes: readonly GuideNode[], css: string, page: Page): string {
  const title = escape(page.title);
  const description = escape(page.description);
  const others = PAGES.filter((p) => p.slug !== page.slug).map((p) => `<li><a href="/${p.slug}">${escape(p.link)}</a></li>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${pageUrl(page)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${pageUrl(page)}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="https://poe2htc.com/og.jpg?v=2">
<meta property="og:site_name" content="POE2 HTC">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="/icon-32.png">
<style>${rootTokens(css)}${STYLE}</style>
</head>
<body>
<header><a class="brand" href="/">POE2HTC</a><a class="open" href="/">Open the calculator</a></header>
<main>
${nodes.map(block).join('\n')}
<p><a class="open" href="/">Open the calculator</a></p>
<nav aria-labelledby="more"><h2 id="more">More about crafting</h2><ul>${others}</ul></nav>
<p><small>A fan-made tool, not affiliated with or endorsed by Grinding Gear Games.</small></p>
</main>
</body>
</html>
`;
}
