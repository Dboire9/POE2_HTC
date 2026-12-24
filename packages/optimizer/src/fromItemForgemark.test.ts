import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import type { Prices } from './cost.ts';
import type { ParetoResult, TierTarget } from './optimize.ts';
import { optimizeFromItem } from './fromItem.ts';

// A Ring (Forgemarks of Gold), hand-computed: two wanted mods, A (prefix, weight 3 + 1 over two tiers) and
// B (suffix, weight 1), among heavier junk. Every tier is item level 1, so no grade's floor shuts anything out.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][]): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const ringBase: ItemBase = {
  id: 'R', name: 'R', category: 'Rings',
  pools: {
    normal: { prefixes: ['A', 'J1', 'J2', 'J3'], suffixes: ['B', 'K1', 'K2', 'K3'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
// The same pool on a base no Forgemark fits (no material for the category).
const tabletBase: ItemBase = { ...ringBase, id: 'T', name: 'T', category: 'Tablet' };
const data: PatchData = {
  patch: 't', bases: new Map([[ringBase.id, ringBase], [tabletBase.id, tabletBase]]),
  mods: new Map([
    mod('A', 'prefix', [['a1', 3], ['a2', 1]]), mod('B', 'suffix', [['b1', 1]]),
    mod('J1', 'prefix', [['j1', 6]]), mod('J2', 'prefix', [['j2', 6]]), mod('J3', 'prefix', [['j3', 6]]),
    mod('K1', 'suffix', [['k1', 6]]), mod('K2', 'suffix', [['k2', 6]]), mod('K3', 'suffix', [['k3', 6]]),
  ].map((m) => [m.id, m])),
};
/** Every currency a route might reach is priced (a missing one is UNAVAILABLE, never free). */
const prices: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 12, annul: 12, chaos: 12 },
  omens: {},
  forgemarks: { gold: 1, gold_greater: 3, gold_perfect: 9 },
};
const noForgemarks: Prices = { currency: prices.currency, omens: {} };
const rare = (pre: string[], suf: string[], base: ItemBase = ringBase): ItemState => ({
  base, level: 64, rarity: 'rare',
  prefixes: pre.map((modId) => ({ modId, tierName: modId.toLowerCase() })),
  suffixes: suf.map((modId) => ({ modId, tierName: modId.toLowerCase() })),
});
const forged = (r: ParetoResult) =>
  r.frontier.filter((p) => p.steps.some((s) => s.currency === 'forgemark'));
const onlyStep = (steps: readonly PlanStep[]) => {
  expect(steps).toHaveLength(1);
  const s = steps[0]!;
  if (s.currency !== 'forgemark') throw new Error(`expected a Forgemark, got ${s.currency}`);
  return s;
};

describe('Forgemarks in the held-item step routes (fromItem.ts)', () => {
  it('marks a junk mod and aims the reveal at the missing target (P = 4/28, hand-computed)', () => {
    // Held J2 J1 / B K1; want A and B. Leave J2 and K1 (one free slot each side), mark J1, reveal.
    // The reveal rolls onto J2 / B K1, never a family still on the item — but J1, the mod it replaced, can
    // come back (ruling 2026-12-21): A 4 + J1 6 + J3 6 + K2 6 + K3 6 = 28, so P(A) = 4/28.
    const start = rare(['J2', 'J1'], ['B', 'K1']);
    const targets: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
    const r = optimizeFromItem(data, prices, start, targets, { spare: { prefixes: 1, suffixes: 1 } });
    const plan = forged(r).find((p) => p.steps.length === 1 && p.steps[0]!.currency === 'forgemark'
      && (p.steps[0]!.tier ?? 'base') === 'base');
    expect(plan).toBeDefined();
    const step = onlyStep(plan!.steps);
    expect(step.marks).toEqual(['J1']);
    expect(step.adds.map((t) => t.modId)).toEqual(['A']);
    expect(plan!.probability).toBeCloseTo(4 / 28, 12);
    // One basic Gold Forgemark, priced once.
    expect(plan!.cost.perAttempt).toBeCloseTo(1, 12);
  });

  it('reveals two marks at once, each aimed at a target (P = 4/29·1/25 + 1/29·4/28, hand-computed)', () => {
    // Held J2 J1 / K2 K1; want A and B. Mark J1 and K1; the two draws roll onto J2 / K2, never J2 or K2:
    // A 4 + J1 6 + J3 6 + B 1 + K1 6 + K3 6 = 29. P(A then B) = 4/29 · 1/25, P(B then A) = 1/29 · 4/28.
    const start = rare(['J2', 'J1'], ['K2', 'K1']);
    const targets: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
    const r = optimizeFromItem(data, prices, start, targets, { spare: { prefixes: 1, suffixes: 1 } });
    const plan = forged(r).find((p) => p.steps.length === 1 && p.steps[0]!.currency === 'forgemark'
      && (p.steps[0]!.tier ?? 'base') === 'base' && p.steps[0]!.marks.length === 2);
    expect(plan).toBeDefined();
    const step = onlyStep(plan!.steps);
    expect([...step.marks].sort()).toEqual(['J1', 'K1']);
    expect(plan!.probability).toBeCloseTo(4 / 29 / 25 + 1 / 29 / 7, 12);
    // Two marks spend two Forgemarks.
    expect(plan!.cost.perAttempt).toBeCloseTo(2, 12);
  });

  it('leaves the routes exactly as they were with no Forgemark price, on a base that takes none, or when excluded', () => {
    const start = rare(['J2', 'J1'], ['B', 'K1']);
    const targets: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
    const opts = { spare: { prefixes: 1, suffixes: 1 } };
    const before = optimizeFromItem(data, noForgemarks, start, targets, opts);
    const shape = (r: ParetoResult) => r.frontier.map((p) => [p.probability, p.cost.perAttempt, p.steps.map((s) => s.currency)]);
    expect(forged(before)).toHaveLength(0);
    // Excluding every grade is the same craft as pricing none.
    const excluded = optimizeFromItem(data, prices, start, targets, {
      ...opts, policy: { excluded: new Set(['forgemark', 'forgemark_greater', 'forgemark_perfect']) },
    });
    expect(shape(excluded)).toEqual(shape(before));
    expect(excluded.plansEvaluated).toBe(before.plansEvaluated);
    // A base no Forgemark fits: the sheet's prices never reach it.
    const tablet = optimizeFromItem(data, prices, rare(['J2', 'J1'], ['B', 'K1'], tabletBase), targets, opts);
    expect(forged(tablet)).toHaveLength(0);
  });

  it('never marks an item that already holds a fractured mod, and marks a desecrated one like the rest', () => {
    const targets: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
    const opts = { spare: { prefixes: 1, suffixes: 1 } };
    const fractured = rare(['J2', 'J1'], ['B', 'K1']);
    const withFracture: ItemState = { ...fractured, suffixes: [{ modId: 'B', tierName: 'b1', fractured: true }, fractured.suffixes[1]!] };
    expect(forged(optimizeFromItem(data, prices, withFracture, targets, opts))).toHaveLength(0);
    const desecrated: ItemState = { ...fractured, prefixes: [fractured.prefixes[0]!, { modId: 'J1', tierName: 'j1', desecrated: true }] };
    const r = optimizeFromItem(data, prices, desecrated, targets, opts);
    const marked = forged(r).flatMap((p) => p.steps.flatMap((s) => (s.currency === 'forgemark' ? s.marks : [])));
    expect(marked).toContain('J1');
  });

  it('never marks a present target', () => {
    const start = rare(['J2', 'J1'], ['B', 'K1']);
    const r = optimizeFromItem(data, prices, start, [{ modId: 'A' }, { modId: 'B' }]);
    expect(forged(r).length).toBeGreaterThan(0);
    for (const p of forged(r)) {
      for (const s of p.steps) if (s.currency === 'forgemark') expect(s.marks).not.toContain('B');
    }
  });
});
