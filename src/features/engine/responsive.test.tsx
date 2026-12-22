import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// jsdom has no layout engine — `getBoundingClientRect` is all zeros and media queries never match — so
// there is no way to *render* a phone and measure it here. What can be pinned is the class contract
// that produces the layout, which is where the bug actually was: a bare `flex` on the prefix/suffix mod
// columns kept them side by side at every width, so on a narrow screen each got half of it and the mod
// text was crushed to a few characters. Tailwind's default `sm` breakpoint is 640px.
//
// This is a source assertion, not a DOM one. It is deliberately narrow: it checks only that the two
// column containers stack by default and go side-by-side from `sm` up. Real layout still wants a human
// with a narrow window.
const read = (f: string): string => readFileSync(`src/features/engine/${f}`, 'utf8');

describe('the mod columns stack on a phone', () => {
  // The Item tab's builder. The Plan tab's picker is one column at every width (ModPicker), one side at a time.
  for (const file of ['YourItemCard.tsx']) {
    it(`${file} lays its two mod columns out column-first`, () => {
      const src = read(file);
      expect(src).toContain('flex flex-col sm:flex-row gap-4');
      // …and no bare horizontal-only container is left behind.
      expect(src).not.toContain('<div className="flex gap-4">');
    });
  }

  it('each column can actually shrink — flex-1 alone still overflows on long mod text', () => {
    // `min-w-0` is what lets a flex child narrower than its content; without it the column keeps its
    // intrinsic width and pushes the row wider than the screen instead of truncating.
    expect(read('ModColumn.tsx')).toContain('flex-1 min-w-0');
    expect(read('BuilderColumn.tsx')).toContain('flex-1 min-w-0');
  });
});

// One weapon at a time, picked from nine chips that wrap; its one or two recipes in one column on a phone,
// two from `sm` up, and nothing that keeps its width — the recipe buttons fill their column and wrap their
// lines; the chips and the basis switch wrap rather than run off the side (looked at at 375 px,
// 2026-11-15: no sideways scroll).
describe('the Starter panel stacks on a phone', () => {
  it('lays the recipes out one column first, and its rows wrap', () => {
    const src = read('StarterRecipes.tsx');
    expect(src).toContain('grid gap-3 sm:grid-cols-2');
    // Nine weapons are one menu; the build-type chips are a `Segmented`, which wraps.
    expect(src).toContain('<select value={weapon}');
    expect(src).toContain('flex flex-wrap items-center gap-x-3 gap-y-1');
    expect(src).not.toMatch(/"grid gap-3 grid-cols-/); // two columns at every width
    expect(src).toContain('block w-full');
    expect(src).toContain('flex flex-wrap items-center gap-x-2');
    expect(read('LabResults.tsx')).toContain('inline-flex flex-wrap');
    expect(read('ExampleCrafts.tsx')).toContain('<Segmented label="Crafts to try"');
    expect(readFileSync('src/components/ui/segmented.tsx', 'utf8')).toContain('inline-flex flex-wrap');
  });
});

// The header's action block was `hidden md:flex`, so on a phone there was NO Discord link and no way
// to report a bug — the exact loop the app depends on while it gathers feedback. Same jsdom caveat as
// above: this asserts the class contract that produces the layout, not the layout.
describe('the header actions survive a narrow screen', () => {
  const app = readFileSync('src/App.tsx', 'utf8');

  it('does not hide the whole action block below a breakpoint', () => {
    expect(app).not.toMatch(/hidden md:flex flex-col items-end/);
    expect(app).toContain('flex flex-wrap items-center justify-end');
  });

  // Hiding a button's TEXT at narrow widths leaves the emoji as its accessible name — a screen reader
  // would announce "💬". Every action states its own name instead, and the emoji is decorative.
  it('names every action explicitly rather than leaning on emoji text', () => {
    for (const label of [
      'Rate the app', 'What do you want next?', 'Report a problem', 'Join the Discord community', 'Support the project',
    ]) {
      expect(app).toMatch(new RegExp(`(?:aria-label="|label: ')${label.replace('?', '\\?')}`));
    }
    expect(readFileSync('src/components/HeaderMenu.tsx', 'utf8')).toContain('aria-hidden="true"');
  });
});

// Check my method's rows hold up to a dozen selects (a prefilled rule names every slot): each line wraps,
// and a select whose option is a long modifier name may shrink below it rather than push the page sideways.
describe('Check my method wraps on a phone', () => {
  it('lays each rule out in wrapping lines, every select allowed to shrink', () => {
    const src = read('MethodRuleRow.tsx');
    expect(src).toContain("const sel = cn(selectCls, 'max-w-full');");
    expect(src).not.toMatch(/className=\{selectCls\}/);
    expect(src.match(/flex flex-wrap items-center gap-1\.5 text-sm/g)).toHaveLength(2);
    expect(read('CheckMyMethod.tsx')).toContain('flex flex-wrap items-center gap-2');
  });
});
