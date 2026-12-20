// What a Forgemark costs on one base: its MATERIAL's grade, from the sheet's `forgemarks` block, under the
// flat keys a step prices by — and nothing at all where the base takes none or the sheet lacks the grade.
// A missing price means UNAVAILABLE (CLAUDE.md), so the absent cases matter as much as the present ones.

import { describe, it, expect } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PlanStep } from '../../engine/src/plan.ts';
import { allowsStep, currencyKey, indexPrices, pricesForBase, stepCost, stepIsPriced, stepPriceParts, type Prices } from './cost.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const base = (id: string) => data.bases.get(id)!;

const FORGEMARKS = {
  iron: 1.2, iron_greater: 200, iron_perfect: 1100,
  hide: 1.4, hide_greater: 94, hide_perfect: 990,
  gold: 6.9, gold_greater: 435,
};
const sheet: Prices = indexPrices({ prices: { exalt: 1, chaos: 2 }, forgemarks: FORGEMARKS });
const step = (tier?: 'base' | 'greater' | 'perfect'): PlanStep =>
  ({ currency: 'forgemark', marks: ['x'], adds: [{ modId: 'y' }], ...(tier ? { tier } : {}) });

describe('Forgemark prices by base', () => {
  it('keys a step by grade', () => {
    expect(currencyKey(step())).toBe('forgemark');
    expect(currencyKey(step('base'))).toBe('forgemark');
    expect(currencyKey(step('greater'))).toBe('forgemark_greater');
    expect(currencyKey(step('perfect'))).toBe('forgemark_perfect');
  });

  it('a weapon pays for Iron, a body armour and a belt for Hide, a ring for Gold', () => {
    expect(pricesForBase(sheet, base('OneHand_Swords')).currency.forgemark_greater).toBe(200);
    expect(pricesForBase(sheet, base('Quivers')).currency.forgemark).toBe(1.2);
    expect(pricesForBase(sheet, base('Body_Armours_str')).currency.forgemark_perfect).toBe(990);
    expect(pricesForBase(sheet, base('Belts')).currency.forgemark).toBe(1.4);
    expect(pricesForBase(sheet, base('Tower_Shields')).currency.forgemark).toBe(1.4);
    expect(pricesForBase(sheet, base('Rings')).currency.forgemark_greater).toBe(435);
    const ring = pricesForBase(sheet, base('Rings'));
    expect(stepCost(ring, step('greater'))).toBe(435);
  });

  it('a grade the block lacks is UNAVAILABLE, never free — and never another material’s price', () => {
    const ring = pricesForBase(sheet, base('Rings'));
    expect(ring.currency.forgemark_perfect).toBeUndefined();
    expect(stepIsPriced(ring, step('perfect'))).toBe(false);
    expect(stepIsPriced(ring, step('greater'))).toBe(true);
  });

  it('a Tablet takes no Forgemark, and a stray flat key does not survive onto it', () => {
    const stray: Prices = { ...sheet, currency: { ...sheet.currency, forgemark: 3 } };
    const tablet = [...data.bases.values()].find((b) => b.category === 'Tablets')!;
    const p = pricesForBase(stray, tablet);
    expect(p.currency.forgemark).toBeUndefined();
    expect(stepIsPriced(p, step())).toBe(false);
  });

  it('a sheet with no forgemarks block prices none — the frozen exact-value sheets keep every answer', () => {
    const bare = indexPrices({ prices: { exalt: 1, forgemark: 5 } });
    const p = pricesForBase(bare, base('OneHand_Swords'));
    expect(p.currency.forgemark).toBeUndefined();
    expect(stepIsPriced(p, step())).toBe(false);
  });

  it('each mark spends one Forgemark: two marks cost two, in the total and in the parts', () => {
    const sword = pricesForBase(sheet, base('OneHand_Swords'));
    const two: PlanStep = { currency: 'forgemark', marks: ['a', 'b'], adds: [{ modId: 'y' }, { modId: 'z' }], tier: 'greater' };
    expect(stepCost(sword, two)).toBe(400);
    expect(stepPriceParts(sword, two).map((p) => p.price)).toEqual([200, 200]);
    expect(stepCost(sword, step('greater'))).toBe(200);
  });

  it('"I don’t have Greater Forgemarks" keeps a Greater step out', () => {
    const policy = { excluded: new Set(['forgemark_greater']) };
    expect(allowsStep(policy, step('greater'))).toBe(false);
    expect(allowsStep(policy, step())).toBe(true);
  });
});
