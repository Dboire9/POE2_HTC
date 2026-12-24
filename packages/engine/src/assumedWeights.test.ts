// Which odds are estimates: `assumedWeightsFor` against the shipped 1.0.0 data (its SUBJECT — the marks
// tools/refresh/infer_weights.mjs writes — so it reads data/patches/1.0.0 on purpose) and against a
// synthetic snapshot for the corners the real data cannot isolate.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadShippedPatch } from './loadPatch.ts';
import { indexPatch, type ModsFile } from './indexPatch.ts';
import { shipModsFile } from './shipMods.ts';
import { assumedWeightsFor, modAssumed } from './assumedWeights.ts';
import type { ItemBase, Mod, Tier } from './types.ts';

const DIR = 'data/patches/1.0.0';
const data = loadShippedPatch(DIR);

describe('assumedWeightsFor — the shipped 1.0.0 data', () => {
  it('says a new weapon class rolls from inferred weights, and from which rules', () => {
    for (const id of ['OneHand_Swords', 'TwoHand_Swords']) { // poe2db weighs Daggers since 2026-12-24
      const a = assumedWeightsFor(data, id);
      expect(a.poolAssumed, id).toBe(true);
      expect(a.sources, id).toContain('inferred:other-weapons');
      expect(a.assumedMods, id).toBeGreaterThan(20);
    }
  });

  it('says a shield class does, from its 0.5.0 counterpart — Crest Shields included, which have built pools', () => {
    for (const id of ['Tower_Shields', 'Targes', 'Crest_Shields']) {
      expect(assumedWeightsFor(data, id).sources, id).toContain('inferred:0.5.0-shield');
    }
  });

  it('names the targets that are themselves inferred, and only those', () => {
    const a = assumedWeightsFor(data, 'Wands', ['Wands/WandMoreSpellDamage', 'Wands/IncreasedAccuracy', 'no/such']);
    expect(a.assumedTargets).toEqual(['Wands/WandMoreSpellDamage']);
    // The pool is assumed either way — a real target's odds still divide by a total that holds estimates.
    expect(a.poolAssumed).toBe(true);
  });

  it('is false for a base whose every weight is poe2db\'s', () => {
    const clean = [...data.bases.keys()].filter((id) => !assumedWeightsFor(data, id).poolAssumed);
    expect(clean.length).toBeGreaterThan(10);
    expect(clean).toContain('Daggers');
    const a = assumedWeightsFor(data, 'Daggers', ['Daggers/LocalPhysicalDamage']);
    expect(a).toEqual({ poolAssumed: false, assumedTargets: [], unknownTargets: [], sources: [], assumedMods: 0, hasPlaceholder: false });
  });

  it('keeps targets with an UNKNOWN weight apart from inferred ones', () => {
    const NEW = 'Sceptres/MinionGainPuppetMasterOnCommand'; // enabled by 1.0.1, weighed by nobody yet
    const LEVELS = 'Sceptres/GlobalIncreaseMinionSpellSkillGemLevelWeapon'; // 0.5.0's weight, not unknown
    const a = assumedWeightsFor(data, 'Sceptres', [NEW, LEVELS]);
    expect(a.unknownTargets).toEqual([NEW]);
    expect(a.assumedTargets).toEqual([LEVELS]);
  });

  it('counts a weight from Craft of Exile or the patch notes as an estimate, and names which', () => {
    const rings = assumedWeightsFor(data, 'Rings', ['Rings/IncreasedCastSpeed', 'Rings/IncreasedLife']);
    expect(rings.sources).toEqual(['patch-notes:1.0.1']);
    expect(rings.assumedTargets).toEqual(['Rings/IncreasedCastSpeed']);
    expect(rings.hasPlaceholder).toBe(false);
    expect(assumedWeightsFor(data, 'Gloves_str').sources).toEqual(['craft-of-exile']);
  });

  it('answers "nothing assumed" for a base it does not know', () => {
    expect(assumedWeightsFor(data, 'Nonexistent').poolAssumed).toBe(false);
    expect(modAssumed(data, 'no/such')).toBe(false);
  });

  it('the three marks agree on every base and mod: no flag without a tier, no tier without a flag', () => {
    for (const mod of data.mods.values()) {
      const tagged = mod.tiers.some((t) => t.weightSource != null);
      expect(mod.weightsAssumed === true, `${mod.id} weightsAssumed vs its tiers`).toBe(tagged);
    }
    for (const base of data.bases.values()) {
      const scanned = assumedWeightsFor(data, base.id).assumedMods > 0;
      expect(base.weightsAssumed === true, `${base.id} weightsAssumed vs its pools`).toBe(scanned);
    }
  });

  it('tells a kept placeholder from an inference', () => {
    expect(assumedWeightsFor(data, 'Sceptres').hasPlaceholder).toBe(true); // the Puppet Master chance has no counterpart
    expect(assumedWeightsFor(data, 'OneHand_Swords').hasPlaceholder).toBe(false);
  });
});

describe('the shipped mods file keeps the marks (shipMods.ts)', () => {
  it('every weightsAssumed mod and weightSource tier on disk reaches the browser file', () => {
    const raw = JSON.parse(readFileSync(`${DIR}/mods.json`, 'utf8')) as ModsFile;
    const shipped = shipModsFile(raw);
    const tiersOnDisk = raw.mods.flatMap((m) => m.tiers).filter((t) => t.weightSource != null).length;
    expect(tiersOnDisk).toBeGreaterThan(500); // not vacuous
    const key = (f: ModsFile) => f.mods.flatMap((m) => m.tiers.map((t) => `${m.id}@${t.ilvl}=${t.weightSource ?? ''}`)).join('\n');
    expect(key(shipped)).toBe(key(raw));
    expect(shipped.mods.filter((m) => m.weightsAssumed).map((m) => m.id))
      .toEqual(raw.mods.filter((m) => m.weightsAssumed).map((m) => m.id));
  });
});

describe('assumedWeightsFor — synthetic corners', () => {
  const tier = (weight: number, weightSource?: string): Tier => ({ name: 't', ilvl: 1, weight, ranges: [], ...(weightSource ? { weightSource } : {}) });
  const mod = (id: string, tiers: Tier[], extra: Partial<Mod> = {}): Mod => ({ id, source: 'normal', type: 'prefix', family: id, tags: [], text: id, tiers, ...extra });
  const base = (id: string, ids: string[], extra: Partial<ItemBase> = {}): ItemBase => ({
    id, name: id, category: id, pools: { normal: { prefixes: ids, suffixes: [] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } }, ...extra,
  });
  const snap = (mods: Mod[], bases: ItemBase[]) => indexPatch({ patch: 'x', mods }, { patch: 'x', items: bases });

  it('one inferred mod makes the whole pool assumed, and only that mod a target', () => {
    const d = snap([mod('B/a', [tier(100)]), mod('B/b', [tier(5, 'inferred:other-weapons')], { weightsAssumed: true })], [base('B', ['B/a', 'B/b'])]);
    const r = assumedWeightsFor(d, 'B', ['B/a', 'B/b']);
    expect(r).toEqual({ poolAssumed: true, assumedTargets: ['B/b'], unknownTargets: [], sources: ['inferred:other-weapons'], assumedMods: 1, hasPlaceholder: false });
  });

  it('a pool of real weights is not assumed', () => {
    const d = snap([mod('B/a', [tier(100)])], [base('B', ['B/a'])]);
    expect(assumedWeightsFor(d, 'B', ['B/a']).poolAssumed).toBe(false);
  });

  it('a tier tag alone is enough, and a placeholder tag is reported as one', () => {
    const d = snap([mod('B/a', [tier(1, 'placeholder:no-counterpart')])], [base('B', ['B/a'])]);
    const r = assumedWeightsFor(d, 'B', ['B/a']);
    expect(r.poolAssumed).toBe(true);
    expect(r.hasPlaceholder).toBe(true);
    expect(r.unknownTargets).toEqual(['B/a']);
    expect(r.assumedTargets).toEqual([]);
  });

  it('desecrated and essence pools count too', () => {
    const d = snap(
      [mod('B/a', [tier(100)]), mod('B/Desecrated_x', [tier(2500, 'inferred:0.5.0-shield')], { source: 'desecrated' })],
      [{ ...base('B', ['B/a']), pools: { normal: { prefixes: ['B/a'], suffixes: [] }, desecrated: { prefixes: ['B/Desecrated_x'], suffixes: [] }, essence: { prefixes: [], suffixes: [] } } }],
    );
    expect(assumedWeightsFor(d, 'B').sources).toEqual(['inferred:0.5.0-shield']);
  });
});
