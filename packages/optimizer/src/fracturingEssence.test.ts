import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from '../../engine/src/index.ts';
import { evaluatePlanFrom } from '../../engine/src/index.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { Prices } from './cost.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { McAction } from './markovActions.ts';
import { cheapestRemover } from './removerPick.ts';

// Essence of the Breach gives "+20% to Maximum Quality" as "a new guaranteed FRACTURED Crafted modifier" (poe2db,
// 2026-12-24; a player's video). Until then its modifier could be removed again here, and the item still marked.
const mod = (id: string, type: 'prefix' | 'suffix', source: Mod['source'] = 'normal', x: Partial<Mod> = {}): Mod => ({
  id, source, type, family: id, tags: [], text: id, tiers: [{ name: source === 'normal' ? 't1' : `Essence ${id}`, ilvl: 1, weight: source === 'normal' ? 100 : 0, ranges: [] }], ...x,
});
const base: ItemBase = {
  id: 'R', name: 'R', category: 'Rings',
  pools: {
    normal: { prefixes: ['A', 'J'], suffixes: ['B', 'K'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: ['BR', 'OR'], suffixes: [] },
  },
};
const patch = (fractures: boolean): PatchData => ({
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('A', 'prefix'), mod('J', 'prefix'), mod('B', 'suffix'), mod('K', 'suffix'),
    mod('BR', 'prefix', 'perfect_essence', fractures ? { fractures: true } : {}), mod('OR', 'prefix', 'perfect_essence'),
  ].map((m) => [m.id, m])),
});
const data = patch(true);
const on = (...ids: string[]): PlacedMod[] => ids.map((modId) => ({ modId, tierName: modId === 'BR' ? 'Essence BR' : 't1' }));
const rare = (prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({ base, level: 64, rarity: 'rare', prefixes, suffixes });
const forgemarks = (moves: Iterable<McAction>): number => [...moves].filter((a) => a.currency === 'forgemark').length;

describe('an essence whose modifier lands fractured', () => {
  it('nothing removes it again: an Annulment after it takes the other modifier for certain', () => {
    const steps = [
      { currency: 'perfect-essence', add: 'BR', remove: 'J' } as const,
      { currency: 'annul', remove: 'K' } as const,
    ];
    // The essence takes J (one of two); then K is the only removable modifier, where it was one of two.
    expect(evaluatePlanFrom(data, rare(on('J'), on('K')), steps).total).toBeCloseTo(1 / 2, 12);
    expect(evaluatePlanFrom(patch(false), rare(on('J'), on('K')), steps).total).toBeCloseTo(1 / 4, 12);
  });

  it('the average cost counts on it staying, by hand', () => {
    // Held: the essence's modifier and J; wanted: that modifier alone. One Annulment (10) takes J for certain. Loose,
    // half of them would have taken the wanted one, and the essence (5) puts it back in J's place: 12.5.
    const sheet: Prices = { currency: { annul: 10, perfect_essence: 5 }, omens: {} };
    const cost = (d: PatchData) => markovFromItem(d, sheet, rare(on('BR', 'J'), []), [{ modId: 'BR' }], { tolerance: 1e-9 }).expectedCost;
    expect(cost(data)).toBeCloseTo(10, 9);
    expect(cost(patch(false))).toBeCloseTo(12.5, 6);
  });

  it('an item that carries it takes no Forgemark, and playing the plan out agrees with its cost', () => {
    const sheet: Prices = {
      currency: { exalt: 40, annul: 40, chaos: 40, perfect_essence: 5 }, omens: {}, forgemarks: { gold: 1 },
    };
    const start = rare(on('J'), on('K'));
    const opts = { spare: { prefixes: 1, suffixes: 2 }, tolerance: 1e-9 };
    const r = markovFromItem(data, sheet, start, [{ modId: 'BR' }, { modId: 'A' }], { ...opts, replay: { runs: 20_000, seed: 5 } });
    expect(r.bound).toBe('exact');
    if (!r.replay?.ok) throw new Error('no replay');
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
    // Every state holding the essence's modifier (position 0) and nothing a reveal fractured.
    const holding = [...r.policy].filter(([k]) => !k.includes(':f') && (Number(k.split(':')[0]) & 1) === 1);
    expect(holding.length).toBeGreaterThan(0);
    expect(forgemarks(holding.map(([, a]) => a))).toBe(0);
    // The same craft with a loose modifier does mark such an item: the rule is what stops it.
    const loose = markovFromItem(patch(false), sheet, start, [{ modId: 'BR' }, { modId: 'A' }], opts);
    expect(forgemarks([...loose.policy].filter(([k]) => !k.includes(':f') && (Number(k.split(':')[0]) & 1) === 1).map(([, a]) => a))).toBeGreaterThan(0);
  });

  it('is never what the essence cycle spends to take a desecrated modifier off', () => {
    const sheet: Prices = { currency: { 'essence:perfect:BR': 1, 'essence:perfect:OR': 9 }, omens: {} };
    expect(cheapestRemover(data, sheet, undefined, ['BR', 'OR'], 64)).toBe('OR');
    expect(cheapestRemover(patch(false), sheet, undefined, ['BR', 'OR'], 64)).toBe('BR');
  });

  it('played out on real items it stays on too: a Chaos Orb after it never takes it', () => {
    // The essence is dear and a Chaos Orb cheap: put it on once, then roll the other modifier into A.
    const sheet: Prices = { currency: { chaos: 5, perfect_essence: 200 }, omens: {} };
    const r = markovFromItem(data, sheet, rare(on('J'), on('K')), [{ modId: 'BR' }, { modId: 'A' }],
      { tolerance: 1e-9, replay: { runs: 6_000, seed: 5 } });
    if (!r.replay?.ok) throw new Error('no replay');
    expect(r.replay.movesPerCraft['chaos'] ?? 0).toBeGreaterThan(0.5);
    expect(r.replay.movesPerCraft['perfect-essence']).toBe(1);
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
  });

  it('is Essence of the Breach alone in the shipped data', () => {
    const ids = [...loadShippedPatch(SHIPPED_PATCH_DIR).mods.values()].filter((m) => m.fractures).map((m) => m.id).sort();
    expect(ids).toEqual(['Amulets/PerfectEssence_LocalMaximumQuality', 'Rings/PerfectEssence_LocalMaximumQuality']);
  });
});
