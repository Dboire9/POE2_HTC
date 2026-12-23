import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_DESCRIPTION, GUIDE_TITLE, GUIDE_URL, guideHtml } from './guideHtml.ts';
import { parseGuide } from './parseGuide.ts';

const css = readFileSync('src/index.css', 'utf8');
const nodes = parseGuide(readFileSync('docs/USER_GUIDE.md', 'utf8'));
const doc = new DOMParser().parseFromString(guideHtml(nodes, css), 'text/html');

describe('the guide as a page of its own', () => {
  it('holds every section, and every link inside it lands on one', () => {
    const headings = nodes.flatMap((n) => (n.k === 'h' ? [n.id] : []));
    expect(headings.length).toBeGreaterThan(40);
    expect([...doc.querySelectorAll('main h1, main h2, main h3')].map((h) => h.id)).toEqual(headings);
    const anchors = [...doc.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!.slice(1));
    expect(anchors.length).toBeGreaterThan(30);
    expect(anchors.filter((a) => doc.getElementById(a) === null)).toEqual([]);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
  });

  it('says what it is to a search engine, at lengths a result page shows whole', () => {
    expect(doc.title).toBe(GUIDE_TITLE);
    expect(GUIDE_TITLE.length).toBeLessThanOrEqual(60);
    expect(GUIDE_DESCRIPTION.length).toBeLessThanOrEqual(165);
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(GUIDE_DESCRIPTION);
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(GUIDE_URL);
    expect(readFileSync('public/sitemap.xml', 'utf8')).toContain(`<loc>${GUIDE_URL}</loc>`);
  });

  it('leads to the app, which is linked back from the home page', () => {
    expect(doc.querySelector('header a.open')?.getAttribute('href')).toBe('/');
    expect(readFileSync('index.html', 'utf8')).toContain('href="/guide"');
  });

  it('writes text as text', () => {
    const html = guideHtml([{ k: 'p', v: [{ k: 'text', v: '<script>x</script> & "y"' }] }], css);
    expect(html).toContain('<p>&lt;script&gt;x&lt;/script&gt; &amp; &quot;y&quot;</p>');
  });

  it('has the colours of the app', () => {
    expect(doc.querySelector('style')?.textContent).toMatch(/:root\s*\{[^}]*--primary: [\d. %]+;/);
    expect(() => guideHtml([], 'body{}')).toThrow(/:root/);
  });
});
