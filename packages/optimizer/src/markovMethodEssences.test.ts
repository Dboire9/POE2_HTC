import { describe, expect, it } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import {
  actionId, bestValues, boneOf, checkWith, holds, methodCraft, methodPlayer, specOf,
  type Condition, type Method, type MethodPlayer, type MoveSpec,
} from './markovMethod.ts';
import { prefillFromBest } from './markovMethodFirstMoves.ts';
import { ruleReader } from './markovMethodReading.ts';
import { tableFrame } from './markovReadout.ts';
import { markSideOf } from './markovState.ts';
import type { TierTarget } from './optimize.ts';

// Rules that name the Essence of the Abyss, or the Essence that fills a free place, on a small Amulet: Spirit at its better tier and
// A are wanted. The bone on the Mark leaves Spirit's lower tier out, so the best plan plays the two together.

const mod = (id: string, type: 'prefix' | 'suffix', tiers: [string, number, number][], source: Mod['source'] = 'normal', family = id): Mod => ({
  id, source, type, family, tags: [], text: id,
  tiers: tiers.map(([name, ilvl, weight]) => ({ name, ilvl, weight, ranges: [] })),
});
const base: ItemBase = {
  id: 'Am', name: 'Am', category: 'Amulets',
  pools: {
    normal: { prefixes: ['SP', 'L', 'M'], suffixes: ['A', 'B'] },
    desecrated: { prefixes: ['D1'], suffixes: ['D2'] },
    essence: { prefixes: ['MK', 'EP'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't', bases: new Map([[base.id, base]]),
  mods: new Map([
    mod('SP', 'prefix', [['s1', 10, 900], ['s2', 60, 100]]), mod('L', 'prefix', [['l1', 1, 1000]]), mod('M', 'prefix', [['m1', 5, 1000]]),
    mod('A', 'suffix', [['a1', 1, 500]]), mod('B', 'suffix', [['b1', 1, 1000]]),
    mod('D1', 'prefix', [['d1', 65, 1000]], 'desecrated'), mod('D2', 'suffix', [['d2', 65, 1000]], 'desecrated'),
    mod('MK', 'prefix', [['mk1', 72, 0]], 'perfect_essence', 'EssenceAbyss'), mod('EP', 'prefix', [['ep1', 1, 0]], 'essence'),
  ].map((m) => [m.id, m])),
};
const plain = { transmute: 1, augment: 1, regal: 5, exalt: 60, annul: 40, chaos: 60 };
const ABYSS: Prices = { currency: { ...plain, desecrate: 10, 'essence:perfect:MK': 3 }, omens: { OmenofSinistralCrystallisation: 1, OmenofSinistralNecromancy: 20 } };
const white: ItemState = { base, level: 100, rarity: 'normal', prefixes: [], suffixes: [] };
const targets: TierTarget[] = [{ modId: 'SP', minTierIndex: 1 }, { modId: 'A' }];
const TIGHT: MarkovOptions = { tolerance: 1e-9, solver: 'policy', keepRoutes: true, restartCost: 30, abyssalMark: true };

function setup(prices: Prices, over: MarkovOptions = {}, want = targets): MethodPlayer & { readonly cost: number } {
  const opts = { ...TIGHT, ...over };
  const r = markovFromItem(data, prices, white, want, opts);
  expect(r.bound).toBe('exact');
  const craft = methodCraft(data, prices, white, want, opts);
  if ('refused' in craft) throw new Error(craft.refused);
  const best = bestValues(craft, { routes: r.routes!, bound: r.bound });
  if ('refused' in best) throw new Error(best.refused);
  return { ...methodPlayer(craft, best.V), cost: r.expectedCost };
}
const MARK = setup(ABYSS, { spare: { prefixes: 1, suffixes: 1 } });
const abyss: MoveSpec = { currency: 'abyss' };
const bone: MoveSpec = { currency: 'desecrate' };
const rule = (when: Condition[], move: MoveSpec) => ({ when, move });
const rarity = (is: 'normal' | 'magic' | 'rare'): Condition => ({ kind: 'rarity', is });
const on = (is: Extract<Condition, { kind: 'bone' }>['is']): Condition => ({ kind: 'bone', is });
/** White to Rare, then the Essence and a bone; over again where Spirit does not come. */
const own: Method = {
  rules: [
    rule([rarity('normal')], { currency: 'transmute', strength: 'base' }), rule([rarity('magic')], { currency: 'regal', strength: 'base' }),
    rule([on('mark')], bone), rule([{ kind: 'slot', slot: 1, is: 'present' }, on('none')], abyss),
  ],
  otherwise: { currency: 'restart' },
};

describe('a rule with the Essence of the Abyss', () => {
  it('writes the best plan whole, at its cost, and says both moves', () => {
    const pre = prefillFromBest(MARK);
    expect(pre.kind).toBe('whole');
    const moves = pre.method.rules.map((r) => r.move.currency);
    expect(moves).toContain('abyss');
    expect(moves).toContain('desecrate');
    const c = checkWith(MARK, 'exact', pre.method);
    if (!c.ok) throw new Error(c.stop.kind);
    expect(c.cost).toBeCloseTo(MARK.cost, 7);
  });

  it('costs a player’s own plan as it plays, with every loss listed', () => {
    const c = checkWith(MARK, 'exact', own, { replay: { runs: 4000, seed: 3 } });
    if (!c.ok || !c.replay?.ok) throw new Error('not checked');
    expect(c.table.actions.some((a) => a.currency === 'desecrate' && a.marked)).toBe(true);
    expect(c.gap).toBeGreaterThan(0);
    expect(c.losses.reduce((s, l) => s + l.loss, 0)).toBeCloseTo(c.gap!, 6);
    expect(Math.abs(c.replay.meanCost - c.cost)).toBeLessThan(4 * c.replay.stdErr);
  });

  it('names every move the solve has, and finds the same one again', () => {
    const { problem: p, lattice: l } = MARK.craft;
    const frame = tableFrame(p, l);
    let marked = 0;
    l.compiled.forEach((acts, i) => { acts.forEach((ca) => {
      const a = ca.def.action;
      const spec = specOf(frame, a);
      if (!spec) throw new Error(`no rule for ${actionId(a)}`);
      const got = MARK.play(i, spec);
      if (!('q' in got)) throw new Error(got.why);
      expect(actionId(got.action)).toBe(actionId(a));
      if (a.currency === 'perfect-essence' || (a.currency === 'desecrate' && a.marked)) marked++;
    }); });
    expect(marked).toBeGreaterThan(10);
  });

  it('reads the Mark and its side, and never as another bone’s modifier', () => {
    const read = ruleReader(MARK);
    const seen = new Set<string>();
    const all = ['none', 'junk', 'wanted', 'mark', 'mark-prefix', 'mark-suffix'] as const;
    for (let i = 0; i < MARK.craft.lattice.N; i++) {
      const st = MARK.state(i);
      const side = markSideOf(st);
      const is = all.filter((x) => holds(on(x), st, MARK.frame));
      seen.add(is.join());
      if (side) expect(is).toEqual(['mark', `mark-${side}`]); else expect(is).toEqual([boneOf(st, MARK.frame.obstacles)]);
      for (const x of all) expect(read([on(x)], i), `${x} at ${MARK.craft.lattice.allStates[i]}`).toBe(is.includes(x));
      expect(read([on('mark-prefix'), on('mark-suffix')], i)).toBe(false);
      expect(read([on('mark'), on('mark-suffix')], i)).toBe(side === 'suffix');
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  it('says why where it cannot be played', () => {
    const why = (m: MoveSpec, test: (i: number) => boolean, pl: MethodPlayer = MARK): string => {
      for (let i = 0; i < pl.craft.lattice.N; i++) {
        if (!test(i) || pl.craft.lattice.isGoalIdx[i] === 1) continue;
        const got = pl.play(i, m);
        return 'why' in got ? got.why : 'played';
      }
      throw new Error('no such item');
    };
    const marked = (i: number): boolean => markSideOf(MARK.state(i)) !== undefined;
    const rare = (i: number): boolean => MARK.state(i).rarity === 'rare' && !marked(i);
    expect(why(abyss, (i) => MARK.state(i).rarity === 'magic')).toBe('needs-rare');
    expect(why(abyss, (i) => rare(i) && MARK.state(i).flagged !== 0 && MARK.state(i).present === 3)).toBe('already-desecrated');
    for (const m of [{ currency: 'exalt', strength: 'base' }, { currency: 'annul' }, abyss, { ...bone, side: 'prefix' }] as MoveSpec[]) {
      expect(why(m, marked), JSON.stringify(m)).toBe('on-the-mark');
    }
    expect(why(bone, marked)).toBe('played');
    expect(why(abyss, rare, setup({ ...ABYSS, currency: { ...plain, desecrate: 10 } }))).toBe('no-abyss');
  });
});

describe('a rule with an Essence that fills a free place', () => {
  const sheet: Prices = { currency: { ...plain, regal: 400, 'essence:normal:EP': 2, 'essence:EP': 2 }, omens: {} };
  const FILL = setup(sheet, { spare: { prefixes: 1, suffixes: 0 } }, [{ modId: 'A' }]);

  it('is named by its side, and the best plan with it is written whole', () => {
    const plays = FILL.craft.lattice.compiled.flat().map((c) => c.def.action).filter((a) => a.currency === 'essence');
    expect(plays.length).toBeGreaterThan(0);
    for (const a of plays) expect(specOf(tableFrame(FILL.craft.problem, FILL.craft.lattice), a)).toEqual({ currency: 'filler', side: 'prefix' });
    const pre = prefillFromBest(FILL);
    expect(pre.kind).toBe('whole');
    const c = checkWith(FILL, 'exact', pre.method);
    if (!c.ok) throw new Error(c.stop.kind);
    expect(c.cost).toBeCloseTo(FILL.cost, 7);
  });

  it('says why where it cannot be played', () => {
    const at = (side: 'prefix' | 'suffix', test: (i: number) => boolean): string => {
      const i = FILL.craft.lattice.allStates.findIndex((_, k) => test(k) && FILL.craft.lattice.isGoalIdx[k] !== 1);
      const got = FILL.play(i, { currency: 'filler', side });
      return 'why' in got ? got.why : 'played';
    };
    const magic = (i: number): boolean => FILL.state(i).rarity === 'magic';
    expect(at('suffix', magic)).toBe('no-filler');
    expect(at('prefix', (i) => FILL.state(i).rarity === 'normal')).toBe('needs-magic');
    expect(at('prefix', (i) => magic(i) && FILL.state(i).jp > 0)).toBe('filler-not-here');
  });
});
