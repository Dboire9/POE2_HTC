// WEIGHTS KNOWN FROM SOMEWHERE OTHER THAN POE2DB, applied by infer_weights.mjs. Pure.
//
// `known_weights.json` holds two kinds, each with its source beside it:
//
//   craftOfExile   the weight of a modifier poe2db lists at its placeholder 1. Six of them were once written
//                  straight into the shipped data (Cast Speed on Rings and Amulets among them) and a later
//                  refresh put the 1s back, unseen, from 2026-08-26 to 2026-12-24: a Ring's Cast Speed was
//                  priced a thousand times too rare. That is why they live here, in a step of the pipeline.
//   patchNotes     "X now appears 25% more often": the game's own notes, applied to the weight written in `from`.
//
// POE2DB STILL WINS. The first touches only a tier that reads 1, the second only a tier that reads exactly
// `from`, so a real number published later is left alone and `skipped` names the entry to delete.
//
// Two calls, because inferWeights clears every tag when it starts: the weights go in BEFORE it, so that it
// neither calls a known 1 "confirmed" nor misses it as a source for a new weapon class, and the tags AFTER.

export const KNOWN = { craftOfExile: 'craft-of-exile', patchNotes: 'patch-notes' };

/** Write the weights in. Returns what was changed (for `tagKnownWeights` and the report) and what was not. */
export function applyKnownWeights(mods, known) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const applied = []; const skipped = [];
  const set = (mod, tier, weight, source) => {
    applied.push({ mod: mod.id, text: mod.text, ilvl: tier.ilvl, was: tier.weight, weight, source });
    tier.weight = weight;
  };
  for (const [id, byLevel] of Object.entries(known.craftOfExile.weights)) {
    const mod = byId.get(id);
    if (!mod) { skipped.push(`${id}: no such modifier`); continue; }
    for (const [ilvl, weight] of Object.entries(byLevel)) {
      const tier = mod.tiers.find((t) => t.ilvl === Number(ilvl));
      if (!tier) skipped.push(`${id}: no tier at item level ${ilvl}`);
      else if (tier.weight !== 1) skipped.push(`${id} at item level ${ilvl}: poe2db now has ${tier.weight}`);
      else set(mod, tier, weight, KNOWN.craftOfExile);
    }
    if (mod.tiers.every((t) => t.weight > 1)) delete mod.weightsPlaceholder;
  }
  for (const change of known.patchNotes.changes) {
    for (const id of change.mods) {
      const mod = byId.get(id);
      if (!mod) { skipped.push(`${id}: no such modifier`); continue; }
      for (const tier of mod.tiers) {
        if (tier.weight === change.from) set(mod, tier, Math.round(change.from * change.factor), `${KNOWN.patchNotes}:${known.patchNotes.version}`);
        else skipped.push(`${id} at item level ${tier.ilvl}: ${tier.weight}, the patch note was written against ${change.from}`);
      }
    }
  }
  return { applied, skipped };
}

/** Mark every tier written above, its modifier, and every base that can roll it. */
export function tagKnownWeights(mods, bases, applied) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  for (const a of applied) {
    const mod = byId.get(a.mod);
    // The last source wins: Cast Speed is Craft of Exile's weight, moved by the patch notes.
    mod.tiers.find((t) => t.ilvl === a.ilvl).weightSource = a.source;
    mod.weightsAssumed = true;
  }
  for (const base of bases) {
    const { prefixes, suffixes } = base.pools.normal;
    if ([...prefixes, ...suffixes].some((id) => byId.get(id)?.weightsAssumed)) base.weightsAssumed = true;
  }
}
