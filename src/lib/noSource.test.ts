// TODO 49, as the app answers it: with the only source of a wanted modifier ruled out, both planners say which modifier and which
// currency, in the modifier's own words, and in the same sentence, so the page says it once (FrontierView `saidAbove`).

import { describe, expect, it } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { Engine } from './engine.ts';
import { limitsFor } from './searchEffort.ts';
import { runSolve } from './solve.ts';

const eng = { data: loadPatch(SHIPPED_PATCH_DIR), prices: loadFrozenPrices() } as Engine;
const effort = limitsFor('standard');
const life = { modId: 'Gloves_int/IncreasedLife', tierDisplay: 5 };
const targets = [life, { modId: 'Gloves_int/Essence_ItemFoundRarityIncrease', tierDisplay: 1 }];
const said = '“#% increased Rarity of Items found” at this tier only comes from a Greater Essence, which you ruled out under “Currency I don’t have”';

describe('a craft whose only source is ruled out', () => {
  it('is refused by name from white, by both planners', () => {
    const r = runSolve(eng, { kind: 'lab', from: { baseId: 'Gloves_int', level: 82 }, targets, excluded: ['essence_greater'], effort });
    if (r.kind !== 'lab') throw new Error('not a from-white answer');
    expect(r.result.frontier).toEqual([]);
    expect(r.result.reason).toBe(said);
    expect(r.markov.feasible).toBe(false);
    expect(r.markov.reason).toBe(said);
  });

  it('…and on a held item, for a desecrated modifier', () => {
    const carved = eng.data.bases.get('Gloves_int')!.pools.desecrated.suffixes[0]!;
    const item = { baseId: 'Gloves_int', level: 82, rarity: 'rare' as const, prefixes: [life], suffixes: [] };
    const r = runSolve(eng, { kind: 'item', item, targets: [life, { modId: carved, tierDisplay: 1 }], excluded: ['desecrate', 'desecrate_ancient'], effort });
    if (r.kind !== 'item') throw new Error('not a held item answer');
    expect(r.markov.reason).toMatch(/^“.*” only comes from Desecration, which you ruled out/);
    expect(r.plan.reason).toBe(r.markov.reason);
  });
});
