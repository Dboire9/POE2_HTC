// Refresh data/patches/<patch>/prices.json from poe.ninja's PoE2 economy API.
//
// WHY THIS EXISTS: every "expected cost" the app reports is exact probability math multiplied by this
// sheet, and the optimizer RANKS plans by cost — so wrong *relative* prices change which plan is
// recommended, not merely the total on it. The previous sheet was hand-authored order-of-magnitude
// seed values and had drifted badly: it priced a Chaos Orb at 0.2ex when the market says 33ex, i.e.
// it thought an Exalt was worth 5 Chaos when a Chaos is worth 33 Exalts. Chaos/annul-heavy plans were
// therefore being recommended as cheap while being the dearest route available.
//
// WHY A COMMITTED SNAPSHOT rather than fetching at runtime: poe.ninja sends no CORS header, so a
// browser cannot call it directly, and their docs ask explicitly that "desktop apps and other clients
// should proxy these requests through their own backend rather than calling the endpoints directly
// from end-user machines". Writing a versioned JSON file matches how all other game data in this repo
// works (data lives in data/patches/<patch>/, never in source), needs no backend, cannot fail at
// runtime. Since 2026-12-23 the site also reads the hourly sheet from the `prices` branch, and falls back to this file
// (liveSheet.mjs, docs/engineering-notes.md, "Prices").
//
// Usage: node tools/refresh/prices.mjs [--league "Runes of Aldur"] [--patch <patch>] [--dry-run]
//                                      [--carry-from path/to/prices.json]
//
// With no --league it follows the current temporary challenge league, and between leagues (only
// Standard / Hardcore and their variants listed) it leaves the sheet alone. `--carry-from` is the
// sheet on the bot's own open PR branch, which the workflow passes so the new-league hold can end
// (see `leagueSinceFor`).

import { OMEN_KEYS } from './omenKeys.mjs';
import { priceOmens } from './priceOmens.mjs';
import { ESSENCE_PREFIX, essenceId, nameSlug } from './essenceId.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { omenPageUrl, priceProvenance } from './priceProvenance.mjs';
import {
  DEPTH, JUMP_FACTOR, challengeLeague, depthBlockers, depthIndex, holdJumps, keepPreviousIfThin, leagueAgeHours, leagueSinceFor,
  newLeaguePrevious, nothingMoved, suspectsIn,
} from './priceDepth.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const API = 'https://poe.ninja/poe2/api/economy';
// poe.ninja asks for a descriptive User-Agent identifying the app and a contact.
const UA = 'POE2HTC/0.9.7 (crafting optimizer; +https://github.com/Dboire9/POE2_HTC)';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const DRY = process.argv.includes('--dry-run');
// The default is the patch the site ships, named once in data/shipped-patch.json.
const PATCH = arg('patch', JSON.parse(readFileSync(join(ROOT, 'data/shipped-patch.json'), 'utf8')).patch);

/**
 * Our price key → poe.ninja currency id. Only unambiguous 1:1 mappings live here; anything needing a
 * judgement call is deliberately absent and keeps its existing hand-authored value (see KEEP below).
 */
const CURRENCY = {
  transmute: 'transmute',
  transmute_greater: 'greater-orb-of-transmutation',
  transmute_perfect: 'perfect-orb-of-transmutation',
  augment: 'aug',
  augment_greater: 'greater-orb-of-augmentation',
  augment_perfect: 'perfect-orb-of-augmentation',
  regal: 'regal',
  regal_greater: 'greater-regal-orb',
  regal_perfect: 'perfect-regal-orb',
  alchemy: 'alch',
  chaos: 'chaos',
  chaos_greater: 'greater-chaos-orb',
  chaos_perfect: 'perfect-chaos-orb',
  exalt: 'exalted',
  exalt_greater: 'greater-exalted-orb',
  exalt_perfect: 'perfect-exalted-orb',
  annul: 'annul',
  fracture: 'fracturing-orb',
  vaal: 'vaal',
  divine: 'divine',
};

// Nothing is hand-authored any more except the omen quotes below: desecration is priced by the bone a
// base actually consumes, and essences individually rather than by level. (The old "Orb of Sacrifice"
// lead was wrong — desecration consumes BONES, from the Abyss feed.)

/**
 * A Desecration consumes a BONE, and the item text says which: Gnawed/Preserved/Ancient Jawbone
 * "Desecrates a Rare Weapon or Quiver", Rib "a Rare Armour", Collarbone "a Rare Amulet, Ring or Belt",
 * Cranium "a Rare Jewel". Two grades matter here. PRESERVED is the ordinary bone — Gnawed says "Maximum
 * Item Level: 64" while every desecrated mod in the data is ilvl 65, so it never applies. ANCIENT says
 * "Minimum Modifier Level: 40", which the engine models as a stronger bone (ANCIENT_BONE_FLOOR), keyed
 * `<bone>_ancient` and resolved per base by `pricesForBase`. The engine maps a base to its bone
 * (`desecrationBoneFor`).
 */
const BONES = {
  jawbone: 'preserved-jawbone',
  rib: 'preserved-rib',
  collarbone: 'preserved-collarbone',
  jawbone_ancient: 'ancient-jawbone',
  rib_ancient: 'ancient-rib',
  collarbone_ancient: 'ancient-collarbone',
};

/**
 * Forgemarks (Conquerors of Wraeclast reforging), by MATERIAL and grade → poe.ninja's id in `type=Forgemarks`
 * (found 2026-12-19). Iron fits Weapons and Quivers, Hide Armour and Belts, Gold Amulets and Rings — the
 * engine's `FORGEMARK_BY_CATEGORY` says which base takes which, and `pricesForBase` (cost.ts) turns this
 * block into the flat `forgemark` / `forgemark_greater` / `forgemark_perfect` keys for one base. The feed's
 * Bloodvials, Raw Bloodstone and Sanguar materials are not read: no planner models them (deferred).
 */
const FORGEMARKS = {
  iron: 'crimson-iron', iron_greater: 'sanguine-iron', iron_perfect: 'sovereign-iron',
  hide: 'scarlet-hide', hide_greater: 'incurable-hide', hide_perfect: 'undying-hide',
  gold: 'vermilion-gold', gold_greater: 'auric-gold', gold_perfect: 'eternal-gold',
};

/**
 * Catalysts, by the modifier tag each makes likelier → poe.ninja's id in `type=Breach` (found 2026-12-24). The "Refined"
 * ones there are for Jewels, which no planner crafts. Keyed `catalyst_<tag>` on the sheet (`catalystKey`, cost.ts).
 */
const CATALYSTS = {
  life: 'flesh-catalyst', mana: 'neural-catalyst', defences: 'carapace-catalyst', physical: 'uul-netols-catalyst',
  fire: 'xophs-catalyst', cold: 'tuls-catalyst', lightning: 'eshs-catalyst', chaos: 'chayulas-catalyst',
  attack: 'reaver-catalyst', caster: 'sibilant-catalyst', speed: 'skittering-catalyst', attribute: 'adaptive-catalyst',
  minion: 'necrotic-catalyst',
};

/**
 * **Omens ARE fetched, from `type=Ritual`** (2026-09-02). They were hand-transcribed for months on the
 * belief that poe.ninja does not serve them, and that belief was half right: `type=Omens` really does
 * return byte-identical output to `type=NonsenseXYZ`, and the Omens *page* really is client-rendered
 * with no embedded payload. But omens are RITUAL content in PoE2, and the Ritual feed carries 36 of
 * them — every one this sheet needs, plus Whittling, with volume and a sparkline like any other line.
 * Only the name was wrong. Confirmed against poe2db independently: 11.7 divine there against 11.4.
 *
 * That matters more than a chore removed. Omens are an ADDITIVE surcharge 20-27x the orb they modify,
 * so a stale omen:orb ratio changes which plans the optimizer recommends rather than only what it says
 * they cost — and against the 11-day-old transcription the live feed moved Greater Exaltation by
 * **0.20x** and Sinistral Necromancy by 1.77x.
 *
 * `omenQuotes` survives as a FALLBACK for any omen the feed drops, and is still stored in native units
 * (divine or chaos) and re-converted here, for the reason below.
 *
 * They are stored IN THE UNIT THE MARKET QUOTES THEM IN (divine or chaos) rather than pre-converted to
 * exalts, and re-converted here on every run. That matters: omen prices are sticky in divine/chaos
 * terms while the exalt exchange rate is not, so a pre-converted sheet would silently desync from the
 * currency prices the moment anyone re-ran this script — and since omens are an ADDITIVE surcharge on
 * the orb they modify, a drifted omen:orb ratio changes which plans the optimizer recommends. Storing
 * the quote and converting late keeps the whole sheet on one consistent exchange rate.
 */
/**
 * Verisium-feed lines re-keyed to the ids `priceEssences` looks up.
 *
 * ALLOYS are a Runes of Aldur currency that poe2db files beside the Perfect Essences because they
 * share a mechanic, so `apply_pools.mjs` gives them a PERFECT level in `essences.json` and every craft
 * charges them through `essence:perfect:<modId>`. Their PRICE is not shared: poe.ninja serves them
 * from `type=Verisium` under bare-name ids (`celestial-alloy`), while `essenceId` asks for
 * `perfect-essence-of-celestial-alloy`. That mismatch is why all 272 Alloy mods carried one fabricated
 * price — the level median, 4.331 ex — while the real spread is 3.6 ex to 2,260 ex. A Celestial Alloy
 * craft was costed at 1/522nd of what it takes, and the optimizer RANKS by cost.
 *
 * Re-keying here rather than teaching `essenceId` about Alloys keeps one id function: the lookup and
 * the re-key read the same `nameSlug`, so they cannot drift. A line is taken ONLY when it maps onto an
 * essence we actually ship, which is what keeps the feed's other 11 lines (`liquid-verisium`, the
 * starlit ores, the crests — league material this app does not model) out by construction rather than
 * by a list of names to skip.
 */
function alloyPriceLines(essencesFile, lines) {
  const wanted = new Map(); // feed id -> the id priceEssences will ask for
  for (const e of essencesFile.essences) {
    if (!e.tiers?.PERFECT?.length) continue;
    wanted.set(nameSlug(e.name), essenceId(e.name, 'PERFECT'));
  }
  const out = [];
  for (const l of lines) {
    const id = wanted.get(String(l.id));
    if (id !== undefined) out.push({ ...l, id });
  }
  return out;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? undefined : s[Math.floor(s.length / 2)];
};

/**
 * One price per ESSENCE, keyed `essence:<level>:<modId>` — not one per level.
 *
 * The level ladder simply isn't one: Essence of Abrasion runs Lesser 116ex, Normal 107ex, Greater
 * 0.81ex, Perfect 9.18ex. Averaging that into "what a Greater essence costs" would be a number no
 * essence actually trades at. `essences.json` already maps essence → level → the mods it grants, and
 * inverting it is unambiguous (1288 pairs, no collisions), so each craft can be charged for the
 * essence it would really buy.
 *
 * Not every essence is listed, and — since 2026-09-01 — a listing with no VOLUME behind it counts as
 * not listed either. A quote at under `DEPTH.minEssenceUnits` trades a day is one person's asking
 * price, not a market: on the day this was added, `essence-of-command` was quoting a price up
 * **16,567% in a week on literally zero units traded**, and the old code took it at face value. Since
 * the optimizer ranks plans BY cost, that does not merely misreport a total — it changes which route
 * is recommended for every craft naming that essence's mods.
 *
 * Both cases FALL BACK the same way, in order: the same essence's other levels (its identity matters
 * more than its level), then that level's median across essences. Every fallback is reported, so the
 * sheet's `caveat` keeps telling the user which prices are inferred rather than observed — which is
 * why routing untraded quotes here is better than either trusting them or blocking the refresh: the
 * honesty machinery already exists and this simply feeds it the truth.
 */
/**
 * An Alloy, by the only signal the essences file carries: its name. A real essence entry is named for
 * its effect ("Abrasion", "Battle") and its tier renders as "Perfect Essence of Abrasion"; an Alloy is
 * named outright ("Celestial Alloy"), which is what `apply_pools.mjs` stores and what the game calls
 * it. `alloyPriceLines` cannot answer this — it maps EVERY perfect essence to a Verisium slug and
 * keeps whatever the feed happened to list, so it identifies the alloys that TRADED, not the alloys.
 */
const isAlloy = (name) => / Alloy$/.test(name);

function priceEssences(essencesFile, lines, exalt, alloyIds = new Set(), prevPrices = {}) {
  const unitsOf = (l) => (l.primaryValue ? (l.volumePrimaryValue ?? 0) / l.primaryValue : 0);
  const untraded = lines.filter((l) => unitsOf(l) < DEPTH.minEssenceUnits);
  const live = new Map(lines.filter((l) => unitsOf(l) >= DEPTH.minEssenceUnits)
    .map((l) => [l.id, l.primaryValue / exalt]));
  const byEssence = new Map();   // name -> [price…] across its listed levels
  const byLevel = new Map();     // level -> [price…] across essences
  for (const e of essencesFile.essences) {
    for (const level of Object.keys(ESSENCE_PREFIX)) {
      const id = essenceId(e.name, level);
      const v = live.get(id);
      if (v === undefined) continue;
      if (!byEssence.has(e.name)) byEssence.set(e.name, []);
      byEssence.get(e.name).push(v);
      // An ALLOY is priced exactly and never needs a fallback, so the only question is whether it
      // should SHAPE one — and it should not. `byLevel`'s median becomes the flat `perfect_essence`
      // key, which is what an unknown Perfect Essence is charged, and an Alloy is not one: they are a
      // separate currency off a separate feed, spanning 3.6 to 2,260 ex against the essences' own
      // spread. Letting them in would drag the fallback for every essence that genuinely needs it.
      if (alloyIds.has(id)) continue;
      if (!byLevel.has(level)) byLevel.set(level, []);
      byLevel.get(level).push(v);
    }
  }

  const prices = {};
  const inferred = [];
  for (const e of essencesFile.essences) {
    for (const [level, mods] of Object.entries(e.tiers ?? {})) {
      // A level with no mods grants nothing, so it yields no price key — counting it as "inferred"
      // would inflate the caveat with entries that don't exist.
      if (!mods || mods.length === 0) continue;
      const exact = live.get(essenceId(e.name, level));
      // An ALLOY exists at one level, so `byEssence` is empty for it and the chain fell straight
      // through to `byLevel` — the median of every unrelated perfect essence. That is a fabricated
      // number for a currency whose real spread is 3.6 to 2,261 ex, and it is the collapse commit
      // 700ff5d existed to end: on the Forbidden Rites feed all 272 alloy mods landed on one value
      // again, because only 2 of 6 Verisium lines had traded three days into the league.
      //
      // Its own last price is stale, but it is REAL and it preserves the ORDERING between alloys,
      // which is what the optimizer consumes — it ranks plans by cost. Same judgement the omen path
      // already makes in keeping a stored quote over a too-thin line. Regular essences are untouched:
      // their same-essence median is a sound inference and still takes precedence.
      const carried = isAlloy(e.name)
        ? prevPrices[`essence:${level.toLowerCase()}:${mods[0]}`]
        : undefined;
      const value = exact
        ?? median(byEssence.get(e.name) ?? [])
        ?? carried
        ?? median(byLevel.get(level) ?? []);
      if (value === undefined) continue; // nothing to go on at all; leave the key absent
      if (exact === undefined) inferred.push(`${level} ${e.name}${carried !== undefined && exact === undefined ? ' (kept its previous price)' : ''}`);
      for (const modId of mods) prices[`essence:${level.toLowerCase()}:${modId}`] = Number(value.toPrecision(4));
    }
  }
  // Per-LEVEL medians as well: `stepCost` falls back to these when a specific essence has no entry.
  // Leaving the old hand-authored values would reintroduce an unsourced number, and dropping them
  // would make an unknown essence cost 0 — which reads as free and would dominate every frontier.
  const LEGACY_KEY = { LESSER: 'essence_lesser', NORMAL: 'essence', GREATER: 'essence_greater', PERFECT: 'perfect_essence' };
  for (const [level, key] of Object.entries(LEGACY_KEY)) {
    const m = median(byLevel.get(level) ?? []);
    if (m !== undefined) prices[key] = Number(m.toPrecision(4));
  }
  return { prices, inferred, untraded: untraded.length };
}

/** A price is a number above zero. A line without one is not listed, so the rules for a missing line apply:
 *  a 0 written to the sheet would read as free, and a null as no price at all (2026-12-22). */
const listed = (l) => Number.isFinite(l?.primaryValue) && l.primaryValue > 0;

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const body = await res.json();
  return Array.isArray(body?.lines) ? { ...body, lines: body.lines.filter(listed) } : body;
}

async function main() {
  const leagues = await getJson(`${API}/leagues`);
  // The first entry is the current temporary challenge league, which is the economy people actually
  // craft in; Standard prices are a different (and much thinner) market.
  //
  // BETWEEN LEAGUES there is none: /leagues then lists only Standard, Hardcore and their variants, and
  // following leagues[0] meant pricing the sheet from Standard (2026-12-08 on, PR #91). The sheet is
  // left as it is and the run exits 0 with no PR. An explicit `--league` still prices whatever it names.
  const explicit = arg('league', undefined);
  const league = explicit ?? challengeLeague(leagues);
  console.log(`leagues listed: ${leagues.map((l) => l.id).join(', ')}`);
  if (!league) {
    if (!leagues.length) throw new Error('could not determine a league');
    console.log('between leagues: no challenge league, sheet unchanged');
    return;
  }
  console.log(`league: ${league}`);

  const cur = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Currency`);
  const lines = new Map(cur.lines.map((l) => [l.id, l]));
  const curDepth = depthIndex(cur.lines);

  // Everything is quoted against the exchange's "primary" currency (divine); we store
  // exalt-equivalents, so divide through by the Exalted Orb's own primary value.
  const exalt = lines.get('exalted')?.primaryValue;
  // A league that is LISTED before it has launched has an empty market. When the sheet is not on it
  // yet, that is "not open", not a broken feed: leave the sheet alone. If the sheet is already on this
  // league, or the league was named explicitly, an empty feed is a failure and says so below.
  const file = join(ROOT, `data/patches/${PATCH}/prices.json`);
  const prev = JSON.parse(readFileSync(file, 'utf8'));
  if (!exalt && !explicit && cur.lines.length === 0 && prev.league !== league) {
    console.log(`league ${league} is listed but its market is empty (not launched yet): sheet unchanged`);
    return;
  }
  if (!exalt) throw new Error('no Exalted Orb in the feed — cannot compute exalt-equivalents');

  const prices = { ...prev.prices };

  // When this sheet first saw the league, which is how `leagueHoldHours` knows its age: an ISO
  // timestamp, or the date-only value an older sheet holds. Main's own record wins; failing that, the
  // sheet on the bot's open PR branch (`--carry-from`), because a held PR never reaches main and the
  // clock would otherwise restart on every hourly run (`leagueSinceFor`).
  const now = new Date();
  let carry;
  const carryPath = arg('carry-from', undefined);
  if (carryPath) {
    try { carry = JSON.parse(readFileSync(carryPath, 'utf8')); } catch { console.log(`  (no usable sheet at --carry-from ${carryPath}; first sight starts now)`); }
  }
  const leagueSince = leagueSinceFor({ league, prev, carry, now: now.toISOString() });
  const today = now.toISOString().slice(0, 10);

  // Thin-and-moving is decided BEFORE a price is taken, so a quote with no market behind it never
  // reaches the sheet: that key keeps its previous price instead (`keepPreviousIfThin`).
  const curThin = suspectsIn(curDepth, Object.entries(CURRENCY), 'currency');
  // A new league: the last sheet is the old league's economy, so nothing may fall back to it.
  const newLeague = prev.league !== league;
  const missing = [];
  const curFresh = {};
  for (const [key, id] of Object.entries(CURRENCY)) {
    const line = lines.get(id);
    // Not listed yet on a new league (the Perfect orbs, 2026-12-12): UNAVAILABLE, not the old league's
    // price — which there was 5-50x off. Within a league a missing line keeps its last price as before.
    if (!line) { missing.push(`${key} (${id})`); if (newLeague) delete prices[key]; continue; }
    curFresh[key] = Number((line.primaryValue / exalt).toPrecision(4));
  }
  // A thin line keeps its previous price — but on the first run of a NEW league "previous" is the old
  // league's economy, often 5-50x off, so there it takes the new league's thin quote instead (the
  // maintainer's ruling, 2026-12-11). Such lines are listed as taken-thin, and the quarter-thin blocker
  // still holds a feed that is thin across the board.
  const curTaken = keepPreviousIfThin(curFresh, newLeaguePrevious(prev.prices, newLeague), new Set(curThin.map((x) => x.name)));
  let changed = 0;   // CURRENCY-map moves only; `totalMoved` below counts the whole sheet.
  for (const [key, value] of Object.entries(curTaken.prices)) {
    if (prices[key] !== value) {
      const before = prices[key];
      const factor = before ? (value / before) : Infinity;
      console.log(`  ${key.padEnd(20)} ${String(before).padStart(9)} -> ${String(value).padEnd(9)} (x${factor.toFixed(1)})`);
      changed++;
    }
    prices[key] = value;
  }
  if (missing.length) console.warn(`  WARNING not found in feed: ${missing.join(', ')}`);

  // ── Desecration: priced by the BONE the base consumes, not one flat number ──
  const abyss = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Abyss`);
  const abyssLines = new Map(abyss.lines.map((l) => [l.id, l.primaryValue / exalt]));
  const boneDepth = depthIndex(abyss.lines);
  const boneThin = suspectsIn(boneDepth, Object.entries(BONES), 'bone');
  const boneFresh = {};
  console.log('\ndesecration bones (Preserved and Ancient — Gnawed caps at item level 64, and every desecrated mod is ilvl 65):');
  for (const [bone, id] of Object.entries(BONES)) {
    const v = abyssLines.get(id);
    if (v === undefined) { console.warn(`  WARNING no ${id} in the Abyss feed`); continue; }
    boneFresh[bone] = Number(v.toPrecision(4));
  }
  // Same rule as the currency above; a bone's previous price lives in `bones`, not `prices`.
  const boneTaken = keepPreviousIfThin(boneFresh, newLeaguePrevious(prev.bones, newLeague), new Set(boneThin.map((x) => x.name)));
  const bones = boneTaken.prices;
  for (const [bone, v] of Object.entries(bones)) {
    console.log(`  ${bone.padEnd(12)} ${String(v).padStart(9)}   (${BONES[bone]})`);
  }
  // ── Forgemarks: by material and grade, from their own feed ──
  // A thin Forgemark keeps its previous price like a bone, but is NOT one of the depth gate's blockers: a
  // league material can trade thinly for days, and the hourly refresh of every other price must not wait on
  // it. Reported below with the other kept/taken thin quotes. A feed that fails, or lists nothing, leaves the
  // block as it was; on a new league that block is the old economy's, so there it is dropped (UNAVAILABLE).
  let forgemarks = newLeaguePrevious(prev.forgemarks, newLeague) ?? {};
  let forgemarkTaken = { prices: forgemarks, kept: [], unbacked: [] };
  let forgemarkFresh = {};
  try {
    const fmFeed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Forgemarks`);
    if (fmFeed.lines.length === 0) throw new Error('it lists nothing');
    const fmLines = new Map(fmFeed.lines.map((l) => [l.id, l.primaryValue / exalt]));
    const fmThin = suspectsIn(depthIndex(fmFeed.lines), Object.entries(FORGEMARKS), 'forgemark');
    console.log('\nforgemarks (Iron: weapons and quivers; Hide: armour and belts; Gold: amulets and rings):');
    for (const [key, id] of Object.entries(FORGEMARKS)) {
      const v = fmLines.get(id);
      if (v === undefined) { console.warn(`  WARNING no ${id} in the Forgemarks feed`); continue; }
      forgemarkFresh[key] = Number(v.toPrecision(4));
    }
    forgemarkTaken = keepPreviousIfThin(forgemarkFresh, newLeaguePrevious(prev.forgemarks, newLeague), new Set(fmThin.map((x) => x.name)));
    forgemarks = forgemarkTaken.prices;
    for (const [key, v] of Object.entries(forgemarks)) console.log(`  ${key.padEnd(14)} ${String(v).padStart(9)}   (${FORGEMARKS[key]})`);
  } catch (e) {
    console.warn(`  WARNING the Forgemarks feed failed (${e instanceof Error ? e.message : e}); keeping the previous block`);
  }
  // ── Catalysts: from the Breach feed ──
  // Like a Forgemark: a thin one keeps its previous price and never holds up the rest, and a feed that fails leaves the
  // keys as they were. On a new league those are the old economy's, so there they go (UNAVAILABLE).
  const catalystKeys = Object.keys(CATALYSTS).map((tag) => `catalyst_${tag}`);
  const catalystPrev = newLeaguePrevious(Object.fromEntries(catalystKeys.filter((k) => prev.prices[k] !== undefined).map((k) => [k, prev.prices[k]])), newLeague) ?? {};
  let catalystTaken = { prices: catalystPrev, kept: [], unbacked: [] };
  const catalystFresh = {};
  try {
    const feed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Breach`);
    if (feed.lines.length === 0) throw new Error('it lists nothing');
    const byId = new Map(feed.lines.map((l) => [l.id, l.primaryValue / exalt]));
    const wanted = Object.entries(CATALYSTS).map(([tag, id]) => [`catalyst_${tag}`, id]);
    for (const [key, id] of wanted) {
      const v = byId.get(id);
      if (v === undefined) { console.warn(`  WARNING no ${id} in the Breach feed`); continue; }
      catalystFresh[key] = Number(v.toPrecision(4));
    }
    const thinOnes = suspectsIn(depthIndex(feed.lines), wanted, 'catalyst');
    catalystTaken = keepPreviousIfThin(catalystFresh, catalystPrev, new Set(thinOnes.map((x) => x.name)));
    // One the feed has dropped keeps its last price within a league, as a currency does.
    catalystTaken = { ...catalystTaken, prices: { ...catalystPrev, ...catalystTaken.prices } };
  } catch (e) {
    console.warn(`  WARNING the Breach feed failed (${e instanceof Error ? e.message : e}); keeping the previous catalyst prices`);
  }
  for (const k of catalystKeys) delete prices[k];
  Object.assign(prices, catalystTaken.prices);
  console.log(`\ncatalysts: ${Object.keys(catalystTaken.prices).length} of ${catalystKeys.length} priced from type=Breach`);

  // The grade choice only holds while every desecrated mod is ilvl 65; say so if that changes.
  const modsFile = JSON.parse(readFileSync(join(ROOT, `data/patches/${PATCH}/mods.json`), 'utf8'));
  const modList = Array.isArray(modsFile) ? modsFile : (modsFile.mods ?? Object.values(modsFile).find(Array.isArray));
  const desIlvls = new Set(modList.filter((m) => m.source === 'desecrated').flatMap((m) => m.tiers.map((x) => x.ilvl)));
  if (desIlvls.size !== 1) {
    console.warn(`  WARNING desecrated mods span ilvls ${[...desIlvls].join(', ')} — the single Preserved grade may no longer cover them all.`);
  }

  // ── Essences: one price per ESSENCE, not per level ──
  const essFeed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Essences`);
  const essencesFile = JSON.parse(readFileSync(join(ROOT, `data/patches/${PATCH}/essences.json`), 'utf8'));
  // ALLOYS ride in on the same call, from their own feed. `type=Verisium` is a real endpoint, not a
  // guess: an invalid `type` returns byte-identical output to a valid one (see the omens note above),
  // and `Verisium` differs from that baseline while `Alloys`, `Alloy` and `Expedition2` do not.
  const verFeed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Verisium`);
  const alloyLines = alloyPriceLines(essencesFile, verFeed.lines);
  const alloyIds = new Set(alloyLines.map((l) => l.id));
  console.log(`  alloys: ${alloyLines.length} of ${verFeed.lines.length} Verisium lines matched an essence we ship`);
  const { prices: essencePrices, inferred, untraded } =
    priceEssences(essencesFile, [...essFeed.lines, ...alloyLines], exalt, alloyIds, prev.prices);
  // NEVER DELETE A PRICE YOU CANNOT REPLACE. The essence keys are rebuilt wholesale each run, which
  // is right while the feed lists essences and catastrophic the week it does not: `stepCost` reads
  // `prices.currency[key] ?? 0`, so a deleted key is a FREE essence, and a free anything dominates
  // every frontier it can reach. On a fresh league nothing is traded for the first days, and this is
  // the one part of the sheet that could go to zero rather than merely stale — the currency loop
  // already keeps the previous value by starting from `{...prev.prices}` and skipping a missing line.
  // Verified reachable before fixing: an essence sheet stripped of its keys prices a Greater Essence
  // and a Perfect Essence at 0.
  const essenceBefore = Object.fromEntries(
    Object.entries(prices).filter(([k]) => k.startsWith('essence')),
  );
  for (const key of Object.keys(prices)) if (key.startsWith('essence')) delete prices[key];
  Object.assign(prices, essencePrices);
  const restored = [];
  // A key for a base the patch no longer has (1.0.0 split `Shields_*` into three new classes) can never be
  // read, so keeping it forever would only litter the sheet: it is dropped, not restored.
  const baseIds = new Set((JSON.parse(readFileSync(join(ROOT, `data/patches/${PATCH}/base_items.json`), 'utf8')).items ?? []).map((b) => b.id));
  for (const [k, v] of Object.entries(essenceBefore)) {
    const base = /^essence:[^:]+:([^/]+)\//.exec(k)?.[1];
    if (base && baseIds.size > 0 && !baseIds.has(base)) continue;
    if (prices[k] === undefined) { prices[k] = v; restored.push(k); }
  }
  // `desecrationBoneFor` treats an unmapped category as armour, so the flat fallback key mirrors the
  // rib price rather than keeping the old 0.5 guess.
  // A bone the feed did not list is UNAVAILABLE, never the last sheet's price: on a new league that
  // price is the old economy's (2026-12-12, the Ancient bones were not yet traded and the flat key kept
  // Forbidden Rites' 1,040 ex).
  if (bones.rib !== undefined) prices.desecrate = bones.rib; else delete prices.desecrate;
  if (bones.rib_ancient !== undefined) prices.desecrate_ancient = bones.rib_ancient; else delete prices.desecrate_ancient;
  console.log(`\nessences: ${Object.keys(essencePrices).length} (level, mod) prices from ${essFeed.lines.length} live lines`);
  if (untraded) {
    console.log(`  ${untraded} of ${essFeed.lines.length} listed lines moved under ${DEPTH.minEssenceUnits} unit(s)/day and were IGNORED as quotes rather than markets.`);
  }
  if (inferred.length) {
    console.log(`  ${inferred.length} not traded, inferred from the same essence's other levels: ${inferred.slice(0, 6).join(', ')}${inferred.length > 6 ? ', …' : ''}`);
  }
  if (restored.length) {
    console.warn(`  WARNING ${restored.length} essence key(s) had no live price and KEPT their previous value rather than being dropped to 0: ${restored.slice(0, 5).join(', ')}${restored.length > 5 ? ', …' : ''}`);
  }

  // Omens come from the RITUAL feed — that is where poe.ninja files them. See priceOmens.
  const rates = { exalt: 1, chaos: lines.get('chaos').primaryValue / exalt, divine: lines.get('divine').primaryValue / exalt };
  // RUNES, for the Aldur conversion route. An Aldur rune converts every "gain as extra <element>"
  // modifier on an item to its own element, which is how a player stacks a modifier the family rules
  // otherwise allow only once (see runeConvert.ts). It is SOCKETED rather than spent, so the price is
  // not the whole cost — but it has to be on the sheet regardless, because `stepCost` reads
  // `prices.currency[key] ?? 0` and an absent key would make the route FREE and let it dominate every
  // frontier it can reach.
  //
  // Kept under a `rune:` prefix rather than bare, so a rune can never collide with a currency name,
  // and written from the feed's own ids so no transcription sits between the two.
  //
  // The list is every rune `packages/engine/src/runes.ts` models — the Aldur four plus the Ancient
  // Runes that change a craft's rules. It is spelt out here rather than imported because this script
  // runs under plain `node`, which cannot load a TypeScript module; `runes.test.ts` reads this file and
  // fails if the two ever disagree, so the duplication cannot drift.
  const MODELLED_RUNES = new Set([
    'astrids-creativity', 'serles-triumph', 'thruds-might', 'uhtreds-sidereus', 'kolrs-hunt',
    'katlas-gloom', 'voranas-carnage', 'medveds-tending',
    'passion-of-aldur', 'ire-of-aldur', 'breath-of-aldur', 'betrayal-of-aldur',
  ]);
  const runeFeed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Runes`);
  let runesPriced = 0;
  for (const line of runeFeed.lines ?? []) {
    if (!MODELLED_RUNES.has(line.id ?? '')) continue;
    const v = line.primaryValue;
    if (typeof v !== 'number' || !(v > 0)) continue;
    prices[`rune:${line.id}`] = Number((v / exalt).toPrecision(4));
    runesPriced++;
  }
  console.log(`  runes: ${runesPriced} modelled rune(s) priced of ${(runeFeed.lines ?? []).length} lines`);

  const ritualFeed = await getJson(`${API}/exchange/current/overview?league=${encodeURIComponent(league)}&type=Ritual`);
  const { omens, fallback, kept: keptOmens, thin } = priceOmens(ritualFeed.lines, {
    quotes: prev.omenQuotes, previous: newLeaguePrevious(prev.omens, newLeague), exalt, rates, newLeague,
  });
  console.log(`\nomens (1 chaos = ${rates.chaos.toFixed(2)}ex, 1 divine = ${rates.divine.toFixed(2)}ex):`);
  console.log(`  ${Object.keys(omens).length - fallback.length - keptOmens.length} of ${Object.keys(omens).length} priced live from type=Ritual (${ritualFeed.lines.length} lines).`);
  if (thin.length) console.log(`  too thin to trust: ${thin.join(', ')}`);
  if (keptOmens.length) console.log(`  kept the previous price: ${keptOmens.join(', ')}`);
  const absent = OMEN_KEYS.filter((k) => omens[k] === undefined);
  if (absent.length) console.warn(`  WARNING no price at all (neither feed nor quote): ${absent.join(', ')}`);
  for (const [id, value] of Object.entries(omens)) {
    const before = prev.omens?.[id];
    if (before !== value) console.log(`  ${id.padEnd(32)} ${String(before).padStart(9)} -> ${String(value).padEnd(9)} (x${(value / before).toFixed(1)})`);
  }
  // The quotes now only matter for omens the FEED could not price (too thin, or absent), so the
  // staleness warning is scoped to those rather than fired unconditionally. Fired unconditionally it
  // would nag about a transcription nothing reads.
  // ── Market depth: which of these prices has a market behind it? ──────────────────────────────
  const essDepth = depthIndex(essFeed.lines);
  const hard = [...curThin, ...boneThin];
  const essSus = suspectsIn(essDepth, essFeed.lines.map((l) => [l.id, l.id]), 'essence');
  // The essence BLOCK counts every line that moved, thin or not: a feed-level event moves deep lines
  // too, and it is the share that distinguishes "one listing" from "something happened".
  const essMoved = essFeed.lines.filter((l) => Math.abs(l.sparkline?.totalChange ?? 0) >= DEPTH.spikePct);
  const essShare = essFeed.lines.length ? essMoved.length / essFeed.lines.length : 0;
  const show = (x) => `  ${x.label.padEnd(8)} ${x.name.padEnd(34)} ${String(Math.round(x.units)).padStart(7)} units/day  7d ${String(x.chg).padStart(9)}%`;

  console.log(`\nmarket depth (units traded per day = volume / unit price; "thin" is under ${DEPTH.minUnits}):`);
  if (hard.length === 0) {
    console.log('  every currency and bone the sheet uses is backed by a real market.');
  } else {
    for (const x of hard.sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg))) console.log(show(x));
  }
  console.log(`  essences: ${essSus.length} of ${essFeed.lines.length} lines thin AND moving; ${essMoved.length} moving at all (${(essShare * 100).toFixed(0)}%).`);
  for (const x of essSus.sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg)).slice(0, 8)) console.log(show(x));
  if (essSus.length > 8) console.log(`  … and ${essSus.length - 8} more.`);

  // What the thin lines above were priced at. They are decided before anything is written (see the
  // currency loop), so this only reports: a market having a bad week keeps last week's price, as a
  // too-thin omen keeps its stored quote.
  const thinKept = [
    ...curTaken.kept.map((k) => `${k} (${curFresh[k]} quoted, kept ${prices[k]})`),
    ...boneTaken.kept.map((k) => `${k} (${boneFresh[k]} quoted, kept ${bones[k]})`),
    ...forgemarkTaken.kept.map((k) => `forgemark ${k} (${forgemarkFresh[k]} quoted, kept ${forgemarks[k]})`),
    ...catalystTaken.kept.map((k) => `${k} (${catalystFresh[k]} quoted, kept ${catalystTaken.prices[k]})`),
  ];
  if (thinKept.length) console.warn(`  WARNING too thin to trust, kept the previous price: ${thinKept.join(', ')}`);
  const thinTaken = [...curTaken.unbacked, ...boneTaken.unbacked, ...forgemarkTaken.unbacked.map((k) => `forgemark ${k}`), ...catalystTaken.unbacked];
  if (thinTaken.length) console.warn(`  WARNING too thin to trust but no previous price to keep, took the thin quote: ${thinTaken.join(', ')}`);

  // The gate the CI workflow reads. See DEPTH (priceDepth.mjs) for what holds the PR and what does
  // not; an essence key restored above is reported and does not.
  const ageHours = leagueAgeHours(leagueSince, now.getTime());
  const blockers = depthBlockers({
    prevLeague: prev.league,
    league,
    leagueSince,
    leagueAgeHours: ageHours,
    thinCount: hard.length,
    thinTotal: Object.keys(CURRENCY).length + Object.keys(BONES).length,
    essShare,
  });
  // A jump over ×10 waits one refresh for a second quote that agrees (holdJumps). Not on a new league, whose
  // every price is a jump from the old economy's.
  const jumps = newLeague
    ? { sections: { prices, bones, forgemarks, omens }, pending: {}, held: [], confirmed: [] }
    : holdJumps({ prices, bones, forgemarks, omens }, prev, prev.pendingJumps);
  Object.assign(prices, jumps.sections.prices);
  Object.assign(bones, jumps.sections.bones);
  Object.assign(forgemarks, jumps.sections.forgemarks);
  Object.assign(omens, jumps.sections.omens);
  if (jumps.held.length) console.warn(`  WARNING moved over x${JUMP_FACTOR} since the last sheet, kept the previous price until the next refresh agrees: ${jumps.held.slice(0, 8).join(', ')}${jumps.held.length > 8 ? `, … (${jumps.held.length})` : ''}`);
  if (jumps.confirmed.length) console.log(`  a second refresh confirmed ${jumps.confirmed.length} jump(s) over x${JUMP_FACTOR}: ${jumps.confirmed.slice(0, 8).join(', ')}`);

  // The headline count, over the WHOLE sheet rather than the CURRENCY map. `changed` counts only the
  // orb loop, and the essence keys are deleted and rebuilt wholesale — so a run that rewrote 1,311
  // keys, 561 of them by more than 2x, was reporting "18 price(s) changed". That number is the first
  // line of a pull request this job now merges by itself, so it has to describe the whole diff.
  const movedKeys = Object.keys({ ...prev.prices, ...prices })
    .filter((k) => prev.prices[k] !== prices[k]);
  const bigMoves = movedKeys.filter((k) => {
    const a = prev.prices[k]; const b = prices[k];
    return a && b && (b / a > 2 || b / a < 0.5);
  });
  const summary = `${movedKeys.length} price key(s) changed, ${bigMoves.length} by more than 2x`
    + ` (${changed} of them in the currency table)`;

  console.log(blockers.length === 0
    ? '\nDEPTH-VERDICT: clean'
    : `\nDEPTH-VERDICT: review — ${blockers.join('; ')}`);

  const ageDays = Math.round((Date.now() - Date.parse(prev.omenQuotesAsOf)) / 86_400_000);
  const staleness = fallback.length === 0
    ? `  no omen needed a stored quote; the ${ageDays}-day-old omenQuotes were not consulted.`
    : ageDays > 30
      // The page of the league being priced: the stored source names the league it was copied from.
      ? `  WARNING omenQuotes are ${ageDays} days old and ${fallback.length} omen(s) still fall back to them (${fallback.join(', ')}) — re-transcribe from ${omenPageUrl(league)}`
      : `  ${fallback.length} omen(s) fell back to the ${ageDays}-day-old quotes: ${fallback.join(', ')}.`;
  console.log(staleness);

  const out = {
    ...prev,
    prices,
    bones,
    forgemarks,
    omens,
    pendingJumps: jumps.held.length > 0 ? jumps.pending : undefined,
    // Provenance drives the UI's honesty label (see PriceBasisNote): `estimated` stays TRUE because
    // the desecration and essence entries are still hand-authored guesses, even though currency and
    // omens are now observed. `caveat` says which is which, so the label can't overclaim in EITHER
    // direction — neither "all guesses" nor "all live".
    generated: prev.generated,
    updated: today,
    // The app says how old the prices are to the hour, for a player whose market has moved since.
    updatedAt: now.toISOString(),
    league,
    leagueSince,
    // Names every feed this sheet is built from, because `PriceBasisNote` shows it to players. It
    // claimed omens were "hand-transcribed from the Omens page (no API serves them)" for weeks after
    // that stopped being true — they come from `type=Ritual`, with the transcription kept only as a
    // fallback for a quote too thin to trust. Alloys join it now, from `type=Verisium`.
    source: `Live poe.ninja PoE2 economy (${league}), in exalt-equivalents: currency and desecration `
      + `bones from the API, essences priced individually, Alloys from the Verisium feed, Forgemarks from `
      + `the Forgemarks feed, omens from `
      + `the Ritual feed (one too thinly traded keeps its previous price, or a saved quote) `
      + `— see tools/refresh/prices.mjs.`,
    // Every price not observed today is named — the essences inferred AND the omens priced from the stored
    // quotes (priceProvenance.mjs). Set outright, never inherited through `...prev`: a sheet that no
    // longer needs a caveat must not keep yesterday's.
    ...priceProvenance({ inferredEssences: inferred.length, fallbackOmens: fallback, keptOmens, omenQuotesAsOf: prev.omenQuotesAsOf }),
    ...(inferred.length === 0 && fallback.length === 0 && keptOmens.length === 0 ? { caveat: undefined } : {}),
    unit: 'exalt-equivalent',
  };

  if (DRY) {
    console.log(`\n--dry-run: ${summary}; not writing.`);
    return;
  }
  // An hourly run that finds nothing moved must leave the file byte-identical, or the time of the run
  // alone would open a PR every hour. The workflow's `git diff --quiet` is then the whole test.
  if (nothingMoved(out, prev)) {
    console.log(`\nno price moved: ${summary}; sheet unchanged.`);
    return;
  }
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`\nwrote ${file} — ${summary}.`);
}

main().catch((e) => { console.error(String(e)); process.exit(1); });
