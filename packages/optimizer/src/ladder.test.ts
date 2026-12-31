import { describe, it, expect } from 'vitest';
import type { ItemState } from '../../engine/src/types.ts';
import type { MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { LadderResult, LadderRung } from './ladder.ts';
import { ladderFromItem } from './ladder.ts';
import { mulberry32 } from './simulate.ts';
import type { MiniCraft, MiniMod } from './__fixtures__/ladderCrafts.ts';
import { AB, miniCraft, sheet, workedExample } from './__fixtures__/ladderCrafts.ts';
import type { TierTarget } from './optimize.ts';
import type { Prices } from './cost.ts';

const TOL = 1e-12;
const ladderOf = (c: MiniCraft, start: ItemState, targets: readonly TierTarget[], more = {}): LadderResult =>
  ladderFromItem(c.data, c.prices, start, targets, { tolerance: TOL, ...more });
const mdpOf = (c: MiniCraft, start: ItemState, targets: readonly TierTarget[]): MarkovResult =>
  markovFromItem(c.data, c.prices, start, targets, { tolerance: TOL, solver: 'policy' });

/** A rung by its locked mods, a case by what else is on the item. */
function rungAt(r: LadderResult, locked: string[]): LadderRung {
  const rung = r.rungs.find((x) => x.locked.join() === locked.join());
  if (!rung) throw new Error(`no rung [${locked.join()}]`);
  return rung;
}
const valueAt = (r: LadderResult, locked: string[], extras = 'nothing else'): number => {
  const rung = rungAt(r, locked);
  const c = extras === 'nothing else' ? rung.clean : rung.cases.find((x) => x.extras === extras);
  if (!c) throw new Error(`no case "${extras}" at [${locked.join()}]`);
  return c.value;
};

describe('the ladder, hand-computed (docs/ladder-design.md section 9)', () => {
  it('F2 (two prefixes, one suffix): the ladder costs 28/3 where the MDP costs 7', () => {
    const c = workedExample(2);
    const r = ladderOf(c, c.held(), AB);
    expect(r.feasible).toBe(true);
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBeCloseTo(28 / 3, 9);
    expect(mdpOf(c, c.held(), AB).expectedCost).toBeCloseTo(7, 9);
  });

  it('F2: the value of every state the policy reaches', () => {
    const c = workedExample(2);
    const r = ladderOf(c, c.held(), AB);
    const J = '1 junk prefix';
    expect(valueAt(r, ['B'], J)).toBeCloseTo(8, 9);          // bj
    expect(valueAt(r, ['B', 'A'], J)).toBeCloseTo(7, 9);     // baj
    expect(valueAt(r, ['B'])).toBeCloseTo(19 / 3, 9);        // b0
    expect(valueAt(r, ['A'], J)).toBeCloseTo(48 / 5, 9);     // aj
    expect(valueAt(r, ['A'])).toBeCloseTo(7.4, 9);           // a0
    expect(valueAt(r, [], J)).toBeCloseTo(9.8, 9);           // s0j
  });

  it('F2: the side-Annulment omen price moves the gap but does not close it', () => {
    const free = workedExample(2, 0);
    expect(ladderOf(free, free.held(), AB).expectedCost).toBeCloseTo(20 / 3, 9);
    expect(mdpOf(free, free.held(), AB).expectedCost).toBeCloseTo(16 / 3, 9);
    const half = workedExample(2, 0.5);
    expect(ladderOf(half, half.held(), AB).expectedCost).toBeCloseTo(22 / 3, 9);
    expect(mdpOf(half, half.held(), AB).expectedCost).toBeCloseTo(37 / 6, 9);
  });

  it('F1 (one prefix, one suffix): no spare slot, so the ladder loses nothing — 20/3 both', () => {
    const c = workedExample(1);
    expect(ladderOf(c, c.held(), AB).expectedCost).toBeCloseTo(20 / 3, 9);
    expect(mdpOf(c, c.held(), AB).expectedCost).toBeCloseTo(20 / 3, 9);
  });
});

describe('the readout', () => {
  it('F2: reads the policy as rungs, with the fall named and the order of the climb', () => {
    const c = workedExample(2);
    const r = ladderOf(c, c.held(), AB, { withMdp: true });
    expect(r.mdpCost).toBeCloseTo(7, 9);
    expect(r.gap).toBeCloseTo(28 / 3 - 7, 9);
    expect(r.startOrder).toEqual([]);
    // With A locked and a junk prefix on the full prefix side, the plain Annulment is the move: half the time
    // it takes J and the rung stands, half the time it takes A (the last locked) and the climb falls.
    const stuck = rungAt(r, ['A']).cases.find((x) => x.extras === '1 junk prefix')!;
    expect(stuck.move).toEqual({ currency: 'annul' });
    expect(stuck.outcomes.map((o) => [o.kind, o.p])).toEqual([['fall', 0.5], ['same', 0.5]]);
    expect(stuck.outcomes.find((o) => o.kind === 'fall')!.locked).toEqual([]);
    // A clean rung's Exalt: B lands (done) or J does (same rung, junk on it).
    expect(rungAt(r, ['A']).clean!.outcomes.map((o) => o.kind).sort()).toEqual(['done', 'same']);
    // Falls per craft: counted from the visit rates, and positive on a craft that does fall.
    expect(r.fallsPerCraft).toBeGreaterThan(1);
  });
});

describe('V_ladder >= V_MDP', () => {
  /** A seeded small craft: random weights, caps and omen price, tiers on one target, sometimes a held mod. */
  function randomCraft(seed: number): { c: MiniCraft; start: ItemState; targets: TierTarget[] } {
    const rng = mulberry32(seed);
    const w = (): number => 1 + Math.floor(rng() * 5);
    const tP = 1 + Math.floor(rng() * 2);
    const tS = 1 + Math.floor(rng() * 2);
    const mods: MiniMod[] = [];
    for (let i = 0; i < tP; i++) mods.push({ id: `P${i}`, type: 'prefix', weights: i === 0 ? [w(), w(), w()] : [w()] });
    for (let i = 0; i < tS; i++) mods.push({ id: `S${i}`, type: 'suffix', weights: [w()] });
    mods.push({ id: 'JP', type: 'prefix', weights: [w()] });
    if (rng() < 0.6) mods.push({ id: 'JS', type: 'suffix', weights: [w()] });
    const omen = [0, 0.5, 2][Math.floor(rng() * 3)]!;
    const prices: Prices = rng() < 0.25
      ? { currency: { exalt: 1, annul: 1, chaos: 2 }, omens: {} } // no side omens priced at all
      : sheet(omen);
    const c = miniCraft(mods, { prefixes: tP + Math.floor(rng() * 2), suffixes: tS + Math.floor(rng() * 2) }, prices);
    const targets: TierTarget[] = [
      { modId: 'P0', minTierIndex: 2 }, ...mods.filter((m) => /^[PS]\d/.test(m.id) && m.id !== 'P0').map((m) => ({ modId: m.id })),
    ];
    return { c, start: rng() < 0.4 ? c.held([{ id: 'S0' }]) : c.held(), targets };
  }

  it('on the worked examples and eight seeded small crafts, with equality where it must be', () => {
    const rows: { name: string; ladder: number; mdp: number }[] = [];
    for (const [name, c, start] of [
      ['F2', workedExample(2), workedExample(2).held()], ['F1', workedExample(1), workedExample(1).held()],
    ] as const) {
      rows.push({ name, ladder: ladderOf(c, start, AB).expectedCost, mdp: mdpOf(c, start, AB).expectedCost });
    }
    for (let seed = 1; seed <= 8; seed++) {
      const { c, start, targets } = randomCraft(seed);
      const l = ladderOf(c, start, targets);
      const m = mdpOf(c, start, targets);
      expect(m.feasible).toBe(true);
      // A ladder may genuinely not exist (every move risks a locked mod); the MDP then stands alone.
      if (l.feasible) rows.push({ name: `seed ${seed}`, ladder: l.expectedCost, mdp: m.expectedCost });
    }
    for (const r of rows) expect(r.ladder, r.name).toBeGreaterThanOrEqual(r.mdp * (1 - 1e-9));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(rows.some((r) => Math.abs(r.ladder - r.mdp) <= 1e-9 * r.mdp), 'some craft where they are equal').toBe(true);
    expect(rows.some((r) => r.ladder > r.mdp * (1 + 1e-6)), 'some craft where the ladder costs more').toBe(true);
  });
});

describe('legality', () => {
  /** Parse a ladder key back into its stack. */
  const stackOf = (key: string): number[] => key.split('|')[0]!.split(',').filter((s) => s !== '').map(Number);

  it('a plain Annulment, or a Chaos, that could remove two locked mods is never played', () => {
    const c = workedExample(2);
    const r = ladderOf(c, c.held(), AB);
    expect(r.policy.size).toBeGreaterThan(5);
    let sawPlainAnnul = false;
    for (const [key, a] of r.policy) {
      const plain = (a.currency === 'annul' && a.side === undefined) || a.currency === 'chaos';
      if (plain) sawPlainAnnul = true;
      if (plain) expect(stackOf(key).length, `${a.currency} at ${key}`).toBeLessThanOrEqual(1);
      // A Sinistral (prefix-side) Annulment: no locked mod but the last on the prefix side. A is the prefix.
      if (a.currency === 'annul' && a.side === 'prefix') {
        const st = stackOf(key);
        expect(st.slice(0, -1).includes(0), `sinistral annul at ${key}`).toBe(false);
      }
    }
    expect(sawPlainAnnul, 'the policy does play a plain Annulment somewhere (at one locked mod)').toBe(true);
  });

  it('on every edge of the lattice a move loses at most the last locked mod, and a fall pops exactly it', () => {
    for (const c of [workedExample(2), workedExample(3), workedExample(1)]) {
      const r = ladderOf(c, c.held(), AB, { keepLattice: true });
      const lat = r.lattice!;
      let falls = 0;
      let edges = 0;
      for (let i = 0; i < lat.N; i++) {
        const from = lat.states[i]!.stack;
        for (const a of lat.compiled[i]!) {
          for (const j of a.to) {
            edges++;
            const to = lat.states[j]!.stack;
            const lost = from.filter((x) => !to.includes(x));
            if (lost.length > 0) {
              falls++;
              expect(lost, `${lat.keys[i]} -> ${lat.keys[j]}`).toEqual([from[from.length - 1]]);
              // what stays is the stack below it, in order
              expect(to.slice(0, from.length - 1)).toEqual(from.slice(0, -1));
            }
          }
        }
      }
      expect(edges).toBeGreaterThan(10);
      if (c.base.limits?.prefixes !== 1) expect(falls, 'the lattice does hold falls').toBeGreaterThan(0);
    }
  });
});

describe('no ladder', () => {
  // Three prefix slots, no suffix at all. The item holds both targets and a junk prefix: with the item full,
  // nothing can be added, and every removal could take a target that is not the last locked. The MDP simply
  // plays the Annulment and re-adds; the ladder has no move.
  const jam = (): MiniCraft => miniCraft(
    [{ id: 'A', type: 'prefix', weights: [1] }, { id: 'B', type: 'prefix', weights: [1] }, { id: 'J', type: 'prefix', weights: [2] }],
    { prefixes: 3, suffixes: 0 }, sheet(2),
  );

  it('reports feasible: false with the reason and a witness that names each move and why it fails', () => {
    const c = jam();
    const start = c.held([{ id: 'A' }, { id: 'B' }, { id: 'J' }]);
    const targets = [{ modId: 'A' }, { modId: 'B' }];
    const r = ladderOf(c, start, targets);
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/no legal ladder/);
    expect(r.expectedCost).toBe(Infinity);
    expect(r.witness).toBeDefined();
    expect(r.witness!.state).toMatch(/locked A, B/);
    expect(r.witness!.moves.length).toBeGreaterThan(0);
    // Every move is out: the Annulment could take A (locked, not the last); the Chaos Orb changes nothing.
    expect(r.witness!.moves.map((m) => m.why)).toEqual([
      'illegal: could remove A (locked, and not the last locked, B)', 'legal, but it never changes the item',
    ]);
    expect(r.witness!.moves.map((m) => m.move)).toContain('Orb of Annulment');
    // …while the unrestricted MDP has its answer: annul and try again.
    const m = mdpOf(c, start, targets);
    expect(m.feasible).toBe(true);
    expect(Number.isFinite(m.expectedCost)).toBe(true);
  });
});

describe('what the ladder refuses, by name', () => {
  const c = workedExample(2);

  it('an item below Rare', () => {
    const magic: ItemState = { ...c.held(), rarity: 'magic' };
    const r = ladderOf(c, magic, AB);
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/Rare/);
  });

  it('a target only an essence can place', () => {
    const e = miniCraft(
      [{ id: 'A', type: 'prefix', weights: [1] }, { id: 'B', type: 'suffix', weights: [1] }], { prefixes: 2, suffixes: 1 }, sheet(2),
    );
    const mods = new Map(e.data.mods);
    mods.set('E', { id: 'E', source: 'perfect_essence', type: 'prefix', family: 'E', tags: [], text: 'E', tiers: [{ name: 'E-t0', ilvl: 1, weight: 0, ranges: [] }] });
    const base = { ...e.base, pools: { ...e.base.pools, essence: { prefixes: ['E'], suffixes: [] } } };
    const data = { ...e.data, mods, bases: new Map([[base.id, base]]) };
    const start: ItemState = { ...e.held(), base };
    const priced = { ...e.prices, currency: { ...e.prices.currency, perfect_essence: 1 } };
    const r = ladderFromItem(data, priced, start, [{ modId: 'E' }, { modId: 'B' }], { tolerance: TOL });
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/essence or a Desecration/);
  });

  it('an item that already is the target costs nothing', () => {
    const r = ladderOf(c, c.held([{ id: 'A' }, { id: 'B' }]), AB);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBe(0);
  });
});

describe('held targets: the order they are locked in is a free choice', () => {
  // Two held targets on opposite sides and a third to land. Which of the two was locked LAST decides which
  // side's Annulment is legal, so the two orders cost different amounts and the best one is taken.
  const c = miniCraft(
    [{ id: 'A', type: 'prefix', weights: [1] }, { id: 'C', type: 'prefix', weights: [1] }, { id: 'J', type: 'prefix', weights: [2] }, { id: 'B', type: 'suffix', weights: [1] }],
    { prefixes: 3, suffixes: 1 }, sheet(2),
  );
  const targets = [{ modId: 'A' }, { modId: 'B' }, { modId: 'C' }];

  it('searches every order and reports the cheapest', () => {
    const start = c.held([{ id: 'A' }, { id: 'B' }]);
    const r = ladderOf(c, start, targets);
    expect(r.feasible).toBe(true);
    expect(r.startOrders.map((o) => o.order.join('')).sort()).toEqual(['AB', 'BA']);
    expect(r.expectedCost).toBe(Math.min(...r.startOrders.map((o) => o.cost)));
    expect(r.startOrders[0]!.cost, 'the two orders are not the same craft').not.toBeCloseTo(r.startOrders[1]!.cost, 6);
    expect(r.startOrders.find((o) => o.cost === r.expectedCost)!.order).toEqual(r.startOrder);
    expect(rungAt(r, [...r.startOrder]).visitRate).toBeGreaterThan(0);
    expect(r.expectedCost).toBeGreaterThanOrEqual(mdpOf(c, start, targets).expectedCost * (1 - 1e-9));
  });
});

describe('a ladder solve cut off early', () => {
  it('says its cost is a lower bound, never exact', () => {
    const c = workedExample(2);
    const r = ladderOf(c, c.held(), AB, { maxIters: 1 });
    expect(r.converged).toBe(false);
    expect(r.bound).toBe('lower');
  });
});
