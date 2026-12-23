import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../packages/engine/src/loadPatch.ts';
import { decodeWorkspace } from '../workspace.ts';
import { guideHtml } from './guideHtml.ts';
import { fillPrices, priceTokens, type PageSheet } from './pagePrices.ts';
import { GUIDE, PAGES, pageUrl, previewAddress } from './pages.ts';
import { parseGuide } from './parseGuide.ts';

const css = readFileSync('src/index.css', 'utf8');
/** Every price a page may quote, at 1 ex each: the names of the bones, omens and Forgemarks the planner prices. */
const ones = (keys: readonly string[]): Record<string, number> => Object.fromEntries(keys.map((k) => [k, 1]));
const grades = (names: readonly string[], ends: readonly string[]): string[] => names.flatMap((n) => ends.map((e) => n + e));
const SHEET: PageSheet = {
  updatedAt: '2026-12-23T23:30:00.000Z',
  bones: ones(grades(['jawbone', 'rib', 'collarbone'], ['', '_ancient'])),
  forgemarks: ones(grades(['iron', 'hide', 'gold'], ['', '_greater', '_perfect'])),
  omens: ones([
    'OmenofLight', 'OmenofAbyssalEchoes', 'OmenofSinistralNecromancy', 'OmenofDextralNecromancy',
    'OmenoftheSovereign', 'OmenoftheLiege', 'OmenoftheBlackblooded',
  ]),
};
const markdown = (file: string): string => readFileSync(`docs/${file}`, 'utf8');
const nodesOf = (file: string) => parseGuide(fillPrices(markdown(file), SHEET));
const docOf = (page: typeof GUIDE): Document => new DOMParser().parseFromString(guideHtml(nodesOf(page.file), css, page), 'text/html');

describe.each(PAGES)('/$slug, a page of its own', (page) => {
  const nodes = nodesOf(page.file);
  const doc = docOf(page);

  it('holds every section, and every link inside it lands on one', () => {
    const headings = nodes.flatMap((n) => (n.k === 'h' ? [n.id] : []));
    expect(headings.length).toBeGreaterThan(4);
    expect([...doc.querySelectorAll('main > h1, main > h2, main > h3')].map((h) => h.id)).toEqual(headings);
    const anchors = [...doc.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!.slice(1));
    expect(anchors.filter((a) => doc.getElementById(a) === null)).toEqual([]);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
  });

  it('says what it is to a search engine, at lengths a result page shows whole', () => {
    expect(doc.title).toBe(page.title);
    expect(page.title.length).toBeLessThanOrEqual(60);
    expect(page.description.length).toBeLessThanOrEqual(165);
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(page.description);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(pageUrl(page));
    expect(readFileSync('public/sitemap.xml', 'utf8')).toContain(`<loc>${pageUrl(page)}</loc>`);
  });

  it('leads to the app and to every other page, and the home page leads to it', () => {
    expect(doc.querySelector('header a.open')?.getAttribute('href')).toBe('/');
    expect([...doc.querySelectorAll('nav a')].map((a) => a.getAttribute('href')))
      .toEqual(PAGES.filter((p) => p !== page).map((p) => `/${p.slug}`));
    expect(readFileSync('index.html', 'utf8')).toContain(`href="/${page.slug}"`);
  });

  it('asks only for prices the sheet has a place for', () => {
    expect(priceTokens(markdown(page.file)).filter((t) => fillPrices(`{{${t}}}`, SHEET) === 'no price today')).toEqual([]);
  });
});

it('the guide has its table of contents', () => {
  expect(docOf(GUIDE).querySelectorAll('a[href^="#"]').length).toBeGreaterThan(30);
});

describe('"Open this craft"', () => {
  const data = loadShippedPatch(SHIPPED_PATCH_DIR);
  const links = PAGES.flatMap((p) => [...docOf(p).querySelectorAll('a[href*="?s="]')].map((a) => [p.slug, a.getAttribute('href')!] as const));

  it('opens a craft the app knows whole, with its base price', () => {
    expect(links.length).toBeGreaterThanOrEqual(8);
    for (const [slug, href] of links) {
      expect(href, slug).toMatch(/^\/\?s=/);
      const read = decodeWorkspace(href.slice('/?s='.length), data);
      expect(read, `${slug}: ${href}`).not.toBeNull();
      expect(read!.dropped, slug).toEqual([]);
      expect(read!.workspace.lab.targets.length, slug).toBeGreaterThanOrEqual(2);
      expect(read!.workspace.lab.baseCost, slug).toBe('1');
    }
  });

  it('opens the craft its row describes', () => {
    // The ranges in the row are those of the tiers in the link, in the order the page's tables name them.
    const rows = [...docOf(PAGES.find((p) => p.slug === 'crafting-cost')!).querySelectorAll('tr')].filter((r) => r.querySelector('a[href*="?s="]'));
    const rangesOf = (href: string): Map<string, string> => new Map(decodeWorkspace(href.slice('/?s='.length), data)!.workspace.lab.targets.map((t) => {
      const { tiers } = data.mods.get(t.modId)!;
      const [lo, hi] = tiers[tiers.length - t.tierDisplay]!.ranges[0]!;
      return [t.modId.split('/')[1]!, lo === hi ? String(lo) : `${lo}–${hi}`];
    }));
    expect(rows).toHaveLength(6);
    let asked = '';
    for (const row of rows) {
      const words = row.cells[0]!.textContent;
      // "The same, plus …" stands on the rows above it.
      asked = words.startsWith('The same') ? asked + words : words;
      const ranges = [...rangesOf(row.querySelector('a')!.getAttribute('href')!).values()];
      expect(asked.match(/\d+(–\d+)?(?=%|$| | Life)/g)!.length, asked).toBe(ranges.length);
      for (const r of ranges) expect(asked).toContain(r);
    }
  });
});

describe('the prices a page quotes', () => {
  it('come from the sheet, with its day', () => {
    expect(fillPrices('{{omens.OmenofLight}} on {{date}}', { ...SHEET, omens: { OmenofLight: 3967 } })).toBe('3,967 ex on 23 December 2026');
  });

  it('say so when nobody is selling, and never fail the build', () => {
    expect(fillPrices('{{bones.rib}}', { updated: '2026-12-23' })).toBe('no price today');
  });

  it('refuse a token that is no price', () => {
    expect(() => fillPrices('{{bone.rib}}', SHEET)).toThrow(/no price/);
  });
});

describe('the HTML', () => {
  it('writes text as text', () => {
    const html = guideHtml([{ k: 'p', v: [{ k: 'text', v: '<script>x</script> & "y"' }] }], css, GUIDE);
    expect(html).toContain('<p>&lt;script&gt;x&lt;/script&gt; &amp; &quot;y&quot;</p>');
  });

  it('has the colours of the app', () => {
    expect(docOf(GUIDE).querySelector('style')?.textContent).toMatch(/:root\s*\{[^}]*--primary: [\d. %]+;/);
    expect(() => guideHtml([], 'body{}', GUIDE)).toThrow(/:root/);
  });
});

it('a local preview finds a page at the address its links use', () => {
  expect(PAGES.map((p) => previewAddress(`/${p.slug}`))).toEqual(PAGES.map((p) => `/${p.slug}/`));
  expect(['/guide?a=1', '/guide/', '/', '/?s=x', '/static/a.js'].map(previewAddress)).toEqual(['/guide/?a=1', '/guide/', '/', '/?s=x', '/static/a.js']);
});
