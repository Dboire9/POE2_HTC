#!/usr/bin/env node
// Build the eight Precursor Tablets the Tablets tab crafts and merge
// them into data/patches/<patch>/{mods,base_items}.json. Idempotent: every `Tablets…` entry is replaced.
//
// STRUCTURE comes from RePoE, exactly as refresh.mjs reads it for gear: which modifiers a tablet can
// roll (its `mods_by_base` group, found by the tablet's metadata id), each one's side, text, stat ranges
// and exclusion family. Tablet mod ids follow the gear convention, `Tablets/<RePoE mod type>`, and a
// modifier several tablets share is ONE mod listed in each of their pools.
//
// WEIGHTS come from Morce Faster's rolling data (data/tablets/morce-faster.json), because nothing else
// has any: RePoE and poe2db both publish 1 for every tablet modifier. That file says where each weight
// came from and how often the modifier was seen. He rolled Ritual, Overseer and Temple. Irradiated was not
// rolled, but every modifier it has is one those three share, at one weight on each of them, so its odds are
// read from theirs (the tab says so). Breach, Delirium, Abyss and
// Expedition also have suffixes of their own that nobody counted: those are estimated from trade listings
// (data/tablets/trade-counts.json, tabletCounts.mjs).
//
// LIMITS: a Rare tablet holds two prefixes and two suffixes (confirmed in game, 2026-09-21 — four
// modifiers once the Arbiter of Ash is beaten), and no crafted modifier: no Essence touches a tablet.
//
// Usage: node tools/refresh/apply_tablets.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/<patch>/{mods,base_items}.json, data/tablets/{morce-faster,trade-counts}.json,
//         <repoeDir>/repoe_{mods,mods_by_base,base_items}.json
// Writes: data/patches/<patch>/{mods,base_items}.json

import { shownRange } from './displayUnits.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, CACHE_DIR, PATCH_DIR as PATCH } from './patch.mjs';
import { cleanText } from './variants.mjs';
import { templateFixedRoll } from './modText.mjs';
import { fitOwnWeights, ownListedMore } from './tabletCounts.mjs';

const REPOE = process.argv[2] || CACHE_DIR;
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

const repoeMods = load(join(REPOE, 'repoe_mods.json'));
const repoeByBase = load(join(REPOE, 'repoe_mods_by_base.json'));
const repoeBases = load(join(REPOE, 'repoe_base_items.json'));
const morce = load(join(ROOT, 'data/tablets/morce-faster.json'));
const listed = load(join(ROOT, 'data/tablets/trade-counts.json'));

/** Our base id → the tablet's RePoE metadata id. The Tablets tab offers these and no others. */
export const TABLETS = {
  Tablets_ritual: 'Metadata/Items/TowerAugment/RitualAugment',
  Tablets_overseer: 'Metadata/Items/TowerAugment/MapBossAugment',
  Tablets_temple: 'Metadata/Items/TowerAugment/IncursionAugment',
  Tablets_irradiated: 'Metadata/Items/TowerAugment/GenericAugment',
  Tablets_breach: 'Metadata/Items/TowerAugment/BreachAugment',
  Tablets_delirium: 'Metadata/Items/TowerAugment/DeliriumAugment',
  Tablets_abyss: 'Metadata/Items/TowerAugment/AbyssAugment',
  Tablets_expedition: 'Metadata/Items/TowerAugment/ExpeditionAugment',
};
const LIMITS = { prefixes: 2, suffixes: 2, crafted: 0 };

const groupOf = (baseId) => {
  const group = Object.values(repoeByBase.Tablet).find((g) => g.bases.includes(TABLETS[baseId]));
  if (!group) throw new Error(`no RePoE mods_by_base group lists ${TABLETS[baseId]}`);
  return group;
};
const idsOf = (baseId, type) => Object.keys(groupOf(baseId).mods[type] ?? {}).map((modType) => `Tablets/${modType}`);
/** Each modifier's exclusion families, on one tablet. */
const familiesOn = (baseId, type) => Object.fromEntries(Object.entries(groupOf(baseId).mods[type] ?? {})
  .map(([modType, tierMap]) => [`Tablets/${modType}`, new Set(repoeMods[Object.keys(tierMap)[0]].groups ?? [modType])]));

/** What a counted tablet hands the fit: its totals, families, the family its searches took, and the known weights. */
const counted = (baseId) => {
  const { matched, narrowedBy } = listed.tablets[baseId];
  const known = Object.fromEntries(idsOf(baseId, 'suffix').filter((id) => morce.weights[id]).map((id) => [id, morce.weights[id].weight]));
  return { matched, known, families: familiesOn(baseId, 'suffix'), taken: familiesOn(baseId, 'prefix')[narrowedBy], shared: listed.scaleFrom };
};
const calibration = counted(listed.ownFrom.tablet);
const listedMore = ownListedMore({ ...calibration, weights: calibration.known, own: listed.ownFrom.suffixes });
/** Weights no roll was recorded for, by modifier: each on the one tablet that rolls it. */
const estimated = new Map();
for (const baseId of Object.keys(listed.tablets)) {
  const own = idsOf(baseId, 'suffix').filter((id) => !morce.weights[id]);
  if (own.length === 0) continue;
  for (const [id, weight] of Object.entries(fitOwnWeights({ ...counted(baseId), own, listedMore }))) estimated.set(id, weight);
}

const mods = new Map();
const bases = [];
for (const [baseId, meta] of Object.entries(TABLETS)) {
  const group = groupOf(baseId);
  const pools = { prefixes: [], suffixes: [] };
  for (const type of ['prefix', 'suffix']) {
    for (const [modType, tierMap] of Object.entries(group.mods[type] ?? {})) {
      const ids = Object.keys(tierMap);
      if (ids.length !== 1) throw new Error(`${modType} has ${ids.length} tiers; every tablet mod has one`);
      const id = `Tablets/${modType}`;
      (type === 'prefix' ? pools.prefixes : pools.suffixes).push(id);
      if (mods.has(id)) continue;
      const rm = repoeMods[ids[0]];
      // Recorded rolls first; a tablet's own suffix nobody rolled is read off trade listings.
      const weight = morce.weights[id]?.weight ?? estimated.get(id);
      if (!weight) throw new Error(`no weight for ${id} in data/tablets/{morce-faster,trade-counts}.json`);
      // Several tablet mods carry stats that are always 0 — a hidden bonus the modifier does not give.
      // They are not a roll, and left in they would make a fixed "1 additional Azmeri Spirit" look like
      // it varies, which `templateFixedRoll` would then turn into "#".
      const stats = (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0));
      const tiers = [{
        name: rm.name || ids[0],
        ilvl: rm.required_level ?? 0,
        weight,
        ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
        stats: stats.map((s) => s.id),
      }];
      mods.set(id, {
        id, group: modType, field: modType, source: 'normal', type,
        categories: stats.map((s) => s.id),
        family: rm.groups?.[0] ?? modType,
        ...(rm.groups && rm.groups.length > 1 ? { families: rm.groups } : {}),
        tags: rm.implicit_tags || [],
        text: templateFixedRoll(cleanText(rm.text), tiers),
        tiers,
      });
    }
  }
  const name = repoeBases[meta].name;
  bases.push({
    id: baseId, name, bases: [name], category: 'Tablets', class: 'TowerAugmentation', limits: LIMITS,
    pools: { normal: pools, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
  });
}

const modsFile = load(join(PATCH, 'mods.json'));
modsFile.mods = [...modsFile.mods.filter((m) => !m.id.startsWith('Tablets/')), ...mods.values()];
modsFile.count = modsFile.mods.length;
const basesFile = load(join(PATCH, 'base_items.json'));
basesFile.items = [...basesFile.items.filter((b) => b.category !== 'Tablets'), ...bases];
basesFile.count = basesFile.items.length;
writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
console.log(`own suffixes listed ${listedMore.toFixed(3)} times as often as shared ones: ${[...estimated].map(([id, w]) => `${id.slice(8)} ${w}`).join(', ')}`);
console.log(`tablets: ${bases.length} bases, ${mods.size} mods (${bases.map((b) => `${b.id} ${b.pools.normal.prefixes.length}p/${b.pools.normal.suffixes.length}s`).join(', ')})`);
