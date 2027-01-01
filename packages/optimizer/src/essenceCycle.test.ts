import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { resolveProblem } from './markovProblem.ts';
import { buildLattice } from './markovLattice.ts';
import type { TierTarget } from './optimize.ts';
import { loopSides } from './markovForgemark.ts';
import { bestValues, methodCraft, methodPlayer } from './markovMethod.ts';
import { prefillFromBest } from './markovMethodFirstMoves.ts';
import type { McTarget } from './markovState.ts';

// The essence-cycle loop (a player's video, 2026-12-21; the maintainer's rulings of that day): an Amulet with
// two fractured prefixes and three wanted suffixes, hunting Spirit at its better tier with bones.
//   1. a bone on the open prefix — the only open slot, so no omen is needed;
//   2. on a miss the bone's mod sits on a full prefix side, and the one removable prefix: an Alloy that adds a
//      prefix must take it off (the full-side rule) — the Omen of Light's work for a few exalts;
//   3. a Sinistral Necromancy bone on the full prefix side then REPLACES the Alloy's mod (the bone rule).
// Spirit is an ORDINARY prefix here, as on the shipped Amulets: a plain bone offers ordinary modifiers beside the
// desecrated one, so it can land it.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][], source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M', 'F1', 'F2'], suffixes: ['A', 'B', 'C', 'K'] },
    desecrated: { prefixes: ['D1', 'D2', 'D3'], suffixes: [] },
    essence: { prefixes: ['AL'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 500], ['s2', 400]]),
    mod('L', 'prefix', [['l1', 2000]]), mod('M', 'prefix', [['m1', 2000]]),
    mod('F1', 'prefix', [['f1', 1000]]), mod('F2', 'prefix', [['f2', 1000]]),
    mod('D1', 'prefix', [['d1', 1000]], 'desecrated'), mod('D2', 'prefix', [['d2', 1000]], 'desecrated'),
    mod('D3', 'prefix', [['d3', 1000]], 'desecrated'),
    mod('A', 'suffix', [['a1', 1000]]), mod('B', 'suffix', [['b1', 1000]]), mod('C', 'suffix', [['c1', 1000]]),
    mod('K', 'suffix', [['k1', 1000]]),
    mod('AL', 'prefix', [['al1', 1]], 'perfect_essence'),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const prices: Prices = {
  currency: {
    exalt: 500, annul: 500, chaos: 500, desecrate: 10, transmute: 1, augment: 1, regal: 2,
    'essence:perfect:AL': 3,
  },
  omens: { OmenofSinistralNecromancy: 5, OmenofDextralNecromancy: 5, OmenofLight: 3000 },
};
const noAlloy: Prices = { ...prices, currency: Object.fromEntries(Object.entries(prices.currency).filter(([k]) => !k.startsWith('essence:'))) };
const start: ItemState = {
  base, level: 100, rarity: 'rare',
  prefixes: [{ modId: 'F1', tierName: 'f1', fractured: true }, { modId: 'F2', tierName: 'f2', fractured: true }],
  suffixes: [{ modId: 'A', tierName: 'a1' }, { modId: 'B', tierName: 'b1' }, { modId: 'C', tierName: 'c1' }],
};
const targets: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
// The two fractured prefixes stay on the finished item: two prefixes asked as "any".
const opts: MarkovOptions = { spare: { prefixes: 2, suffixes: 0 }, tolerance: 1e-9 };

function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('the essence-cycle loop in the true cost', () => {
  it('plays bone → Alloy → Sinistral Necromancy bone, and never buys the Omen of Light', () => {
    const r = markovFromItem(data, prices, start, targets, opts);
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    // The moves on the plan's own path: a state it never reaches may still hold any move.
    const moves = r.nodes.flatMap((n) => (n.action ? [n.action] : []));
    expect(moves.some((a) => a.currency === 'perfect-essence' && a.remover === true)).toBe(true);
    expect(moves.some((a) => a.currency === 'desecrate' && a.side === 'prefix')).toBe(true);
    expect(moves.some((a) => a.currency === 'annul' && a.light === true)).toBe(false);
  });

  it('costs about what the loop costs by hand', () => {
    // A bone goes to the prefix side only (the suffixes are full), and one of its three offers is desecrated. SP 900,
    // L 2000 and M 2000 (4,900 in all) share the others: both 0.92² of the time, one 2·0.92·0.08, and none otherwise.
    // SP's better tier is 4 in 9 of it, which gives p per bone. The first
    // bone costs 10; every miss costs the Alloy (3) and an omened bone (10 + 5). Keeping the worse Spirit
    // tier is no better than junk (the Alloy takes either), so E ≈ 10 + (1/p − 1)·18.
    const amongTwo = 900 / 4900 + 2 * (2000 / 4900) * (900 / 2900);
    const p = (400 / 900) * (0.92 ** 2 * amongTwo + 2 * 0.92 * 0.08 * (900 / 4900));
    const byHand = 10 + (1 / p - 1) * 18;
    const r = markovFromItem(data, prices, start, targets, opts);
    expect(r.expectedCost).toBeCloseTo(byHand, 6);
  });

  it('without an Alloy priced the same craft costs far more (the Omen of Light or worse)', () => {
    const withLoop = markovFromItem(data, prices, start, targets, opts);
    const without = markovFromItem(data, noAlloy, start, targets, opts);
    expect(withLoop.expectedCost).toBeLessThan(without.expectedCost * 0.2);
  });

  it('agrees with its replay on real items', () => {
    for (const seed of [3, 4]) {
      const r = markovFromItem(data, prices, start, targets, { ...opts, replay: { runs: 6_000, seed } });
      const rp = played(r.replay);
      expect(rp.movesPerCraft['perfect-essence'] ?? 0).toBeGreaterThan(0);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
    }
  });
});

// How the video's craft BEGINS: nothing fractured yet, three unwanted prefixes. One Forgemark marking two of them
// leaves two fractured prefixes and one loose slot — the loop's start. An item with a fractured mod takes no
// second Forgemark, so with one mark a move the loop could never be set up.
describe('a Forgemark sets the loop up: two marks on one side', () => {
  // The solver counts junk without knowing which it is, and takes an AVERAGE ordinary family out of each roll
  // (`junkFamilies`). That average is exact here: every unwanted prefix weighs the same, and a desecrated
  // family blocks no ordinary roll. So the replay below checks the moves
  // alone. What the average costs on a pool this small, and on the real one: docs/validation.md, 2026-12-21.
  const weightOf = (id: string): number | undefined => (id === 'L' || id === 'M' ? 1000 : /^D\d$/.test(id) ? 1 : undefined);
  const even: PatchData = { ...data, mods: new Map([...data.mods].map(([id, m]) => {
    const weight = weightOf(id);
    return [id, weight === undefined ? m : { ...m, tiers: m.tiers.map((t) => ({ ...t, weight })) }];
  })) };
  const unforged: ItemState = {
    ...start, level: 64, prefixes: [{ modId: 'L', tierName: 'l1' }, { modId: 'M', tierName: 'm1' }, { modId: 'F1', tierName: 'f1' }],
  };
  const gold: Prices = { ...prices, forgemarks: { gold: 20 } };
  // Spirit at any tier: a held item is never offered a reveal that could fracture it below the tier asked.
  const wanted: TierTarget[] = [{ modId: 'SP' }, { modId: 'A' }, { modId: 'B' }, { modId: 'C' }];
  const pairs = (sheet: Prices): string[] =>
    [...markovFromItem(even, sheet, unforged, wanted, opts).policy.values()].flatMap((a) =>
      a.currency === 'forgemark' && a.markJp + a.markJs > 1 ? [`${a.markJp}+${a.markJs}`] : []);

  it('marks two unwanted prefixes, then plays the loop', () => {
    const r = markovFromItem(even, gold, unforged, wanted, opts);
    expect(r.bound).toBe('exact');
    const moves = [...r.policy.values()];
    expect(moves.some((a) => a.currency === 'forgemark' && a.markJp === 2 && a.markJs === 0)).toBe(true);
    expect(moves.some((a) => a.currency === 'perfect-essence' && a.remover === true)).toBe(true);
    expect(r.expectedCost).toBeLessThan(markovFromItem(even, prices, unforged, wanted, opts).expectedCost * 0.5);
  }, 300_000);

  it('is not played without an Alloy to follow it', () => {
    expect(pairs(gold).length).toBeGreaterThan(0);
    expect(pairs({ ...noAlloy, forgemarks: { gold: 20 } })).toEqual([]);
  }, 300_000);

  // The gate itself: a policy that never plays the move cannot say whether it was offered.
  it('is offered only on a side with a remover, a target to hunt and two free slots', () => {
    const remover = { mods: { prefix: 'AL' }, baseLimits: { prefixes: 3, suffixes: 3 } };
    const list = [{ type: 'prefix' }, { type: 'suffix' }] as unknown as readonly McTarget[];
    const two = { prefixes: 2, suffixes: 2 };
    expect(loopSides(remover, undefined, two, list)).toEqual({ prefix: true, suffix: false }); // no suffix remover
    expect(loopSides(remover, undefined, { prefixes: 1, suffixes: 2 }, list).prefix).toBe(false);
    expect(loopSides(remover, undefined, two, list.slice(1)).prefix).toBe(false);
    expect(loopSides(remover, false, two, list).prefix).toBe(false);
    expect(loopSides(undefined, undefined, two, list).prefix).toBe(false);
  });

  it('agrees with its replay on real items, the two-mark reveal included', () => {
    for (const seed of [3, 4]) {
      const r = markovFromItem(even, gold, unforged, wanted, { ...opts, replay: { runs: 6_000, seed } });
      const rp = played(r.replay);
      expect(rp.movesPerCraft['forgemark'] ?? 0).toBeGreaterThan(0);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
    }
  }, 300_000);
});

// Every gate that keeps the loop's moves honest, read off the moves the solve OFFERS (its lattice): a best policy
// that happens not to play a wrong move would hide it.
describe('where the loop\'s moves are offered', () => {
  const at = (id: string, extra: Partial<PlacedMod> = {}): PlacedMod =>
    ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name, ...extra });
  const locked = { fractured: true };
  const carved = { desecrated: true };
  const item = (prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({
    base, level: 100, rarity: 'rare', prefixes, suffixes,
    ...([...prefixes, ...suffixes].some((m) => m.desecrated) ? { desecrated: true } : {}),
  });
  const suffixes = [at('A'), at('B'), at('C')];
  const offered = (from: ItemState, want: readonly TierTarget[] = targets, d: PatchData = data, sheet: Prices = prices) => {
    const fail = (reason: string) => ({ answer: { reason } as never });
    const p = resolveProblem(d, sheet, from, want, opts, boneRole(d, sheet, from, want, undefined), fail);
    if ('answer' in p) throw new Error('refused');
    const l = buildLattice(p, opts, fail);
    if ('answer' in l) throw new Error('no lattice');
    const acts = l.compiled[l.idxOfState.get(p.restartKey)!]!;
    return { remover: p.remover, moves: acts.flatMap((a) => [a.def.action, ...(a.def.aliases ?? [])]) };
  };
  const removes = (o: ReturnType<typeof offered>): boolean =>
    o.moves.some((a) => a.currency === 'perfect-essence' && a.remover === true);
  const replaces = (o: ReturnType<typeof offered>): boolean =>
    o.moves.some((a) => a.currency === 'desecrate' && a.side === 'prefix');

  it('offers the remover on a full side whose one removable mod is the desecrated one', () => {
    expect(removes(offered(item([at('F1', locked), at('F2', locked), at('D1')], suffixes)))).toBe(true);
  });

  it('not when a second mod there could be taken instead', () => {
    // One fractured prefix: the Alloy could take either L or D1.
    expect(removes(offered(item([at('F1', locked), at('L'), at('D1')], suffixes)))).toBe(false);
    // …or a WANTED L, which it would then lose.
    expect(removes(offered(item([at('F1', locked), at('L'), at('D1')], suffixes), [...targets, { modId: 'L' }]))).toBe(false);
  });

  it('not when the one removable mod there is not the desecrated one', () => {
    // A bone placed K on the suffix side; the prefix side's one removable mod is plain junk.
    expect(removes(offered(item([at('F1', locked), at('F2', locked), at('L')], [at('A'), at('B'), at('K', carved)])))).toBe(false);
  });

  it('not when both sides hold as many fractured mods', () => {
    const o = offered(item([at('F1', locked), at('F2', locked), at('D1')], [at('A', locked), at('B', locked), at('C')]));
    expect(removes(o)).toBe(false);
  });

  it('a bone replaces only where the mod it takes is certain', () => {
    expect(replaces(offered(item([at('F1', locked), at('F2', locked), at('L')], suffixes)))).toBe(true);
    // Here it could take the wanted L or the junk M: two outcomes, so the move is not offered.
    expect(replaces(offered(item([at('F1', locked), at('L'), at('M')], suffixes), [{ modId: 'SP' }, { modId: 'L' }, ...targets.slice(1)]))).toBe(false);
  });

  // An item holds one crafted mod (Essence, Perfect Essence or Alloy). AS is one for the suffix side.
  const withSuffixAlloy: PatchData = {
    ...data,
    bases: new Map([[base.id, { ...base, pools: { ...base.pools, essence: { prefixes: ['AL'], suffixes: ['AS'] } } }]]),
    mods: new Map([...data.mods, ['AS', mod('AS', 'suffix', [['as1', 1]], 'perfect_essence')]]),
  };
  const both: Prices = { ...prices, currency: { ...prices.currency, 'essence:perfect:AS': 3 } };
  const on = (s: ItemState): ItemState => ({ ...s, base: withSuffixAlloy.bases.get(base.id)! });

  it('no remover while a crafted mod is wanted', () => {
    const o = offered(on(item([at('F1', locked), at('F2', locked), at('D1')], [at('A'), at('B')])),
      [{ modId: 'SP' }, { modId: 'A' }, { modId: 'B' }, { modId: 'AS' }], withSuffixAlloy, both);
    expect(o.remover).toBeUndefined();
  });

  it('no remover on the prefixes while the suffixes hold a crafted mod: that would make two', () => {
    const as = { modId: 'AS', tierName: 'as1' };
    const o = offered(on(item([at('F1', locked), at('F2', locked), at('D1')], [at('A'), at('B'), as])), targets, withSuffixAlloy, both);
    expect(o.remover?.mods.prefix).toBeUndefined();
    expect(removes(o)).toBe(false);
  });

  it('no remover beside a FRACTURED crafted mod on the same side: it never leaves', () => {
    // AL2 is a second Alloy for that side, of another family: the locked AL does not block it by itself.
    const two: PatchData = {
      ...data, mods: new Map([...data.mods, ['AL2', mod('AL2', 'prefix', [['al2', 1]], 'perfect_essence')]]),
      bases: new Map([[base.id, { ...base, pools: { ...base.pools, essence: { prefixes: ['AL', 'AL2'], suffixes: [] } } }]]),
    };
    const from = { ...item([at('F1', locked), at('AL', locked), at('D1')], suffixes), base: two.bases.get(base.id)! };
    const o = offered(from, targets, two, { ...prices, currency: { ...prices.currency, 'essence:perfect:AL2': 3 } });
    expect(o.remover).toBeUndefined();
  });

  it('plans on from the middle of the loop, the Alloy\'s own mod on the item', () => {
    // Its slot is the one the bone replaces, so the Alloy's mod is worth what any junk there is worth. Until
    // 2026-12-21 a held crafted mod switched the loop off for the whole solve: 9,714 against 122 here.
    const from = (id: string): number =>
      markovFromItem(data, prices, item([at('F1', locked), at('F2', locked), at(id)], suffixes), targets, opts).expectedCost;
    expect(from('AL')).toBeCloseTo(from('L'), 6);
  });

  it('never plays the Perfect Essence of the Abyss as the remover, however cheap', () => {
    // A bone does something special to its Mark (removerPick.ts), so the loop's odds would be wrong.
    const mark = { ...mod('MK', 'prefix', [['mk1', 1]], 'perfect_essence'), family: 'EssenceAbyss' };
    const marked: PatchData = {
      ...data, mods: new Map([...data.mods, ['MK', mark]]),
      bases: new Map([[base.id, { ...base, pools: { ...base.pools, essence: { prefixes: ['MK', 'AL'], suffixes: [] } } }]]),
    };
    const from = { ...item([at('F1', locked), at('F2', locked), at('D1')], suffixes), base: marked.bases.get(base.id)! };
    const o = offered(from, targets, marked, { ...prices, currency: { ...prices.currency, 'essence:perfect:MK': 0.1 } });
    expect(o.remover?.mods.prefix).toBe('AL');
  });
});

describe('the loop in Check my method', () => {
  it('has no rule for the Alloy, and the best plan’s first moves say that is why', () => {
    const craft = methodCraft(data, prices, start, targets, opts);
    if ('refused' in craft) throw new Error(craft.refused);
    const best = bestValues(craft);
    if ('refused' in best) throw new Error(best.refused);
    expect(prefillFromBest(methodPlayer(craft, best.V))).toMatchObject({ kind: 'first-moves', why: 'unnamed' });
  });
});
