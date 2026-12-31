import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { loadPatch, whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { MarkovResult, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { resolveSiblings } from './markovSiblings.ts';
import { decodeState, isAccepting } from './markovState.ts';
import { markovFingerprint, markovIdentityCrafts } from './__fixtures__/siblingCrafts.ts';

const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();

describe('family siblings — crafts that have none are untouched', () => {
  // Recorded at 2a4b384, before the solver knew a DIFFERENT mod of a target's family blocks it (the
  // crafts and the fingerprint live in `__fixtures__/siblingCrafts.ts`, so the recording and this
  // check cannot disagree about what was run). Every target here is LONELY — nothing else the base can
  // roll shares its family — so the fix has nothing to act on, and anything it moved would be a leak.
  // Re-recorded 2026-12-23: a minimum modifier level no longer removes a mod entirely (`floorFor`, pool.ts), which moves
  // nearly every craft from white on purpose. Up to that one change every craft here still matched the first recording.
  // Re-recorded 2026-12-25, "wands, white, regular essence" only: an Essence's modifier now excludes the rolled ones of
  // its family, so that craft does have siblings (no plain Essence of a Wand is without). The others matched to the byte.
  // Re-recorded 2026-12-26: a bone deals its three offers by the game's rule (bone.ts). The Ring, where a bone is ruled out, matched
  // to the byte; the others may all use one.
  // Re-recorded 2026-12-30, "wands, held rare, desecrated target" only: a boss omen shows three different modifiers of one side (bone.ts).
  const recorded = JSON.parse(readFileSync(
    join(import.meta.dirname, '__fixtures__', 'pre-sibling-markov.json'), 'utf8')) as Record<string, unknown>;

  for (const craft of markovIdentityCrafts(data, prices)) {
    it(`${craft.name}: byte-identical to the recording`, () => {
      expect(markovFingerprint(craft.run())).toEqual(recorded[craft.name]);
    });
  }

  it('the recording covers every identity craft, and nothing else', () => {
    expect(Object.keys(recorded).sort()).toEqual(markovIdentityCrafts(data, prices).map((c) => c.name).sort());
  });
});

// ── The fix itself, on crafts small enough to reason about ─────────────────────────────────────────
//
// Every pool here holds only targets and their siblings — nothing that could be junk — so the lattice
// loses nothing to the one approximation it still makes (a junk mod's family staying in the next roll's
// pool). The solver's number and the replay's (real dice, real exclusion) must then agree to within
// sampling error, and before the fix they could not: the sibling was counted as harmless junk.

const fam = (id: string, type: 'prefix' | 'suffix', families: string[], weight: number): Mod => ({
  id, source: 'normal', type, family: families[0]!, ...(families.length > 1 ? { families } : {}),
  tags: [], text: id, tiers: [{ name: `${id}1`, ilvl: 1, weight, ranges: [] }],
});
const synthetic = (prefixes: Mod[], suffixes: Mod[]): { data: PatchData; base: ItemBase } => {
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: prefixes.map((m) => m.id), suffixes: suffixes.map((m) => m.id) },
      desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
    },
  };
  return { base, data: { patch: 't', mods: new Map([...prefixes, ...suffixes].map((m) => [m.id, m])), bases: new Map([['B', base]]) } };
};
const orbs: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5 }, omens: {} };
function replayed(r: MarkovResult): ReplayResult {
  if (!r.replay?.ok) throw new Error(`no replay: ${r.replay && !r.replay.ok ? r.replay.reason : 'absent'}`);
  return r.replay;
}

describe('family siblings — a different mod of the target’s family blocks it', () => {
  it('same side: it lands the target as BLOCKED, and the solver agrees with real dice', () => {
    // T and S are one family on the prefix side; the craft wants T and B.
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1), fam('S', 'prefix', ['F'], 2)], [fam('B', 'suffix', ['G'], 1)]);
    const r = markovFromItem(data, orbs, whiteItem(base, 100), [{ modId: 'T' }, { modId: 'B' }], {
      restartCost: 0.5, tolerance: 1e-12, replay: { runs: 20_000, seed: 3 },
    });
    expect(r.nodes.some((n) => n.blocked.some((ids) => ids.includes('T')))).toBe(true);
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('other side: it becomes an OBSTACLE — tracked, never wanted, and the solver agrees with real dice', () => {
    // T (prefix) and U (suffix) share family F: an item holding U can never roll T.
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1)], [fam('U', 'suffix', ['F'], 1), fam('B', 'suffix', ['G'], 1)]);
    const r = markovFromItem(data, orbs, whiteItem(base, 100), [{ modId: 'T' }, { modId: 'B' }], {
      restartCost: 0.5, tolerance: 1e-12, replay: { runs: 20_000, seed: 4 },
    });
    const withU = r.nodes.filter((n) => n.obstacles?.some((ids) => ids.includes('U')));
    expect(withU.length).toBeGreaterThan(0);
    for (const n of withU) expect(n.present.flat()).not.toContain('U'); // an obstacle is not a target
    expect(r.nodes.filter((n) => n.isGoal).every((n) => n.obstacles === undefined)).toBe(true);
    // Nobody buys an item for its obstacle: no starting-item row may hold one (U is position 2).
    expect(r.holdings?.length).toBeGreaterThan(0);
    for (const h of r.holdings ?? []) {
      expect(decodeState(h.key).present & 0b100).toBe(0);
      expect(h.present.every((ids) => ids.length > 0 && !ids.includes('U'))).toBe(true);
    }
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('past nine positions it refuses, and says the limit is the solver’s', () => {
    const families = Array.from({ length: 8 }, (_, i) => `F${i}`);
    const { data, base } = synthetic([fam('T', 'prefix', families, 1)], [...families.map((f, i) => fam(`U${i}`, 'suffix', [f], 1)), fam('B', 'suffix', ['G'], 1)]);
    const r = markovFromItem(data, orbs, whiteItem(base, 100), [{ modId: 'T' }, { modId: 'B' }], { restartCost: 0.5 });
    expect(r).toMatchObject({ feasible: false, tooMany: true });
    expect(r.stoppedEarly).toBeUndefined(); // trying longer changes nothing
    expect(r.reason).toMatch(/also roll 8 other modifiers that can block the ones you want, and the solver takes 9 in all/);
  });

  it('an item already holding a sibling starts with the target BLOCKED, not with junk', () => {
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1), fam('S', 'prefix', ['F'], 2)], [fam('B', 'suffix', ['G'], 1)]);
    const held: ItemState = { base, level: 100, rarity: 'rare', prefixes: [{ modId: 'S', tierName: 'S1' }], suffixes: [] };
    const r = markovFromItem(data, orbs, held, [{ modId: 'T' }, { modId: 'B' }], { tolerance: 1e-12 });
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.blocked).toEqual([['T']]);
    expect(start.junkPrefixes).toBe(0);
  });

  it('a hybrid blocking two targets is an obstacle; one blocking a single target is just blocked', () => {
    // H is one prefix in BOTH target families, so it blocks T and P together — no single `blocked` bit
    // says that. K spans T's family and one no target is in, so it blocks T alone: that other family is
    // untracked exactly as a junk mod's is.
    const { data, base } = synthetic([
      fam('T', 'prefix', ['F'], 1), fam('P', 'prefix', ['G'], 1),
      fam('H', 'prefix', ['F', 'G'], 1), fam('K', 'prefix', ['F', 'X'], 1),
    ], []);
    const list = [{ mod: data.mods.get('T')!, minIndex: 0 }, { mod: data.mods.get('P')!, minIndex: 0 }]
      .map((c) => ({ mods: [c], type: 'prefix' as const, fractured: false }));
    const sib = resolveSiblings(data, base.pools, list, false);
    expect(sib.list.map((t) => t.mods.map((m) => m.mod.id))).toEqual([['T'], ['P'], ['H']]);
    expect(sib.obstacles).toEqual({ prefix: 0b100, suffix: 0, onPrefix: 0b111 });
    expect([...sib.blocks]).toEqual([['K', 0]]);
  });

  it('with no Desecration in play, a carved sibling is not looked at — nothing could place it', () => {
    const t = fam('T', 'prefix', ['F'], 1);
    const carved: Mod = { ...fam('C', 'suffix', ['F'], 1), source: 'desecrated' };
    const base: ItemBase = {
      id: 'B', name: 'B', category: 'C',
      pools: { normal: { prefixes: ['T'], suffixes: [] }, desecrated: { prefixes: [], suffixes: ['C'] }, essence: { prefixes: [], suffixes: [] } },
    };
    const data: PatchData = { patch: 't', mods: new Map([['T', t], ['C', carved]]), bases: new Map([['B', base]]) };
    const list = [{ mods: [{ mod: t, minIndex: 0 }], type: 'prefix' as const, fractured: false }];
    expect(resolveSiblings(data, base.pools, list, false).list).toHaveLength(1);
    expect(resolveSiblings(data, base.pools, list, true).list).toHaveLength(2);
  });

  it('an obstacle on the finished item counts against the free slots, like any other unwanted mod', () => {
    const obstacles = { prefix: 0, suffix: 0b10, onPrefix: 0b01 };
    const state = { present: 0b11, blocked: 0, jp: 0, js: 0, flagged: 0, rarity: 'rare' as const };
    expect(isAccepting(state, [0b01], { prefixes: 0, suffixes: 0 }, obstacles)).toBe(false);
    expect(isAccepting(state, [0b01], { prefixes: 0, suffixes: 1 }, obstacles)).toBe(true);
  });
});

// "+Dexterity and Intelligence" beside a Dexterity AND an Intelligence (random craft 67, 2026-12-31): the two were one `blocked`, so the
// plan saw a free place where there was none and played an Exalt nothing could land.
describe('a wanted modifier of two families, blocked through each at once', () => {
  const DI: Mod = { ...fam('DI', 'suffix', ['X', 'Y'], 1), source: 'desecrated' };
  const XZ: Mod = { ...fam('XZ', 'suffix', ['X', 'Z'], 1), source: 'desecrated' };
  const world = (extra: Mod[] = []) => {
    const w = synthetic([fam('A', 'prefix', ['P'], 1)], [fam('DX', 'suffix', ['X'], 2), fam('IN', 'suffix', ['Y'], 2), fam('B', 'suffix', ['G'], 1), ...extra]);
    const base: ItemBase = { ...w.base, pools: { ...w.base.pools, desecrated: { prefixes: [], suffixes: ['DI', 'XZ'] } } };
    return { base, data: { ...w.data, mods: new Map([...w.data.mods, ['DI', DI], ['XZ', XZ]]), bases: new Map([['B', base]]) } };
  };
  const listOf = (w: ReturnType<typeof world>, ids: readonly string[]) => ids.map((id) => {
    const mod = w.data.mods.get(id)!;
    return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
  });
  const ids = (s: ReturnType<typeof resolveSiblings>) => s.list.map((t) => t.mods[0]!.mod.id);

  it('tracks each of them on its own', () => {
    const w = world();
    const s = resolveSiblings(w.data, w.base.pools, listOf(w, ['DI', 'B']), true);
    expect(ids(s)).toEqual(['DI', 'B', 'DX', 'IN', 'XZ']);
    expect(s.blocks.size).toBe(0);
  });

  it('leaves alone a target of two families nothing holds at once: one modifier in the way, or only a bone’s', () => {
    const w = world();
    const only = { ...w.base.pools, normal: { ...w.base.pools.normal, suffixes: ['DX', 'B'] } };
    expect(ids(resolveSiblings(w.data, only, listOf(w, ['DI', 'B']), true))).toEqual(['DI', 'B']);
    const YZ: Mod = { ...fam('YQ', 'suffix', ['Y', 'Q'], 1), source: 'desecrated' };
    const boned = { ...w.data, mods: new Map([...w.data.mods, ['YQ', YZ]]) };
    const pools = { ...w.base.pools, normal: { prefixes: ['A'], suffixes: ['B'] }, desecrated: { prefixes: [], suffixes: ['DI', 'XZ', 'YQ'] } };
    expect(ids(resolveSiblings(boned, pools, listOf(w, ['DI', 'B']), true))).toEqual(['DI', 'B']);
  });

  it('is one `blocked` as before where the positions would not fit, so no craft is refused for it', () => {
    const more = Array.from({ length: 5 }, (_, i) => fam(`M${i}`, 'suffix', [`FM${i}`], 1));
    const w = world(more);
    const wanted = ['DI', 'B', ...more.map((m) => m.id)];
    const s = resolveSiblings(w.data, w.base.pools, listOf(w, wanted), true);
    expect(ids(s)).toEqual(wanted);
    expect([...s.blocks.keys()].sort()).toEqual(['DX', 'IN', 'XZ']);
    expect(resolveSiblings(w.data, w.base.pools, listOf(w, wanted.slice(0, 6)), true).list).toHaveLength(9);
  });

  it('costs what playing the plan costs', () => {
    const w = world();
    const sheet: Prices = { ...orbs, currency: { ...orbs.currency, desecrate: 2 } };
    const start: ItemState = {
      base: w.base, level: 100, rarity: 'rare', prefixes: [{ modId: 'A', tierName: 'A1' }],
      suffixes: [{ modId: 'DX', tierName: 'DX1' }, { modId: 'IN', tierName: 'IN1' }],
    };
    const r = markovFromItem(w.data, sheet, start, [{ modId: 'DI' }, { modId: 'B' }, { modId: 'A' }], {
      tolerance: 1e-12, replay: { runs: 20_000, seed: 6 },
    });
    expect(r.nodes.find((n) => n.isStart)!.obstacles).toEqual([['DX'], ['IN']]);
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });
});
