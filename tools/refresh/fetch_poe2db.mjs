#!/usr/bin/env node
// Fetch the poe2db.tw class pages the pipeline reads, ONCE each, into tools/refresh/cache/poe2db/.
//
// Until 2026-12-13 this was a manual step ("pages must already be cached"). It is a script now so a
// refresh is reproducible and polite: the page list comes from the base roster refresh.mjs just wrote
// (one page per category, one per attribute variant for armour — `pageName` in variants.mjs), pages
// are fetched strictly one at a time with a delay, an already-cached page is never fetched again
// (delete it, or pass --force, to re-fetch), and the User-Agent says what this is and carries no
// personal data.
//
// The downloaded HTML is DATA: poe2db.mjs extracts one embedded JSON array from it; nothing is run.
//
// Usage: node tools/refresh/fetch_poe2db.mjs [--force] [--delay-ms 1500]
// Reads:  data/patches/<patch>/base_items.json (after refresh.mjs)
// Writes: tools/refresh/cache/poe2db/<page>.html (gitignored)

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pageName } from './variants.mjs';
import { PATCH_DIR, POE2DB_DIR } from './patch.mjs';

const args = process.argv.slice(2);
const force = args.includes('--force');
const delayMs = Number(args[args.indexOf('--delay-ms') + 1]) || 1500;
const UA = 'poe2htc-data-refresh/1.0 (open-source crafting planner; sequential, cached, one request per page)';

const bases = JSON.parse(readFileSync(join(PATCH_DIR, 'base_items.json'), 'utf8'));
// Tablets have no poe2db page (apply_tablets reads Morce Faster's data).
const pages = [...new Set(bases.items.filter((b) => b.category !== 'Tablets').map(pageName))]
  .filter(Boolean).sort();

mkdirSync(POE2DB_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fetched = 0; let cached = 0; const failed = [];

for (const page of pages) {
  const file = join(POE2DB_DIR, `${page}.html`);
  if (!force && existsSync(file)) { cached++; continue; }
  try {
    const res = await fetch(`https://poe2db.tw/us/${page}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    // A class poe2db has not published modifiers for yet embeds `ModsView([])` (Crest Shields, 2026-12-13).
    // That is a real answer — cached, and read downstream as "no weights" — whereas a page with neither
    // shape means the layout changed and the parser needs a look.
    const empty = html.includes('ModsView([])');
    if (!empty && !html.includes('"normal":[')) throw new Error('no embedded modifier data (page layout changed?)');
    writeFileSync(file, html);
    fetched++;
    console.log(`  fetched ${page} (${html.length} bytes)${empty ? '  — EMPTY: poe2db lists no modifiers for this class yet' : ''}`);
  } catch (e) {
    failed.push(`${page}: ${e.message}`);
    console.log(`  FAILED  ${page}: ${e.message}`);
  }
  await sleep(delayMs);
}
console.log(`poe2db pages: ${pages.length} needed, ${fetched} fetched, ${cached} already cached, ${failed.length} failed`);
if (failed.length) process.exit(1);
