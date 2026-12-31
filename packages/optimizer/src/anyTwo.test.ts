import { describe, expect, it } from 'vitest';
import { SHIPPED_PATCH_DIR, loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { slotIs } from './markovMethod.ts';
import { distanceToGoal } from './markovRoute.ts';
import { decodeState, encodeState, slotsFilled } from './markovState.ts';
import { startCandidates } from './markovStarts.ts';
import type { McTarget } from './markovState.ts';
import { optimizePareto, type TierTarget } from './optimize.ts';

// "Any two of Fire, Cold and Lightning Resistance": the same choice in two slots (repeats.ts), solved.

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const prices = loadFrozenPrices();
const boots = data.bases.get('Boots_str')!;
const [FIRE, COLD, LIGHTNING] = ['FireResistance', 'ColdResistance', 'LightningResistance'].map((m) => `Boots_str/${m}`) as [string, string, string];
const at = (modId: string, slot?: number): TierTarget => ({ modId, minTierIndex: data.mods.get(modId)!.tiers.length - 3, ...(slot === undefined ? {} : { slot }) });
const any = (slot: number, of = [FIRE, COLD, LIGHTNING]): TierTarget[] => of.map((m) => at(m, slot));
const speed: TierTarget = { modId: 'Boots_str/MovementVelocity', minTierIndex: 2 };
const white = whiteItem(boots, 82);
const solve = (start: ItemState, targets: TierTarget[], opts: MarkovOptions = {}) =>
  markovFromItem(data, prices, start, targets, { restartCost: 0.5, tolerance: 1e-8, ...opts });
const cost = (targets: TierTarget[], start = white): number => {
  const r = solve(start, targets);
  expect([r.feasible, r.bound], r.reason).toEqual([true, 'exact']);
  return r.expectedCost;
};

describe('any two of a choice', () => {
  it('is that many of them: any two of two is both, any three of three all three', () => {
    expect(cost([...any(1, [FIRE, COLD]), ...any(2, [COLD, FIRE])]) / cost([at(FIRE), at(COLD)])).toBeCloseTo(1, 6);
    expect(cost([...any(1), ...any(2), ...any(3)]) / cost([at(FIRE), at(COLD), at(LIGHTNING)])).toBeCloseTo(1, 6);
  });

  // With another modifier wanted: alone, the cheapest way to one ends on two (a Magic item with one, and a Regal that must land on the list).
  it('costs more than any one of them, and less than two of them named', () => {
    const [one, two] = [cost([speed, ...any(1)]), cost([speed, ...any(1), ...any(2)])];
    const named = [[FIRE, COLD], [FIRE, LIGHTNING], [COLD, LIGHTNING]].map((p) => cost([speed, ...p.map((m) => at(m))]));
    expect(two).toBeGreaterThan(one * 1.1);
    expect(two).toBeLessThan(Math.min(...named) * 0.95);
  });

  it('costs what playing it out costs', () => {
    const r = solve(white, [...any(1), ...any(2)], { replay: { runs: 20_000, seed: 5 } });
    if (!r.replay?.ok) throw new Error('not played');
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
  });

  it('is done on an item holding two, and not on one holding one', () => {
    const held = (...ids: string[]): ItemState => ({
      ...white, rarity: 'rare', prefixes: [{ modId: speed.modId, tierName: data.mods.get(speed.modId)!.tiers.at(-1)!.name, tierIlvl: 82 }],
      suffixes: ids.map((modId) => ({ modId, tierName: data.mods.get(modId)!.tiers.at(-1)!.name, tierIlvl: 82 })),
    } as unknown as ItemState);
    const two = [speed, ...any(1), ...any(2)];
    expect(cost(two, held(FIRE, LIGHTNING))).toBe(0);
    expect(cost(two, held(FIRE))).toBeGreaterThan(0);
    // One of the two there: what is left is any one of the other two.
    expect(cost(two, held(FIRE))).toBeCloseTo(cost([speed, at(FIRE), ...any(2, [COLD, LIGHTNING])], held(FIRE)), 6);
  });

  it('is refused past what there is, and where two places share a modifier without asking the same', () => {
    expect(solve(white, [1, 2, 3, 4].flatMap((s) => any(s))).feasible).toBe(false);
    expect(solve(white, [...any(1), ...any(2, [FIRE, COLD])]).feasible).toBe(false);
  });

  it('gives fixed step lists that never aim at one modifier twice', () => {
    const { frontier } = optimizePareto(data, prices, boots, [speed, ...any(1), ...any(2)], { level: 82 });
    expect(frontier.length).toBeGreaterThan(0);
    for (const p of frontier) {
      const aimed = p.steps.flatMap((s) => ('add' in s && typeof s.add === 'string' && s.add !== speed.modId ? [s.add] : []));
      expect(new Set(aimed).size, aimed.join()).toBe(2);
    }
  });
});

describe('a choice asked twice, read off a state', () => {
  // Position 0 is a modifier of its own; 1, 2 and 3 are the choice, asked in the last two slots.
  const masks = [0b0001, 0b1110, 0b1110];
  const st = (present: number, blocked = 0) => decodeState(encodeState(present, blocked, 0, 0, 0, 'rare'));

  it('fills one place for each of its modifiers there', () => {
    expect([0, 0b0010, 0b0110, 0b1110, 0b0111].map((p) => slotsFilled(p, masks))).toEqual([0, 1, 2, 2, 3]);
    expect([0, 0b0010, 0b0110, 0b0111].map((p) => distanceToGoal(st(p), masks, 0))).toEqual([3, 2, 1, 0]);
  });

  it('reads the first place as filled first, then what is stuck', () => {
    const read = (present: number, blocked = 0) => [1, 2].map((s) => slotIs(st(present, blocked), masks, s));
    expect(read(0)).toEqual(['missing', 'missing']);
    expect(read(0b0100)).toEqual(['present', 'missing']);
    expect(read(0b0100, 0b0010)).toEqual(['present', 'blocked']);
    expect(read(0, 0b0010)).toEqual(['blocked', 'missing']);
    expect(read(0b1010)).toEqual(['present', 'present']);
  });

  it('is offered as an item to buy with one of them or with two, never three', () => {
    const list = ['A', 'F', 'C', 'L'].map((id, i): McTarget => ({
      mods: [{ mod: { id, source: 'normal', type: i === 0 ? 'prefix' : 'suffix', family: id, tags: [], text: id, tiers: [] }, minIndex: 0 }],
      type: i === 0 ? 'prefix' : 'suffix', fractured: false,
    }));
    const rows = startCandidates({ list, slotMasks: masks, rarities: ['rare'], encode: encodeState, valueAt: (k) => decodeState(k).present });
    const names = rows.map((r) => r.present.map((ids) => ids.join('|')).join('+')).sort();
    expect(names).toEqual(['', 'A', 'A+C', 'A+C+L', 'A+F', 'A+F+C', 'A+F+L', 'C', 'C+L', 'F', 'F+C', 'F+L', 'L', 'A+L'].sort());
  });
});
