// The rules that fill in a placeholder weight (inferWeights.mjs), on small fixtures: one test per rule, that
// a real weight is never touched, that a rerun changes nothing, and that a page which later gains real
// weights loses every mark. The real 1.0.0 data is checked in packages/engine/src/assumedWeights.test.ts.

import { describe, it, expect } from 'vitest';
import {
  inferWeights, buildMissingPools, syncEssences, normaliseText, median, SOURCE, WEAPON_ANALOGUES,
} from './inferWeights.mjs';

const tier = (ilvl, weight, stats = ['s']) => ({ name: `t${ilvl}`, ilvl, weight, ranges: [], stats });
const mod = (id, over = {}) => ({
  id, source: 'normal', type: 'suffix', family: id.split('/')[1], text: `text of ${id}`,
  tiers: [tier(1, 1), tier(20, 1)], ...over,
});
const base = (id, ids, over = {}) => ({
  id, bases: [`${id} name`], category: id,
  pools: {
    normal: { prefixes: ids.filter((i) => mod(i).type === 'prefix'), suffixes: ids },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
  ...over,
});
const clone = (x) => JSON.parse(JSON.stringify(x));
const run = (cur, prev, opts = {}) => {
  const c = clone(cur); const out = inferWeights({
    mods: c.mods, bases: c.bases, prevMods: clone(prev.mods), prevBases: clone(prev.bases), ...opts,
  });
  return { mods: out.mods, bases: c.bases, report: out.report, byId: new Map(out.mods.map((m) => [m.id, m])) };
};
const weights = (m) => m.tiers.map((t) => t.weight);

// ---- rule 1 -----------------------------------------------------------------------------------------
describe('rule 1: a rewritten mod takes its 0.5.0 counterpart\'s weight on the same base', () => {
  const prev = { mods: [mod('W/Old', { family: 'Crit', text: '+#% to Crit', tiers: [tier(1, 1000), tier(20, 500)] })], bases: [base('W', ['W/Old'])] };
  const cur = {
    mods: [mod('W/New', { family: 'Crit', text: '#% increased Crit', weightsPlaceholder: true })],
    bases: [base('W', ['W/New'])],
  };

  it('copies the weight tier by tier, tags it, and marks the mod and the base', () => {
    const r = run(cur, prev);
    const m = r.byId.get('W/New');
    expect(weights(m)).toEqual([1000, 500]);
    expect(m.tiers.map((t) => t.weightSource)).toEqual([SOURCE.sameBase, SOURCE.sameBase]);
    expect(m.weightsAssumed).toBe(true);
    expect(r.bases[0].weightsAssumed).toBe(true);
    expect(r.report.tiers.map((t) => t.from)).toEqual(['W/Old', 'W/Old']);
  });

  it('matches a moved ladder to the nearest 0.5.0 tier AT OR BELOW, and counts those', () => {
    const moved = clone(cur); moved.mods[0].tiers = [tier(1, 1), tier(25, 1), tier(40, 1)];
    const r = run(moved, prev);
    expect(weights(r.byId.get('W/New'))).toEqual([1000, 500, 500]); // 25 -> 20, 40 -> 20
    expect(r.report.tiers.filter((t) => t.nearest).length).toBe(2);
  });

  it('leaves a tier BELOW every 0.5.0 tier unmatched (never rounds up)', () => {
    const low = clone(cur); low.mods[0].tiers = [tier(0, 1), tier(1, 1)];
    const r = run(low, prev);
    expect(r.byId.get('W/New').tiers[0].weightSource).toBe(SOURCE.none);
    expect(r.byId.get('W/New').tiers[1].weightSource).toBe(SOURCE.sameBase);
    expect(r.report.unmatched[0].ilvls).toEqual([0]);
  });

  it('pairs by the SAME side: the other side is a different slot', () => {
    const moved = clone(cur); moved.mods[0].type = 'prefix'; moved.mods[0].text = prev.mods[0].text;
    const r = run(moved, prev);
    expect(r.byId.get('W/New').tiers[0].weightSource).toBe(SOURCE.none);
    expect(r.report.unmatched[0].reason).toMatch(/other side/);
  });

  it('uses the text to choose among several mods in one family, and refuses to guess otherwise', () => {
    const p2 = clone(prev);
    p2.mods.push(mod('W/Old2', { family: 'Crit', text: 'something else', tiers: [tier(1, 77), tier(20, 77)] }));
    p2.bases[0].pools.normal.suffixes.push('W/Old2');
    const c2 = clone(cur); c2.mods[0].text = 'something else';
    expect(weights(run(c2, p2).byId.get('W/New'))).toEqual([77, 77]);
    const c3 = clone(cur); c3.mods[0].text = 'matches neither';
    expect(run(c3, p2).report.unmatched[0].reason).toMatch(/ambiguous/);
  });

  it('only a mod in the old base\'s NORMAL pool counts (a rune-granted mod shares families without being the mod)', () => {
    const p2 = clone(prev); p2.bases[0].pools.normal.suffixes = [];
    expect(run(cur, p2).byId.get('W/New').tiers[0].weightSource).toBe(SOURCE.none);
  });

  it('CONFIRMS a mod whose counterpart weighed 1 everywhere: nothing tagged, flag cleared, weight kept', () => {
    const p2 = clone(prev); p2.mods[0].tiers = [tier(1, 1), tier(20, 1)];
    const r = run(cur, p2);
    const m = r.byId.get('W/New');
    expect(m.tiers.map((t) => t.weightSource)).toEqual([undefined, undefined]);
    expect(m.weightsAssumed).toBeUndefined();
    expect(m.weightsPlaceholder).toBeUndefined();
    expect(r.bases[0].weightsAssumed).toBeUndefined();
    expect(r.report.confirmed).toHaveLength(1);
  });

  it('handles a mod shared by several bases\' pools once', () => {
    const c2 = clone(cur); c2.bases.push(base('W_fire', ['W/New']));
    const p2 = clone(prev); p2.bases.push(base('W_fire', []));
    const r = run(c2, p2);
    expect(r.report.tiers).toHaveLength(2);
    expect(r.bases.every((b) => b.weightsAssumed)).toBe(true);
  });
});

// ---- real weights always win -------------------------------------------------------------------------
describe('real poe2db weights are never touched', () => {
  const prev = { mods: [mod('W/A', { tiers: [tier(1, 999), tier(20, 999)] })], bases: [base('W', ['W/A'])] };

  it('a mod and a base that apply_weights did not flag keep their weights and get no marks', () => {
    const cur = { mods: [mod('W/A', { tiers: [tier(1, 123), tier(20, 45)] })], bases: [base('W', ['W/A'])] };
    const r = run(cur, prev);
    expect(weights(r.byId.get('W/A'))).toEqual([123, 45]);
    expect(r.report.tiers).toEqual([]);
    expect(r.bases[0].weightsAssumed).toBeUndefined();
    expect(r.byId.get('W/A').weightsAssumed).toBeUndefined();
  });

  it('only the flagged mods of a weighted base are touched', () => {
    const cur = {
      mods: [mod('W/A', { tiers: [tier(1, 5), tier(20, 5)], weightsPlaceholder: true }), mod('W/B', { tiers: [tier(1, 321), tier(20, 321)] })],
      bases: [base('W', ['W/A', 'W/B'])],
    };
    const p2 = { mods: [...prev.mods, mod('W/B', { tiers: [tier(1, 9), tier(20, 9)] })], bases: [base('W', ['W/A', 'W/B'])] };
    const r = run(cur, p2);
    expect(weights(r.byId.get('W/A'))).toEqual([999, 999]);
    expect(weights(r.byId.get('W/B'))).toEqual([321, 321]);
  });

  it('never uses another class\'s placeholder weight as a source', () => {
    const real = mod('Maces/X', { tiers: [tier(1, 1), tier(20, 1)], weightsPlaceholder: true });
    const cur = { mods: [real, mod('Daggers/X')], bases: [base('Maces', ['Maces/X']), base('Daggers', ['Daggers/X'], { weightsPlaceholder: true })] };
    const r = run(cur, { mods: [], bases: [] }, { analogues: { Daggers: [['Maces']] } });
    expect(r.byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.none);
  });
});

// ---- rule 2 -----------------------------------------------------------------------------------------
describe('rule 2: a new weapon class takes the other weapons\' weight for the same mod', () => {
  const analogues = { Daggers: [['One'], ['Two'], ['Bows']] };
  const dag = (over = {}) => mod('Daggers/X', { type: 'suffix', tiers: [tier(1, 1, ['st']), tier(20, 1, ['st'])], ...over });
  const other = (cls, w, over = {}) => mod(`${cls}/Y`, { type: 'suffix', tiers: [tier(1, w, ['st']), tier(20, w * 2, ['st'])], ...over });
  const world = (others) => ({
    mods: [dag(), ...others.map((o) => o.mod)],
    bases: [base('Daggers', ['Daggers/X'], { weightsPlaceholder: true }), ...others.map((o) => base(o.cls, [o.mod.id], o.over))],
  });
  const o = (cls, w, over) => ({ cls, mod: other(cls, w), over });
  const nothing = { mods: [], bases: [] };

  it('unanimous: that weight; with the sources recorded', () => {
    const r = run(world([o('One', 100), o('Bows', 100)]), nothing, { analogues });
    // the nearest group with a value (One) decides, even though Bows agrees too
    expect(weights(r.byId.get('Daggers/X'))).toEqual([100, 200]);
    expect(r.byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weapons);
    expect(r.report.tiers[0]).toMatchObject({ group: 'One', unanimous: true, sources: ['One=100'] });
  });

  it('prefers the closest analogues even when a farther class disagrees', () => {
    const r = run(world([o('One', 100), o('Bows', 9000)]), nothing, { analogues });
    expect(weights(r.byId.get('Daggers/X'))).toEqual([100, 200]);
  });

  it('falls to the next group only when the nearer has nothing', () => {
    const r = run(world([o('Two', 300), o('Bows', 9000)]), nothing, { analogues });
    expect(weights(r.byId.get('Daggers/X'))).toEqual([300, 600]);
  });

  it('within one group, disagreement gives the median and records the spread', () => {
    const a = { ...analogues, Daggers: [['One', 'Two', 'Bows']] };
    const r = run(world([o('One', 100), o('Two', 300), o('Bows', 200)]), nothing, { analogues: a });
    expect(r.byId.get('Daggers/X').tiers[0].weight).toBe(200);
    expect(r.report.tiers[0]).toMatchObject({ unanimous: false, min: 100, max: 300 });
    // an even count rounds the mean
    const r2 = run(world([o('One', 100), o('Two', 201)]), nothing, { analogues: a });
    expect(r2.byId.get('Daggers/X').tiers[0].weight).toBe(151);
  });

  it('matches by the SAME item level only', () => {
    const w = world([o('One', 100)]);
    w.mods[1].tiers = [tier(1, 100, ['st']), tier(21, 400, ['st'])];
    const r = run(w, nothing, { analogues });
    expect(r.byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weapons);
    expect(r.byId.get('Daggers/X').tiers[1].weightSource).toBe(SOURCE.none);
  });

  it('matches by stat ids, not by text; falls back to the text when a side has no stat ids', () => {
    const w = world([o('One', 100)]);
    w.mods[1].text = 'a different wording';
    expect(run(w, nothing, { analogues }).byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weapons);
    w.mods[1].tiers.forEach((t) => { t.stats = ['other']; });
    expect(run(w, nothing, { analogues }).byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.none);
    w.mods[0].tiers.forEach((t) => { t.stats = []; }); w.mods[1].text = w.mods[0].text;
    expect(run(w, nothing, { analogues }).byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weapons);
  });

  it('wants the same side (prefix/suffix)', () => {
    const w = world([o('One', 100)]); w.mods[1].type = 'prefix';
    expect(run(w, nothing, { analogues }).byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.none);
  });

  it('1.0.0 first: 0.5.0 weapons are the FALLBACK, tagged apart', () => {
    const prev = { mods: [other('One', 40)], bases: [base('One', ['One/Y'])] };
    const r = run(world([]), prev, { analogues });
    expect(weights(r.byId.get('Daggers/X'))).toEqual([40, 80]);
    expect(r.byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weapons050);
    const both = run(world([o('Bows', 500)]), prev, { analogues });
    expect(weights(both.byId.get('Daggers/X'))).toEqual([500, 1000]); // 1.0.0 Bows beats 0.5.0 One
  });

  it('the real analogue table puts one-hand melee first for 1H swords and daggers, two-hand first for 2H', () => {
    expect(WEAPON_ANALOGUES.Daggers[0]).toEqual(['OneHand_Maces', 'Spears']);
    expect(WEAPON_ANALOGUES.OneHand_Swords[0]).toEqual(['OneHand_Maces', 'Spears']);
    expect(WEAPON_ANALOGUES.TwoHand_Swords[0]).toEqual(['TwoHand_Maces', 'Quarterstaves']);
  });

  it('median of an odd and an even list', () => {
    expect([median([3, 1, 2]), median([1, 2]), median([5])]).toEqual([2, 2, 5]);
  });
});

// ---- rule 3 -----------------------------------------------------------------------------------------
describe('rule 3: a renamed shield class takes its 0.5.0 counterpart\'s weights', () => {
  const renamed = { Shields_str: 'Tower' };
  const prev = { mods: [mod('Shields_str/Life', { family: 'Life', tiers: [tier(1, 1000), tier(20, 800)] })], bases: [base('Shields_str', ['Shields_str/Life'])] };
  const cur = { mods: [mod('Tower/Life', { family: 'Life' })], bases: [base('Tower', ['Tower/Life'], { weightsPlaceholder: true })] };

  it('copies the weights, tagged as shield', () => {
    const r = run(cur, prev, { renamedBases: renamed });
    expect(weights(r.byId.get('Tower/Life'))).toEqual([1000, 800]);
    expect(r.byId.get('Tower/Life').tiers[0].weightSource).toBe(SOURCE.shield);
    expect(r.bases[0].weightsAssumed).toBe(true);
  });

  it('a 0.5.0 weight of 1 is NOT "confirmed" on a placeholder class (the class itself had no real weights)', () => {
    const p2 = clone(prev); p2.mods[0].tiers = [tier(1, 1), tier(20, 1)];
    const r = run(cur, p2, { renamedBases: renamed });
    expect(r.byId.get('Tower/Life').tiers[0].weightSource).toBe(SOURCE.shield);
  });

  describe('pools poe2db does not list (Crest Shields)', () => {
    const essMod = (id, over) => mod(id, { source: 'essence', type: 'prefix', family: 'Life', tiers: [{ name: 'Lesser Essence of the Body', ilvl: 16, weight: 0, ranges: [] }, { name: 'Essence of the Body', ilvl: 46, weight: 0, ranges: [] }], ...over });
    const prevP = {
      mods: [
        mod('Shields_str/Life', { family: 'Life', type: 'prefix' }),
        essMod('Shields_str/Essence_Life'),
        essMod('Shields_str/Essence_Gone', { family: 'NotInNormal' }),
        mod('Shields_str/Desecrated_Keep', { source: 'desecrated', text: '+#% to Keep', tiers: [tier(65, 2500)] }),
        mod('Shields_str/Desecrated_Drop', { source: 'desecrated', text: '+#% to Drop', tiers: [tier(65, 2500)] }),
      ],
      bases: [base('Shields_str', ['Shields_str/Life'])],
    };
    prevP.bases[0].pools.essence = { prefixes: ['Shields_str/Essence_Life', 'Shields_str/Essence_Gone'], suffixes: [] };
    prevP.bases[0].pools.desecrated = { prefixes: [], suffixes: ['Shields_str/Desecrated_Keep', 'Shields_str/Desecrated_Drop'] };
    const curP = { mods: [mod('Tower/Life', { family: 'Life', type: 'prefix', weightsPlaceholder: true })], bases: [base('Tower', ['Tower/Life'], { weightsPlaceholder: true })] };
    curP.bases[0].pools.normal = { prefixes: ['Tower/Life'], suffixes: [] };
    const build = () => {
      const r = run(curP, prevP, { renamedBases: renamed });
      const added = buildMissingPools({
        mods: r.mods, bases: r.bases, prevMods: clone(prevP.mods), prevBases: clone(prevP.bases), renamedBases: renamed,
        desecratedTextsFor: () => new Set([normaliseText('+#% to Keep')]),
      }, r.report);
      return { r, added };
    };

    it('copies the desecrated mods RePoE has and the essences whose family is in the normal pool, under new ids', () => {
      const { r, added } = build();
      expect(added.map((m) => m.id).sort()).toEqual(['Tower/Desecrated_Keep', 'Tower/Essence_Life']);
      expect(r.bases[0].pools.desecrated.suffixes).toEqual(['Tower/Desecrated_Keep']);
      expect(r.bases[0].pools.essence.prefixes).toEqual(['Tower/Essence_Life']);
      expect(added.every((m) => m.weightsAssumed && m.tiers.every((t) => t.weightSource === SOURCE.shield))).toBe(true);
      expect(added.find((m) => m.id === 'Tower/Desecrated_Keep').tiers[0].weight).toBe(2500);
      expect(r.report.unmatched.map((u) => u.mod).sort()).toEqual(['Shields_str/Desecrated_Drop', 'Shields_str/Essence_Gone']);
    });

    it('also adds the desecrated mods a sibling class lists that RePoE offers this class and 0.5.0 lacked, once per text', () => {
      const r = run(curP, prevP, { renamedBases: { ...renamed, Other: 'Sib1', Other2: 'Sib2' } });
      const sibMod = (id) => mod(id, { source: 'desecrated', text: '+#% to New', tiers: [tier(65, 2500)] });
      const noMod = mod('Sib1/Desecrated_No', { source: 'desecrated', text: '+#% to Nope', tiers: [tier(65, 2500)] });
      const s1 = base('Sib1', []); s1.pools.desecrated = { prefixes: [], suffixes: ['Sib1/Desecrated_New', 'Sib1/Desecrated_No'] };
      s1.pools.essence = { prefixes: ['Sib1/Essence_x'], suffixes: [] };
      const s2 = base('Sib2', []); s2.pools.desecrated = { prefixes: [], suffixes: ['Sib2/Desecrated_New'] };
      s2.pools.essence = { prefixes: ['Sib2/Essence_x'], suffixes: [] };
      r.mods.push(sibMod('Sib1/Desecrated_New'), noMod, sibMod('Sib2/Desecrated_New'));
      r.bases.push(s1, s2);
      const added = buildMissingPools({
        mods: r.mods, bases: r.bases, prevMods: clone(prevP.mods), prevBases: clone(prevP.bases), renamedBases: { ...renamed, Other: 'Sib1', Other2: 'Sib2' },
        desecratedTextsFor: () => new Set([normaliseText('+#% to Keep'), normaliseText('+#% to New')]),
      }, r.report);
      const fromSib = added.filter((m) => m.id.includes('Desecrated_New'));
      expect(fromSib.map((m) => m.id)).toEqual(['Tower/Desecrated_New']);
      expect(fromSib[0].tiers[0].weightSource).toBe(SOURCE.shield);
      expect(added.some((m) => m.id.includes('Desecrated_No'))).toBe(false); // RePoE does not offer it
    });

    it('a class poe2db DID list pools for is left alone', () => {
      const c2 = clone(curP); c2.bases[0].pools.essence.prefixes = ['Tower/Real'];
      const r = run(c2, prevP, { renamedBases: renamed });
      expect(buildMissingPools({ mods: r.mods, bases: r.bases, prevMods: prevP.mods, prevBases: prevP.bases, renamedBases: renamed, desecratedTextsFor: () => new Set(['x']) }, r.report)).toEqual([]);
    });

    it('keeps essences.json in step, and removes what it added when asked to', () => {
      const { added } = build();
      const file = { count: 1, essences: [{ name: 'the Body', tiers: { LESSER: ['A/Essence_Life'], NORMAL: ['A/Essence_Life'], GREATER: [], PERFECT: [] } }] };
      syncEssences(file, new Set(), added);
      expect(file.essences[0].tiers.LESSER).toEqual(['A/Essence_Life', 'Tower/Essence_Life']);
      expect(file.essences[0].tiers.NORMAL).toEqual(['A/Essence_Life', 'Tower/Essence_Life']);
      syncEssences(file, new Set(['Tower/Essence_Life']), []);
      expect(file.essences[0].tiers.LESSER).toEqual(['A/Essence_Life']);
    });
  });
});

// ---- rule 4 -----------------------------------------------------------------------------------------
describe('rule 4: a tier no rule reaches', () => {
  const prev = { mods: [], bases: [base('W', [])] };
  const cur = { mods: [mod('W/New', { weightsPlaceholder: true }), mod('W/Real', { tiers: [tier(1, 50)] })], bases: [base('W', ['W/New', 'W/Real'])] };

  it('keeps poe2db\'s 1, tagged, listed, and marks the mod and base (default)', () => {
    const r = run(cur, prev);
    expect(weights(r.byId.get('W/New'))).toEqual([1, 1]);
    expect(r.byId.get('W/New').tiers.map((t) => t.weightSource)).toEqual([SOURCE.none, SOURCE.none]);
    expect(r.bases[0].weightsAssumed).toBe(true);
    expect(r.report.unmatched.map((u) => u.mod)).toEqual(['W/New']);
  });

  it('can exclude the mod from the pool instead', () => {
    const r = run(cur, prev, { unmatched: 'exclude' });
    expect(r.bases[0].pools.normal.suffixes).toEqual(['W/Real']);
    expect(r.byId.has('W/New')).toBe(false);
    expect(r.bases[0].weightsAssumed).toBeUndefined();
  });

  it('option bridgeSide takes the weight of a same-text mod that sat on the other side', () => {
    const p2 = { mods: [mod('W/Old', { family: 'New', type: 'prefix', text: 'text of W/New', tiers: [tier(1, 700), tier(20, 600)] })], bases: [base('W', [])] };
    p2.bases[0].pools.normal = { prefixes: ['W/Old'], suffixes: [] };
    const c2 = clone(cur); c2.mods[0].family = 'New';
    expect(run(c2, p2).byId.get('W/New').tiers[0].weightSource).toBe(SOURCE.none);
    const r = run(c2, p2, { bridgeSide: true });
    expect(weights(r.byId.get('W/New'))).toEqual([700, 600]);
    expect(r.byId.get('W/New').tiers[0].weightSource).toBe(SOURCE.otherSide);
  });

  it('option chainInferred lets a new weapon take another weapon\'s weight that was itself inferred', () => {
    const analogues = { Daggers: [['Maces']] };
    // `stats` differ from the new mod's, so the 0.5.0 mace is not itself a source for the dagger's rule 2
    const p2 = { mods: [mod('Maces/Old', { family: 'Crit', tiers: [tier(1, 1000, ['old']), tier(20, 500, ['old'])] })], bases: [base('Maces', ['Maces/Old'])] };
    const c2 = {
      mods: [mod('Maces/New', { family: 'Crit', weightsPlaceholder: true }), mod('Daggers/X')],
      bases: [base('Maces', ['Maces/New']), base('Daggers', ['Daggers/X'], { weightsPlaceholder: true })],
    };
    expect(run(c2, p2, { analogues }).byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.none);
    const r = run(c2, p2, { analogues, chainInferred: true });
    expect(weights(r.byId.get('Daggers/X'))).toEqual([1000, 500]);
    expect(r.byId.get('Daggers/X').tiers[0].weightSource).toBe(SOURCE.weaponsChained);
  });
});

// ---- reruns -----------------------------------------------------------------------------------------
describe('reruns', () => {
  const prev = { mods: [mod('W/Old', { family: 'Crit', tiers: [tier(1, 1000), tier(20, 500)] })], bases: [base('W', ['W/Old'])] };
  const cur = { mods: [mod('W/New', { family: 'Crit', weightsPlaceholder: true })], bases: [base('W', ['W/New'])] };

  it('is idempotent: running again on its own output changes nothing', () => {
    const once = run(cur, prev);
    const twice = run({ mods: once.mods, bases: once.bases }, prev);
    expect(twice.mods).toEqual(once.mods);
    expect(twice.bases).toEqual(once.bases);
  });

  it('is idempotent for built pools too', () => {
    const renamed = { Shields_str: 'Tower' };
    const pv = { mods: [mod('Shields_str/Life', { family: 'Life', type: 'prefix' }), mod('Shields_str/Desecrated_K', { source: 'desecrated', text: 'k', tiers: [tier(65, 2500)] })], bases: [base('Shields_str', [])] };
    pv.bases[0].pools.normal = { prefixes: ['Shields_str/Life'], suffixes: [] };
    pv.bases[0].pools.desecrated = { prefixes: [], suffixes: ['Shields_str/Desecrated_K'] };
    const c = { mods: [mod('Tower/Life', { family: 'Life', type: 'prefix' })], bases: [base('Tower', [], { weightsPlaceholder: true })] };
    c.bases[0].pools.normal = { prefixes: ['Tower/Life'], suffixes: [] };
    const pass = (state) => {
      const r = run(state, pv, { renamedBases: renamed });
      buildMissingPools({ mods: r.mods, bases: r.bases, prevMods: clone(pv.mods), prevBases: clone(pv.bases), renamedBases: renamed, desecratedTextsFor: () => new Set(['k']) }, r.report);
      return { mods: r.mods, bases: r.bases };
    };
    const a = pass(c); const b = pass(a);
    expect(b).toEqual(a);
    expect(a.mods.filter((m) => m.id === 'Tower/Desecrated_K')).toHaveLength(1);
  });

  it('a page that later gains real weights loses every mark (the full run: apply_weights rewrites weights and flags first)', () => {
    const once = run(cur, prev);
    // what apply_weights.mjs does on the next full run once poe2db publishes: real weights, flag gone
    const real = clone({ mods: once.mods, bases: once.bases });
    for (const m of real.mods) { delete m.weightsPlaceholder; m.tiers[0].weight = 77; m.tiers[1].weight = 66; }
    const again = run(real, prev);
    const m = again.byId.get('W/New');
    expect(weights(m)).toEqual([77, 66]);
    expect(m.tiers.every((t) => t.weightSource === undefined)).toBe(true);
    expect(m.weightsAssumed).toBeUndefined();
    expect(again.bases[0].weightsAssumed).toBeUndefined();
    expect(again.report.tiers).toEqual([]);
  });

  it('a base that gains a real page loses its flag, and its built pool mods go', () => {
    const renamed = { Shields_str: 'Tower' };
    const built = mod('Tower/Desecrated_K', { source: 'desecrated', tiers: [{ ...tier(65, 2500), weightSource: SOURCE.shield }], weightsAssumed: true });
    const c = { mods: [mod('Tower/Life', { tiers: [tier(1, 50), tier(20, 50)] }), built], bases: [base('Tower', ['Tower/Life'])] };
    c.bases[0].pools.desecrated = { prefixes: [], suffixes: ['Tower/Desecrated_K'] };
    const r = run(c, { mods: [], bases: [] }, { renamedBases: renamed });
    expect(r.byId.has('Tower/Desecrated_K')).toBe(false);
    expect(r.bases[0].pools.desecrated.suffixes).toEqual([]);
    expect(weights(r.byId.get('Tower/Life'))).toEqual([50, 50]);
  });
});

describe('normaliseText', () => {
  it('lets RePoE markup and ranges meet the shipped text', () => {
    expect(normaliseText('(10-20)% of [Damage] taken [Recoup|Recouped] as Mana')).toBe(normaliseText('#% of Damage taken Recouped as Mana'));
    expect(normaliseText('+1% to all maximum Resistances')).toBe(normaliseText('+#% to all maximum Resistances'));
  });
});
