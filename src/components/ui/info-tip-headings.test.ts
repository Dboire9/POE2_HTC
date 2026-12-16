import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * An ⓘ inside a heading adds its own name to the heading's: "Craft along About Craft along" is what a
 * screen reader announced, and what the browser tests had to match. A heading that holds an `InfoTip`
 * therefore names itself with `aria-label` (its visible title), and the ⓘ stays a button of its own.
 */
const SRC = join(__dirname, '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return files(p);
  return p.endsWith('.tsx') && !p.includes('.test.') ? [p] : [];
});

describe('a heading that holds an ⓘ', () => {
  it('names itself, so the ⓘ does not join its name', () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const file of files(SRC)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/<(h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
        if (!m[3]!.includes('<InfoTip')) continue;
        seen++;
        if (!/\baria-label=/.test(m[2]!)) offenders.push(`${file.slice(SRC.length + 1)}: <${m[1]}>`);
      }
    }
    expect(seen).toBeGreaterThan(0); // the scan finds the headings it is about
    expect(offenders).toEqual([]);
  });
});
