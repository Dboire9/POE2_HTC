import { describe, expect, it } from 'vitest';
import type { AffixType, ItemState, PlacedMod } from '../../engine/src/types.ts';
import { boneOffers } from '../../engine/src/bone.ts';
import { desecrationOmenForMod } from '../../engine/src/probability.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { limitsOf } from '../../engine/src/item.ts';
import { createBone, type BoneRoll, type Hands } from './markovBone.ts';
import type { McTarget, StateKey } from './markovState.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const BOSSES = ['blackblooded', 'liege', 'sovereign'] as const;
const SIDES = ['prefix', 'suffix'] as const;
const targetOf = (id: string): McTarget => {
  const mod = data.mods.get(id)!;
  return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
};
const NOTHING = { looped: false, floor: 0, junk: { prefix: 0, suffix: 0 }, open: { prefix: true, suffix: true } } as const;
/** P(a hand shows this place), and with `side` only that side's hands. */
const shows = ({ cards, p }: Hands, place: number): number =>
  p.reduce((sum, q, h) => (cards.subarray(3 * h, 3 * h + 3).includes(place) ? sum + q : sum), 0);

/**
 * The hands the true cost plays from, against the engine's own odds of what a bone shows (bone.ts), which the step planners
 * and Odds of one orb read: two ways of working out one rule.
 */
describe('a boss omen’s hands', () => {
  for (const category of ['Amulets', 'Wands', 'Bows', 'Rings']) {
    it(`${category}: every modifier is shown as often as the engine says, on one side and on both`, () => {
      const base = data.bases.get(category)!;
      const item: ItemState = { base, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
      let checked = 0;
      for (const id of [...base.pools.desecrated.prefixes, ...base.pools.desecrated.suffixes]) {
        const boss = desecrationOmenForMod(data.mods.get(id)!)!;
        const list = [targetOf(id)];
        const deal = createBone({ data, pools: base.pools, level: 82, list, blocks: new Map(), junkHolds: undefined });
        for (const only of [undefined, ...SIDES]) {
          const open = { prefix: only !== 'suffix', suffix: only !== 'prefix' };
          const draw = deal({ ...NOTHING, taken: 0, open, boss }, (card, side) => `${side}|${card}` as unknown as StateKey);
          const at = draw === undefined ? -1 : [...draw.dist.keys()].indexOf(`${list[0]!.type}|0` as unknown as StateKey);
          const want = boneOffers(data, item, id, { boss, ...(only ? { constrainTo: only } : {}) });
          expect(at < 0 ? 0 : shows(draw!.hands, at), `${id} ${only}`).toBeCloseTo(want, 12);
          if (draw) expect(draw.hands.p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(30);
    });
  }

  it('never shows one modifier twice: two wanted of one boss, and at least one of the rest', () => {
    const base = data.bases.get('Amulets')!;
    for (const boss of BOSSES) {
      const pool = base.pools.desecrated.suffixes.filter((id) => desecrationOmenForMod(data.mods.get(id)!) === boss);
      expect(pool.length).toBeGreaterThan(3);
      const deal = createBone({ data, pools: base.pools, level: 82, list: pool.slice(0, 2).map(targetOf), blocks: new Map(), junkHolds: undefined });
      const { hands } = deal({ ...NOTHING, taken: 0, open: { prefix: false, suffix: true }, boss }, (card) => card as unknown as StateKey)!;
      // Both of the two: C(n-2, 1) of the C(n, 3) hands.
      const n = pool.length;
      let both = 0;
      hands.p.forEach((q, h) => { if (new Set(hands.cards.subarray(3 * h, 3 * h + 3)).size === 3) both += q; });
      expect(both).toBeCloseTo(6 / (n * (n - 1)), 12);
    }
  });

  it('what the unwanted modifiers hold is not shown, and a side they take whole leaves the hands of the rest', () => {
    const base = data.bases.get('Amulets')!;
    const pool = base.pools.desecrated.suffixes.filter((id) => desecrationOmenForMod(data.mods.get(id)!) === 'liege');
    const wanted = pool[0]!;
    const families = (ids: readonly string[]): ReadonlySet<string> => new Set(ids.flatMap((id) => { const m = data.mods.get(id)!; return [m.family, ...(m.families ?? [])]; }));
    const handsWith = (holdings: readonly { families: ReadonlySet<string>; share: number }[]) => {
      const deal = createBone({ data, pools: base.pools, level: 82, list: [targetOf(wanted)], blocks: new Map(), junkHolds: () => holdings });
      const roll: BoneRoll = { ...NOTHING, taken: 0, junk: { prefix: 0, suffix: 1 }, open: { prefix: false, suffix: true }, boss: 'liege' };
      const draw = deal(roll, (card) => card as unknown as StateKey)!;
      return { seen: shows(draw.hands, [...draw.dist.keys()].indexOf(0 as unknown as StateKey)), all: draw.hands.p.reduce((a, b) => a + b, 0) };
    };
    const one = handsWith([{ families: families([pool[1]!]), share: 1 }]);
    expect(one.seen).toBeCloseTo(3 / (pool.length - 1), 12);
    const half = handsWith([{ families: families([pool[1]!]), share: 0.5 }, { families: families(pool), share: 0.5 }]);
    expect(half.all).toBeCloseTo(1, 12);
    expect(half.seen).toBeCloseTo(one.seen, 12);
  });
});

it('a full side is never dealt, with a boss omen or without', () => {
  const base = data.bases.get('Amulets')!;
  const cap = limitsOf(base).prefixes;
  const held: PlacedMod[] = base.pools.normal.prefixes.slice(0, cap).map((modId) => ({ modId, tierName: data.mods.get(modId)!.tiers[0]!.name }));
  const item: ItemState = { base, level: 82, rarity: 'rare', prefixes: held, suffixes: [] };
  const odds = (type: AffixType, boss?: (typeof BOSSES)[number]): number =>
    Math.max(...base.pools.desecrated[type === 'prefix' ? 'prefixes' : 'suffixes'].map((id) => boneOffers(data, item, id, boss ? { boss } : {})));
  for (const boss of [undefined, ...BOSSES]) {
    expect(odds('prefix', boss)).toBe(0);
    expect(odds('suffix', boss)).toBeGreaterThan(0);
  }
});
