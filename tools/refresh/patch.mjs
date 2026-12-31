// WHICH PATCH the pipeline is generating, and the facts that differ between patches.
//
// Every stage of tools/refresh/ used to hardcode `data/patches/0.5.0`; this module is the one place
// that names it, so a new game patch is a new entry in PATCHES plus a run, not an edit of six scripts.
//
// Select the patch with the POE_PATCH environment variable (`POE_PATCH=0.5.0 tools/refresh/run.sh`);
// the default is the newest entry. Re-running 0.5.0 in principle needs the 0.5.0 RePoE dump and
// poe2db pages (neither is kept — poe2db overwrites its pages in place), so treat 0.5.0 as reproducible
// in structure only: the shipped 0.5.0 folder is the record, and is frozen.
//
// Pure: importing this reads nothing and writes nothing.

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Per-patch facts.
 *  - `client`            the game client the RePoE dump was taken from (goes into the `source` text).
 *  - `generated`         date stamp of mods.json / base_items.json.
 *  - `poolsGenerated`    date stamp of essences.json (apply_pools).
 *  - `extraBases`        bases the 0.5 Java baseline roster never had (refresh.mjs reads the baseline as
 *                        a ROSTER of id/name/category; see the note there).
 *  - `dropCategories`    baseline-roster categories this patch no longer has. 1.0.0 replaced the one
 *                        `Shield` class with Tower Shields, Targes and Crest Shields.
 *  - `baseline`          the patch whose base_items.json is that roster.
 *  - `previous`          the patch the diff report compares against (absent: the 0.5 Java baseline).
 *  - `knownWeights`      weights from somewhere other than poe2db, and patch-note changes (knownWeights.mjs).
 *  - `renamedBases`      old base id -> new base id, where a class was renamed or split one-for-one.
 *                        Read by the diff report, and by anything that must carry an old id forward
 *                        (a share link or saved workspace holding `Shields_str`).
 */
export const PATCHES = {
  '0.5.0': {
    client: '4.5.4.3', generated: '2026-07-04', poolsGenerated: '2026-07-13',
    extraBases: [{ id: 'Belts', name: 'Belts', category: 'Belts' }],
    dropCategories: [],
    baseline: '0.5',
  },
  '1.0.0': {
    // The folder keeps the league patch's name; the data is the 1.0.1 client's (2026-12-24, again 2026-12-31).
    client: '1.0.1.2.3', generated: '2026-12-31', poolsGenerated: '2026-12-31',
    knownWeights: './known_weights.json',
    extraBases: [
      { id: 'Belts', name: 'Belts', category: 'Belts' },
      // New in 1.0.0. Category ids follow OneHand_Maces / TwoHand_Maces.
      { id: 'OneHand_Swords', name: 'One Hand Swords', category: 'OneHand_Swords' },
      { id: 'TwoHand_Swords', name: 'Two Hand Swords', category: 'TwoHand_Swords' },
      { id: 'Daggers', name: 'Daggers', category: 'Daggers' },
      // In the game since 0.4, missing here until a player reported it (TODO 56).
      { id: 'Talismans', name: 'Talismans', category: 'Talismans' },
      // The old Shields_str / Shields_str_dex / Shields_str_int, one new class each (the attribute is
      // fixed by the class — see SHIELD_ATTRIBUTE in variants.mjs).
      { id: 'Tower_Shields', name: 'Tower Shields', category: 'Tower_Shields' },
      { id: 'Targes', name: 'Targes', category: 'Targes' },
      { id: 'Crest_Shields', name: 'Crest Shields', category: 'Crest_Shields' },
    ],
    dropCategories: ['Shields'],
    baseline: '0.5',
    previous: '0.5.0',
    renamedBases: { Shields_str: 'Tower_Shields', Shields_str_dex: 'Targes', Shields_str_int: 'Crest_Shields' },
  },
};

export const LATEST = Object.keys(PATCHES).at(-1);
export const PATCH = process.env.POE_PATCH || LATEST;
if (!PATCHES[PATCH]) {
  throw new Error(`unknown patch "${PATCH}" (POE_PATCH); known: ${Object.keys(PATCHES).join(', ')}`);
}
export const PATCH_INFO = PATCHES[PATCH];
export const PATCH_DIR = join(ROOT, 'data/patches', PATCH);
export const BASELINE_DIR = join(ROOT, 'data/patches', PATCH_INFO.baseline);
export const CACHE_DIR = join(ROOT, 'tools/refresh/cache');
export const POE2DB_DIR = join(CACHE_DIR, 'poe2db');
