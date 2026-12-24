// The weights poe2db does not carry (known_weights.json): that they go in, that poe2db's own win, and that the
// data the app ships still has them.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyKnownWeights, tagKnownWeights } from './knownWeights.mjs';
import { SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const HERE = import.meta.dirname;
const KNOWN = read(`${HERE}/known_weights.json`);

const mod = (id, weights) => ({ id, text: id, source: 'normal', weightsPlaceholder: true, tiers: weights.map((weight, i) => ({ ilvl: i + 1, weight })) });
const base = (id, mods) => ({ id, pools: { normal: { prefixes: mods, suffixes: [] } } });
const known = (weights, changes = []) => ({ craftOfExile: { weights }, patchNotes: { version: '9.9', changes } });
const weightsOf = (m) => m.tiers.map((t) => t.weight);

describe('applyKnownWeights', () => {
  it('fills a placeholder, then lets the patch notes move it', () => {
    const m = mod('R/cast', [1, 1]);
    const { applied, skipped } = applyKnownWeights([m], known({ 'R/cast': { 1: 1000, 2: 1000 } }, [{ mods: ['R/cast'], from: 1000, factor: 1.25 }]));
    expect(weightsOf(m)).toEqual([1250, 1250]);
    expect(m.weightsPlaceholder).toBeUndefined();
    expect(applied).toHaveLength(4);
    expect(skipped).toEqual([]);
  });

  it('leaves a weight poe2db has published since, and says which entry is stale', () => {
    const m = mod('R/cast', [700, 1]);
    const r = applyKnownWeights([m], known({ 'R/cast': { 1: 1000, 2: 1000 } }, [{ mods: ['R/cast'], from: 1000, factor: 1.25 }]));
    expect(weightsOf(m)).toEqual([700, 1250]);
    expect(r.skipped).toHaveLength(2);
    expect(r.skipped[0]).toMatch(/poe2db now has 700/);
  });

  it('keeps the placeholder flag while a tier is still unknown', () => {
    const m = mod('R/cast', [1, 1]);
    applyKnownWeights([m], known({ 'R/cast': { 1: 1000 } }));
    expect(m.weightsPlaceholder).toBe(true);
  });

  it('marks the tier, the modifier and only the bases that roll it', () => {
    const mods = [mod('R/cast', [1]), mod('Q/other', [300])];
    const bases = [base('R', ['R/cast']), base('Q', ['Q/other'])];
    const { applied } = applyKnownWeights(mods, known({ 'R/cast': { 1: 1000 } }));
    tagKnownWeights(mods, bases, applied);
    expect(mods[0].tiers[0].weightSource).toBe('craft-of-exile');
    expect(mods[0].weightsAssumed).toBe(true);
    expect(mods[1].weightsAssumed).toBeUndefined();
    expect(bases.map((b) => b.weightsAssumed)).toEqual([true, undefined]);
  });
});

describe('the data the app ships', () => {
  const { mods } = read(`${SHIPPED_PATCH_DIR}/mods.json`);
  const byId = new Map(mods.map((m) => [m.id, m]));

  // A Ring's Cast Speed shipped at weight 1 from 2026-08-26 to 2026-12-24, beside modifiers in the thousands, and
  // nothing on screen said so: a refresh had overwritten the correction.
  it('holds no ordinary modifier at poe2db’s placeholder 1 without saying its weight is unknown', () => {
    const silent = mods.filter((m) => m.source === 'normal' && m.tiers.some((t) => t.weight === 1 && t.weightSource === undefined));
    expect(silent.map((m) => m.id)).toEqual([]);
  });

  it('carries every weight of known_weights.json, moved by the patch notes where they say so', () => {
    const factor = new Map(KNOWN.patchNotes.changes.flatMap((c) => c.mods.map((id) => [id, c.factor])));
    for (const [id, byLevel] of Object.entries(KNOWN.craftOfExile.weights)) {
      const got = Object.fromEntries(byId.get(id).tiers.map((t) => [t.ilvl, t.weight]));
      const want = Object.fromEntries(Object.entries(byLevel).map(([l, w]) => [l, w * (factor.get(id) ?? 1)]));
      expect(got, id).toEqual(want);
    }
    expect(byId.get('Rings/FireDamagePercentage').tiers.map((t) => t.weight)).toEqual([750, 750, 750, 750, 750, 750]);
    expect(byId.get('Amulets/LifeRegeneration').tiers.every((t) => t.weight === 800)).toBe(true);
  });

  it('holds every roll with the smaller number first', () => {
    const flipped = mods.filter((m) => m.tiers.some((t) => t.ranges.some(([a, b]) => a > b)));
    expect(flipped.map((m) => m.id)).toEqual([]);
  });
});
