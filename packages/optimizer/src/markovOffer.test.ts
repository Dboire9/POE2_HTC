import { describe, it, expect } from 'vitest';
import type { CompiledAction } from './markovCompile.ts';
import { offerValuer } from './markovOffer.ts';

/**
 * The three offers of a bone, judged against every order the five places it leads to can be worth. The best card of a hand
 * may be the first, the middle or the last, and only small crafts reach all three: a keep that never looked at the middle
 * card passed every craft in the tests (2026-12-26).
 */
describe('the best of a hand of three', () => {
  const HANDS: readonly (readonly [side: 'prefix' | 'suffix', cards: readonly [number, number, number], p: number])[] = [
    ['prefix', [0, 1, 2], 0.3], ['prefix', [0, 1, 3], 0.2], ['suffix', [1, 2, 4], 0.4], ['suffix', [2, 3, 4], 0.1],
  ];
  const bone = (rerollCost: number): CompiledAction => ({
    def: { action: { currency: 'desecrate' } } as unknown as CompiledAction['def'], cost: 0, selfProb: 0, selfAt: -1,
    to: [0, 1, 2, 3, 4], prob: new Float64Array(5), isRestart: false, offer: 3, rerollCost, order: new Int32Array(5),
    hands: {
      cards: Uint8Array.from(HANDS.flatMap(([, cards]) => cards)), p: Float64Array.from(HANDS.map(([, , p]) => p)),
      sides: [{ side: 'prefix', from: 0, to: 2, chance: 0.5 }, { side: 'suffix', from: 2, to: 4, chance: 0.5 }],
    },
  });
  const orders = (left: readonly number[]): number[][] =>
    (left.length === 0 ? [[]] : left.flatMap((x) => orders(left.filter((y) => y !== x)).map((rest) => [x, ...rest])));

  /** The rule itself: keep the cheapest card, or pay for a fresh hand of the same side where even that one is dearer. */
  const byHand = (V: readonly number[], rerollCost: number): number => {
    const best = (cards: readonly number[]): number => Math.min(...cards.map((c) => V[c]!));
    return (['prefix', 'suffix'] as const).reduce((sum, side) => {
      const own = HANDS.filter(([sd]) => sd === side);
      const fresh = own.reduce((s, [, cards, p]) => s + (p / 0.5) * best(cards), 0);
      return sum + own.reduce((s, [, cards, p]) => s + p * Math.min(best(cards), fresh + rerollCost), 0);
    }, 0);
  };

  for (const [name, rerollCost] of [['kept', Infinity], ['thrown back once for 0.5', 0.5]] as const) {
    it(`${name}: the same as the rule, in all 120 orders`, () => {
      for (const V of orders([1, 2, 4, 8, 16])) {
        const { keepWeights } = offerValuer(Float64Array.from(V), 5);
        for (const splitTies of [false, true]) {
          const w = new Float64Array(5);
          expect(keepWeights(bone(rerollCost), w, true, splitTies), V.join()).toBeCloseTo(byHand(V, rerollCost), 12);
          expect(w.reduce((s, x) => s + x, 0), V.join()).toBeCloseTo(1, 12);
        }
      }
    });
  }
});
