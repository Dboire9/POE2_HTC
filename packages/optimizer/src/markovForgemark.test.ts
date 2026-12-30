import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { resolveProblem } from './markovProblem.ts';
import { buildLattice } from './markovLattice.ts';
import type { TierTarget } from './optimize.ts';
import { BRICK_KEY, classifyStart, decodeState, forgeSuffixOf } from './markovState.ts';
import { replayPolicy } from './markovReplay.ts';
import type { McAction } from './markovActions.ts';

// A Ring (Forgemarks of Gold): two wanted mods, A (prefix) and B (suffix), among heavier junk. A has two
// tiers, so a target at its better one can be revealed BELOW it — the brick; asked at any tier, it cannot.
const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][]): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'R', name: 'R', category: 'Rings',
  pools: {
    normal: { prefixes: ['A', 'J1', 'J2', 'J3'], suffixes: ['B', 'K1', 'K2', 'K3'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('A', 'prefix', [['a1', 3], ['a2', 1]]), mod('B', 'suffix', [['b1', 1]]),
    mod('J1', 'prefix', [['j1', 6]]), mod('J2', 'prefix', [['j2', 6]]), mod('J3', 'prefix', [['j3', 6]]),
    mod('K1', 'suffix', [['k1', 6]]), mod('K2', 'suffix', [['k2', 6]]), mod('K3', 'suffix', [['k3', 6]]),
  ].map((m) => [m.id, m])),
};
/** Every currency the policy might reach is priced (a missing one is UNAVAILABLE, never free). */
const prices: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 12, annul: 12, chaos: 12 },
  omens: {},
  forgemarks: { gold: 1, gold_greater: 3, gold_perfect: 9 },
};
const noForgemarks: Prices = { currency: prices.currency, omens: {} };
const any: TierTarget[] = [{ modId: 'A' }, { modId: 'B' }];
const tiered: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }];
/** Free slots, so revealed junk can stay: what makes a cheap reveal worth playing here. */
const spare = { prefixes: 2, suffixes: 2 };
const held: ItemState = {
  base, level: 64, rarity: 'rare',
  prefixes: [{ modId: 'J1', tierName: 'j1' }, { modId: 'J2', tierName: 'j2' }],
  suffixes: [{ modId: 'K1', tierName: 'k1' }, { modId: 'K2', tierName: 'k2' }],
};

const latticeOf = (start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, sheet: Prices = prices, from = data) => {
  const fail = (reason: string) => ({ answer: { reason } as never });
  const p = resolveProblem(from, sheet, start, targets, opts, boneRole(from, sheet, start, targets, opts.policy), fail);
  if ('answer' in p) throw new Error('refused');
  const l = buildLattice(p, opts, fail);
  if ('answer' in l) throw new Error('no lattice');
  return { p, l };
};
const forgemarkMoves = (l: ReturnType<typeof latticeOf>['l']) =>
  l.compiled.flatMap((acts, i) => acts.filter((a) => a.def.action.currency === 'forgemark').map((a) => ({ i, a })));

function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('Forgemarks in the true cost (markovForgemark.ts)', () => {
  // A held item: one cheap reveal fractures a mod, and every Chaos after it can only take the others.
  it('plays a Forgemark where it is the cheaper way, and costs less than without one', () => {
    const opts: MarkovOptions = { spare, tolerance: 1e-9 };
    const withFm = markovFromItem(data, prices, held, any, opts);
    const without = markovFromItem(data, noForgemarks, held, any, opts);
    expect(withFm.bound).toBe('exact');
    expect(without.bound).toBe('exact');
    // About 0.88 of the cost without (193 against 218). It was under half while the reveal kept the marked
    // junk's family out of the draw; since 2026-12-21 that family can come back, and this pool's junk is heavy.
    expect(withFm.expectedCost).toBeLessThan(without.expectedCost * 0.95);
    expect([...withFm.policy.values()].some((a) => a.currency === 'forgemark')).toBe(true);
  });

  // A reveal can lock an unwanted modifier in, and an only item with no free slot is then lost: it is not offered, nor is any
  // state it leads to built. Where the item can be replaced it is, and the states it strands are.
  it('never offers an only item a reveal that could strand it', () => {
    const r = markovFromItem(data, prices, held, any, { solver: 'policy', maxIters: 1 });
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    const { l } = latticeOf(held, any, {});
    expect(forgemarkMoves(l)).toHaveLength(0);
    expect(l.allStates.some((k) => decodeState(k).forge !== undefined)).toBe(false);
    const { l: again } = latticeOf(held, any, { restartCost: 5 });
    expect(forgemarkMoves(again).some(({ a }) => a.to.some((t) => again.canReachPushForward[t] !== 1))).toBe(true);
    // With room for the junk it locks, it is offered.
    expect(forgemarkMoves(latticeOf(held, any, { spare }).l).length).toBeGreaterThan(0);
    expect(r.expectedCost).toBeCloseTo(markovFromItem(data, prices, held, any, { tolerance: 1e-10 }).expectedCost, 5);
  });

  it('leaves a craft with no Forgemark price, or a base that takes none, exactly as it was', () => {
    const opts: MarkovOptions = { restartCost: 0.5, spare };
    const off = markovFromItem(data, prices, whiteItem(base, 64), any, { ...opts, forgemarks: false });
    const unpriced = markovFromItem(data, noForgemarks, whiteItem(base, 64), any, opts);
    expect(unpriced.expectedCost).toBe(off.expectedCost);
    expect(latticeOf(whiteItem(base, 64), any, opts, noForgemarks).l.N)
      .toBe(latticeOf(whiteItem(base, 64), any, { ...opts, forgemarks: false }).l.N);
    // A category with no Forgemark material (a Tablet's): no material, no move, same lattice.
    const tablet: ItemBase = { ...base, category: 'Tablet' };
    const t = { ...data, bases: new Map([[tablet.id, tablet]]) };
    const fail = (reason: string) => ({ answer: { reason } as never });
    const p = resolveProblem(t, prices, whiteItem(tablet, 100), any, opts, undefined, fail);
    if ('answer' in p) throw new Error('refused');
    expect(p.forgemarkGrades).toEqual([]);
  });

  // The maintainer's brick rule (2026-12-19): a held item cannot be rebought, so a reveal that could
  // fracture a wanted mod below its tier is never offered there.
  it('never offers a held item a reveal that could fracture a target below its tier', () => {
    const { p, l } = latticeOf(held, tiered, { spare });
    // Where A is still to come, a reveal could land it below its tier: not offered.
    const start = l.idxOfState.get(p.restartKey)!;
    expect(forgemarkMoves(l).filter(({ i }) => i === start)).toEqual([]);
    // Where A cannot land below its tier (its family taken, or no prefix room), a reveal is offered —
    // and none of them can end in a brick: the lattice holds none.
    expect(forgemarkMoves(l).length).toBeGreaterThan(0);
    expect(l.allStates).not.toContain(BRICK_KEY);
    // …while the same item, the target asked at any tier, is offered a reveal from the start.
    const safe = latticeOf(held, any, { spare });
    expect(forgemarkMoves(safe.l).some(({ i }) => i === safe.l.idxOfState.get(safe.p.restartKey))).toBe(true);
  });

  it('from white, a reveal that can brick is offered, and its brick leads only to starting over', () => {
    const { p, l } = latticeOf(whiteItem(base, 64), tiered, { restartCost: 0.5, spare });
    const brickIdx = l.idxOfState.get(BRICK_KEY);
    expect(brickIdx).toBeDefined();
    expect(forgemarkMoves(l).some(({ a }) => [...a.to].includes(brickIdx!))).toBe(true);
    const out = l.compiled[brickIdx!]!;
    expect(out.map((a) => a.def.action.currency)).toEqual(['restart']);
    expect([...out[0]!.to]).toEqual([l.idxOfState.get(p.restartKey)]);
  });

  it('never removes what a reveal fractured: every move from a forged item keeps its tag and its landed mods', () => {
    const { p, l } = latticeOf(whiteItem(base, 64), any, { restartCost: 0.5, spare });
    let forged = 0;
    for (let i = 0; i < l.N; i++) {
      const key = l.allStates[i]!;
      const tag = forgeSuffixOf(key);
      if (tag === '' || key === BRICK_KEY) continue;
      forged++;
      const fp = decodeState(key).forge!.fp;
      for (const a of l.compiled[i]!) {
        if (a.isRestart) { expect([...a.to]).toEqual([l.idxOfState.get(p.restartKey)]); continue; }
        expect(a.def.action.currency).not.toBe('forgemark'); // an item with a fractured mod takes none
        for (const to of a.to) {
          const k = l.allStates[to]!;
          expect(forgeSuffixOf(k)).toBe(tag);
          expect(decodeState(k).present & fp).toBe(fp);
        }
      }
    }
    expect(forged).toBeGreaterThan(0);
  });

  // The replay's Forgemark on a real item: it marks a real junk mod and reveals a real mod FRACTURED, which is
  // what files the item under its forged state. "Finished" here is "carries a forge tag", so a reveal that
  // left nothing fractured finds no move for where it lands and the replay says so.
  it('replays a reveal as the game does: what it lands is fractured, and the item reads as forged', () => {
    const { p } = latticeOf(held, any, { spare });
    const s0 = classifyStart(data, held, p.list, p.idxOf, p.siblings.blocks);
    const mark: McAction = { currency: 'forgemark', strength: 'base', markJp: 1, markJs: 0, markBlocked: 0, material: 'gold' };
    const r = replayPolicy({
      data, start: held, list: p.list, idxOf: p.idxOf, blocks: p.siblings.blocks, encode: p.encode,
      policy: new Map([[p.encode(s0.present, s0.blocked, s0.jp, s0.js, s0.flagged, s0.rarity), mark]]),
      isGoal: (s) => s.forge !== undefined, costOf: () => 1, valueOf: () => undefined,
    }, { runs: 200, seed: 5 });
    expect(r.ok ? r.meanCost : r.reason).toBe(1);
  });

  // The replay plays the policy on real items: it marks real mods and reveals real ones, fractured. Junk
  // families are only known on average to the lattice, so it agrees within a few percent, not to the dice.
  it('agrees with its replay on real items, the reveal included', () => {
    for (const seed of [3, 4]) {
      const r = markovFromItem(data, prices, held, any, { spare, replay: { runs: 6_000, seed } });
      const rp = played(r.replay);
      expect(rp.movesPerCraft['forgemark'] ?? 0).toBeGreaterThan(0);
      // What it reveals is fractured, so a held item takes one Forgemark at most — never a second.
      expect(rp.movesPerCraft['forgemark']!).toBeLessThanOrEqual(1);
      expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
    }
  });
});

describe('what a Forgemark needs', () => {
  // The rule went from the solver on 2026-12-23 and stayed in the replay until the 24th: a plan that marked an
  // item with two or three modifiers could not be played out, so it showed no spread.
  it('a plan that marks a Rare with fewer than four modifiers is played out', () => {
    const two: ItemState = { ...held, prefixes: [held.prefixes[0]!], suffixes: [held.suffixes[0]!] };
    // No orb that adds is for sale, so the item never holds more than two modifiers, and a Chaos Orb is dear.
    const dear: Prices = { ...prices, currency: { chaos: 40 } };
    const r = markovFromItem(data, dear, two, [{ modId: 'A' }], { spare, replay: { runs: 6_000, seed: 3 } });
    const rp = played(r.replay);
    expect(rp.movesPerCraft['forgemark'] ?? 0).toBeGreaterThan(0);
    expect(Math.abs(rp.meanCost - r.expectedCost) / r.expectedCost).toBeLessThan(0.04);
  });

  it('a Rare with one modifier is enough', () => {
    const two: ItemState = { ...held, prefixes: [], suffixes: [held.suffixes[0]!] };
    const { l } = latticeOf(two, any, { spare, tolerance: 1e-9, restartCost: 1 });
    const sizes = forgemarkMoves(l).map(({ i }) => {
      const s = decodeState(l.allStates[i]!);
      return (s.present | s.blocked).toString(2).split('1').length - 1 + s.jp + s.js;
    });
    expect(Math.min(...sizes)).toBe(1);
  });

  it('a basic one is offered up to item level 64, and not above', () => {
    const grades = (level: number) => new Set(forgemarkMoves(latticeOf({ ...held, level }, any, { spare, tolerance: 1e-9, restartCost: 1 }).l)
      .map(({ a }) => (a.def.action.currency === 'forgemark' ? a.def.action.strength : undefined)));
    expect(grades(64)).toContain('base');
    expect(grades(65)).not.toContain('base');
    expect(grades(65)).toContain('greater');
  });
});

// The maintainer's ruling of 2026-12-24, after a player's video did it (2026-12-19 had said no). D is the one
// modifier the Blackblooded omen can offer, so a bone with it always lands D and every cost here is by hand.
describe('marking the desecrated modifier', () => {
  const des: Mod = {
    ...mod('D', 'prefix', [['d1', 1]]), source: 'desecrated', tags: ['kurgal_mod'],
  };
  const ring: ItemBase = { ...base, pools: { ...base.pools, desecrated: { prefixes: ['D'], suffixes: [] } } };
  const world: PatchData = { ...data, bases: new Map([[ring.id, ring]]), mods: new Map([...data.mods, ['D', des]]) };
  const item = (first: ItemState['prefixes'][number]): ItemState => ({
    base: ring, level: 64, rarity: 'rare', prefixes: [first, { modId: 'J2', tierName: 'j2' }], suffixes: [{ modId: 'K1', tierName: 'k1' }],
  });
  const boned = item({ modId: 'J1', tierName: 'j1', desecrated: true });
  const sheet = (currency: Record<string, number>, omens: Record<string, number> = {}): Prices => ({
    currency: { desecrate: 1, ...currency }, omens: { OmenoftheBlackblooded: 1, ...omens }, forgemarks: { gold: 1 },
  });
  const opts: MarkovOptions = { spare: { prefixes: 2, suffixes: 3 }, tolerance: 1e-9 };

  it('frees the item for another bone: one mark, then the bone, is the whole craft', () => {
    const r = markovFromItem(world, sheet({}), boned, [{ modId: 'D' }], { ...opts, replay: { runs: 500, seed: 3 } });
    expect(r.expectedCost).toBeCloseTo(3, 9); // a Vermilion Gold, then a bone with its omen
    expect(r.nodes.find((n) => n.isStart)!.action).toMatchObject({ currency: 'forgemark', markJp: 1, markJs: 0, markFlagged: true });
    expect(played(r.replay).meanCost).toBeCloseTo(3, 9);
  });

  it('marks a wanted modifier the bone placed below its tier', () => {
    // A is all the pool holds, and a Greater one (minimum level 35) reveals it at its better tier only.
    const good: Mod = { ...mod('A', 'prefix', [['a1', 3], ['a2', 1]]) };
    const tiers = good.tiers.map((t, k) => ({ ...t, ilvl: k === 1 ? 40 : 1 }));
    const only: ItemBase = { ...ring, pools: { ...ring.pools, normal: { prefixes: ['A'], suffixes: [] } } };
    const w2: PatchData = { ...world, bases: new Map([[only.id, only]]), mods: new Map([...world.mods, ['A', { ...good, tiers }]]) };
    const low: ItemState = { ...item({ modId: 'A', tierName: 'a1', desecrated: true }), base: only };
    const greater: Prices = { ...sheet({}), forgemarks: { gold_greater: 7 } };
    const r = markovFromItem(w2, greater, low, [{ modId: 'A', minTierIndex: 1 }], { ...opts, replay: { runs: 500, seed: 3 } });
    expect(r.expectedCost).toBeCloseTo(7, 9);
    expect(r.nodes.find((n) => n.isStart)!.action).toMatchObject({ currency: 'forgemark', markBlocked: 1, markFlagged: true });
    expect(played(r.replay).meanCost).toBeCloseTo(7, 9);
  });

  it('a mark on an ordinary modifier leaves the desecrated one, and says so', () => {
    const { l } = latticeOf(boned, [{ modId: 'D' }], opts, sheet({}), world);
    const moves = forgemarkMoves(l);
    expect(moves.some(({ a }) => a.def.action.currency === 'forgemark' && !a.def.action.markFlagged)).toBe(true);
    for (const { i, a } of moves) {
      const act = a.def.action;
      if (act.currency !== 'forgemark') continue;
      const before = decodeState(l.allStates[i]!).flagged;
      for (const to of a.to) expect(decodeState(l.allStates[to]!).flagged).toBe(act.markFlagged ? 0 : before);
    }
  });
});
