import { describe, expect, it } from 'vitest';
import { isCheaper } from './markovChain.ts';
import type { CompiledAction } from './markovCompile.ts';
import { flatMoves } from './markovFlat.ts';
import { offerValuer } from './markovOffer.ts';

/** The same numbers every run. */
const random = (seed: number) => () => { seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0; return seed / 2 ** 32; };

const def = { action: { currency: 'chaos' }, cost: 0 } as unknown as CompiledAction['def'];
const act = (cost: number, to: number[], prob: number[], more: Partial<CompiledAction> = {}): CompiledAction => ({
  def, cost, selfProb: 0, selfAt: -1, to, prob: Float64Array.from(prob), isRestart: false, hands: undefined, rerollCost: Infinity, ...more,
});

/** A craft of `n` states with everything a move can be: shared lists, ways back to itself, ties, bones, and nowhere to go. */
function craft(n: number, seed: number): { compiled: CompiledAction[][]; V: Float64Array } {
  const next = random(seed);
  const pick = (k: number): number => Math.floor(next() * k);
  const V = Float64Array.from({ length: n }, () => (pick(12) === 0 ? Infinity : pick(4) === 0 ? 100 : next() * 1000));
  const compiled = Array.from({ length: n }, () => {
    const acts: CompiledAction[] = [];
    const shared = [pick(n), pick(n), pick(n)];
    for (let k = pick(7); k > 0; k--) {
      const kind = pick(6);
      const cost = pick(3) === 0 ? 5 : next() * 300;
      if (kind === 0) acts.push(act(cost, [], [], { selfProb: 1, selfAt: 0 }));
      else if (kind === 1) acts.push(act(cost, shared, [0.5, 0.25, 0.25]));
      else if (kind === 2) acts.push(act(cost, shared, [0.2, 0.2, 0.1], { selfProb: 0.5, selfAt: 1 }));
      else if (kind === 3) {
        acts.push(act(cost, shared, [1 / 3, 1 / 3, 1 / 3], {
          hands: { cards: Uint8Array.from([0, 1, 2, 0, 0, 1]), p: Float64Array.from([0.4, 0.6]), sides: [{ side: 'prefix', from: 0, to: 2, chance: 1 }] },
          ...(pick(2) === 0 ? { rerollCost: next() * 100 } : {}),
        }));
      } else acts.push(act(cost, [pick(n), pick(n)], [0.9, 0.1]));
    }
    if (acts.length > 1 && pick(3) === 0) acts.push(acts[0]!); // a tie, to the last digit
    return acts;
  });
  return { compiled, V };
}

describe('the cheapest move of a state, from flat arrays (markovFlat.ts)', () => {
  it('is the one a plain look at every move finds, and costs the same to the last digit', () => {
    let found = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { compiled, V } = craft(40, seed);
      const { valueOf } = offerValuer(V, 8);
      const flat = flatMoves(compiled, V, valueOf);
      compiled.forEach((acts, i) => {
        const values = acts.map(valueOf);
        const least = Math.min(Infinity, ...values);
        // As the solver asks: from what the move it holds costs, or from nothing.
        for (const under of [Infinity, ...values]) {
          const k = flat.cheapest(i, under);
          expect(k).toBe(least === Infinity ? -1 : values.indexOf(least));
          if (k >= 0) { expect(flat.best.value).toBe(least); found++; }
        }
        if (least < Infinity) expect(flat.cheapest(i, least * 0.99)).toBe(-1);
        for (const under of [V[i]!, least, least * 1.5, 50]) {
          let best = under;
          let want = -1;
          values.forEach((v, k) => { if (isCheaper(v, best)) { best = v; want = k; } });
          expect(flat.cheaper(i, under)).toBe(want);
          expect(flat.best.value).toBe(best);
        }
      });
    }
    expect(found).toBeGreaterThan(1000);
  });
});
