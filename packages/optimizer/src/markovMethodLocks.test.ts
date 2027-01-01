import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import {
  actionId, bestValues, checkWith, holds, junkOf, methodCraft, methodPlayer, specOf,
  type Condition, type Method, type MethodPlayer, type MethodRule, type MoveSpec,
} from './markovMethod.ts';
import { isLock, lostFor } from './markovMethodLocks.ts';
import { bestPlanOf, methodFromBest } from './markovMethodPrefill.ts';
import { ruleReader } from './markovMethodReading.ts';
import { tableFrame } from './markovReadout.ts';
import { isBrick } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// Rules that name a Fracturing Orb or a Forgemark, on a small Ring: A (two tiers) and B are wanted among heavier junk.

const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number][], source: Mod['source'] = 'normal'): Mod => ({
  id, source, type, family: id, tags: [], text: id,
  tiers: tiers.map(([name, weight]) => ({ name, ilvl: 1, weight, ranges: [] })),
});
const ring = (category: string): ItemBase => ({
  id: 'R', name: 'R', category,
  pools: {
    normal: { prefixes: ['A', 'J1', 'J2', 'J3'], suffixes: ['B', 'K1', 'K2', 'K3'] },
    desecrated: { prefixes: ['DJ'], suffixes: ['DB'] }, essence: { prefixes: [], suffixes: [] },
  },
});
const base = ring('Rings');
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('A', 'prefix', [['a1', 3], ['a2', 1]]), mod('B', 'suffix', [['b1', 1]]),
    ...['J1', 'J2', 'J3'].map((id) => mod(id, 'prefix', [['j', 6]])), ...['K1', 'K2', 'K3'].map((id) => mod(id, 'suffix', [['k', 6]])),
    mod('DJ', 'prefix', [['dj', 1]], 'desecrated'), mod('DB', 'suffix', [['db', 1]], 'desecrated'),
  ].map((m) => [m.id, m])),
};
const plain = { transmute: 1, augment: 1, regal: 2, exalt: 12, annul: 12, chaos: 12 };
const sheet = (over: Partial<Prices>, extra: Record<string, number> = {}): Prices => ({ currency: { ...plain, ...extra }, omens: {}, ...over });
const GOLD = { gold: 4, gold_greater: 9, gold_perfect: 20 };
const tiered: TierTarget[] = [{ modId: 'A', minTierIndex: 1 }, { modId: 'B' }];
const white: ItemState = { base, level: 64, rarity: 'normal', prefixes: [], suffixes: [] };
const held: ItemState = {
  base, level: 64, rarity: 'rare', prefixes: [{ modId: 'J1', tierName: 'j' }, { modId: 'J2', tierName: 'j' }],
  suffixes: [{ modId: 'K1', tierName: 'k' }, { modId: 'K2', tierName: 'k' }],
};
const TIGHT: MarkovOptions = { tolerance: 1e-9, solver: 'policy', keepRoutes: true };
const FROM_WHITE: MarkovOptions = { ...TIGHT, restartCost: 20 };

function setup(prices: Prices, start: ItemState, opts: MarkovOptions, targets = tiered): MethodPlayer & { readonly cost: number } {
  const r = markovFromItem(data, prices, start, targets, opts);
  expect(r.bound).toBe('exact');
  const craft = methodCraft(data, prices, start, targets, opts);
  if ('refused' in craft) throw new Error(craft.refused);
  const best = bestValues(craft, { routes: r.routes!, bound: r.bound });
  if ('refused' in best) throw new Error(best.refused);
  return { ...methodPlayer(craft, best.V), cost: r.expectedCost };
}
const ORB = setup(sheet({}, { fracture: 5 }), white, FROM_WHITE);
const MARK = setup(sheet({ forgemarks: GOLD }), white, FROM_WHITE);
const BOTH = setup(sheet({ forgemarks: GOLD }, { fracture: 5, desecrate: 30 }), white, FROM_WHITE);

const rules = (...r: [Condition[], MoveSpec][]): MethodRule[] => r.map(([when, move]) => ({ when, move }));
const orb: MoveSpec = { currency: 'fracture' };
const mark = (marks: readonly ('prefix' | 'suffix' | 'bone' | number)[], more: { strength?: 'base' | 'greater'; fracture?: true } = {}): MoveSpec =>
  ({ currency: 'forgemark', strength: 'base', marks, ...more });
const exalt: MoveSpec = { currency: 'exalt', strength: 'base' };
const toRare: [Condition[], MoveSpec][] = [
  [[{ kind: 'rarity', is: 'normal' }], { currency: 'transmute', strength: 'base' }],
  [[{ kind: 'rarity', is: 'magic' }], { currency: 'regal', strength: 'base' }],
];
/** Two modifiers up, add two, then `lock` while nothing is locked, then clean and add. */
const around = (lock: MoveSpec, when: Condition[] = [{ kind: 'junk', side: 'total', op: '>=', n: 1 }], ...first: [Condition[], MoveSpec][]): Method => ({
  rules: rules(
    ...toRare,
    [[{ kind: 'fractured', is: 'none' }, { kind: 'open', side: 'prefix', op: '>=', n: 2 }], exalt],
    [[{ kind: 'fractured', is: 'none' }, { kind: 'open', side: 'suffix', op: '>=', n: 2 }], exalt],
    ...first,
    [[{ kind: 'fractured', is: 'none' }, ...when], lock],
    [[{ kind: 'slot', slot: 0, is: 'blocked' }], { currency: 'annul' }],
    [[{ kind: 'fractured', is: 'junk' }], { currency: 'restart' }],
    [[{ kind: 'junk', side: 'total', op: '>=', n: 1 }], { currency: 'annul' }],
  ),
  otherwise: exalt,
});
/** An item with nothing wanted on it is given up. */
const NOTHING_YET: [Condition[], MoveSpec][] = (['missing', 'blocked'] as const).map((is) =>
  [[{ kind: 'slot', slot: 0, is }, { kind: 'slot', slot: 1, is: 'missing' }], { currency: 'restart' }]);
const whyOf = (pl: MethodPlayer, method: Method): string => {
  const c = checkWith(pl, 'exact', method);
  if (c.ok || c.stop.kind !== 'not-possible') throw new Error(JSON.stringify(c.ok ? c.cost : c.stop));
  return c.stop.why;
};

describe('a method with a Fracturing Orb or a Forgemark', () => {
  it.each([['the orb', ORB, 'fracture'], ['a Forgemark', MARK, 'forgemark']] as const)(
    'the best plan with %s, written as rules, costs exactly the best plan', (_, pl, currency) => {
      const plan = bestPlanOf(pl);
      const played = plan.reached.filter((i) => pl.craft.lattice.isGoalIdx[i] !== 1).map((i) => plan.at(i));
      expect(played.every((b) => b !== null)).toBe(true);
      expect(played.some((b) => b!.spec.currency === currency)).toBe(true);
      const pre = methodFromBest(pl);
      expect(pre.faithful).toBe(true);
      const c = checkWith(pl, 'exact', pre.method);
      if (!c.ok) throw new Error(JSON.stringify(c.stop));
      expect(Math.abs(c.cost - pl.cost) / pl.cost).toBeLessThan(1e-9);
    });

  it.each([['the orb', ORB, orb], ['a Forgemark', MARK, mark(['suffix'])], ['a Forgemark with the orb between', BOTH, mark(['suffix'], { fracture: true })]] as const)(
    'a player’s own way with %s: what it loses adds up, and real items cost the same', (_, pl, lock) => {
      const c = checkWith(pl, 'exact', around(lock, [{ kind: 'junk', side: 'suffix', op: '>=', n: 1 }], ...(pl === BOTH ? NOTHING_YET : [])), { replay: { runs: 800, seed: 3 } });
      if (!c.ok) throw new Error(JSON.stringify(c.stop));
      expect(c.cost).toBeGreaterThan(pl.cost);
      expect(c.losses.reduce((s, l) => s + l.loss, 0) / c.gap!).toBeCloseTo(1, 9);
      if (!c.replay?.ok) throw new Error('not replayed');
      expect(Math.abs(c.replay.meanCost - c.cost)).toBeLessThan(3 * c.replay.stdErr);
    });

  it('every lock the solve builds has a rule that plays it, at the same odds and price', () => {
    const { lattice: l, problem: p } = BOTH.craft;
    const frame = tableFrame(p, l);
    const seen = new Set<string>();
    for (let i = 0; i < l.N; i++) {
      for (const ca of l.compiled[i]!) {
        const a = ca.def.action;
        if (!isLock(a)) continue;
        const spec = specOf(frame, a);
        if (!spec) throw new Error(`no rule for ${actionId(a)}`);
        const got = BOTH.play(i, spec);
        if (!('q' in got)) throw new Error(`${JSON.stringify(spec)}: ${got.why}`);
        expect(actionId(got.action)).toBe(actionId(a));
        expect(got.cost).toBe(ca.cost);
        seen.add(JSON.stringify({ ...spec, strength: undefined }));
      }
    }
    // The orb; each kind of mark alone; and the orb between one or two of them.
    for (const s of [orb, mark(['prefix']), mark(['suffix']), mark(['bone']), mark([0]), mark(['prefix', 'suffix'], { fracture: true }), mark(['suffix', 0], { fracture: true })]) {
      expect(seen).toContain(JSON.stringify({ ...s, strength: undefined }));
    }
  });

  it('starts over where a lock leaves no way to finish, whatever the rules say, and says so', () => {
    const c = checkWith(ORB, 'exact', around(orb));
    if (!c.ok) throw new Error(JSON.stringify(c.stop));
    expect(c.lost).toBe(true);
    const l = ORB.craft.lattice;
    const brick = l.allStates.findIndex((_, i) => isBrick(ORB.state(i)));
    expect(lostFor(ORB.state(brick), l.compiled[brick]!)).toBeDefined();
    const got = ORB.play(brick, exalt);
    expect('q' in got && got.action.currency).toBe('restart');
    // One that locks nothing goes through none.
    const without = checkWith(ORB, 'exact', { rules: rules(...toRare, [[{ kind: 'junk', side: 'total', op: '>=', n: 1 }], { currency: 'annul' }], [[{ kind: 'slot', slot: 0, is: 'blocked' }], { currency: 'annul' }]), otherwise: exalt });
    expect(without.ok && without.lost).toBe(false);
  });
});

describe('what a rule reads of a lock', () => {
  it('counts a locked unwanted modifier as unwanted, and says what is locked', () => {
    const l = ORB.craft.lattice;
    let junk = 0;
    let wanted = 0;
    for (let i = 0; i < l.N; i++) {
      const s = ORB.state(i);
      if (!s.forge || isBrick(s)) continue;
      const is = (c: Condition): boolean => holds(c, s, ORB.frame);
      expect(is({ kind: 'fractured', is: 'none' })).toBe(false);
      if (s.forge.fp === 0) {
        junk++;
        expect(is({ kind: 'fractured', is: 'junk' })).toBe(true);
        expect(is({ kind: 'fractured', is: 'wanted' })).toBe(false);
        expect(junkOf(s, ORB.frame.obstacles)).toEqual({ prefix: s.jp + s.forge.fjp, suffix: s.js + s.forge.fjs });
      } else {
        wanted++;
        const slot = s.forge.fp === 1 ? 0 : 1;
        expect(is({ kind: 'slot', slot, is: 'fractured' })).toBe(true);
        expect(is({ kind: 'slot', slot, is: 'present' })).toBe(true);
        expect(is({ kind: 'slot', slot: 1 - slot, is: 'fractured' })).toBe(false);
      }
    }
    expect(junk).toBeGreaterThan(0);
    expect(wanted).toBeGreaterThan(0);
  });

  it('read fast, answers as read plainly, alone and two together', () => {
    const tests: Condition[] = [
      ...(['none', 'junk', 'wanted'] as const).map((is): Condition => ({ kind: 'fractured', is })),
      ...[0, 1, 2].flatMap((slot) => (['present', 'missing', 'blocked', 'fractured'] as const).map((is): Condition => ({ kind: 'slot', slot, is }))),
      { kind: 'junk', side: 'total', op: '=', n: 2 },
    ];
    const read = ruleReader(BOTH);
    for (const a of tests) {
      for (const b of tests) {
        const when = [a, b];
        for (let i = 0; i < BOTH.craft.lattice.N; i++) {
          const want = when.every((c) => holds(c, BOTH.state(i), BOTH.frame));
          if (read(when, i) !== want) throw new Error(`${JSON.stringify(when)} at ${BOTH.craft.lattice.allStates[i]}: ${!want}`);
        }
      }
    }
  });
});

describe('why an item cannot take a lock', () => {
  const at = (move: MoveSpec, ...before: [Condition[], MoveSpec][]): Method => ({ rules: rules(...before), otherwise: move });
  it('says the first thing in the way', () => {
    expect(whyOf(ORB, at(orb))).toBe('needs-rare');
    expect(whyOf(ORB, at(orb, ...toRare))).toBe('needs-four');
    expect(whyOf(ORB, at(mark(['prefix'])))).toBe('nothing-to-mark');
    expect(whyOf(MARK, at(mark([1]), ...toRare))).toBe('nothing-to-mark');
    // A second lock.
    expect(whyOf(ORB, { ...around(orb), rules: around(orb).rules.filter((r) => r.move.currency !== 'annul' && r.move.currency !== 'restart'), otherwise: orb })).toBe('already-fractured');
    expect(whyOf(MARK, at(orb, ...toRare))).toBe('unpriced');
    expect(whyOf(BOTH, around(mark(['suffix'], { fracture: true }), [{ kind: 'junk', side: 'suffix', op: '>=', n: 1 }]))).toBe('nothing-to-lock');
  });

  it('one that costs as much as starting over, and one the solve ran out of time for', () => {
    const dear = sheet({}, { fracture: 50_000 });
    const left = setup(dear, white, { ...FROM_WHITE, lockCeiling: 0 });
    expect(whyOf(left, at(orb))).toBe('never-pays');
    const cheap = setup(sheet({}, { fracture: 5 }), white, { ...FROM_WHITE, lockCeiling: 0 });
    expect(whyOf(cheap, at(orb))).toBe('without-locks');
  });

  it('a basic Forgemark above its item level, and a base that takes none', () => {
    const high = setup(sheet({ forgemarks: GOLD }), { ...white, level: 82 }, FROM_WHITE);
    expect(whyOf(high, { rules: rules(...toRare, [[{ kind: 'junk', side: 'total', op: '=', n: 0 }], exalt], [[{ kind: 'junk', side: 'suffix', op: '>=', n: 1 }], mark(['suffix'])]), otherwise: exalt })).toBe('mark-too-low');
    const tablet = setup(sheet({}, { fracture: 5 }), { ...white, base: ring('Nothing') }, FROM_WHITE);
    expect(whyOf(tablet, at(orb))).toBe('no-locks-here');
  });

  it('an item there is only one of, where the lock could ruin it', () => {
    const one = setup(sheet({}, { fracture: 5 }), { ...held, prefixes: [{ modId: 'A', tierName: 'a1' }, held.prefixes[0]!] }, TIGHT);
    expect(whyOf(one, at(orb))).toBe('could-ruin-it');
  });
});
