import { describe, it, expect, vi } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { joinDraws, type BoneDraw, type Hands } from './markovBone.ts';
import { foldAlike } from './markovFold.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { keyOfItem, ownLeft } from './markovLocate.ts';
import { stepFrom, type PolicyEdge, type PolicyNode } from './markovRoute.ts';
import { ownIn, ownKey, type StateKey } from './markovState.ts';

/**
 * The unwanted modifiers a held item came with (TODO 51): the plan knows which they are for as long as they are on it, where the
 * lattice alone takes average ones (markovOwn.ts).
 */
vi.setConfig({ testTimeout: 120_000 });

// ── A small world: the wanted T, a heavy H and a light L to be holding, and two more alike ───────────
const WEIGHTS = { T: 100, H: 900, L: 10, X: 100, Y: 100 };
const mod = (id: string, weight: number): Mod => ({
  id, source: 'normal', type: 'prefix', family: id, tags: [], text: id, tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: { normal: { prefixes: Object.keys(WEIGHTS), suffixes: [] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data: PatchData = { patch: 't', mods: new Map(Object.entries(WEIGHTS).map(([id, w]) => [id, mod(id, w)])), bases: new Map([['B', base]]) };
const holding = (...ids: string[]): ItemState => ({ base, level: 82, rarity: 'rare', prefixes: ids.map((modId) => ({ modId, tierName: 't1' })), suffixes: [] });
const solve = (prices: Prices, start: ItemState, opts: MarkovOptions = {}): MarkovResult =>
  markovFromItem(data, prices, start, [{ modId: 'T' }], { solver: 'policy', ownJunk: true, keepRoutes: true, tolerance: 1e-12, spare: { prefixes: 2, suffixes: 0 }, ...opts });
const onlyExalts: Prices = { currency: { exalt: 1 }, omens: {} };
const orbs: Prices = { currency: { exalt: 1, annul: 3, chaos: 2 }, omens: {} };

describe('the odds beside the modifiers the item came with', () => {
  /** Exalts alone, two places free, a fresh one like it for `again`: by hand, the held family never in the draw. */
  const byHand = (held: number, again: number): number => {
    const all = Object.values(WEIGHTS).reduce((a, b) => a + b, 0) - held;
    // The first roll misses onto one of the others, and the second is dealt without it: each miss on its own.
    const others = Object.values(WEIGHTS).filter((w, i) => i !== 0 && w !== held);
    const both = others.reduce((s, w) => s + (w / all) * (1 - 100 / (all - w)), 0);
    const second = others.reduce((s, w) => s + w / all, 0);
    // V = 1 + second·1 + both·(again + V)
    return (1 + second + both * again) / (1 - both);
  };

  it('are exact: Exalts beside the heavy one, and beside the light one', () => {
    // A new one costs more than the second Exalt is worth keeping for, so the plan always plays both.
    for (const [id, weight] of [['H', 900], ['L', 10]] as const) {
      const r = solve(onlyExalts, holding(id), { restartCost: 50 });
      expect(r.bound).toBe('exact');
      expect(r.expectedCost / byHand(weight, 50)).toBeCloseTo(1, 2);
      const average = solve(onlyExalts, holding(id), { restartCost: 50, ownJunk: false });
      expect(Math.abs(average.expectedCost / byHand(weight, 50) - 1)).toBeGreaterThan(0.1);
    }
  });

  it('say what the plan costs on real items, where average ones are far off', () => {
    // Two light ones among three heavy ones alike: what comes after them is what the plan takes it for.
    const weights = { T: 100, H: 10, L: 10, X: 400, Y: 400, Z: 400 };
    const light: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: Object.keys(weights), suffixes: [] } } };
    const world: PatchData = { patch: 't', mods: new Map(Object.entries(weights).map(([id, w]) => [id, mod(id, w)])), bases: new Map([['B', light]]) };
    const gap = (ownJunk: boolean): { off: number; se: number } => {
      const r = markovFromItem(world, orbs, { ...holding('H', 'L'), base: light }, [{ modId: 'T' }],
        { solver: 'policy', ownJunk, tolerance: 1e-12, spare: { prefixes: 2, suffixes: 0 }, replay: { runs: 60_000, seed: 3 } });
      if (!r.replay?.ok) throw new Error('no replay');
      return { off: r.replay.meanCost / r.expectedCost - 1, se: r.replay.stdErr / r.expectedCost };
    };
    const [told, average] = [gap(true), gap(false)];
    expect(Math.abs(average.off)).toBeGreaterThan(10 * average.se);
    expect(Math.abs(told.off)).toBeLessThan(0.01 + 3 * told.se);
  });
});

describe('which of them are left', () => {
  const start = holding('H', 'L');
  const r = solve(orbs, start);
  const t = r.routes!;

  it('is read off a real item, and spelt after the state', () => {
    expect(t.locate.own).toEqual([{ modId: 'H', tierName: 't1' }, { modId: 'L', tierName: 't1' }]);
    expect(t.keys[t.restartIdx]).toBe('0:0:2:0:0:2AB');
    const at = (...ids: string[]) => keyOfItem(t, data, holding(...ids));
    expect(at('H', 'L')).toMatchObject({ ok: true, key: '0:0:2:0:0:2AB' });
    expect(at('H', 'X')).toMatchObject({ ok: true, key: '0:0:2:0:0:2A' });
    expect(at('X', 'L')).toMatchObject({ ok: true, key: '0:0:2:0:0:2B' });
    expect(at('X', 'Y')).toMatchObject({ ok: true, key: '0:0:2:0:0:2' });
    // The same modifier rolled again at another tier is not the one it came with, nor is one locked since.
    const own = t.locate.own!;
    expect(ownLeft({ prefixes: [{ modId: 'H', tierName: 't2' }], suffixes: [] }, own)).toBe(0);
    expect(ownLeft({ prefixes: [{ modId: 'L', tierName: 't1', fractured: true }], suffixes: [] }, own)).toBe(0);
  });

  it('goes to the letters and back', () => {
    for (const left of [0, 1, 2, 5, 7]) expect(ownIn(ownKey('0:0:2:0:0:2' as StateKey, left))).toEqual({ base: '0:0:2:0:0:2', left });
  });

  it('a removal names the one it took, each as likely as the next', () => {
    const three = t.keys.indexOf('0:0:3:0:0:2AB' as StateKey);
    const step = stepFrom(t, three);
    expect(step.nodes[0]!.action).toMatchObject({ currency: expect.stringMatching(/annul|chaos/) });
    const took = (id: string | undefined): number => step.edges.filter((e) => e.off === id && !step.nodes.find((n) => n.key === e.to)!.isGoal).reduce((s, e) => s + e.prob, 0);
    expect(took('H')).toBeGreaterThan(0);
    expect(took('L')).toBeGreaterThan(0);
    // With one of them left and no outcome that keeps track of it, nothing is named that the plan does not know.
    const plain = stepFrom({ ...t, locate: { ...t.locate, own: undefined as never } }, three);
    expect(plain.edges.every((e) => e.off === undefined)).toBe(true);
  });

  it('is told only where a place is free: else the item is cleaned first, and the answer is the one there was', () => {
    const strict = { spare: { prefixes: 0, suffixes: 0 } };
    const [on, off] = [solve(orbs, start, strict), solve(orbs, start, { ...strict, ownJunk: false })];
    expect(on.routes!.locate.own).toBeUndefined();
    expect(on.expectedCost).toBe(off.expectedCost);
  });
});

describe('the plan as drawn', () => {
  it('has one box for what reads alike, and every move adds up', () => {
    const r = solve(orbs, holding('H', 'L'));
    const looks = r.nodes.map((n) => `${ownIn(n.key).base} ${JSON.stringify(n.action)}`);
    expect(new Set(looks).size).toBe(looks.length);
    expect(r.nodes[0]).toMatchObject({ isStart: true, expectedCost: r.expectedCost });
    const keys = new Set(r.nodes.map((n) => n.key));
    for (const e of r.edges) expect(keys.has(e.from) && keys.has(e.to)).toBe(true);
    for (const n of r.nodes.filter((x) => x.action)) expect(r.edges.filter((e) => e.from === n.key).reduce((s, e) => s + e.prob, 0)).toBeCloseTo(1, 9);
  });

  it('weighs each state by how often a craft comes by it', () => {
    const exalt = { currency: 'exalt', strength: 'base' } as const;
    const node = (key: string, over: Partial<PolicyNode>): PolicyNode => ({
      key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 1, visitRate: 1, expectedCost: 0, ...over,
    });
    const edge = (from: string, to: string, prob: number, finishes?: PolicyEdge['finishes']): PolicyEdge => ({ from, to, action: exalt, prob, regress: false, ...(finishes ? { finishes } : {}) });
    const got = foldAlike(
      [node('s:2AB', { isStart: true, action: exalt, actionCost: 1, expectedCost: 9 }), node('m:2A', { action: exalt, actionCost: 1, expectedCost: 10, visitRate: 0.3 }),
        node('m:2B', { action: exalt, actionCost: 3, expectedCost: 20, visitRate: 0.1 }), node('m:2', { action: { currency: 'chaos' }, actionCost: 2, expectedCost: 5 }), node('g', { isGoal: true })],
      [edge('s:2AB', 'm:2A', 0.75), edge('s:2AB', 'm:2B', 0.25), edge('m:2A', 'g', 0.4), edge('m:2A', 'm:2B', 0.6),
        edge('m:2B', 'g', 0.8, [{ junkPrefixes: 1, junkSuffixes: 0, prob: 0.8 }]), edge('m:2B', 'm:2', 0.2), edge('m:2', 'g', 1)],
      [1, 3, 1, 1, 1],
    );
    // Another move from the same item stays a box of its own.
    expect(got.nodes.map((n) => n.key)).toEqual(['s:2AB', 'm:2A', 'm:2', 'g']);
    expect(got.nodes[1]).toMatchObject({ expectedCost: 12.5, actionCost: 1.5 });
    expect(got.nodes[1]!.visitRate).toBeCloseTo(0.4, 12);
    const to = (from: string, key: string) => got.edges.find((e) => e.from === from && e.to === key)!;
    expect(to('s:2AB', 'm:2A').prob).toBeCloseTo(1, 12);
    expect(to('m:2A', 'm:2A').prob).toBeCloseTo(0.45, 12);
    expect(to('m:2A', 'm:2').prob).toBeCloseTo(0.05, 12);
    expect(to('m:2A', 'g').prob).toBeCloseTo(0.5, 12);
    // Three in four finish clean by way of A; B's always keep a prefix.
    expect(to('m:2A', 'g').finishes!.map((f) => [f.junkPrefixes, +f.prob.toFixed(12)])).toEqual([[0, 0.3], [1, 0.2]]);
    expect(to('m:2', 'g').finishes).toBeUndefined();
  });
});

describe('a bone dealt once for each modifier it could take off first', () => {
  it('keeps the hands of each apart, with their odds and the odds of their side', () => {
    const draw = (hit: number): BoneDraw => ({
      dist: new Map([['hit', hit], ['miss', 1 - hit]] as [StateKey, number][]),
      hands: { cards: Uint8Array.from([0, 1, 1, 1, 1, 1]), p: Float64Array.from([hit, 1 - hit]), sides: [{ side: 'prefix', from: 0, to: 2, chance: 1 }] },
    });
    const known = new Map<string, Hands>();
    const parts = [{ p: 0.75, draw: draw(0.4), named: (k: StateKey) => (k === 'hit' ? k : 'missA' as StateKey) }, { p: 0.25, draw: draw(0.2), named: (k: StateKey) => (k === 'hit' ? k : 'missB' as StateKey) }];
    const got = joinDraws(parts, known, (h) => h.p[0]!);
    expect([...got.dist.keys()]).toEqual(['hit', 'missA', 'missB']);
    expect(got.dist.get('hit' as StateKey)).toBeCloseTo(0.35, 12);
    expect([...got.hands.cards]).toEqual([0, 1, 1, 1, 1, 1, 0, 2, 2, 2, 2, 2]);
    expect([...got.hands.p].map((q) => +q.toFixed(12))).toEqual([0.3, 0.45, 0.05, 0.2]);
    // A reroll is worth the average of its own span, which is read off its chance.
    expect(got.hands.sides).toEqual([{ side: 'prefix', from: 0, to: 2, chance: 0.75 }, { side: 'prefix', from: 2, to: 4, chance: 0.25 }]);
    expect(joinDraws(parts, known, (h) => h.p[0]!).hands).toBe(got.hands);
  });
});

describe('a real craft', () => {
  const real = loadPatch('data/patches/0.5.0');
  const wand = real.bases.get('Wands')!;
  const held = (id: string, desecrated = false) => ({ modId: `Wands/${id}`, tierName: real.mods.get(`Wands/${id}`)!.tiers.at(-1)!.name, ...(desecrated ? { desecrated: true as const } : {}) });
  const start: ItemState = { base: wand, level: 82, rarity: 'rare', prefixes: [held('DamageGainedAsFire'), held('DamageGainedAsCold')], suffixes: [held('Intelligence')] };
  const craft = (from: ItemState, over: MarkovOptions = {}) => markovFromItem(real, loadFrozenPrices(), from, [{ modId: 'Wands/WeaponSpellDamage', minTierIndex: 3 }],
    { solver: 'policy', ownJunk: true, keepRoutes: true, spare: { prefixes: 2, suffixes: 3 }, ...over });

  // A Wand with two light prefixes: read as average ones it played 10% over what it said, most of it on a bone that replaces one of three.
  it('plays close to its cost, a bone on a full side dealt onto what each removal leaves', () => {
    const gap = (ownJunk: boolean): number => {
      const r = craft(start, { ownJunk, replay: { runs: 12_000, seed: 11 } });
      if (!r.replay?.ok) throw new Error('no replay');
      return r.replay.meanCost / r.expectedCost - 1;
    };
    expect(gap(false)).toBeGreaterThan(0.075);
    expect(Math.abs(gap(true))).toBeLessThan(0.055);
    const t = craft(start).routes!;
    const full = t.keys.indexOf('0:0:3:1:0:2ABC' as StateKey);
    const step = stepFrom(t, full);
    expect(step.nodes[0]!.action).toMatchObject({ currency: 'desecrate', side: 'prefix' });
    expect(step.edges.reduce((s, e) => s + e.prob, 0)).toBeCloseTo(1, 9);
    // Each of the three prefixes is as likely to go, so a miss leaves each of them out about as often.
    const missed = ['ABC', 'BC', 'AC'].map((l) => step.edges.find((e) => e.to === `0:0:3:1:1:2${l}`)!.prob);
    for (const p of missed) expect(p).toBeGreaterThan(0.27);
    expect(step.edges.filter((e) => e.off !== undefined).map((e) => e.off)).toEqual(expect.arrayContaining(['Wands/DamageGainedAsFire', 'Wands/DamageGainedAsCold']));
  });

  it('knows the one a bone put there, and an Omen of Light takes that one', () => {
    const carved: ItemState = { ...start, prefixes: [held('DamageGainedAsFire'), held('DamageGainedAsCold', true)] };
    const t = craft(carved).routes!;
    expect(t.keys[t.restartIdx]).toBe('0:0:2:1:1:2ABC');
    expect(keyOfItem(t, real, carved)).toMatchObject({ ok: true, key: '0:0:2:1:1:2ABC' });
    // With it gone the item takes a bone again; while it is there, none does.
    t.keys.forEach((k, i) => {
      const a = t.act[i]! >= 0 ? t.actions[t.act[i]!]! : undefined;
      if ((ownIn(k).left & 2) !== 0 && a) expect(a.currency === 'desecrate').toBe(false);
      if (a?.currency !== 'annul' || !a.light || (ownIn(k).left & 2) === 0) return;
      for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) expect(ownIn(t.keys[t.outTo[e]!]!).left).toBe(ownIn(k).left & ~2);
    });
  });
});
