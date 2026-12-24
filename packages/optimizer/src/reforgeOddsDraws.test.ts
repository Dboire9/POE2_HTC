// `reforgeOdds` against a seeded Monte Carlo of the dice the replays roll (`createItemDraws`): the same reveal,
// drawn one mod at a time by code that shares none of the enumeration.

import { describe, it, expect } from 'vitest';
import { reforgeOdds } from '../../engine/src/reforgeOdds.ts';
import { revealedOnto } from '../../engine/src/probability.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { FORGEMARK_FLOOR, type ItemState, type PlacedMod } from '../../engine/src/types.ts';
import { createItemDraws } from './markovReplay.ts';
import { mulberry32 } from './simulate.ts';

describe('reforge odds against the replay’s own draws', () => {
  it('every modifier’s chance and the number of wanted landings agree', () => {
    const data = loadShippedPatch(SHIPPED_PATCH_DIR);
    const base = data.bases.get('Boots_int')!;
    const id = (m: string) => `Boots_int/${m}`;
    const on = (m: string): PlacedMod => ({ modId: id(m), tierName: data.mods.get(id(m))!.tiers[0]!.name });
    const item: ItemState = {
      base, level: 82, rarity: 'rare',
      prefixes: ['IncreasedLife', 'IncreasedMana'].map(on), suffixes: ['StunThreshold', 'ReducedShockDuration'].map(on),
    };
    const marks = [id('IncreasedMana'), id('StunThreshold'), id('ReducedShockDuration')];
    const wanted = [{ modId: id('MovementVelocity') }, { modId: id('FireResistance') }, { modId: id('ColdResistance') }];
    const exact = reforgeOdds(data, item, marks, wanted, 'greater');
    if (exact.refusal !== undefined) throw new Error(exact.refusal);

    const RUNS = 100_000;
    const { add } = createItemDraws(data, item, mulberry32(7), new Set(), new WeakMap());
    const seen = new Map<string, number>();
    const hits = [0, 0, 0, 0];
    for (let run = 0; run < RUNS; run++) {
      let it = revealedOnto(item, marks);
      for (let k = 0; k < marks.length; k++) it = add(it, FORGEMARK_FLOOR.greater, undefined, 'rare', true)!;
      let n = 0;
      for (const p of [...it.prefixes, ...it.suffixes]) {
        if (!p.fractured) continue;
        seen.set(p.modId, (seen.get(p.modId) ?? 0) + 1);
        if (wanted.some((w) => w.modId === p.modId)) n++;
      }
      hits[n]!++;
    }
    // Within five standard errors.
    const close = (got: number, p: number): void => {
      expect(Math.abs(got / RUNS - p)).toBeLessThan(5 * Math.sqrt((p * (1 - p)) / RUNS) + 1e-9);
    };
    for (const o of exact.landing) close(seen.get(o.modId) ?? 0, o.chance);
    exact.distribution.forEach((p, k) => { close(hits[k]!, p); });
  });
});
