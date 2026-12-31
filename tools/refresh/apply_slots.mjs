#!/usr/bin/env node
// Bases that hold a DIFFERENT NUMBER of modifiers, from the game's own files: a Dusk Amulet's implicit reads
// "+1 Prefix Modifier allowed, -1 Suffix Modifier allowed", and thirteen Amulets and Rings carry one like it.
//
// They roll exactly what their class rolls, so nothing is copied: the row they belong to (`Amulets`) gets
// `slotBases`, the names with their change, and leaves those names out of its own `bases`. `indexPatch`
// (packages/engine) makes a row of each. Run after refresh.mjs, which rebuilds the rows from RePoE.
//
//   node tools/refresh/apply_slots.mjs [repoe dir] — default tools/refresh/cache, files repoe_base_items.json
//   and repoe_mods.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PATCH, ROOT } from './patch.mjs';

const cache = process.argv[2] ?? join(ROOT, 'tools', 'refresh', 'cache');
const repoe = (f) => JSON.parse(readFileSync(join(cache, `repoe_${f}.json`), 'utf8'));
const mods = repoe('mods');

const STATS = { 'local_maximum_prefixes_allowed_+': 'prefixes', 'local_maximum_suffixes_allowed_+': 'suffixes' };

/** Released base name -> what its implicits change, for the bases that change anything. */
const changes = new Map();
for (const b of Object.values(repoe('base_items'))) {
  if (b.release_state !== 'released') continue;
  const change = { prefixes: 0, suffixes: 0 };
  for (const stat of (b.implicits ?? []).flatMap((id) => mods[id]?.stats ?? [])) {
    const side = STATS[stat.id];
    if (!side) continue;
    if (stat.min !== stat.max) throw new Error(`${b.name}: "${stat.id}" is rolled (${stat.min} to ${stat.max}); a base row holds one number`);
    change[side] += stat.min;
  }
  if (change.prefixes !== 0 || change.suffixes !== 0) changes.set(b.name, change);
}

const file = join(ROOT, 'data', 'patches', PATCH, 'base_items.json');
const data = JSON.parse(readFileSync(file, 'utf8'));
const placed = new Set();
for (const row of data.items) {
  const all = [...row.bases, ...(row.slotBases ?? []).flatMap((s) => s.names)];
  delete row.slotBases;
  const groups = new Map();
  for (const name of all.filter((n) => changes.has(n)).sort()) {
    const change = changes.get(name);
    const key = JSON.stringify(change);
    groups.set(key, { names: [...(groups.get(key)?.names ?? []), name], change });
    placed.add(name);
  }
  if (groups.size === 0) continue;
  if (row.limits) throw new Error(`${row.id} has limits of its own: say how the two add up before giving it slotBases`);
  row.bases = all.filter((n) => !changes.has(n)).sort();
  // Most prefixes first, so the menu runs from one end to the other.
  row.slotBases = [...groups.values()].sort((a, b) => b.change.prefixes - a.change.prefixes || a.change.suffixes - b.change.suffixes);
  console.log(`${row.id}: ${row.slotBases.map((s) => `${s.names.join(' / ')} ${3 + s.change.prefixes}+${3 + s.change.suffixes}`).join(', ')}`);
}
const lost = [...changes.keys()].filter((n) => !placed.has(n));
if (lost.length > 0) throw new Error(`no row holds: ${lost.join(', ')}`);
writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
