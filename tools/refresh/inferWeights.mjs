// INFERRED WEIGHTS — the rules behind tools/refresh/infer_weights.mjs, as pure functions.
//
// WHY. poe2db had not finished 1.0.0 when the data was generated (2026-12-13): some classes and some
// rewritten mods read weight 1 on every tier (`weightsPlaceholder`, set by apply_weights.mjs). A tier at
// weight 1 beside real tiers in the thousands is not data, it is a gap. The maintainer decided
// (2026-12-13): INFER every placeholder, MARK it as estimated, and let poe2db's real weight replace it
// by itself when it appears. This module is the inference; the marks it leaves are
//
//   tier.weightSource     only on a tier whose weight was not read from poe2db: where it came from
//   mod.weightsAssumed    true when any tier of the mod carries a weightSource
//   base.weightsAssumed   true when any mod in the base's pools does — the granularity the app needs,
//                         because every add's odds depend on the WHOLE pool's total weight
//
// `weightsPlaceholder` (apply_weights.mjs) keeps its meaning — "poe2db had no real weight here" — and is
// left in place; `weightsAssumed` says what WE then shipped.
//
// REAL WEIGHTS ALWAYS WIN. Only tiers that apply_weights marked as placeholders are looked at. Every
// run starts by clearing every mark this step ever wrote, and apply_weights.mjs re-derives the
// placeholder flags from the poe2db pages as they are NOW, so a page that gains real weights loses its
// flag, is not touched here, and its inferred tags and base flag disappear on the next run.
//
// The rules, applied in this order, each recorded per tier as a source tag:
//
//  1. `inferred:0.5.0-same-base`  a REWRITTEN mod on an existing base takes the weight its 0.5.0
//     counterpart had on the same base: same side (prefix/suffix) and same exclusion family, text
//     as the tie-break when a family holds several mods. Tier by tier by item level; where the ladder
//     moved, the nearest 0.5.0 tier AT OR BELOW the item level (counted in the report). A mod whose
//     counterpart carried weight 1 on every tier is CONFIRMED, not inferred: poe2db's 1 is then the
//     same number 0.5.0 had, so nothing is tagged (its flag is cleared; the weight is unchanged).
//  2. `inferred:other-weapons`    a NEW weapon class (1.0.0 Swords and Daggers) takes the weight of the
//     same mod (same stat ids, or the same text when a side has no stat ids) at the same tier item
//     level on the other weapon classes that have REAL weights — 1.0.0 first, 0.5.0 as the fallback
//     (`inferred:other-weapons-0.5.0`). The closest analogues are tried first (WEAPON_ANALOGUES) and the
//     first group with any value decides: unanimous gives that weight, otherwise the median (rounded),
//     with the spread kept in the report.
//  3. `inferred:0.5.0-shield`     a shield class that replaced a 0.5.0 one (patch.mjs `renamedBases`:
//     Tower Shields / Targes / Crest Shields) takes the weights of its 0.5.0 counterpart, the same
//     matching as rule 1. A shield class whose poe2db page has NO desecrated or essence pools at all
//     (Crest Shields, 2026-12-13) also gets those pools from its 0.5.0 counterpart — each mod kept only
//     where the 1.0.0 structure has it (see `buildMissingPools`).
//  4. `placeholder:no-counterpart` nothing above applies: the tier keeps poe2db's weight 1 and is flagged
//     (`unmatched: 'keep'`, the default) or the mod leaves the pool (`unmatched: 'exclude'`). KEEP is
//     the default because excluding a mod makes a pasted item that carries it unresolvable, and
//     the item is what the player actually has; the flag says the odds are not real either way.

/** Closest analogues first. A new class takes the first group that has a real weight for the mod. */
const ONE_HAND = ['OneHand_Maces', 'Spears'];
const TWO_HAND = ['TwoHand_Maces', 'Quarterstaves'];
const RANGED = ['Bows', 'Crossbows'];
const CASTER = ['Wands', 'Staves', 'Sceptres', 'Foci'];
export const WEAPON_ANALOGUES = {
  // One-handed melee first (the one-hand mace and the spear are the nearest attack weapons held in one
  // hand), then two-handed melee, then the bows, and the caster weapons last — they matter only for
  // the stat a melee weapon shares with them (a Dagger's +Intelligence).
  OneHand_Swords: [ONE_HAND, TWO_HAND, RANGED, CASTER],
  Daggers: [ONE_HAND, TWO_HAND, RANGED, CASTER],
  // Two-handed melee first for the two-hand sword.
  TwoHand_Swords: [TWO_HAND, ONE_HAND, RANGED, CASTER],
};

export const SOURCE = {
  sameBase: 'inferred:0.5.0-same-base',
  weapons: 'inferred:other-weapons',
  weapons050: 'inferred:other-weapons-0.5.0',
  weaponsChained: 'inferred:other-weapons-inferred',
  otherSide: 'inferred:0.5.0-other-side',
  shield: 'inferred:0.5.0-shield',
  none: 'placeholder:no-counterpart',
};

const poolIds = (pool) => [...(pool?.prefixes ?? []), ...(pool?.suffixes ?? [])];
const statKey = (mod) => [...(mod.tiers[0]?.stats ?? [])].sort().join('|');

/** The median of a list of numbers, rounded to an integer (weights are whole numbers). */
export function median(values) {
  const v = [...values].sort((a, b) => a - b);
  const n = v.length;
  return n % 2 ? v[(n - 1) / 2] : Math.round((v[n / 2 - 1] + v[n / 2]) / 2);
}

/** Item-level match: the tier AT `ilvl`, else the nearest tier BELOW it, else null. */
function matchTier(tiers, ilvl) {
  let exact = null; let below = null;
  for (const t of tiers) {
    if (t.ilvl === ilvl) exact = t;
    else if (t.ilvl < ilvl && (below == null || t.ilvl > below.ilvl)) below = t;
  }
  return exact ? { tier: exact, nearest: false } : below ? { tier: below, nearest: true } : null;
}

/**
 * The 0.5.0 mod a rewritten 1.0.0 mod replaced, on one base: same side, same exclusion family (the diff's
 * pairing, diff_patches.mjs); several in one family -> the one with the same text; still not one -> none.
 * Only mods in the old base's NORMAL pool count (a rune-granted mod shares families without being the
 * same mod). Returns { mod } or { reason, hint? }.
 */
export function findCounterpart(mod, prevBase, prevById) {
  const cands = poolIds(prevBase?.pools?.normal).map((id) => prevById.get(id)).filter(Boolean);
  const sameSlot = cands.filter((c) => c.type === mod.type && c.family === mod.family);
  let picked = sameSlot;
  if (picked.length > 1) picked = sameSlot.filter((c) => c.text === mod.text);
  if (picked.length === 1) return { mod: picked[0] };
  if (sameSlot.length > 1) return { reason: 'ambiguous: several 0.5.0 mods in the same family and side, none with this text' };
  // No same-side counterpart. Say whether the same stat exists on the OTHER side (a mod that moved
  // between prefix and suffix is a different slot, which this rule will not bridge).
  const otherSide = cands.find((c) => c.type !== mod.type && (c.family === mod.family && c.text === mod.text));
  if (otherSide) {
    return { reason: `0.5.0 had this text on the other side (${otherSide.type}) with weights ${otherSide.tiers.map((t) => t.weight).join('/')}`, hint: otherSide };
  }
  return { reason: 'new mod: nothing in 0.5.0 on this base in the same family and side' };
}

/**
 * Infer every placeholder tier. Mutates `mods` / `bases` (parsed mods.json `.mods` array and
 * base_items.json `.items` array). Returns the report.
 *
 * @param {object} p
 * @param {object[]} p.mods
 * @param {object[]} p.bases
 * @param {object[]} p.prevMods         the previous patch's mods (0.5.0)
 * @param {object[]} p.prevBases
 * @param {Record<string,string>} [p.renamedBases]  old base id -> new base id (patch.mjs)
 * @param {'keep'|'exclude'} [p.unmatched]          what to do with a tier no rule reaches (rule 4)
 * @param {Record<string,string[][]>} [p.analogues] defaults to WEAPON_ANALOGUES
 * @param {boolean} [p.bridgeSide]    OPTION (off here; the CLI turns it ON by default, 2026-12-13), rule 1 extension: a rewritten mod whose same-text
 *   0.5.0 counterpart sat on the OTHER side (a mod that moved between prefix and suffix) takes that weight,
 *   tagged `inferred:0.5.0-other-side`. Off because the pools it belongs to changed, so the number is a
 *   weaker guess than a same-slot one.
 * @param {boolean} [p.chainInferred] OPTION (off here; the CLI turns it ON by default, 2026-12-13), rule 2 extension: when no other weapon class has a
 *   REAL weight, accept one whose weight was itself inferred from 0.5.0 (rule 1), tagged
 *   `inferred:other-weapons-inferred`. Off because it infers from an inference.
 */
export function inferWeights({
  mods, bases, prevMods, prevBases, renamedBases = {}, unmatched = 'keep', analogues = WEAPON_ANALOGUES,
  bridgeSide = false, chainInferred = false,
}) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const baseById = new Map(bases.map((b) => [b.id, b]));
  const prevById = new Map(prevMods.map((m) => [m.id, m]));
  const prevBaseById = new Map(prevBases.map((b) => [b.id, b]));
  const oldOf = Object.fromEntries(Object.entries(renamedBases).map(([o, n]) => [n, o]));

  // ---- 0. start clean: nothing this step wrote survives into the next run --------------------------
  const removedIds = new Set();
  for (const m of mods) if (m.source !== 'normal' && m.tiers.some((t) => String(t.weightSource ?? '').startsWith('inferred:'))) removedIds.add(m.id);
  if (removedIds.size) {
    mods = mods.filter((m) => !removedIds.has(m.id));
    for (const id of removedIds) byId.delete(id);
    for (const b of bases) {
      for (const k of ['desecrated', 'essence']) {
        for (const side of ['prefixes', 'suffixes']) b.pools[k][side] = b.pools[k][side].filter((id) => !removedIds.has(id));
      }
    }
  }
  for (const m of mods) { delete m.weightsAssumed; for (const t of m.tiers) delete t.weightSource; }
  for (const b of bases) delete b.weightsAssumed;

  const report = {
    tiers: [],        // { rule, base, mod, ilvl, weight, from, nearest?, spread? }
    confirmed: [],    // { base, mod, text }  mods whose 0.5.0 counterpart read 1 on every tier
    unmatched: [],    // { base, mod, text, ilvls, reason }
    builtPools: [],   // { base, mod, pool, from }
    removedIds,       // ids of pool mods this step built last time (for essences.json)
    excluded: [],     // ids removed under unmatched:'exclude'
    addedMods: [],    // mods built by buildMissingPools (essence bookkeeping)
  };

  const isRealTier = (base, mod, tier) => !base.weightsPlaceholder && !mod.weightsPlaceholder && tier.weightSource == null;

  const tag = (base, mod, tier, rule, weight, extra = {}) => {
    tier.weight = weight; tier.weightSource = rule;
    mod.weightsAssumed = true;
    report.tiers.push({ rule, base: base.id, mod: mod.id, text: mod.text, ilvl: tier.ilvl, weight, ...extra });
  };

  // ---- rule 1 and 3: a counterpart on the 0.5.0 base -----------------------------------------------
  function fromPrevBase(base, prevBase, mod, rule) {
    const found = findCounterpart(mod, prevBase, prevById);
    if (!found.mod && found.hint && bridgeSide) { found.mod = found.hint; rule = SOURCE.otherSide; }
    if (!found.mod) return { reason: found.reason, tiers: [] };
    const pairs = mod.tiers.map((t) => ({ t, m: matchTier(found.mod.tiers, t.ilvl) }));
    // CONFIRMED: every tier matched at its own item level and 0.5.0 read 1 there too. poe2db's 1 is then
    // 0.5.0's number, not a gap (a rewritten text on an unchanged weight, or a mod 0.5.0 always weighted 1).
    if (rule === SOURCE.sameBase && pairs.every((p) => p.m && !p.m.nearest && p.m.tier.weight === 1)) {
      return { confirmed: true, counterpart: found.mod, tiers: [] };
    }
    const unmatchedTiers = [];
    for (const { t, m } of pairs) {
      if (!m || !(m.tier.weight > 0)) { unmatchedTiers.push(t); continue; }
      tag(base, mod, t, rule, m.tier.weight, { from: found.mod.id, fromText: found.mod.text, fromIlvl: m.tier.ilvl, nearest: m.nearest });
    }
    return { counterpart: found.mod, tiers: unmatchedTiers };
  }

  const noteUnmatched = (base, mod, tiers, reason) => {
    if (!tiers.length) return;
    report.unmatched.push({ base: base.id, mod: mod.id, text: mod.text, type: mod.type, ilvls: tiers.map((t) => t.ilvl), reason });
    if (unmatched === 'exclude') return;
    for (const t of tiers) { t.weightSource = SOURCE.none; mod.weightsAssumed = true; }
  };

  const excludeMod = (base, id) => {
    for (const side of ['prefixes', 'suffixes']) base.pools.normal[side] = base.pools.normal[side].filter((x) => x !== id);
    report.excluded.push(id);
  };

  // Pass A — rewritten mods on bases whose page is otherwise weighted (rule 1). A mod can sit in
  // several bases' pools (Wands_cold borrows Wands'), so each is handled once, for the base whose id
  // prefixes it — which is also the base the report names.
  const seenA = new Set();
  for (const base of bases) {
    if (base.weightsPlaceholder) continue;
    const prevBase = prevBaseById.get(base.id);
    for (const id of poolIds(base.pools.normal)) {
      const mod = byId.get(id);
      if (!mod?.weightsPlaceholder || seenA.has(id)) continue;
      seenA.add(id);
      const r = fromPrevBase(base, prevBase, mod, SOURCE.sameBase);
      if (r.confirmed) { delete mod.weightsPlaceholder; report.confirmed.push({ base: base.id, mod: mod.id, text: mod.text }); continue; }
      if (!r.counterpart) noteUnmatched(base, mod, mod.tiers, r.reason);
      else noteUnmatched(base, mod, r.tiers, `no 0.5.0 tier at or below item level ${r.tiers.map((t) => t.ilvl).join(', ')} on ${r.counterpart.id}`);
    }
  }

  // Pass B — placeholder bases: renamed (rule 3) or new weapon classes (rule 2).
  function otherWeaponWeights(base, mod, tier, groups, source) {
    const sig = statKey(mod);
    for (const group of groups) {
      const found = [];
      for (const wid of group) {
        const wb = source.baseById.get(wid);
        if (!wb || (source.current && wb.weightsPlaceholder)) continue;
        for (const cid of poolIds(wb.pools.normal)) {
          const cm = source.byId.get(cid);
          if (!cm || cm.type !== mod.type) continue;
          if (source.current && cm.weightsPlaceholder && !source.chained) continue;
          const same = sig && statKey(cm) ? statKey(cm) === sig : cm.text === mod.text;
          if (!same) continue;
          const ct = cm.tiers.find((x) => x.ilvl === tier.ilvl);
          if (!ct || !(ct.weight > 0)) continue;
          if (source.current && !(source.chained ? CHAINABLE.has(ct.weightSource) : isRealTier(wb, cm, ct))) continue;
          found.push({ base: wid, weight: ct.weight, mod: cm.id });
        }
      }
      if (found.length) return { group, found };
    }
    return null;
  }

  const CHAINABLE = new Set([SOURCE.sameBase, SOURCE.otherSide]);
  const cur = { baseById, byId, current: true };
  const chained = { baseById, byId, current: true, chained: true };
  const prev = { baseById: prevBaseById, byId: prevById, current: false };

  for (const base of bases) {
    if (!base.weightsPlaceholder) continue;
    const ids = poolIds(base.pools.normal);
    if (oldOf[base.id]) {
      const prevBase = prevBaseById.get(oldOf[base.id]);
      for (const id of ids) {
        const mod = byId.get(id); if (!mod) continue;
        const r = fromPrevBase(base, prevBase, mod, SOURCE.shield);
        if (!r.counterpart) noteUnmatched(base, mod, mod.tiers, r.reason);
        else noteUnmatched(base, mod, r.tiers, `no 0.5.0 tier at or below item level ${r.tiers.map((t) => t.ilvl).join(', ')} on ${r.counterpart.id}`);
      }
    } else if (analogues[base.id]) {
      for (const id of ids) {
        const mod = byId.get(id); if (!mod) continue;
        const bad = [];
        for (const tier of mod.tiers) {
          let hit = otherWeaponWeights(base, mod, tier, analogues[base.id], cur); let rule = SOURCE.weapons;
          if (!hit) { hit = otherWeaponWeights(base, mod, tier, analogues[base.id], prev); rule = SOURCE.weapons050; }
          if (!hit && chainInferred) { hit = otherWeaponWeights(base, mod, tier, analogues[base.id], chained); rule = SOURCE.weaponsChained; }
          if (!hit) { bad.push(tier); continue; }
          const ws = hit.found.map((f) => f.weight);
          const w = median(ws);
          tag(base, mod, tier, rule, w, {
            group: hit.group.join('+'), sources: hit.found.map((f) => `${f.base}=${f.weight}`),
            unanimous: new Set(ws).size === 1, min: Math.min(...ws), max: Math.max(...ws),
          });
        }
        noteUnmatched(base, mod, bad, 'no other weapon class has a real weight for this mod at this item level (1.0.0 or 0.5.0)');
      }
    } else {
      // A placeholder base that is neither renamed nor a new weapon class: try its own 0.5.0 self.
      const prevBase = prevBaseById.get(base.id);
      for (const id of ids) {
        const mod = byId.get(id); if (!mod) continue;
        const r = fromPrevBase(base, prevBase, mod, SOURCE.sameBase);
        if (!r.counterpart) noteUnmatched(base, mod, mod.tiers, r.reason);
        else noteUnmatched(base, mod, r.tiers, `no 0.5.0 tier at or below item level ${r.tiers.map((t) => t.ilvl).join(', ')}`);
      }
    }
  }

  // Rule 4, exclude mode: take the mods out of the pool (and out of the file).
  if (unmatched === 'exclude') {
    const gone = new Set();
    for (const u of report.unmatched) {
      const base = baseById.get(u.base);
      const mod = byId.get(u.mod);
      // Only a mod with NO inferred tier leaves; a mod that is part-matched keeps its matched tiers.
      if (mod && mod.tiers.every((t) => t.weightSource == null)) { excludeMod(base, u.mod); gone.add(u.mod); }
    }
    if (gone.size) mods = mods.filter((m) => !gone.has(m.id));
  }

  // The base flag: any mod in the base's pools carries an assumption.
  for (const b of bases) {
    const any = ['normal', 'desecrated', 'essence'].some((k) => poolIds(b.pools[k]).some((id) => byId.get(id)?.weightsAssumed));
    if (any) b.weightsAssumed = true;
  }
  return { report, mods };
}

// ---- the pools a class's poe2db page does not list ---------------------------------------------------

/** Numbers and bracket markup out, so RePoE's "(10-20)% of [Damage] taken" meets our "#% of Damage taken". */
export function normaliseText(t) {
  return String(t ?? '')
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1')
    .replace(/\(\s*-?[\d.]+\s*[–—-]\s*-?[\d.]+\s*\)/g, '#')
    .replace(/(?<![\w#])-?\d+(?:\.\d+)?/g, '#')
    .replace(/[^\S\n]+/g, ' ').trim();
}

/**
 * A class whose poe2db page lists NO desecrated and NO essence mods (Crest Shields, 2026-12-13) gets them
 * from its 0.5.0 counterpart, each kept only where the 1.0.0 structure has the mod:
 *   - desecrated: its normalised text is among `desecratedTexts` (what RePoE's `desecrated` domain offers
 *     this class's item tags — computed by the CLI);
 *   - essence: its family and side are in the base's 1.0.0 normal pool;
 *   - perfect essence / alloy: the same, or present (same family and text) on EVERY sibling class that
 *     poe2db did list (Tower Shields and Targes carry them class-wide).
 * The copies keep the 0.5.0 weights (desecrated 2500 — DESECRATED_ASSUMED_WEIGHT, essences 0), get ids
 * under the new base, and every tier is tagged `inferred:0.5.0-shield`.
 * Returns the new mod objects (already added to the pools). `mods` is the array to append to.
 */
export function buildMissingPools({ mods, bases, prevMods, prevBases, renamedBases = {}, desecratedTextsFor }, report) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const prevById = new Map(prevMods.map((m) => [m.id, m]));
  const prevBaseById = new Map(prevBases.map((b) => [b.id, b]));
  const baseById = new Map(bases.map((b) => [b.id, b]));
  const added = [];
  for (const [oldId, newId] of Object.entries(renamedBases)) {
    const base = baseById.get(newId); const prevBase = prevBaseById.get(oldId);
    if (!base || !prevBase) continue;
    if (poolIds(base.pools.desecrated).length || poolIds(base.pools.essence).length) continue; // poe2db listed some
    const normal = poolIds(base.pools.normal).map((id) => byId.get(id)).filter(Boolean);
    const hasNormal = (m) => normal.some((n) => n.type === m.type && n.family === m.family);
    const siblings = Object.values(renamedBases).filter((x) => x !== newId).map((x) => baseById.get(x))
      .filter((b) => b && poolIds(b.pools.essence).length);
    const siblingHas = (m) => siblings.length > 0 && siblings.every((s) =>
      poolIds(s.pools.essence).some((id) => { const o = byId.get(id); return o && o.family === m.family && o.text === m.text && o.source === m.source; }));
    const texts = desecratedTextsFor?.(base) ?? new Set();
    for (const [pool, side] of [['desecrated', 'prefixes'], ['desecrated', 'suffixes'], ['essence', 'prefixes'], ['essence', 'suffixes']]) {
      for (const oid of prevBase.pools[pool][side]) {
        const om = prevById.get(oid); if (!om) continue;
        const keep = om.source === 'desecrated' ? texts.has(normaliseText(om.text))
          : om.source === 'essence' ? hasNormal(om)
            : hasNormal(om) || siblingHas(om);
        if (!keep) { report.unmatched.push({ base: newId, mod: oid, text: om.text, type: om.type, ilvls: [], reason: `0.5.0 ${om.source} mod the 1.0.0 structure does not have for this class — not copied` }); continue; }
        const stem = oid.slice(oid.indexOf('/') + 1);
        const nid = `${newId}/${stem}`;
        if (byId.has(nid)) continue;
        const copy = JSON.parse(JSON.stringify(om));
        copy.id = nid; copy.weightsAssumed = true;
        for (const t of copy.tiers) t.weightSource = SOURCE.shield;
        mods.push(copy); byId.set(nid, copy); added.push(copy);
        base.pools[pool][side].push(nid);
        report.builtPools.push({ base: newId, mod: nid, pool: om.source, from: oid });
        for (const t of copy.tiers) report.tiers.push({ rule: SOURCE.shield, base: newId, mod: nid, text: copy.text, ilvl: t.ilvl, weight: t.weight, from: oid, pool: om.source });
      }
    }
    // Desecrated mods the SIBLING classes list (poe2db, 1.0.0) that RePoE also offers this class and 0.5.0's
    // counterpart did not have (1.0.0 added some: Energy Shield recharge, Parried Debuff). One per text.
    const haveTexts = new Set(poolIds(base.pools.desecrated).map((id) => normaliseText(byId.get(id)?.text)));
    for (const sib of siblings.length ? Object.values(renamedBases).filter((x) => x !== newId).map((x) => baseById.get(x)).filter(Boolean) : []) {
      for (const side of ['prefixes', 'suffixes']) {
        for (const sid of sib.pools.desecrated[side]) {
          const sm = byId.get(sid);
          if (!sm || sm.source !== 'desecrated') continue;
          const key = normaliseText(sm.text);
          if (haveTexts.has(key) || !texts.has(key)) continue;
          haveTexts.add(key);
          let nid = `${newId}/${sid.slice(sid.indexOf('/') + 1)}`;
          for (let n = 2; byId.has(nid); n++) nid = `${nid.replace(/_\d+$/, '')}_${n}`;
          const copy = JSON.parse(JSON.stringify(sm));
          copy.id = nid; copy.weightsAssumed = true;
          for (const t of copy.tiers) t.weightSource = SOURCE.shield;
          mods.push(copy); byId.set(nid, copy); added.push(copy);
          base.pools.desecrated[side].push(nid);
          report.builtPools.push({ base: newId, mod: nid, pool: 'desecrated', from: sid });
          for (const t of copy.tiers) report.tiers.push({ rule: SOURCE.shield, base: newId, mod: nid, text: copy.text, ilvl: t.ilvl, weight: t.weight, from: sid, pool: 'desecrated' });
        }
      }
    }
    base.weightsAssumed = true;
  }
  mods.sort((a, b) => a.id.localeCompare(b.id));
  report.addedMods = added;
  return added;
}

/** The (essence name, level) a pool mod's tier belongs to, as essences.json keys it. */
export function essenceKeys(mod) {
  const out = [];
  for (const t of mod.tiers) {
    const m = t.name.match(/^(Lesser |Greater |Perfect )?Essence of (.+)$/);
    if (m) out.push({ name: m[2], level: m[1] ? m[1].trim().toUpperCase() : 'NORMAL' });
    else if (mod.source === 'perfect_essence') out.push({ name: t.name, level: 'PERFECT' });
  }
  return out;
}

/** Keep essences.json's forced-mod lists in step: drop `removedIds`, add `added` mods. Sorted like apply_pools. */
export function syncEssences(essencesFile, removedIds, added) {
  for (const e of essencesFile.essences) {
    for (const lv of Object.keys(e.tiers)) e.tiers[lv] = e.tiers[lv].filter((id) => !removedIds.has(id));
  }
  for (const mod of added) {
    for (const { name, level } of essenceKeys(mod)) {
      let e = essencesFile.essences.find((x) => x.name === name);
      if (!e) { e = { name, tiers: { LESSER: [], NORMAL: [], GREATER: [], PERFECT: [] } }; essencesFile.essences.push(e); }
      if (!e.tiers[level].includes(mod.id)) e.tiers[level].push(mod.id);
    }
  }
  for (const e of essencesFile.essences) for (const lv of Object.keys(e.tiers)) e.tiers[lv].sort();
  essencesFile.essences.sort((a, b) => a.name.localeCompare(b.name));
  essencesFile.count = essencesFile.essences.length;
}

/** Count the report the way the docs and the console summary want it. */
export function summarise(report) {
  const byRule = {}; const byBase = {};
  for (const t of report.tiers) {
    byRule[t.rule] = (byRule[t.rule] ?? 0) + 1;
    byBase[t.base] ??= {}; byBase[t.base][t.rule] = (byBase[t.base][t.rule] ?? 0) + 1;
  }
  const unmatchedTiers = report.unmatched.reduce((a, u) => a + u.ilvls.length, 0);
  return { byRule, byBase, unmatchedMods: report.unmatched.length, unmatchedTiers, confirmed: report.confirmed.length };
}
