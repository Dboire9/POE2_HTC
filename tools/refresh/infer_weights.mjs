#!/usr/bin/env node
// Infer the weights poe2db has not published yet, and mark them (rules and reasons: inferWeights.mjs).
// Runs after apply_pools.mjs and before apply_codes.mjs, on the selected patch (patch.mjs).
//
//   node tools/refresh/infer_weights.mjs
//
// Env:
//   POE_UNMATCHED=keep|exclude   what to do with a placeholder tier no rule reaches (default keep:
//                                weight 1, flagged `placeholder:no-counterpart`; exclude drops the mod
//                                from the pool). See the header of inferWeights.mjs for why keep.
//   POE_BRIDGE_SIDE=1|0          (default 1) a rewritten mod that moved between prefix and suffix takes its old weight
//   POE_CHAIN_INFERRED=1|0       (default 1) a new weapon may take a weight another weapon itself inferred from 0.5.0
//                                (see `inferWeights` for what each costs)
//
// Reads  data/patches/<patch>/{mods,base_items,essences}.json, data/patches/<previous>/{mods,base_items}.json,
//        tools/refresh/cache/repoe_{mods,base_items}.json (only to decide which 0.5.0 desecrated mods a
//        class with no poe2db pools has in 1.0.0)
// Writes data/patches/<patch>/{mods,base_items,essences}.json and docs/refresh-<patch>-inferred-weights.md
//        tools/refresh/known_weights.json (Craft of Exile weights and patch-note changes: knownWeights.mjs)
// A real poe2db weight is touched only where the game's patch notes moved it; everything else here is a
// tier apply_weights.mjs flagged as a placeholder.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PATCH, PATCH_INFO, PATCH_DIR as OUT, ROOT, CACHE_DIR } from './patch.mjs';
import { inferWeights, buildMissingPools, syncEssences, summarise, normaliseText } from './inferWeights.mjs';
import { renderReport } from './inferWeightsReport.mjs';
import { applyKnownWeights, tagKnownWeights } from './knownWeights.mjs';

const PREV = PATCH_INFO.previous;
if (!PREV) { console.log(`infer_weights: ${PATCH} has no previous patch to infer from — nothing to do`); process.exit(0); }
const unmatched = process.env.POE_UNMATCHED ?? 'keep';
if (unmatched !== 'keep' && unmatched !== 'exclude') throw new Error(`POE_UNMATCHED must be keep or exclude, got "${unmatched}"`);

const load = (dir, f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const PREV_DIR = join(ROOT, 'data/patches', PREV);
const modsFile = load(OUT, 'mods.json'); const basesFile = load(OUT, 'base_items.json'); const essFile = load(OUT, 'essences.json');
const prevMods = load(PREV_DIR, 'mods.json').mods; const prevBases = load(PREV_DIR, 'base_items.json').items;
const renamedBases = PATCH_INFO.renamedBases ?? {};

// RePoE's `desecrated` domain, by the item tags it spawns on: which 0.5.0 desecrated texts a class has.
let desecratedTextsFor = () => new Set();
const repoeMods = join(CACHE_DIR, 'repoe_mods.json'); const repoeBases = join(CACHE_DIR, 'repoe_base_items.json');
if (existsSync(repoeMods) && existsSync(repoeBases)) {
  const rm = load(CACHE_DIR, 'repoe_mods.json'); const rb = load(CACHE_DIR, 'repoe_base_items.json');
  const tagsByName = new Map();
  for (const b of Object.values(rb)) {
    if (!tagsByName.has(b.name)) tagsByName.set(b.name, new Set());
    for (const t of b.tags ?? []) tagsByName.get(b.name).add(t);
  }
  const desecrated = Object.values(rm).filter((m) => m.domain === 'desecrated' && m.text);
  desecratedTextsFor = (base) => {
    const tags = new Set();
    for (const n of base.bases ?? []) for (const t of tagsByName.get(n) ?? []) tags.add(t);
    tags.delete('default');
    const out = new Set();
    for (const m of desecrated) {
      if ((m.spawn_weights ?? []).some((s) => s.weight > 0 && tags.has(s.tag))) out.add(normaliseText(m.text));
    }
    return out;
  };
} else console.log('  (no RePoE cache: classes with no poe2db desecrated pool get none)');

// Before the inference (which may then use them for a new weapon class); tagged after it (it starts by clearing tags).
const knownFile = PATCH_INFO.knownWeights ? JSON.parse(readFileSync(new URL(PATCH_INFO.knownWeights, import.meta.url), 'utf8')) : null;
const known = knownFile ? applyKnownWeights(modsFile.mods, knownFile) : { applied: [], skipped: [] };

const out = inferWeights({
  mods: modsFile.mods, bases: basesFile.items, prevMods, prevBases, renamedBases, unmatched,
  // Both options are ON unless set to 0 (maintainer decision 2026-12-13); run.sh exports them explicitly.
  bridgeSide: process.env.POE_BRIDGE_SIDE !== '0', chainInferred: process.env.POE_CHAIN_INFERRED !== '0',
});
modsFile.mods = out.mods;
const added = buildMissingPools({
  mods: modsFile.mods, bases: basesFile.items, prevMods, prevBases, renamedBases, desecratedTextsFor,
}, out.report);
syncEssences(essFile, out.report.removedIds, added);
tagKnownWeights(modsFile.mods, basesFile.items, known.applied);
modsFile.count = modsFile.mods.length;
modsFile.weightsInferred = `Placeholder weights (poe2db had none yet) inferred by tools/refresh/infer_weights.mjs or taken from tools/refresh/known_weights.json; `
  + 'each such tier carries weightSource, each such mod weightsAssumed, each such base weightsAssumed — see docs/validation.md "Inferred weights for 1.0.0".';
// Only present while something is inferred, so a patch with real weights everywhere carries no trace.
if (!basesFile.items.some((b) => b.weightsAssumed)) delete modsFile.weightsInferred;

writeFileSync(join(OUT, 'mods.json'), JSON.stringify(modsFile, null, 2) + '\n');
writeFileSync(join(OUT, 'base_items.json'), JSON.stringify(basesFile, null, 2) + '\n');
writeFileSync(join(OUT, 'essences.json'), JSON.stringify(essFile, null, 2) + '\n');
writeFileSync(join(ROOT, `docs/refresh-${PATCH}-inferred-weights.md`), renderReport(out.report, { patch: PATCH, previous: PREV, unmatched, bases: basesFile.items, known: known.applied, knownFile }));

const s = summarise(out.report);
console.log(`infer_weights.mjs — ${PATCH} against ${PREV} (unmatched: ${unmatched})`);
console.log('  tiers inferred per rule:', s.byRule);
for (const [b, r] of Object.entries(s.byBase).sort()) console.log(`    ${b.padEnd(18)} ${JSON.stringify(r)}`);
console.log(`  known from elsewhere (known_weights.json): ${known.applied.length} tiers`);
for (const k of known.skipped) console.log(`    skipped, ${k}`);
console.log(`  confirmed unchanged (0.5.0 weight 1 on every tier, nothing tagged): ${s.confirmed} mods`);
console.log(`  no counterpart: ${s.unmatchedMods} mods, ${s.unmatchedTiers} tiers`);
console.log(`  pools built for classes poe2db lists none for: ${out.report.builtPools.length} mods`);
console.log(`  bases flagged weightsAssumed: ${basesFile.items.filter((b) => b.weightsAssumed).map((b) => b.id).join(', ') || '(none)'}`);
