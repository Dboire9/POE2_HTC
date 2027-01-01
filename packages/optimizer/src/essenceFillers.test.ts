import { describe, expect, it } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/item.ts';
import { familiesOf } from '../../engine/src/pool.ts';
import type { Mod } from '../../engine/src/types.ts';
import { essenceFillers } from './essenceFillers.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import type { McAction } from './markovActionTypes.ts';
import { buildLattice } from './markovLattice.ts';
import { resolveProblem } from './markovProblem.ts';

// An Essence that only fills a free position (TODO 40): it finishes a Magic item that has everything asked for,
// where a Regal lands its modifier on either side and half the time leaves one to clear.

const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const staves = data.bases.get('Staves')!;
const top = (id: string): number => data.mods.get(id)!.tiers.length - 1;
const GEM = { modId: 'Staves/GlobalIncreaseSpellSkillGemLevelWeapon', minTierIndex: top('Staves/GlobalIncreaseSpellSkillGemLevelWeapon') };
const run = (opts: MarkovOptions, targets = [GEM]) =>
  markovFromItem(data, prices, whiteItem(staves, 82), targets, { restartCost: 0, solver: 'policy', keepRoutes: true, ...opts });
type Filler = Extract<McAction, { currency: 'essence' }>;
const fillers = (r: ReturnType<typeof run>): Filler[] => [...r.routes!.actions]
  .filter((a): a is Filler => a !== undefined && a !== null && a.currency === 'essence' && a.filler !== undefined);

describe('an Essence that only fills a free position', () => {
  const anyPrefix = { spare: { prefixes: 1, suffixes: 0 } } as const;

  it('makes "one suffix and any prefix" far cheaper, and the replay of the plan agrees', () => {
    const without = run({ ...anyPrefix, essenceFillers: false });
    const r = run({ ...anyPrefix, replay: { runs: 6000, seed: 5 } });
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBeLessThan(0.6 * without.expectedCost);
    expect(fillers(r).length).toBeGreaterThan(0);
    if (!r.replay?.ok) throw new Error('no replay');
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr);
  });

  it('gives a prefix for a free prefix, never one of a family the craft wants', () => {
    const f = fillers(run(anyPrefix));
    expect(f.length).toBeGreaterThan(0);
    for (const a of f) {
      expect(data.mods.get(a.target)!.type).toBe('prefix');
      expect(familiesOf(data.mods.get(a.target)!)).not.toContain(familiesOf(data.mods.get(GEM.modId)!)[0]);
    }
  });

  it('is never played without a free position, nor where the player excluded every Essence', () => {
    expect(fillers(run({}))).toEqual([]);
    const excluded = new Set(['essence', 'essence_lesser', 'essence_greater', ...Object.keys(prices.currency).filter((k) => k.startsWith('essence:'))]);
    expect(fillers(run({ ...anyPrefix, policy: { excluded } }))).toEqual([]);
  });

  it('never takes the family of a modifier the craft wants, on either side of the item', () => {
    const pool = staves.pools.essence;
    const pick = (targets: Mod[]) => essenceFillers({
      data, prices, policy: undefined, level: 82, pool, spare: { prefixes: 1, suffixes: 0 }, targets, anywhere: true, isGoal: () => true,
    })?.prefix?.target;
    const cheapest = data.mods.get(pick([])!)!;
    // The next cheapest of another family, or none at all — never the same one again.
    const next = pick([cheapest]);
    expect(next === undefined ? [] : familiesOf(data.mods.get(next)!)).not.toEqual(expect.arrayContaining([...familiesOf(cheapest)]));
  });

  it('beside a crafted target, is offered only where it finishes the item: an item holds one crafted modifier', () => {
    const offered = (targets: { modId: string; minTierIndex: number }[]) => {
      const opts: MarkovOptions = { restartCost: 0, spare: { prefixes: 1, suffixes: 1 } };
      const refuse = (reason: string): never => { throw new Error(reason); };
      const p = resolveProblem(data, prices, whiteItem(staves, 82), targets, opts, undefined, refuse);
      if ('answer' in p) throw new Error('refused');
      const l = buildLattice(p, opts, refuse);
      if ('answer' in l) throw new Error('refused');
      return l.compiled.flatMap((acts) => acts.filter((a) => a.def.action.currency === 'essence' && a.def.action.filler)
        .map((a) => l.isGoalIdx[a.to[0]!] === 1));
    };
    const alone = offered([GEM]);
    expect(alone).toContain(true);
    const perfect = staves.pools.essence.prefixes.find((id) => data.mods.get(id)!.source === 'perfect_essence')!;
    // It can never finish there: the Perfect Essence needs a Rare item, so its modifier is always still missing.
    expect(offered([GEM, { modId: perfect, minTierIndex: 0 }])).toEqual([]);
  });
});
