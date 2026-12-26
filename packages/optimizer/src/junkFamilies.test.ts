import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { createActionSpace } from './markovActions.ts';
import { FLAG_JUNK_PREFIX, FLAG_NONE, decodeState, encodeState, sideIndexOf } from './markovState.ts';
import type { McTarget } from './markovState.ts';

/**
 * TODO 23: a junk mod's family, taken out of the next roll's pool on average (`junkFamilies`).
 *
 * One target prefix T (weight 100) and two junk families, A (300) and B (100). A junk mod that landed
 * took A three times in four, so with one junk prefix on the item T lands 0.75·(100/200) + 0.25·(100/400)
 * = 0.4375 of the time in the game — against 0.2 with the family left in. (Taking out the average WEIGHT,
 * 250, gave 100/250 = 0.4 until 2026-12-22: the odds are what has to be averaged.) With two, both families
 * are out and T is certain.
 */
const mk = (id: string, family: string, weight: number): Mod => ({
  id, source: 'normal', type: 'prefix', family, tags: [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
const base: ItemBase = {
  id: 'S', name: 'S', category: 'Wands',
  pools: {
    normal: { prefixes: ['T', 'A', 'B'], suffixes: [] },
    desecrated: { prefixes: [], suffixes: [] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([['T', mk('T', 'FT', 100)], ['A', mk('A', 'FA', 300)], ['B', mk('B', 'FB', 100)]]),
  bases: new Map([['S', base]]),
};
const prices: Prices = { currency: { exalt: 1 }, omens: {} };
const list: McTarget[] = [{ mods: [{ mod: data.mods.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];

/** A craft that can be started over on: its junk is fresh, never what a clean-up left (the last section). */
const replaceable = { restart: { cost: 1, dist: new Map([[encodeState(0, 0, 0, 0, FLAG_NONE, 'normal'), 1]]) } };

/** An Exalt's outcomes from a Rare holding `jp` junk prefixes, by state key. */
const exalt = (jp: number, junkFamilies: boolean, held = false): Map<string, number> => {
  const { actionsOf } = createActionSpace({
    data, prices, level: 82, pools: base.pools, list, side: sideIndexOf(list), desecratable: false,
    bossTargetable: false, ...(held ? {} : replaceable), ...(junkFamilies ? { junkFamilies: true } : {}),
  });
  const s = decodeState(encodeState(0, 0, jp, 0, FLAG_NONE, 'rare'));
  const a = actionsOf(s).find((x) => x.action.currency === 'exalt' && x.action.strength === 'base' && !x.action.side)!;
  return a.dist;
};
const landsT = (d: Map<string, number>, jp: number) => d.get(encodeState(1, 0, jp, 0, FLAG_NONE, 'rare')) ?? 0;
const sum = (d: Map<string, number>) => [...d.values()].reduce((x, p) => x + p, 0);

describe('a junk mod’s family, out of the next roll', () => {
  it('leaves the family in when off — every roll with junk priced worse than the game', () => {
    expect(landsT(exalt(1, false), 1)).toBeCloseTo(0.2, 12);
  });

  it('takes out the family a junk mod holds, averaging the odds and not the weight', () => {
    const d = exalt(1, true);
    expect(landsT(d, 1)).toBeCloseTo(0.4375, 12);
    expect(d.get(encodeState(0, 0, 2, 0, FLAG_NONE, 'rare'))).toBeCloseTo(0.5625, 12);
    expect(sum(d)).toBeCloseTo(1, 12);
  });

  it('changes nothing with no junk on the item, and gets two junk mods exactly', () => {
    expect(landsT(exalt(0, true), 0)).toBeCloseTo(0.2, 12);
    expect(landsT(exalt(2, true), 2)).toBeCloseTo(1, 12);
  });
});

/**
 * TODO 41: the junk a BONE landed may be desecrated, and a desecrated family takes nothing out of an Exalt. One of
 * the three it offers is D, the one desecrated prefix, and A (300) and B (100) share the other two by weight, so the
 * junk is D 1 in 3, A 1 in 2, B 1 in 6: T lands 1/3·(100/500) + 1/2·(100/200) + 1/6·(100/400) = 0.358333. Read as
 * ordinary junk it was 0.4375, and the bone and Omen of Light loop read 9% cheaper than it plays.
 */
describe('a bone’s junk mod, out of the next roll', () => {
  const d: Mod = { ...mk('D', 'FD', 400), source: 'desecrated' };
  const carvable: ItemBase = { ...base, pools: { ...base.pools, desecrated: { prefixes: ['D'], suffixes: [] } } };
  const withBone: PatchData = { ...data, mods: new Map([...data.mods, ['D', d]]), bases: new Map([['S', carvable]]) };
  const landsAfter = (flag: number, held = false): number => {
    const { actionsOf } = createActionSpace({
      data: withBone, prices, level: 82, pools: carvable.pools, list, side: sideIndexOf(list), desecratable: true,
      bossTargetable: false, junkFamilies: true, ...(held ? {} : replaceable),
    });
    const s = decodeState(encodeState(0, 0, 1, 0, flag, 'rare'));
    const a = actionsOf(s).find((x) => x.action.currency === 'exalt' && x.action.strength === 'base' && !x.action.side)!;
    return a.dist.get(encodeState(1, 0, 1, 0, flag, 'rare')) ?? 0;
  };

  it('takes a family out only as often as the bone drew an ordinary modifier', () => {
    expect(landsAfter(FLAG_JUNK_PREFIX)).toBeCloseTo(1 / 15 + 1 / 4 + 1 / 24, 12);
    expect(landsAfter(FLAG_NONE)).toBeCloseTo(0.4375, 12);
  });

  it('is what the bone drew on a held item too: the Omen of Light takes that one off by name', () => {
    expect(landsAfter(FLAG_JUNK_PREFIX, true)).toBeCloseTo(1 / 15 + 1 / 4 + 1 / 24, 12);
  });
});

/**
 * 2026-12-24: an item that cannot be replaced is rolled to two unwanted modifiers, one of which is annulled at
 * random, and rolled again. What is left is the heavy family less often than a fresh roll: the pair never holds
 * it twice. A nightly random craft (a held fire Wand) was shown 8.4% under what it cost to play.
 */
describe('the junk on an item that is cleaned and rolled again', () => {
  /** The roll-to-two, annul-one loop played out as a chain on the families themselves. */
  const settled = (w: readonly number[]): number[] => {
    let one = w.map((x) => x / w.reduce((a, b) => a + b, 0));
    for (let t = 0; t < 500; t++) {
      const next = w.map(() => 0);
      one.forEach((p, a) => {
        const others = w.reduce((x, v, i) => (i === a ? x : x + v), 0);
        w.forEach((v, b) => {
          if (b === a) return;
          next[a]! += (p * v) / others / 2;
          next[b]! += (p * v) / others / 2;
        });
      });
      one = next;
    }
    return one;
  };

  it('is each family as often as the loop itself settles on it', () => {
    const w = [600, 100, 100, 75, 70, 25];
    const target = 100;
    const total = w.reduce((a, b) => a + b, 0) + target;
    const played = settled(w).reduce((x, p, i) => x + (p * target) / (total - w[i]!), 0);
    const wide: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['T', ...w.map((_, i) => `J${i}`)], suffixes: [] } } };
    const mods = new Map([['T', mk('T', 'FT', target)], ...w.map((x, i) => [`J${i}`, mk(`J${i}`, `F${i}`, x)] as const)]);
    const lands = (held: boolean): number => {
      const { actionsOf } = createActionSpace({
        data: { patch: 't', mods, bases: new Map([['S', wide]]) }, prices, level: 82, pools: wide.pools, list,
        side: sideIndexOf(list), desecratable: false, bossTargetable: false, junkFamilies: true, ...(held ? {} : replaceable),
      });
      const a = actionsOf(decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'rare')))
        .find((x) => x.action.currency === 'exalt' && x.action.strength === 'base' && !x.action.side)!;
      return a.dist.get(encodeState(1, 0, 1, 0, FLAG_NONE, 'rare')) ?? 0;
    };
    expect(lands(true)).toBeCloseTo(played, 12);
    // A fresh roll is the heavy family more often, so it reads the next Exalt as better than it is.
    expect(lands(false)).toBeGreaterThan(1.1 * played);
  });

  it('is fresh on a held Magic item, which never holds two on a side', () => {
    const { actionsOf } = createActionSpace({
      data, prices: { currency: { regal: 1 }, omens: {} }, level: 82, pools: base.pools, list, side: sideIndexOf(list),
      desecratable: false, bossTargetable: false, junkFamilies: true,
    });
    const regal = actionsOf(decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'magic'))).find((x) => x.action.currency === 'regal')!;
    expect(regal.dist.get(encodeState(1, 0, 1, 0, FLAG_NONE, 'rare'))).toBeCloseTo(0.4375, 12);
  });

  it('is the only junk there can be on a side with one other family, and exact with two', () => {
    // One junk of A (300) and B (100): the pair always holds both, so the one left is either, half the time.
    expect(landsT(exalt(1, true, true), 1)).toBeCloseTo(0.5 * (100 / 200) + 0.5 * (100 / 400), 12);
    expect(landsT(exalt(2, true, true), 2)).toBeCloseTo(1, 12);
    const lone: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['T', 'A'], suffixes: [] } } };
    const { actionsOf } = createActionSpace({
      data, prices, level: 82, pools: lone.pools, list, side: sideIndexOf(list), desecratable: false,
      bossTargetable: false, junkFamilies: true,
    });
    const a = actionsOf(decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'rare'))).find((x) => x.action.currency === 'exalt')!;
    expect(a.dist.get(encodeState(1, 0, 1, 0, FLAG_NONE, 'rare'))).toBeCloseTo(1, 12);
  });
});

/**
 * The yardstick, on a real craft (docs/validation.md, 2026-09-24): a white Wand, two prefixes and a
 * suffix at their second tier, 30 ex a base — frozen sheet. The replay plays the solved plan on real
 * items, where a junk mod's family IS out of the next roll. Without the correction the solver sat 7.8%
 * above it (z −13.9 at 20,000 crafts); with it, within the dice.
 */
describe('a real craft agrees with its own replay only with junk families out', () => {
  it('lands the solver on the replayed cost, which the old model overstates', async () => {
    const { loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const { markovFromItem } = await import('./markovFromItem.ts');
    const real = loadShippedPatch('data/patches/0.5.0');
    const wands = real.bases.get('Wands')!;
    const targets = [wands.pools.normal.prefixes[0]!, wands.pools.normal.prefixes[1]!, wands.pools.normal.suffixes[0]!]
      .map((modId) => ({ modId, minTierIndex: real.mods.get(modId)!.tiers.length - 2 }));
    const white = { base: wands, level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };
    const gapInSe = (junkFamilies: boolean): number => {
      const r = markovFromItem(real, loadFrozenPrices(), white, targets, {
        restartCost: 30, solver: 'policy', junkFamilies, replay: { runs: 4_000, seed: 1, watch: [], maxMillis: 300_000 },
      });
      if (!r.replay?.ok) throw new Error('no replay');
      return (r.replay.meanCost - r.expectedCost) / r.replay.stdErr;
    };
    expect(Math.abs(gapInSe(true))).toBeLessThan(3);
    expect(gapInSe(false)).toBeLessThan(-3);
  }, 300_000);
});
