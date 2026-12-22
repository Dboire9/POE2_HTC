import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The look, held by numbers (docs/ui-design.md): the colours are read from index.css and measured, and the
// source is searched for the text sizes and colour families the design left behind.

const css = readFileSync('src/index.css', 'utf8');
const hsl = (name: string): [number, number, number] => {
  const m = new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`).exec(css);
  if (!m) throw new Error(`no --${name} in index.css`);
  return [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
};
type Rgb = readonly [number, number, number];
const rgb = (name: string): Rgb => {
  const [h, s, l] = hsl(name);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};
const luminance = (c: Rgb): number => {
  const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** `tint` at `alpha` over `under`: a chip's `bg-info/10` on a card. */
const over = (tint: Rgb, under: Rgb, alpha: number): Rgb =>
  tint.map((x, i) => x * alpha + under[i]! * (1 - alpha)) as unknown as Rgb;

const SURFACES = ['background', 'card', 'popover', 'muted'];
const TEXT = ['foreground', 'muted-foreground', 'primary', 'good', 'bad', 'info', 'destructive'];

describe('contrast, from the colours index.css ships', () => {
  for (const text of TEXT) {
    it(`${text} reads at 4.5:1 on every surface`, () => {
      for (const s of SURFACES) expect(contrast(rgb(text), rgb(s)), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('a chip keeps 4.5:1 on its own tint', () => {
    for (const t of ['good', 'bad', 'info', 'primary']) {
      expect(contrast(rgb(t), over(rgb(t), rgb('card'), 0.15)), t).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the main button and the filled ones read at 4.5:1', () => {
    for (const t of ['primary', 'secondary', 'accent', 'destructive']) {
      expect(contrast(rgb(`${t}-foreground`), rgb(t)), t).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the edge of a box you type in, and the focus ring, stand out at 3:1', () => {
    for (const s of ['background', 'card']) {
      expect(contrast(rgb('input'), rgb(s)), `input on ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(rgb('ring'), rgb(s)), `ring on ${s}`).toBeGreaterThanOrEqual(3);
    }
  });
});

const files = (readdirSync('src', { recursive: true }) as string[])
  .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
  .map((f) => ({ f: f.split('\\').join('/'), src: readFileSync(join('src', f), 'utf8') }));

describe('the classes the design left behind', () => {
  it('no text under 14px, outside the boxes of the graph', () => {
    // The graph's boxes are drawn to a measured width (PolicyGraph's W), so their text keeps its size.
    const small = files.filter(({ f }) => !f.endsWith('PolicyGraph.tsx'))
      .filter(({ src }) => /text-\[(?:\d|1[0-3])(?:\.\d+)?px\]|text-\[0\.[0-7]\d*rem\]/.test(src)).map(({ f }) => f);
    expect(small).toEqual([]);
    expect(readFileSync('tailwind.config.js', 'utf8')).toMatch(/xs: \["0\.875rem"/);
  });
  it('no colour outside the palette: a meaning has one colour (tones.ts)', () => {
    const FAMILY = /\b(?:text|bg|border(?:-[lrtb])?|fill|stroke|ring)-(?:amber|yellow|orange|red|rose|pink|green|emerald|teal|sky|blue|indigo|violet|purple)-\d/;
    // Left to restyle: a list that only shrinks.
    const TODO = ['features/tablets/TabletResult.tsx'];
    expect(files.filter(({ src }) => FAMILY.test(src)).map(({ f }) => f).sort()).toEqual(TODO);
  });
});
