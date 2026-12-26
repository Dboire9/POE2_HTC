// Forgemarks (Conquerors of Wraeclast reforging): mark mods, reveal them all at once into FRACTURED mods
// from the normal pool. poe2db `/us/Forgemarks` plus the maintainer's rulings of 2026-12-19 and 2026-12-21
// (a reveal CAN roll the family of the mod a mark replaced) — see
// engineering-notes "Game mechanics: Forgemarks".
//
// Hand-computed against a tiny synthetic pool, as greaterExalt.test.ts is: every expectation is written
// out as the arithmetic it comes from, so a number the implementation produced confirms nothing.

import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './index.ts';
import { evaluatePlanFrom, planStates } from './plan.ts';
import { FORGEMARK_BY_CATEGORY, forgemarkMaterialFor, forgemarkProbability } from './probability.ts';
import { FORGEMARK_FLOOR } from './types.ts';
import { loadPatch } from './loadPatch.ts';
import { SHIPPED_PATCH_DIR } from './loadPatch.ts';
import { familiesOf, modTierWeight } from './pool.ts';

const W: Record<string, number> = { P1: 300, P2: 200, P3: 500, P4: 250, S1: 100, S2: 400, S3: 150, S4: 350 };
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const mod = (id: string, type: 'prefix' | 'suffix', tiers = [tier('t1', 1, W[id]!)]): Mod =>
  ({ id, source: 'normal', type, family: `fam_${id}`, tags: [], text: id, tiers });
const ALL = [
  mod('P1', 'prefix'), mod('P2', 'prefix'), mod('P3', 'prefix'), mod('P4', 'prefix'),
  mod('S1', 'suffix'), mod('S2', 'suffix'), mod('S3', 'suffix'), mod('S4', 'suffix'),
];
// A category a Forgemark fits (Gold), so the material gate is open for every test below but its own.
const base: ItemBase = {
  id: 'B', name: 'B', category: 'Rings',
  pools: {
    normal: { prefixes: ['P1', 'P2', 'P3', 'P4'], suffixes: ['S1', 'S2', 'S3', 'S4'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const withMods = (extra: Mod[] = []): PatchData =>
  ({ patch: 't', mods: new Map([...ALL, ...extra].map((m) => [m.id, m])), bases: new Map([['B', base]]) });
const data = withMods();

const placed = (modId: string, extra: Partial<PlacedMod> = {}): PlacedMod => ({ modId, tierName: 't1', ...extra });
const item = (prefixes: (string | PlacedMod)[], suffixes: (string | PlacedMod)[], rarity: ItemState['rarity'] = 'rare'): ItemState => ({
  base, level: 64, rarity,
  prefixes: prefixes.map((p) => (typeof p === 'string' ? placed(p) : p)),
  suffixes: suffixes.map((p) => (typeof p === 'string' ? placed(p) : p)),
});
const t = (modId: string, minTierIndex?: number) => (minTierIndex === undefined ? { modId } : { modId, minTierIndex });
// Four mods, two per side: the smallest item a Forgemark takes.
const four = item(['P1', 'P2'], ['S1', 'S2']);

describe('Forgemark reveal — one mark', () => {
  it('draws from the normal pool minus the families still on the item', () => {
    // Mark P1. Held: P2, S1, S2. Pool: P1 300 + P3 500 + P4 250 + S3 150 + S4 350 = 1550.
    expect(forgemarkProbability(data, four, ['P1'], [t('P3')])).toBeCloseTo(500 / 1550, 12);
  });

  it('CAN roll the replaced mod back (ruling 2026-12-21) — P1 itself scores its weight', () => {
    // P1 left the item with its mark, so its family is free again.
    expect(forgemarkProbability(data, four, ['P1'], [t('P1')])).toBeCloseTo(300 / 1550, 12);
  });

  it('lands on EITHER side while that side has room — a marked prefix can reveal a suffix', () => {
    expect(forgemarkProbability(data, four, ['P1'], [t('S3')])).toBeCloseTo(150 / 1550, 12);
  });

  it('a full side is out of the draw', () => {
    // P1 P2 P3 | S1. Mark S1: the prefix side holds three, so P4 can never land, and the suffix pool is
    // S1 100 + S2 400 + S3 150 + S4 350 = 1000.
    const full = item(['P1', 'P2', 'P3'], ['S1']);
    expect(forgemarkProbability(data, full, ['S1'], [t('P4')])).toBe(0);
    expect(forgemarkProbability(data, full, ['S1'], [t('S3')])).toBeCloseTo(150 / 1000, 12);
  });
});

describe('Forgemark reveal — several marks, revealed at once', () => {
  it('sums both orders and never repeats a family between the draws', () => {
    // Mark P1 and S1. Held: P2, S2. Pool: P1 300 + P3 500 + P4 250 + S1 100 + S3 150 + S4 350 = 1650.
    const expected = (500 / 1650) * (150 / (1650 - 500)) + (150 / 1650) * (500 / (1650 - 150));
    expect(forgemarkProbability(data, four, ['P1', 'S1'], [t('P3'), t('S3')])).toBeCloseTo(expected, 12);
  });

  it('two marks for one target: the target may come on either draw', () => {
    // P3 first: 500/1650. Else one of the other five first, then P3 out of what is left.
    const expected = 500 / 1650
      + (300 / 1650) * (500 / 1350) + (250 / 1650) * (500 / 1400) + (100 / 1650) * (500 / 1550)
      + (150 / 1650) * (500 / 1500) + (350 / 1650) * (500 / 1300);
    expect(forgemarkProbability(data, four, ['P1', 'S1'], [t('P3')])).toBeCloseTo(expected, 12);
  });
});

describe('Forgemark grades and tier targets', () => {
  // P3 with a low roll (ilvl 1, 300) and a high one (ilvl 60, 200): still 500 in all.
  const hiLo = mod('P3', 'prefix', [tier('lo', 1, 300), tier('hi', 60, 200)]);
  const d = withMods([hiLo]);

  it('a target landing below its tier is a failure: only the high roll counts, out of the full pool', () => {
    expect(forgemarkProbability(d, four, ['P1'], [t('P3', 1)])).toBeCloseTo(200 / 1550, 12);
  });

  it('a Greater Forgemark (floor 35) takes the lower tiers out, but no mod entirely', () => {
    expect(FORGEMARK_FLOOR.greater).toBe(35);
    expect(FORGEMARK_FLOOR.perfect).toBe(50);
    // P3 loses its `lo`; the others only have an ilvl-1 tier and keep it: P1 300 + P3 200 + P4 250 + S3 150 + S4 350 = 1250.
    expect(forgemarkProbability(d, four, ['P1'], [t('P3')], { currencyTier: 'greater' })).toBeCloseTo(200 / 1250, 12);
    expect(forgemarkProbability(d, four, ['P1'], [t('S3')], { currencyTier: 'greater' })).toBeCloseTo(150 / 1250, 12);
  });
});

describe('Forgemark — what it refuses', () => {
  it('takes a Magic item, which holds one modifier a side (the maintainer, 2026-12-26); nothing on a Normal one', () => {
    expect(forgemarkProbability(data, item(['P1'], [], 'normal'), ['P1'], [t('P3')])).toBe(0);
    const rare = forgemarkProbability(data, item(['P1'], ['S1']), ['P1'], [t('P3')]);
    const magic = forgemarkProbability(data, item(['P1'], ['S1'], 'magic'), ['P1'], [t('P3')]);
    expect(rare).toBeGreaterThan(0);
    expect(magic).toBeGreaterThan(rare); // its suffix is full, so the reveal is a prefix
    expect(forgemarkProbability(data, item(['P1'], ['S1'], 'magic'), ['P1'], [t('S3')])).toBe(0);
  });

  it('takes a Rare with a single modifier: no source asks for four (the maintainer, 2026-12-23)', () => {
    expect(forgemarkProbability(data, item(['P1'], []), ['P1'], [t('P3')])).toBeGreaterThan(0);
  });

  it('a basic one stops at item level 64; Greater and Perfect go on', () => {
    // P3 can roll at level 60, above every grade's floor.
    const d = withMods([mod('P3', 'prefix', [tier('hi', 60, 200)])]);
    const at = (level: number, currencyTier: 'base' | 'greater' | 'perfect') =>
      forgemarkProbability(d, { ...four, level }, ['P1'], [t('P3')], { currencyTier });
    expect(at(64, 'base')).toBeGreaterThan(0);
    expect(at(65, 'base')).toBe(0);
    expect(at(65, 'greater')).toBeGreaterThan(0);
    expect(at(100, 'perfect')).toBeGreaterThan(0);
  });

  it('refuses an item already holding a fractured mod', () => {
    const fr = item(['P1', placed('P2', { fractured: true })], ['S1', 'S2']);
    expect(forgemarkProbability(data, fr, ['P1'], [t('P3')])).toBe(0);
  });

  // The maintainer's ruling of 2026-12-24, after a player's video did it (2026-12-19 had said no).
  it('marks a desecrated mod like any other, by flag or by pool', () => {
    const flagged = item([placed('P1', { desecrated: true }), 'P2'], ['S1', 'S2']);
    const plain = forgemarkProbability(data, item(['P1', 'P2'], ['S1', 'S2']), ['P1'], [t('P3')]);
    expect(plain).toBeGreaterThan(0);
    expect(forgemarkProbability(data, flagged, ['P1'], [t('P3')])).toBe(plain);
    const carved: Mod = { ...mod('D1', 'prefix'), source: 'desecrated' };
    expect(forgemarkProbability(withMods([carved]), item(['D1', 'P2'], ['S1', 'S2']), ['D1'], [t('P3')])).toBeGreaterThan(0);
  });

  it('refuses a mark not on the item, a mark named twice, and no mark at all', () => {
    expect(forgemarkProbability(data, four, ['P4'], [t('P3')])).toBe(0);
    expect(forgemarkProbability(data, four, ['P1', 'P1'], [t('P3')])).toBe(0);
    expect(forgemarkProbability(data, four, [], [t('P3')])).toBe(0);
  });

  it('marks a throwaway: it leaves the item, so its unknown family never enters the draw', () => {
    // Held: P2, S1, S2. Pool: P1 300 + P3 500 + P4 250 + S3 150 + S4 350 = 1550.
    const tw = item([placed('throwaway:1', { throwaway: true }), 'P2'], ['S1', 'S2']);
    expect(forgemarkProbability(data, tw, ['throwaway:1'], [t('P3')])).toBeCloseTo(500 / 1550, 12);
  });

  it('refuses a base no Forgemark fits', () => {
    const tablet: ItemBase = { ...base, category: 'Tablets' };
    const onTablet: ItemState = { ...four, base: tablet };
    expect(forgemarkProbability(data, onTablet, ['P1'], [t('P3')])).toBe(0);
  });
});

describe('Forgemark as a plan step', () => {
  it('leaves the revealed mods FRACTURED at the tier asked, with the marks gone', () => {
    const steps = [{ currency: 'forgemark' as const, marks: ['P1'], adds: [t('P3')] }];
    const r = evaluatePlanFrom(data, four, steps);
    expect(r.total).toBeCloseTo(500 / 1550, 12);
    const after = planStates(data, four, [...steps, { currency: 'annul' as const, remove: 'P2' }])[1]!;
    expect(after.prefixes.map((p) => p.modId)).toEqual(['P2', 'P3']);
    expect(after.prefixes.find((p) => p.modId === 'P3')?.fractured).toBe(true);
    expect(after.prefixes.find((p) => p.modId === 'P2')?.fractured).toBeUndefined();
  });

  it('a step route names every reveal: one add per mark, or the step scores 0', () => {
    const short = { currency: 'forgemark' as const, marks: ['P1', 'S1'], adds: [t('P3')] };
    expect(evaluatePlanFrom(data, four, [short]).total).toBe(0);
  });

  it('cannot Forgemark again once something is fractured', () => {
    const twice = [
      { currency: 'forgemark' as const, marks: ['P1'], adds: [t('P3')] },
      { currency: 'forgemark' as const, marks: ['P2'], adds: [t('P4')] },
    ];
    expect(evaluatePlanFrom(data, four, twice).steps[1]!.prob).toBe(0);
  });
});

describe('FORGEMARK_BY_CATEGORY — which material each shipped base takes', () => {
  const shipped = loadPatch(SHIPPED_PATCH_DIR);
  const categories = [...new Set([...shipped.bases.values()].map((b) => b.category))];

  it('maps every shipped category but Tablets, and nothing it does not know', () => {
    const missing = categories.filter((c) => c !== 'Tablets' && forgemarkMaterialFor(c) === undefined);
    expect(missing).toEqual([]);
    expect(forgemarkMaterialFor('Tablets')).toBeUndefined();
    expect(forgemarkMaterialFor('Jewels')).toBeUndefined();
    expect(forgemarkMaterialFor('constructor')).toBeUndefined();
  });

  it('Belts take Hide (Armour or Belt), not the jewellery grouping the bones use', () => {
    expect(FORGEMARK_BY_CATEGORY.Belts).toBe('hide');
    expect(FORGEMARK_BY_CATEGORY.Quivers).toBe('iron');
    expect(FORGEMARK_BY_CATEGORY.Bucklers).toBe('hide');
    expect(FORGEMARK_BY_CATEGORY.Foci).toBe('hide');
    expect(FORGEMARK_BY_CATEGORY.Rings).toBe('gold');
    expect(FORGEMARK_BY_CATEGORY.Amulets).toBe('gold');
  });
});

// ── Monte-Carlo, on the SHIPPED data ─────────────────────────────────────────────────────────────
// Samples the RULE from its description — remove the marked mods, then draw one per mark from the
// normal pool, families excluded (held, and between draws), each side capped — sharing no
// code with `forgemarkProbability`, so a bug in it cannot agree with itself.
describe('forgemarkProbability — matches Monte-Carlo on a shipped Ring', () => {
  const shipped = loadPatch(SHIPPED_PATCH_DIR);
  const rings = shipped.bases.get('Rings')!;
  const LEVEL = 64; // the highest a basic Forgemark works on
  const pre = rings.pools.normal.prefixes.filter((id) => modTierWeight(shipped.mods.get(id)!, 0, LEVEL, 0) > 0);
  const suf = rings.pools.normal.suffixes.filter((id) => modTierWeight(shipped.mods.get(id)!, 0, LEVEL, 0) > 0);
  const top = (ids: string[]) => ids.slice().sort((a, b) =>
    modTierWeight(shipped.mods.get(b)!, 0, LEVEL, 0) - modTierWeight(shipped.mods.get(a)!, 0, LEVEL, 0));
  const [p1, p2, p3] = top(pre);
  const [s1, s2, s3] = top(suf);
  const held: ItemState = {
    base: rings, level: LEVEL, rarity: 'rare',
    prefixes: [{ modId: p1!, tierName: '' }, { modId: p2!, tierName: '' }],
    suffixes: [{ modId: s1!, tierName: '' }, { modId: s2!, tierName: '' }],
  };

  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  }
  const sim = (rng: () => number, marks: string[], floor: number): Set<string> => {
    const keepP = held.prefixes.map((p) => p.modId).filter((id) => !marks.includes(id));
    const keepS = held.suffixes.map((p) => p.modId).filter((id) => !marks.includes(id));
    const occ = new Set([...keepP, ...keepS].flatMap((id) => familiesOf(shipped.mods.get(id)!)));
    const entry = (id: string, side: 'p' | 's') => ({ id, side, fam: familiesOf(shipped.mods.get(id)!), w: modTierWeight(shipped.mods.get(id)!, floor, LEVEL, 0) });
    const P = rings.pools.normal.prefixes.map((id) => entry(id, 'p')).filter((x) => x.w > 0);
    const S = rings.pools.normal.suffixes.map((id) => entry(id, 's')).filter((x) => x.w > 0);
    let pf = keepP.length; let sf = keepS.length;
    const out = new Set<string>();
    for (let k = 0; k < marks.length; k++) {
      const pool = [...(pf < 3 ? P : []), ...(sf < 3 ? S : [])].filter((x) => !x.fam.some((f) => occ.has(f)));
      let tot = 0;
      for (const x of pool) tot += x.w;
      if (tot === 0) break;
      let r = rng() * tot;
      let pick = pool[pool.length - 1]!;
      for (const x of pool) { r -= x.w; if (r < 0) { pick = x; break; } }
      for (const f of pick.fam) occ.add(f);
      out.add(pick.id);
      if (pick.side === 'p') pf++; else sf++;
    }
    return out;
  };
  const RUNS = 300_000;
  const mc = (marks: string[], targets: string[], floor: number, seed: number): number => {
    const rng = mulberry32(seed);
    let ok = 0;
    for (let i = 0; i < RUNS; i++) { const got = sim(rng, marks, floor); if (targets.every((x) => got.has(x))) ok++; }
    return ok / RUNS;
  };
  const tol = (p: number) => 4 * Math.sqrt(Math.max(p * (1 - p), 1e-7) / RUNS) + 1e-4;

  it('one mark, a prefix target', () => {
    const a = forgemarkProbability(shipped, held, [p1!], [{ modId: p3! }]);
    expect(a).toBeGreaterThan(0);
    expect(Math.abs(a - mc([p1!], [p3!], 0, 3))).toBeLessThan(tol(a));
  });

  it('two marks, a prefix and a suffix target, at Greater', () => {
    const a = forgemarkProbability(shipped, held, [p1!, s1!], [{ modId: p3! }, { modId: s3! }], { currencyTier: 'greater' });
    expect(a).toBeGreaterThan(0);
    expect(Math.abs(a - mc([p1!, s1!], [p3!, s3!], FORGEMARK_FLOOR.greater, 5))).toBeLessThan(tol(a));
  });
});
