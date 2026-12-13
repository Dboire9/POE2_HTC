#!/usr/bin/env node
// Overlay poe2db community spawn weights onto the RePoE-structured mods.json of the selected patch (patch.mjs).
//
// RePoE gives correct structure but useless placeholder weights (game files store 0/1 only).
// poe2db carries the community-verified spawn weights (DropChance). This step joins them onto our
// mods by (base, type, family, ilvl[, tier name]) and writes the real weight into each tier.
//
// NORMAL pool only. poe2db's essence/desecrated weights are NOT plain spawn weights (essence forces
// a mod; desecrated mods are mixed into the normal pool by the desecration mechanic), so they are
// intentionally left for the Phase-1 engine mechanics, not imported here.
//
// Usage: node tools/refresh/apply_weights.mjs
// Reads:  data/patches/<patch>/{mods,base_items}.json + tools/refresh/cache/poe2db/*.html
// Writes: data/patches/<patch>/mods.json (weights filled) and base_items.json (placeholder flag) ;
//         prints coverage + misses.
//
// PLACEHOLDER PAGES. poe2db publishes a new class before it has weights: every normal mod reads
// DropChance 1 (1.0.0's Swords and Daggers, 2026-12-13), or lists no modifiers at all (Crest Shields:
// `ModsView([])`, same day). Such a page is not data — a tier at weight 1
// beside real tiers in the thousands is a ~1-in-several-thousand mod — so a base read from one is
// marked `weightsPlaceholder: true` in base_items.json, for whatever replaces them (inferred weights,
// or real ones once poe2db has them: the flag then vanishes on the next run, by itself). The weights
// themselves are left as poe2db prints them.
//
// PLACEHOLDER MODS ON REAL PAGES. A page can be weighted for most mods and not for the ones the patch
// just rewrote: on 1.0.0's Wands page "#% more Spell Damage" (was "#% increased", weight 4350 summed
// over its tiers) reads 1 on every tier, beside real weights in the hundreds. Such a mod — every tier
// weight 1 on a base whose page is otherwise weighted — carries `weightsPlaceholder: true` itself, in
// mods.json. It is a heuristic (a real weight of 1 on all tiers is possible but, in 0.5.0, was rare: a handful
// of mods in the whole data); the flag says "unverified", it does not say "wrong".

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePoe2dbHtml, isPlaceholderPage, isEmptyPage } from './poe2db.mjs';
import { pageName } from './variants.mjs';
import { PATCH, PATCH_INFO, PATCH_DIR as OUT, POE2DB_DIR as PDB } from './patch.mjs';

// Weight index for a poe2db page's normal pool.
function buildWeightIndex(mods) {
  const idx = new Map(); // "type:family:ilvl" -> [{name, weight}]
  for (const m of mods) {
    const k = `${m.type}:${m.family}:${m.ilvl}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push({ name: m.name, weight: m.weight });
  }
  return idx;
}

function lookupWeight(idx, type, family, ilvl, name) {
  const entries = idx.get(`${type}:${family}:${ilvl}`);
  if (!entries) return null;
  if (entries.length === 1) return entries[0].weight;
  const byName = entries.find((e) => e.name === name);
  if (byName) return byName.weight;
  const weights = [...new Set(entries.map((e) => e.weight))];
  return weights.length === 1 ? weights[0] : { weight: entries[0].weight, ambiguous: weights };
}

const mods = JSON.parse(readFileSync(join(OUT, 'mods.json'), 'utf8'));
const bases = JSON.parse(readFileSync(join(OUT, 'base_items.json'), 'utf8'));
const modsById = new Map(mods.mods.map((m) => [m.id, m]));

// Parse each poe2db page once.
const pageCache = new Map();
const placeholderPages = new Set();
const emptyPages = new Set();
function getIndex(page) {
  if (!pageCache.has(page)) {
    let idx = null;
    try {
      const html = readFileSync(join(PDB, `${page}.html`), 'utf8');
      const normal = parsePoe2dbHtml(html).normal || [];
      idx = buildWeightIndex(normal);
      if (isPlaceholderPage(normal) || isEmptyPage(normal)) placeholderPages.add(page);
      if (isEmptyPage(normal)) emptyPages.add(page);
    } catch { /* missing page */ }
    pageCache.set(page, idx);
  }
  return pageCache.get(page);
}

let tiersTotal = 0; let tiersFilled = 0; let ambiguous = 0;
const baseReport = [];
const missSamples = [];

for (const base of bases.items) {
  const idx = getIndex(pageName(base));
  // Idempotent: set or cleared on every run, from the page as it is now.
  if (placeholderPages.has(pageName(base))) base.weightsPlaceholder = true; else delete base.weightsPlaceholder;
  const normalIds = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes];
  let bt = 0; let bf = 0;
  for (const id of normalIds) {
    const mod = modsById.get(id);
    if (!mod) continue;
    for (const tier of mod.tiers) {
      tiersTotal++; bt++;
      if (!idx) continue;
      const w = lookupWeight(idx, mod.type, mod.family, tier.ilvl, tier.name);
      if (w == null) {
        if (missSamples.length < 25) missSamples.push(`${id} [${mod.type}:${mod.family}:${tier.ilvl}]`);
        continue;
      }
      if (typeof w === 'object') { ambiguous++; tier.weight = w.weight; } else { tier.weight = w; }
      tiersFilled++; bf++;
    }
  }
  baseReport.push({ id: base.id, page: pageName(base), have: idx != null, bt, bf });
}

mods.source = `structure from RePoE-fork PoE2 dump (client ${PATCH_INFO.client}); NORMAL`
  + ' spawn WEIGHTS from '
  + 'poe2db community data (DropChance), joined by (base,type,family,ilvl). Essence/desecrated pools '
  + 'and their mechanic-specific weights are deferred to the Phase-1 engine. weights_overrides.json '
  + 'still wins over these at load time.';
mods.weightsSource = 'poe2db.tw community DropChance (' + PATCH + '), imported ' + mods.generated;
writeFileSync(join(OUT, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');
writeFileSync(join(OUT, 'base_items.json'), JSON.stringify(bases, null, 2) + '\n');

// --- report ----------------------------------------------------------------------------------
console.log(`Applied poe2db weights to ${OUT}/mods.json`);
console.log(`  normal tiers: ${tiersTotal}   filled: ${tiersFilled} (${(100 * tiersFilled / tiersTotal).toFixed(1)}%)`
  + `   ambiguous-at-ilvl: ${ambiguous}`);
const noPage = baseReport.filter((b) => !b.have);
if (noPage.length) console.log(`  bases with NO poe2db page: ${noPage.map((b) => b.id + '->' + b.page).join(', ')}`);
console.log('  low-coverage bases (<90% tiers filled):');
for (const b of baseReport.filter((b) => b.have && b.bf / b.bt < 0.9).sort((a, b) => a.bf / a.bt - b.bf / b.bt)) {
  console.log(`    ${b.id.padEnd(24)} ${b.bf}/${b.bt} (${(100 * b.bf / b.bt).toFixed(0)}%)`);
}
if (missSamples.length) { console.log('  miss samples:'); missSamples.forEach((m) => console.log('    ! ' + m)); }

// A page whose weights are all 1 is flagged, never silently kept as if it were data, and a base that
// ended up with a zero-weight normal tier (a tier the page did not cover keeps RePoE's own 0/1) is
// named so nothing reaches the shipped data as an unexplained zero.
// Mod-level flag (see the header). Cleared first so a re-run never keeps a stale one.
for (const m of mods.mods) delete m.weightsPlaceholder;
let flaggedMods = 0;
for (const b of bases.items) {
  if (b.weightsPlaceholder || !getIndex(pageName(b))) continue;
  for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) {
    const m = modsById.get(id);
    if (m && m.tiers.length > 0 && m.tiers.every((t) => t.weight === 1) && !m.weightsPlaceholder) { m.weightsPlaceholder = true; flaggedMods++; }
  }
}
writeFileSync(join(OUT, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');
console.log(`  mods flagged weightsPlaceholder on otherwise-weighted pages: ${flaggedMods}`);
const flagged = bases.items.filter((b) => b.weightsPlaceholder);
if (flagged.length) {
  console.log(`  PLACEHOLDER weights -> weightsPlaceholder: ${flagged.map((b) => `${b.id}${emptyPages.has(pageName(b)) ? ' (poe2db page lists NO modifiers)' : ' (all weights 1)'}`).join(', ')}`);
}
for (const b of bases.items) {
  let zeros = 0;
  for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) {
    for (const t of modsById.get(id)?.tiers ?? []) if (!(t.weight > 0)) zeros++;
  }
  if (zeros) console.log(`  ZERO-weight normal tiers on ${b.id}: ${zeros}`);
}
