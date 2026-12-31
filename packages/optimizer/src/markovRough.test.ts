import { describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { solveChain, type Chain, type Hurry } from './markovChain.ts';
import { markovFromItem } from './markovFromItem.ts';
import { ROUGH_ERROR, rough } from './markovRough.ts';

const used = vi.hoisted(() => ({ times: 0 }));
vi.mock('./markovRough.ts', async (original) => {
  const real = await original<typeof import('./markovRough.ts')>();
  return { ...real, rough: (...a: Parameters<typeof real.rough>) => { const ok = real.rough(...a); if (ok) used.times++; return ok; } };
});

/** One loop of `n` states: each goes on, back or somewhere else in it, and every tenth leads out, once in `rare` turns. */
function loop(n: number, rare: number, over: Partial<Chain> = {}): Chain {
  let s = 7;
  const rnd = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const to: number[][] = [];
  const prob: Float64Array[] = [];
  const cost = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const [a, b] = [0.2 + 0.5 * rnd(), 0.1 * rnd()];
    // Listed twice, one place counts for both; what is left over is staying put.
    to.push([(i + 1) % n, (i + n - 1) % n, Math.floor(rnd() * n), (i + 1) % n, ...(i % 10 === 0 ? [n] : [])]);
    prob.push(Float64Array.from([a, 0.2, b, 0.05, ...(i % 10 === 0 ? [1 / rare] : [])]));
    cost[i] = 0.01 + 100 * rnd() ** 6;
  }
  to.push([]);
  prob.push(new Float64Array(0));
  return { n: n + 1, isTerm: Uint8Array.from({ length: n + 1 }, (_, i) => (i === n ? 1 : 0)), to, prob, cost, ...over };
}
const never = () => false;
const exactly = (chain: Chain, c = new Float64Array(chain.n), q = new Float64Array(chain.n)) => {
  expect(solveChain(chain, c, q, { tol: 1e-12, sweeps: 1, late: never })).toBe(true);
  return c;
};
const all = (chain: Chain) => Array.from({ length: chain.n - 1 }, (_, i) => i);
const run = (chain: Chain, late = never, q = new Float64Array(chain.n)) => {
  const c = new Float64Array(chain.n);
  const at = new Int32Array(chain.n).fill(-1);
  const ok = rough(chain, all(chain), at, c, q, late);
  expect(at.every((x) => x === -1)).toBe(true);
  return { ok, c };
};

describe('a big loop costed quickly', () => {
  it('is never under its cost, and over it by no more than it says', () => {
    for (const rare of [10, 1e3, 1e4]) {
      const chain = loop(2_000, rare);
      const [{ ok, c }, exact] = [run(chain), exactly(chain)];
      expect(ok).toBe(true);
      for (let i = 0; i < 2_000; i++) {
        expect(c[i]!).toBeGreaterThanOrEqual(exact[i]! * (1 - 1e-12));
        expect(c[i]!).toBeLessThanOrEqual(exact[i]! * (1 + 4 * ROUGH_ERROR));
      }
    }
  });

  it('is a number the solver can come down from: no state of the plan gives more than it says', () => {
    const chain = loop(2_000, 1e4);
    const { c } = run(chain);
    for (let i = 0; i < 2_000; i++) {
      let [leave, paid] = [0, chain.cost[i]!];
      chain.to[i]!.forEach((t, j) => { if (t !== i) { leave += chain.prob[i]![j]!; paid += chain.prob[i]![j]! * c[t]!; } });
      expect(paid / leave).toBeLessThanOrEqual(c[i]! * (1 + 1e-12));
    }
  });

  it('gives up where its error cannot be told: a way that starts over, a state that costs nothing, no way out, no time', () => {
    const chain = loop(100, 100);
    expect(run(chain).ok).toBe(true);
    expect(run(chain, never, Float64Array.from({ length: 101 }, (_, i) => (i === 100 ? 1 : 0))).ok).toBe(false);
    expect(run({ ...chain, cost: new Float64Array(101) }).ok).toBe(false);
    expect(run({ ...chain, prob: chain.prob.map((p) => p.slice(0, 4)), to: chain.to.map((t) => t.slice(0, 4)) }).ok).toBe(false);
    expect(run(chain, () => true).ok).toBe(false);
    // Left once in a thousand million turns, by moves a hundredth of an exalt each: too many digits are lost to show it.
    expect(run(loop(2_000, 1e9)).ok).toBe(false);
  });

  it('is used in a hurry only, on a tangled loop only, and says so', () => {
    // Every state leads somewhere of its own as well as on: taking them out one at a time joins nearly all to all.
    const tangled = loop(5_000, 1e3);
    const costOf = (chain: Chain, hurry?: Hurry, late = never) => {
      const c = new Float64Array(chain.n);
      const ok = solveChain(chain, c, new Float64Array(chain.n), { tol: 1e-12, sweeps: 1, late, hurry });
      return ok ? c : undefined;
    };
    const hurry = { used: false };
    const [quick, exact] = [costOf(tangled, hurry)!, costOf(tangled)!];
    expect(hurry.used).toBe(true);
    expect(quick).not.toEqual(exact);
    for (let i = 0; i < 5_000; i++) expect(Math.abs(quick[i]! / exact[i]! - 1)).toBeLessThan(4 * ROUGH_ERROR);
    // Where the quick way cannot tell its error, the exact one answers.
    const free = { ...tangled, cost: tangled.cost.map((v, i) => (i % 2 === 0 ? 0 : v)) };
    const none = { used: false };
    expect(costOf(free, none)).toEqual(costOf(free));
    expect(none.used).toBe(false);
    // A loop that only goes on and back is quick either way, however long.
    const n = 5_000;
    const easy = loop(n, 1e3, { to: Array.from({ length: n + 1 }, (_, i) => (i === n ? [] : [(i + 1) % n, (i + n - 1) % n, ...(i % 10 === 0 ? [n] : [])])) });
    const line = { ...easy, prob: easy.to.map((t) => Float64Array.from(t, (_, j) => [0.5, 0.3, 1e-3][j]!)) };
    expect(costOf(line, none)).toEqual(costOf(line));
    expect(none.used).toBe(false);
    let looks = 0;
    expect(costOf(tangled, { used: false }, () => ++looks > 3)).toBeUndefined();
  });
});

/** The craft it was built for (TODO 63): an Amulet there is only one of, three modifiers to keep and three to add. */
describe('a held craft whose plans on the way are tangled', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const tiers = (n: string) => data.mods.get(`Amulets/${n}`)!.tiers;
  const on = (n: string, t: number, more = {}) => ({ modId: `Amulets/${n}`, tierName: tiers(n)[tiers(n).length - t]!.name, ...more });
  const at = (n: string) => ({ modId: `Amulets/${n}`, minTierIndex: tiers(n).length - 1 });
  const item: ItemState = {
    base: data.bases.get('Amulets')!, level: 79, rarity: 'rare',
    prefixes: [on('GlobalEnergyShieldPercent', 3), on('GlobalPhysicalDamageReductionRatingPercent', 2, { desecrated: true }), on('ItemFoundRarityIncreasePrefix', 1, { fractured: true })],
    suffixes: [on('GlobalIncreaseMeleeSkillGemLevel', 1), on('CriticalStrikeChance', 1), on('ColdResistance', 4)],
  };
  const targets = ['ItemFoundRarityIncreasePrefix', 'CriticalStrikeChance', 'GlobalIncreaseMeleeSkillGemLevel', 'GlobalEvasionRatingPercent', 'BaseSpirit', 'ItemFoundRarityIncrease'].map(at);

  it('hurries on the way and still ends on the exact cost', () => {
    used.times = 0;
    const r = markovFromItem(data, loadFrozenPrices(), item, targets, { solver: 'policy', heuristicSeed: true, whittling: false });
    expect(used.times).toBeGreaterThan(0);
    expect(r.bound).toBe('exact');
    // What the solver without this file answers, every plan costed exactly, to the last digits.
    expect(Math.abs(r.expectedCost / 3012723.371410042 - 1)).toBeLessThan(1e-12);
  }, 120_000);
});
