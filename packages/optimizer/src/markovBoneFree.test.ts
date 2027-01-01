import { describe, it, expect, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { boneRole, markovFromItem } from './markovFromItem.ts';
import { BONE_KEYS, lowerCeiling, markovBoneFreeFirst } from './markovBoneFree.ts';
import { projectPlan } from './markovSeed.ts';
import { FLAG_NONE, decodeState } from './markovState.ts';

// Real solves: a loaded machine takes minutes over what takes seconds alone.
vi.setConfig({ testTimeout: 300_000 });

// Real data and the frozen sheet, which prices a Wand's bone (0.2 ex): three Wand targets one tier below
// the top, from a white base — a craft that settles in under a second, so a 1 ms clock is what runs it out.
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const base = data.bases.get('Wands')!;
const tierBelowTop = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 2 });
const targets = [...base.pools.normal.prefixes.slice(0, 2), ...base.pools.normal.suffixes.slice(0, 1)].map(tierBelowTop);
const white: ItemState = { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
const fromWhite = { restartCost: 0, solver: 'policy' as const, keepRoutes: true };
const carvedTarget = { modId: base.pools.desecrated.suffixes[0]!, minTierIndex: 0 };

const withBones = markovFromItem(data, prices, white, targets, fromWhite);
const withoutAny = markovFromItem(data, prices, white, targets, { ...fromWhite, policy: { excluded: new Set(BONE_KEYS) } });

describe('whether bones are in a craft, before it is solved', () => {
  it('says optional for a priced bone, required for a desecrated target, and nothing once excluded', () => {
    expect(boneRole(data, prices, white, targets)).toBe('optional');
    expect(boneRole(data, prices, white, [...targets.slice(0, 2), carvedTarget])).toBe('required');
    expect(boneRole(data, prices, white, targets, { excluded: new Set(BONE_KEYS) })).toBeUndefined();
    // …and the solve says the same on its answer.
    expect(withBones).toMatchObject({ feasible: true, bound: 'exact', bones: 'optional' });
    expect(withoutAny.bones).toBeUndefined();
  });
});

describe('a craft with bones, solved from the plan without them', () => {
  it('reads the plan without bones at every state of the lattice with them that has a counterpart', () => {
    const free = withoutAny.routes!;
    const bones = withBones.routes!;
    const moveAt = projectPlan(free, bones.positions, bones.keys);
    const read = new Set<string>();
    bones.keys.forEach((k, i) => {
      const m = moveAt(i);
      const flagged = decodeState(k).flagged !== FLAG_NONE;
      // A state a bone marked has no counterpart; every other one reads the move of its twin.
      if (flagged) expect(m).toBeUndefined();
      if (m) read.add(JSON.stringify(m));
    });
    // Every move the plan without bones plays is read somewhere, and nothing it does not play.
    const plays = new Set([...free.act].filter((a) => a >= 0).map((a) => JSON.stringify(free.actions[a])));
    expect(read).toEqual(plays);
    // The positions line up by the mods they hold, whatever their order: each twin state has a move.
    const withMoves = [...free.act].filter((a) => a >= 0).length;
    expect(bones.keys.filter((_, i) => moveAt(i) !== undefined).length).toBeGreaterThanOrEqual(withMoves);
  });

  it('seeded from the plan without bones, reaches the same exact answer as the two-phase solve', () => {
    expect(withoutAny).toMatchObject({ feasible: true, bound: 'exact' });
    expect(withoutAny.expectedCost).toBeGreaterThan(withBones.expectedCost);
    const seeded = markovFromItem(data, prices, white, targets, { ...fromWhite, seedFrom: withoutAny.routes! });
    expect(seeded.bound).toBe('exact');
    expect(seeded.expectedCost).toBeCloseTo(withBones.expectedCost, 6);

    const first = vi.fn();
    const got = markovBoneFreeFirst(data, prices, white, targets, fromWhite, { onProgress: first });
    expect(first).toHaveBeenCalled();
    expect(got.withoutBones).toBeUndefined();
    expect(got.expectedCost).toBeCloseTo(withBones.expectedCost, 6);
  });

  it('answers with the plan without bones, as a ceiling, when the solve with them still runs out', () => {
    // The plan without bones on a clock of its own; the solve with them on one already past (1 ms is enough to
    // cost a plan on a fast machine).
    const got = markovBoneFreeFirst(data, prices, white, targets, { ...fromWhite, maxMillis: -1 }, {});
    expect(got).toMatchObject({ feasible: true, bound: 'upper', converged: false, withoutBones: true });
    expect(got.expectedCost).toBeCloseTo(withoutAny.expectedCost, 9);
    // Never below the craft's real cost: a plan without bones is one the craft with them can play.
    expect(got.expectedCost).toBeGreaterThanOrEqual(withBones.expectedCost);
    // …and it is that plan, to follow: no Desecration in it, and its route kept.
    expect([...got.policy.values()].some((a) => a.currency === 'desecrate')).toBe(false);
    expect(got.routes).toBeDefined();
    expect(got.stoppedEarly).toBeUndefined();
  });

  // TODO 34: a ceiling in hand is what lets the solve with bones wait longer. A 1 ms normal clock runs the
  // solve with bones out for certain (the test above); the craft itself settles in under a second, so
  // whether a longer clock reached it shows as exact against a ceiling — no wall-clock race.
  describe('the longer clock for the solve with bones (`withBonesMillis`)', () => {
    it('is given when the plan without bones settled and finishes the craft: exact, not the ceiling', () => {
      const got = markovBoneFreeFirst(data, prices, white, targets, { ...fromWhite, maxMillis: -1 }, { withBonesMillis: 120_000 });
      expect(got).toMatchObject({ feasible: true, bound: 'exact' });
      expect(got.withoutBones).toBeUndefined();
      expect(got.expectedCost).toBeCloseTo(withBones.expectedCost, 6);
    });

    it('stops the building of that solve too, which no other clock reaches: the ceiling answers', () => {
      // Every look at the clock is a quarter of an hour after the last.
      let now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 900_000));
      let built = false;
      try {
        const got = markovBoneFreeFirst(data, prices, white, targets, { ...fromWhite, onProgress: (p) => { built ||= p.done === p.total; } }, { withBonesMillis: 60_000 });
        expect(got).toMatchObject({ feasible: true, bound: 'upper', withoutBones: true });
        expect(got.expectedCost).toBeCloseTo(withoutAny.expectedCost, 6);
      } finally { clock.mockRestore(); }
      expect(built).toBe(false);
    });

    it('stops the building where the craft without bones ran out of time, and only there', () => {
      const building = (wanted: typeof targets, first: number | undefined, clock: { maxMillis?: number }) => {
        let now = Date.now();
        const jumps = vi.spyOn(Date, 'now').mockImplementation(() => (now += 900_000));
        let built = false;
        try {
          const got = markovBoneFreeFirst(data, prices, white, wanted, { ...fromWhite, ...clock, onProgress: (p) => { built ||= p.done === p.total; } },
            first === undefined ? {} : { maxMillis: first });
          return { built, got };
        } finally { jumps.mockRestore(); }
      };
      const late = building(targets, -1, { maxMillis: 2_000 });
      expect(late.got).toMatchObject({ feasible: false, stoppedEarly: true });
      expect(late.built).toBe(false);
      // No clock asked for: none given. Settled, but without the carved modifier: its plan seeds, so the building is waited for.
      expect(building(targets, -1, {}).got).toMatchObject({ feasible: true, bound: 'exact' });
      expect(building([...targets.slice(0, 2), carvedTarget], undefined, { maxMillis: 2_000 }).built).toBe(true);
    });

    it('never shortens the normal clock', () => {
      const got = markovBoneFreeFirst(data, prices, white, targets, { ...fromWhite, maxMillis: 120_000 }, { withBonesMillis: 1 });
      expect(got).toMatchObject({ feasible: true, bound: 'exact' });
      expect(got.expectedCost).toBeCloseTo(withBones.expectedCost, 6);
    });

    it('is not given when the plan without bones did not settle: the solve keeps its normal clock', () => {
      // A clock already past for the first solve: nothing settled, nothing to seed, no ceiling in hand.
      const got = markovBoneFreeFirst(data, prices, white, targets, { ...fromWhite, maxMillis: -1 }, { maxMillis: -1, withBonesMillis: 120_000 });
      expect(got.withoutBones).toBeUndefined();
      expect(got.feasible && got.bound === 'exact').toBe(false);
    });

    it('is not given when the plan without bones does not finish the craft', () => {
      // A lone carved target in its slot: the plan without bones never places it, so it is no ceiling.
      const needs = [...targets.slice(0, 2), carvedTarget];
      const got = markovBoneFreeFirst(data, prices, white, needs, { ...fromWhite, maxMillis: -1 }, { withBonesMillis: 120_000 });
      expect(got).toMatchObject({ feasible: false, stoppedEarly: true });
    });

    it('is given to a carved craft whose plan without bones does finish it', () => {
      const slotted = [...targets.slice(0, 2), { ...targets[2]!, slot: 9 }, { ...carvedTarget, slot: 9 }];
      const got = markovBoneFreeFirst(data, prices, white, slotted, { ...fromWhite, maxMillis: -1 }, { withBonesMillis: 120_000 });
      expect(got).toMatchObject({ feasible: true, bound: 'exact' });
      expect(got.withoutBones).toBeUndefined();
    });
  });

  it('keeps the solve’s own ceiling when it is already the lower one', () => {
    const answer = (bound: 'exact' | 'upper', expectedCost: number, feasible = true) =>
      ({ ...withBones, feasible, bound, expectedCost, converged: bound === 'exact' });
    const settledFree = answer('exact', 928.5);
    // Ran out at 887, under the plan without bones: its own ceiling is the better answer.
    expect(lowerCeiling(answer('upper', 887), settledFree).expectedCost).toBe(887);
    expect(lowerCeiling(answer('upper', 887), settledFree).withoutBones).toBeUndefined();
    // Ran out at 1,399: the plan without bones is.
    expect(lowerCeiling(answer('upper', 1_399), settledFree)).toMatchObject({ expectedCost: 928.5, bound: 'upper', withoutBones: true });
    // Nothing at all: the plan without bones, however dear.
    expect(lowerCeiling(answer('exact', Infinity, false), settledFree)).toMatchObject({ expectedCost: 928.5, withoutBones: true });
    // A plan without bones that did not settle is no ceiling: the first answer stands.
    expect(lowerCeiling(answer('upper', 1_399), answer('upper', 950)).expectedCost).toBe(1_399);
  });

  it('solves once, as before, a craft that starts from an item held', () => {
    // From an item held the solve climbs and stops on a floor; nothing to seed, and no ceiling.
    const first = vi.fn();
    const held: ItemState = { ...white, rarity: 'rare' };
    const floor = markovBoneFreeFirst(data, prices, held, targets, { solver: 'policy', maxMillis: -1 }, { onProgress: first });
    expect(floor.withoutBones).toBeUndefined();
    expect(floor.bound).toBe('lower');
    expect(first).not.toHaveBeenCalled();
  });
});

// A craft that NEEDS a bone — a carved target — has no plan without bones of its own. The craft with the
// carved target dropped does, and that plan seeds the full solve: the guessed policy under every seed
// plays the Desecration where the smaller plan has no move.
describe('a craft with a carved target, solved from the craft without it', () => {
  const needs = [...targets.slice(0, 2), carvedTarget];
  const plain = markovFromItem(data, prices, white, needs, { ...fromWhite, heuristicSeed: false });
  /** The full solve's own `solve` progress, which shows whether phase A ran. */
  const solveEvents = (t: typeof needs, opts = {}, first: Parameters<typeof markovBoneFreeFirst>[5] = {}) => {
    const events: number[] = [];
    const r = markovBoneFreeFirst(data, prices, white, t, {
      ...fromWhite, ...opts, onProgress: (p) => { if (p.phase === 'solve') events.push(p.done); },
    }, first);
    return { r, events };
  };

  it('reaches the same exact answer as the two-phase solve, and skips phase A to get there', () => {
    expect(plain).toMatchObject({ feasible: true, bound: 'exact', bones: 'required' });
    const first = vi.fn();
    const { r, events } = solveEvents(needs, {}, { onProgress: first });
    expect(first).toHaveBeenCalled();
    expect(r).toMatchObject({ feasible: true, bound: 'exact', bones: 'required' });
    expect(r.withoutBones).toBeUndefined();
    expect(Math.abs(r.expectedCost - plain.expectedCost) / plain.expectedCost).toBeLessThan(1e-9);
    // Seeded: it goes straight to rounds of plans, a tenth of the bar each…
    expect(events).toEqual([...events.slice(1).map((_, i) => 100 * (i + 1)), 1000]);
    // …where the two-phase solve climbs through phase A first.
    const twoPhase: number[] = [];
    markovFromItem(data, prices, white, needs, { ...fromWhite, heuristicSeed: false, onProgress: (p) => { if (p.phase === 'solve') twoPhase.push(p.done); } });
    expect(twoPhase.some((e) => e % 100 !== 0)).toBe(true);
  });

  it('answers without a seed when the craft without the carved target does not settle', () => {
    // A clock already past: the first solve stops at once, and leaves nothing to seed from.
    const first = vi.fn();
    const { r } = solveEvents(needs, {}, { maxMillis: -1, onProgress: first });
    expect(r).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(r.expectedCost - plain.expectedCost) / plain.expectedCost).toBeLessThan(1e-9);
  });

  it('never answers with the smaller plan when it cannot place the carved target', () => {
    const got = markovBoneFreeFirst(data, prices, white, needs, { ...fromWhite, maxMillis: -1 }, {});
    expect(got).toMatchObject({ feasible: false, stoppedEarly: true, bones: 'required' });
    expect(got.withoutBones).toBeUndefined();
  });

  it('answers with it, as a ceiling, when the carved mod is only an alternative in its slot', () => {
    // "This carved suffix, or that ordinary one": the plan without bones fills the slot with the ordinary one.
    const slotted = [...targets.slice(0, 2), { ...targets[2]!, slot: 9 }, { ...carvedTarget, slot: 9 }];
    expect(boneRole(data, prices, white, slotted)).toBe('required');
    const got = markovBoneFreeFirst(data, prices, white, slotted, { ...fromWhite, maxMillis: -1 }, {});
    expect(got).toMatchObject({ feasible: true, bound: 'upper', withoutBones: true });
    expect(got.expectedCost).toBeCloseTo(withoutAny.expectedCost, 9);
    // A ceiling, never under the real cost.
    const real = markovFromItem(data, prices, white, slotted, fromWhite);
    expect(got.expectedCost).toBeGreaterThanOrEqual(real.expectedCost);
  });

  it('solves once, as before, a lone carved target and an item already carrying a carved mod', () => {
    const first = vi.fn();
    markovBoneFreeFirst(data, prices, white, [carvedTarget], fromWhite, { onProgress: first });
    const carvedMod = data.mods.get(carvedTarget.modId)!;
    const holding: ItemState = {
      ...white, rarity: 'rare', suffixes: [{ modId: carvedMod.id, tierName: carvedMod.tiers.at(-1)!.name }],
    };
    markovBoneFreeFirst(data, prices, holding, targets.slice(0, 2), fromWhite, { onProgress: first });
    expect(first).not.toHaveBeenCalled();
  });
});
