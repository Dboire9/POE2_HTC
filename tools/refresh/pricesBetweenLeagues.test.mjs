// Runs prices.mjs itself, with fetch stubbed, to prove the wiring: between leagues the script says so,
// exits 0 and leaves the sheet byte-identical (2026-12-11; it used to follow Standard). The decision
// function is also tested directly in priceDepth.test.mjs; this is the part that says the script uses it.

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
// The sheet the script writes by default: the shipped patch's.
const SHIPPED = JSON.parse(readFileSync(join(ROOT, 'data/shipped-patch.json'), 'utf8')).patch;
const SHEET = join(ROOT, `data/patches/${SHIPPED}/prices.json`);

/** A fetch that serves /leagues and fails loudly for anything else: a between-leagues run must not
 *  ask for a single price overview. */
function stub(leagues, overviews = 'fail') {
  const body = `
    globalThis.fetch = async (u) => {
      if (String(u).endsWith('/leagues')) return new Response(${JSON.stringify(JSON.stringify(leagues))});
      ${overviews === 'empty'
        ? "return new Response(JSON.stringify({ core: {}, lines: [], items: [] }));"
        : overviews === 'zero'
        ? "return new Response(JSON.stringify({ core: {}, lines: [{ id: 'exalted', primaryValue: 0 }], items: [] }));"
        : "throw new Error('unexpected request: ' + u);"}
    };`;
  return `data:text/javascript,${encodeURIComponent(body)}`;
}

function run(leagues, overviews, ...args) {
  const before = readFileSync(SHEET, 'utf8');
  const r = spawnSync(process.execPath, ['--import', stub(leagues, overviews), join(ROOT, 'tools/refresh/prices.mjs'), ...args], { encoding: 'utf8' });
  return { r, unchanged: readFileSync(SHEET, 'utf8') === before };
}

describe('prices.mjs between leagues', () => {
  it('does not follow Standard: says so, exits 0, writes nothing', () => {
    const { r, unchanged } = run([{ id: 'Standard', name: 'Standard' }, { id: 'Hardcore', name: 'Hardcore' }]);
    expect(r.stdout).toContain('between leagues: no challenge league, sheet unchanged');
    expect(r.status).toBe(0);
    expect(unchanged).toBe(true);
  });

  it('leaves the sheet alone for a league that is listed but has no market yet', () => {
    const { r, unchanged } = run([{ id: 'Next League', name: 'Next League' }, { id: 'Standard', name: 'Standard' }], 'empty');
    expect(r.stdout).toContain('listed but its market is empty (not launched yet): sheet unchanged');
    expect(r.status).toBe(0);
    expect(unchanged).toBe(true);
  });

  it('reads a line priced 0 as not listed, so a market of them is an empty one', () => {
    const { r, unchanged } = run([{ id: 'Next League', name: 'Next League' }, { id: 'Standard', name: 'Standard' }], 'zero');
    expect(r.stdout).toContain('listed but its market is empty (not launched yet): sheet unchanged');
    expect(r.status).toBe(0);
    expect(unchanged).toBe(true);
  });

  // `--league` given explicitly is the manual override, so it is NOT between leagues: it goes on to ask
  // for the named league's prices (here the stub refuses, which is how the test sees it try).
  it('still prices an explicit --league, even between leagues', () => {
    const { r, unchanged } = run([{ id: 'Standard', name: 'Standard' }], 'fail', '--league', 'Standard', '--dry-run');
    expect(r.stdout).not.toContain('between leagues');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('unexpected request');
    expect(unchanged).toBe(true);
  });
});
