#!/usr/bin/env node
// Diff the generated data of the selected patch against the PREVIOUS patch (PATCH_INFO.previous), as
// markdown on stdout — what a game patch changed in the data this app ships:
//
//   - per class: mods added / removed, text changed, tier ladders (count, item levels, ranges),
//     weights, and the base names a row answers to;
//   - the essence, perfect-essence, desecrated and rune pools;
//   - classes that did not exist before, and classes that were renamed or split (`renamedBases`).
//
// Selected by diff.mjs. Usage: node tools/refresh/diff.mjs > docs/refresh-<patch>-diff.md
//
// MATCHING. Mod ids are `<base>/<group>` in both patches and the group names are RePoE's, but a game
// patch that rewrites a mod (1.0.0's Spears critical chance) changes the group, so the unit compared is
// the EXCLUSION FAMILY (+ prefix/suffix) for the normal pool, and the printed text for the others.
//
// WEIGHTS. A class whose new poe2db page is a placeholder (`weightsPlaceholder`) is NOT weight-compared:
// every new weight is 1 there, so the "change" is an artefact, not a game change. It is said so.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, PATCH, PATCH_INFO, PATCH_DIR } from './patch.mjs';

const PREV = PATCH_INFO.previous;
const PREV_DIR = join(ROOT, 'data/patches', PREV);
const RENAMED = PATCH_INFO.renamedBases ?? {}; // old id -> new id
const RENAMED_BACK = Object.fromEntries(Object.entries(RENAMED).map(([o, n]) => [n, o]));

const load = (dir, f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const oldMods = load(PREV_DIR, 'mods.json'); const newMods = load(PATCH_DIR, 'mods.json');
const oldBases = load(PREV_DIR, 'base_items.json'); const newBases = load(PATCH_DIR, 'base_items.json');
const oldEss = load(PREV_DIR, 'essences.json'); const newEss = load(PATCH_DIR, 'essences.json');
const oldById = new Map(oldMods.mods.map((m) => [m.id, m]));
const newById = new Map(newMods.mods.map((m) => [m.id, m]));
const oldBase = new Map(oldBases.items.map((b) => [b.id, b]));
const newBase = new Map(newBases.items.map((b) => [b.id, b]));

const fmt = (x) => JSON.stringify(x);
const list = (xs, n = 8) => (xs.length <= n ? xs.join(', ') : `${xs.slice(0, n).join(', ')}, … (+${xs.length - n})`);
const q = (s) => '`' + s + '`';
const tierLo = (m) => Math.min(...m.tiers.map((t) => t.ilvl));
const tierHi = (m) => Math.max(...m.tiers.map((t) => t.ilvl));
const mass = (m) => m.tiers.reduce((a, t) => a + (t.weight || 0), 0);
const textOf = (m) => (m.text ?? '').replace(/\n/g, ' / ');

const POOLS = ['normal', 'desecrated', 'essence'];
/** The pool's mods keyed by the thing that identifies "the same mod" across two patches. */
function keyed(base, byId, pool) {
  const out = new Map();
  if (!base) return out;
  for (const side of ['prefixes', 'suffixes']) {
    for (const id of base.pools[pool]?.[side] ?? []) {
      const m = byId.get(id);
      if (!m) continue;
      let key;
      if (pool === 'normal') key = `${m.type}:${m.family}`;
      else if (m.source === 'essence') key = `${m.type}:${m.family}:${essenceName(m)}:${m.text}`;
      else if (m.source === 'perfect_essence') key = `perfect:${m.family}:${m.text}`;
      else key = `${m.type}:${m.family}:${m.text}`; // desecrated: one mod per row, text tells siblings apart
      let k = key; for (let n = 2; out.has(k); n++) k = `${key}#${n}`;
      out.set(k, m);
    }
  }
  return out;
}
function essenceName(m) {
  return (m.tiers[0]?.name ?? '').replace(/^(Lesser|Greater|Perfect) /, '').replace(/^Essence of /, '');
}
const sideMass = (base, byId, type) => {
  let t = 0;
  for (const id of base.pools.normal[type === 'prefix' ? 'prefixes' : 'suffixes']) { const m = byId.get(id); if (m) t += mass(m); }
  return t;
};

/** Compare two versions of one mod. Returns record strings plus an impact score (share of pool mass). */
function compareMod(o, n, skipWeightsIn) {
  let skipWeights = skipWeightsIn;
  const recs = []; let impact = 0;
  const label = q(n.family);
  if (o.text !== n.text) recs.push({ s: `text ${label}: "${textOf(o)}" → "${textOf(n)}"`, kind: 'text' });
  const oT = new Map(o.tiers.map((t) => [t.ilvl, t])); const nT = new Map(n.tiers.map((t) => [t.ilvl, t]));
  const added = [...nT.keys()].filter((k) => !oT.has(k)); const removed = [...oT.keys()].filter((k) => !nT.has(k));
  if (o.tiers.length !== n.tiers.length || added.length || removed.length) {
    recs.push({
      s: `tiers ${label}: ${o.tiers.length}→${n.tiers.length}`
        + (removed.length ? `, item levels dropped [${removed.join(',')}]` : '')
        + (added.length ? `, item levels added [${added.join(',')}]` : ''),
      kind: 'tiers',
    });
  }
  const rangeDiffs = []; const weightDiffs = [];
  if (!skipWeights && n.weightsPlaceholder === true && !o.weightsPlaceholder) {
    // poe2db lists the mod but has not weighted it (every tier 1): not a game change, but the loss is real.
    recs.push({ s: `weights ${label}: now PLACEHOLDER (every tier 1; was ${mass(o)} summed) — \`weightsPlaceholder\` on the mod`, kind: 'placeholder', dmass: mass(n) - mass(o) });
    skipWeights = true;
  }
  for (const [ilvl, ot] of oT) {
    const nt = nT.get(ilvl); if (!nt) continue;
    if (fmt(ot.ranges) !== fmt(nt.ranges)) rangeDiffs.push(`ilvl ${ilvl} ${fmt(ot.ranges)}→${fmt(nt.ranges)}`);
    if (!skipWeights && ot.weight !== nt.weight) weightDiffs.push([ilvl, ot.weight, nt.weight]);
  }
  if (rangeDiffs.length) {
    recs.push({ s: `ranges ${label}: ${rangeDiffs.length}/${o.tiers.length} tiers — ${list(rangeDiffs, 3)}`, kind: 'ranges' });
  }
  if (weightDiffs.length) {
    const dm = weightDiffs.reduce((a, [, x, y]) => a + (y - x), 0);
    recs.push({
      s: `weights ${label}: ${weightDiffs.length}/${o.tiers.length} tiers (${list(weightDiffs.map(([i, x, y]) => `ilvl ${i}: ${x}→${y}`), 3)}); summed ${mass(o)}→${mass(n)}`,
      kind: 'weights', dmass: dm,
    });
  }
  return { recs, impact };
}

// ---- compare every base ---------------------------------------------------------------------
const pairs = [];
for (const [id, ob] of oldBase) pairs.push([ob, newBase.get(RENAMED[id] ?? id), id, RENAMED[id] ?? id]);
for (const [id, nb] of newBase) if (!oldBase.has(id) && !RENAMED_BACK[id]) pairs.push([undefined, nb, undefined, id]);

const catOf = (b) => b.category;
const byCategory = new Map(); // category -> { records: Map<string, Set<base>>, bases: [] , scored: [] }
const cat = (c) => { if (!byCategory.has(c)) byCategory.set(c, { records: new Map(), bases: [], scored: [] }); return byCategory.get(c); };
const push = (c, key, base) => { const e = cat(c); if (!e.records.has(key)) e.records.set(key, new Set()); e.records.get(key).add(base); };

const totals = {
  normal: { added: 0, removed: 0, text: 0, tiers: 0, ranges: 0, weights: 0, placeholder: 0, matched: 0 },
  desecrated: { added: 0, removed: 0, text: 0, tiers: 0, ranges: 0, weights: 0, placeholder: 0, matched: 0 },
  essence: { added: 0, removed: 0, text: 0, tiers: 0, ranges: 0, weights: 0, placeholder: 0, matched: 0 },
};
const scored = []; // { score, text }
const newClasses = []; const goneClasses = [];

for (const [ob, nb, , nid] of pairs) {
  if (!nb) { goneClasses.push(ob); continue; }
  if (!ob) { newClasses.push(nb); continue; }
  const c = catOf(nb);
  cat(c).bases.push(nid);
  const skipWeights = nb.weightsPlaceholder === true || ob.weightsPlaceholder === true;
  for (const pool of POOLS) {
    const om = keyed(ob, oldById, pool); const nm = keyed(nb, newById, pool);
    const tag = pool === 'normal' ? '' : `[${pool}] `;
    let gone = [...om].filter(([k]) => !nm.has(k)).map(([, m]) => m);
    let fresh = [...nm].filter(([k]) => !om.has(k)).map(([, m]) => m);
    if (pool !== 'normal') {
      // A desecrated or essence row is keyed by its printed text, so a reworded mod ("#% increased" ->
      // "#% more") is a removal plus an addition. Pair them back up by side + exclusion family (+ essence)
      // when the counts agree, and say "reworded" — that is the true size of the change.
      const gk = (m) => `${m.type}:${m.family}:${m.source === 'essence' ? essenceName(m) : ''}`;
      const byG = (xs) => { const g = new Map(); for (const m of xs) { if (!g.has(gk(m))) g.set(gk(m), []); g.get(gk(m)).push(m); } return g; };
      const gg = byG(gone); const fg = byG(fresh);
      const paired = new Set();
      for (const [key, rem] of gg) {
        const add = fg.get(key);
        if (!add || add.length !== rem.length) continue;
        rem.forEach((r, i) => {
          const a = add[i]; paired.add(r); paired.add(a);
          totals[pool].text++; totals[pool].matched++;
          const rg = fmt(r.tiers.map((t) => [t.ilvl, t.ranges])) !== fmt(a.tiers.map((t) => [t.ilvl, t.ranges]));
          push(c, `${tag}reworded ${r.type} ${q(r.family)}: "${textOf(r)}" → "${textOf(a)}"${rg ? ` (ranges/levels also differ: ${fmt(r.tiers.map((t) => [t.ilvl, t.ranges]))} → ${fmt(a.tiers.map((t) => [t.ilvl, t.ranges]))})` : ''}`, nid);
        });
      }
      gone = gone.filter((m) => !paired.has(m)); fresh = fresh.filter((m) => !paired.has(m));
    }
    for (const m of gone) {
      totals[pool].removed++;
      push(c, `${tag}removed ${m.type} ${q(m.family)} "${textOf(m)}" (${m.tiers.length} tier${m.tiers.length === 1 ? '' : 's'}, item level ${tierLo(m)}–${tierHi(m)})`, nid);
      if (pool === 'normal') {
        const sm = sideMass(ob, oldById, m.type);
        scored.push({ score: sm ? mass(m) / sm : 0, c, text: `${c}: REMOVED ${m.type} "${textOf(m)}" — ${(100 * mass(m) / sm).toFixed(1)}% of the old ${m.type} weight`, key: `rm:${c}:${m.family}` });
      }
    }
    for (const m of fresh) {
      totals[pool].added++;
      push(c, `${tag}added ${m.type} ${q(m.family)} "${textOf(m)}" (${m.tiers.length} tier${m.tiers.length === 1 ? '' : 's'}, item level ${tierLo(m)}–${tierHi(m)})`, nid);
      if (pool === 'normal') {
        const sm = sideMass(nb, newById, m.type);
        scored.push({ score: sm && !skipWeights ? mass(m) / sm : 0.0005, c, text: `${c}: ADDED ${m.type} "${textOf(m)}" — ${skipWeights ? 'weight unknown (placeholder page)' : (100 * mass(m) / sm).toFixed(1) + '% of the new ' + m.type + ' weight'}`, key: `add:${c}:${m.family}` });
      }
    }
    for (const [k, m] of om) {
      const n = nm.get(k); if (!n) continue;
      totals[pool].matched++;
      const { recs } = compareMod(m, n, skipWeights);
      for (const r of recs) {
        totals[pool][r.kind]++;
        push(c, `${tag}${r.s}`, nid);
        if (pool === 'normal' && r.kind === 'placeholder') {
          const sm = sideMass(ob, oldById, m.type);
          scored.push({ score: sm ? 0.9 * Math.abs(r.dmass) / sm : 0, c, text: `${c}: WEIGHT LOST ${m.type} "${textOf(n)}" was ${mass(m)} summed (${(100 * mass(m) / sm).toFixed(1)}% of the old ${m.type} weight), poe2db now lists it at 1 per tier (placeholder)`, key: `ph:${c}:${m.family}` });
        } else if (pool === 'normal' && (r.kind === 'weights')) {
          const sm = sideMass(ob, oldById, m.type);
          scored.push({ score: sm ? Math.abs(r.dmass) / sm : 0, c, text: `${c}: WEIGHT ${m.type} "${textOf(n)}" ${mass(m)}→${mass(n)} (${r.dmass > 0 ? '+' : ''}${(100 * r.dmass / sm).toFixed(1)}% of the old ${m.type} weight)`, key: `w:${c}:${m.family}` });
        } else if (pool === 'normal' && (r.kind === 'text' || r.kind === 'ranges' || r.kind === 'tiers')) {
          const sm = sideMass(nb, newById, m.type);
          scored.push({ score: sm ? 0.5 * mass(n) / sm : 0, c, text: `${c}: ${r.kind.toUpperCase()} ${r.s}`, key: `${r.kind}:${c}:${m.family}` });
        }
      }
    }
  }
}

// ---- base names (the real items a row answers to) ----------------------------------------------
const nameChanges = [];
for (const [ob, nb] of pairs.filter(([a, b]) => a && b)) {
  const o = new Set(ob.bases ?? []); const n = new Set(nb.bases ?? []);
  const add = [...n].filter((x) => !o.has(x)); const rem = [...o].filter((x) => !n.has(x));
  if (add.length || rem.length) nameChanges.push({ id: nb.id, old: o.size, nu: n.size, add, rem, from: ob.id });
}

// ---- essences.json ----------------------------------------------------------------------------
const eo = new Map(oldEss.essences.map((e) => [e.name, e])); const en = new Map(newEss.essences.map((e) => [e.name, e]));
const essAdded = [...en.keys()].filter((k) => !eo.has(k)); const essRemoved = [...eo.keys()].filter((k) => !en.has(k));
const essLevels = [];
for (const [name, e] of en) {
  const o = eo.get(name); if (!o) continue;
  for (const lv of ['LESSER', 'NORMAL', 'GREATER', 'PERFECT']) {
    const a = o.tiers[lv].length; const b = e.tiers[lv].length;
    if (a !== b && (a === 0 || b === 0)) essLevels.push(`${name} ${lv}: ${a === 0 ? 'now exists' : 'no longer exists'} (${a}→${b} forced mods)`);
  }
}
const essMods = (m) => Object.values(m.tiers).reduce((a, x) => a + x.length, 0);

// ---- report -----------------------------------------------------------------------------------
const L = [];
const sumTier = (m) => m.mods.reduce((n, x) => n + x.tiers.length, 0);
const srcCount = (m, s) => m.mods.filter((x) => x.source === s).length;
const placeholder = newBases.items.filter((b) => b.weightsPlaceholder);

// Top-10: one line per (class, change kind, family); a change that repeats across the bases of one class
// counts once.
const seen = new Set(); const top = [];
for (const s of scored.sort((a, b) => b.score - a.score)) {
  if (seen.has(s.key)) continue; seen.add(s.key); top.push(s);
}

L.push(`# ${PATCH} refresh — diff against ${PREV}`);
L.push('');
L.push(`Generated by \`tools/refresh/diff.mjs\` from \`data/patches/${PATCH}/\` (RePoE client ${PATCH_INFO.client}, poe2db pages fetched ${PATCH_INFO.generated})`);
L.push(`and \`data/patches/${PREV}/\` (the frozen previous patch). Do not edit by hand; re-run the pipeline.`);
L.push('');
L.push('## Summary');
L.push('');
L.push(`- **Rows (bases):** ${oldBases.count} → ${newBases.count}. Added: ${newClasses.map((b) => b.id).join(', ') || 'none'}. `
  + `Replaced one-for-one: ${Object.entries(RENAMED).map(([o, n]) => `${o} → ${n}`).join(', ') || 'none'}. `
  + `Removed with no successor: ${goneClasses.map((b) => b.id).join(', ') || 'none'}.`);
L.push(`- **Mods (all pools):** ${oldMods.count} → ${newMods.count}; **tiers:** ${sumTier(oldMods)} → ${sumTier(newMods)}. `
  + `By source, normal ${srcCount(oldMods, 'normal')} → ${srcCount(newMods, 'normal')}, desecrated ${srcCount(oldMods, 'desecrated')} → ${srcCount(newMods, 'desecrated')}, `
  + `essence ${srcCount(oldMods, 'essence')} → ${srcCount(newMods, 'essence')}, perfect essence ${srcCount(oldMods, 'perfect_essence')} → ${srcCount(newMods, 'perfect_essence')}.`);
L.push(`- **Essences (distinct):** ${oldEss.count} → ${newEss.count}${essAdded.length ? `; new: ${essAdded.join(', ')}` : ''}${essRemoved.length ? `; gone: ${essRemoved.join(', ')}` : ''}.`);
L.push(`- **poe2db weights are placeholders** (every normal mod DropChance 1, or the page lists no modifiers) for: `
  + `${placeholder.map((b) => b.id).join(', ') || 'none'}. The ${PREV}-vs-${PATCH} weight comparison is skipped for those rows.`);
L.push('');
L.push('Changes on rows that exist in both patches (a renamed or split row counts as the same row), by pool:');
L.push('');
L.push('| pool | mods matched | added | removed | text changed | tier ladder changed | ranges changed | weights changed | weights now placeholder |');
L.push('|------|-------------:|------:|--------:|-------------:|--------------------:|---------------:|----------------:|------------------------:|');
for (const pool of POOLS) {
  const t = totals[pool];
  L.push(`| ${pool} | ${t.matched} | ${t.added} | ${t.removed} | ${t.text} | ${t.tiers} | ${t.ranges} | ${t.weights} | ${t.placeholder} |`);
}
L.push('');
const phMods = newMods.mods.filter((m) => m.weightsPlaceholder).length;
L.push(`Mods whose every tier is weight 1 on an otherwise-weighted page (\`weightsPlaceholder\` on the mod): ${phMods} distinct mods in ${PATCH}.`);
L.push('');
L.push('(Counts are per base row, so a mod shared by six armour variants counts six times. Weights compare tiers that exist in both patches by item level.)');
L.push('');
L.push('### The ten most consequential changes');
L.push('');
L.push('Ranked by the share of its pool side\'s weight that the change touches (a mod removed that was 6% of the prefix pool outranks a range tweak). Placeholder-weight classes are ranked by structure only.');
L.push('');
const headline = [];
if (newClasses.length) headline.push(`New classes with no earlier data: ${newClasses.map((b) => `${b.id} (${b.pools.normal.prefixes.length}p/${b.pools.normal.suffixes.length}s normal${b.weightsPlaceholder ? ', placeholder weights' : ''})`).join('; ')}.`);
for (const [o, n] of Object.entries(RENAMED)) headline.push(`${o} became ${n} (${oldBase.get(o)?.bases?.length ?? '?'} → ${newBase.get(n)?.bases?.length ?? '?'} base names)${newBase.get(n)?.weightsPlaceholder ? '; its poe2db weights are a placeholder now' : ''}.`);
let i = 1;
for (const h of headline) L.push(`${i++}. ${h}`);
for (const s of top.slice(0, Math.max(0, 10 - headline.length))) L.push(`${i++}. ${s.text}`);
L.push('');
L.push('## Classes that did not exist before');
L.push('');
for (const b of newClasses) {
  const mods = ['prefixes', 'suffixes'].flatMap((s) => b.pools.normal[s]).map((id) => newById.get(id)).filter(Boolean);
  L.push(`### ${b.id} (${b.name})`);
  L.push('');
  L.push(`- ${b.bases.length} base names; normal pool ${b.pools.normal.prefixes.length} prefixes / ${b.pools.normal.suffixes.length} suffixes (${mods.reduce((n, m) => n + m.tiers.length, 0)} tiers); `
    + `desecrated ${b.pools.desecrated.prefixes.length}/${b.pools.desecrated.suffixes.length}; essence ${b.pools.essence.prefixes.length}/${b.pools.essence.suffixes.length}; `
    + `rune pools: ${Object.keys(b.pools.rune ?? {}).join(', ') || 'none'}.`);
  const weights = b.weightsPlaceholder ? '**placeholder** (`weightsPlaceholder: true`)'
    : b.category === 'Tablets' ? "Morce Faster's counts, and trade listings for a suffix he did not roll (`data/tablets/`)" : 'real poe2db weights';
  L.push(`- weights: ${weights}.`);
  L.push('');
  L.push('| side | family | text | tiers | item levels |');
  L.push('|------|--------|------|------:|-------------|');
  for (const m of mods) L.push(`| ${m.type} | ${m.family} | ${textOf(m).replace(/\|/g, '\\|')} | ${m.tiers.length} | ${tierLo(m)}–${tierHi(m)} |`);
  L.push('');
}
L.push('## Rows replaced one-for-one (the Shield split)');
L.push('');
for (const [o, n] of Object.entries(RENAMED)) {
  const ob = oldBase.get(o); const nb = newBase.get(n);
  if (!ob || !nb) continue;
  const fm = (b, byId) => Object.fromEntries(['prefixes', 'suffixes'].flatMap((s) => b.pools.normal[s]).map((id) => byId.get(id)).filter(Boolean).map((m) => [`${m.type}:${m.family}`, m]));
  const a = fm(ob, oldById); const b = fm(nb, newById);
  L.push(`- **${o} → ${n}**: base names ${ob.bases.length} → ${nb.bases.length}; normal ${ob.pools.normal.prefixes.length}p/${ob.pools.normal.suffixes.length}s → ${nb.pools.normal.prefixes.length}p/${nb.pools.normal.suffixes.length}s; `
    + `desecrated ${ob.pools.desecrated.prefixes.length}/${ob.pools.desecrated.suffixes.length} → ${nb.pools.desecrated.prefixes.length}/${nb.pools.desecrated.suffixes.length}; `
    + `essence ${ob.pools.essence.prefixes.length}/${ob.pools.essence.suffixes.length} → ${nb.pools.essence.prefixes.length}/${nb.pools.essence.suffixes.length}. `
    + `Families only before: ${list(Object.keys(a).filter((k) => !b[k]), 12) || 'none'}. Only now: ${list(Object.keys(b).filter((k) => !a[k]), 12) || 'none'}.`);
}
L.push('');
L.push('Their old ids are not in the new data; anything that holds one (a share link, a saved workspace, a price-sheet key such as `essence:lesser:Shields_str/…`) needs the mapping above.');
L.push('');
L.push('## Per class');
L.push('');
L.push('Rows are grouped by category; a change shared by every row of the category is printed once, otherwise it names the rows. `[desecrated]` and `[essence]` lines are the other pools, where a mod is identified by its printed text — a reworded one is paired back up as "reworded"; unmarked lines are the normal pool.');
L.push('');
for (const c of [...byCategory.keys()].sort()) {
  const e = byCategory.get(c);
  if (!e.records.size) { L.push(`### ${c}`); L.push(''); L.push(`No change (${e.bases.length} row${e.bases.length === 1 ? '' : 's'}).`); L.push(''); continue; }
  L.push(`### ${c}`);
  L.push('');
  L.push(`Rows: ${e.bases.join(', ')}.`);
  L.push('');
  for (const [rec, bases] of [...e.records.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const all = bases.size === e.bases.length;
    L.push(`- ${rec}${all || e.bases.length === 1 ? '' : ` _(${[...bases].join(', ')})_`}`);
  }
  L.push('');
}
L.push('## Base names a row answers to');
L.push('');
L.push('Names a player can hold (`bases` in base_items.json). Rows not listed are unchanged.');
L.push('');
for (const n of nameChanges.sort((a, b) => a.id.localeCompare(b.id))) {
  L.push(`- **${n.id}**${n.from !== n.id ? ` (was ${n.from})` : ''}: ${n.old} → ${n.nu}${n.add.length ? `; added ${list(n.add, 12)}` : ''}${n.rem.length ? `; removed ${list(n.rem, 12)}` : ''}`);
}
if (!nameChanges.length) L.push('No change.');
L.push('');
L.push('## Essences (essences.json)');
L.push('');
L.push(`- Distinct essences ${oldEss.count} → ${newEss.count}. New: ${essAdded.join(', ') || 'none'}. Gone: ${essRemoved.join(', ') || 'none'}.`);
L.push(`- Forced-mod links (essence × level × mod id): ${oldEss.essences.reduce((n, e) => n + essMods(e), 0)} → ${newEss.essences.reduce((n, e) => n + essMods(e), 0)}.`);
if (essLevels.length) { L.push('- Levels that appeared or vanished:'); for (const x of essLevels) L.push(`  - ${x}`); } else L.push('- No essence gained or lost a level (Lesser / Normal / Greater / Perfect).');
L.push('');
L.push('## Rune pools');
L.push('');
const runeBases = (items) => items.filter((b) => Object.keys(b.pools.rune ?? {}).length).map((b) => b.id);
const ro = runeBases(oldBases.items); const rn = runeBases(newBases.items);
L.push(`- Rows carrying a rune pool: ${ro.length} → ${rn.length}. Gained: ${rn.filter((x) => !ro.includes(x)).join(', ') || 'none'}. Lost: ${ro.filter((x) => !rn.includes(x)).join(', ') || 'none'}.`);
L.push('- Rune pool weights are the assumed 1000 in both patches (apply_runes.mjs); nothing here is observed data.');
L.push('');
console.log(L.join('\n'));
