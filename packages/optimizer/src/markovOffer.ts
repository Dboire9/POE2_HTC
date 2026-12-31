// What an action is worth against the current values `V` — the one place an OFFER (a Desecration shows
// three modifiers and you keep one, and an Omen of Abyssal Echoes may throw the three back) is priced.
// The solve's sweeps, its closed-form evaluation and the published plan all read it, so the three cannot
// disagree about what an offer is worth. Split out of markovFromItem.ts unchanged (2026-11-12).

import type { CompiledAction } from './markovCompile.ts';

export interface OfferValuer {
  /** For a Desecration (`hands`) only. Fills `w` with the chance of ending on each outcome (indexed like `a.to`); returns Σ w·V. */
  readonly keepWeights: (a: CompiledAction, w: Float64Array, splitTies?: boolean) => number;
  /** The action's value: its cost plus what it leads to, its self-loop divided out. */
  readonly valueOf: (a: CompiledAction) => number;
  /** Sized for the widest offer, reused so the hot loop allocates nothing. */
  readonly scratch: Float64Array;
  /** What the latest `keepWeights` call threw back — read straight after it, never later. */
  readonly last: { throw: number; readonly bar: { prefix: number; suffix: number } };
}

/** The valuer over `V`, read live: every call sees V as it stands. */
export function offerValuer(V: Float64Array, widestOffer: number): OfferValuer {
  // Reused by every offer evaluation; sized once so the hot loop allocates nothing.
  const scratch = new Float64Array(widestOffer);
  /** `throw`: P(the offer was thrown back) in the latest `keepWeights` call — read straight after it, never later.
   *  `bar`: …and the line it threw back below, for three prefixes and for three suffixes: an offer whose best is dearer to
   *  finish from than this. Infinite for a side the player never throws back. */
  const last = { throw: 0, bar: { prefix: Infinity, suffix: Infinity } };
  /** What each outcome is worth, and one side's share of `w`, while a hand is judged. */
  const worth = new Float64Array(widestOffer);
  const ofSide = new Float64Array(widestOffer);
  /**
   * What the player keeps of a Desecration, which shows three modifiers dealt together (markovBone.ts) and makes them take
   * one: the best of each hand. So its value is `E[min over the hand]`, which depends on V and cannot be folded into the
   * distribution ahead of time.
   *
   * With a REROLL — an Omen of Abyssal Echoes, spent only when used (confirmed 2026-09-10) — the player sees the hand and may
   * pay the omen to throw all of it back for a fresh one, which they must then keep. They throw it back exactly when its best
   * is worse than the omen plus a fresh hand. That is judged side by side: the bone settled the side, so the fresh three are
   * of the same one. The value holds the omen's expected spend; `last.throw` has P(throw) for the callers that need it alone.
   *
   * Fills `w` with the probability of ending on each outcome, indexed like `a.to`, and returns Σ w·V plus that spend: the
   * action's value less its cost. The sweeps, the closed-form evaluation and the published edges all read it, so the three
   * cannot disagree about what an offer is worth.
   *
   * Ties go to the first in the list. With `splitTies` each tied offer is as likely instead, which is the rule the replay
   * plays (`offer`, markovReplay.ts). The value cannot move; only which tied outcome the weights land on. That matters
   * wherever the outcomes are then followed by anything but the plan that valued them: "Check my method" keeps the offer V*
   * keeps and plays its own moves after, and ties are common, not a corner — every state the best plan starts over from is
   * worth `restartCost + V(start)` to the bit. Split by index, a method that starts over on bone junk and carries on
   * otherwise read 12,837.6 against a replay of ~10,500 (2026-11-26).
   */
  const keepWeights = (a: CompiledAction, w: Float64Array, splitTies = false): number => {
    const { cards, p, sides } = a.hands!;
    const K = a.to.length;
    for (let j = 0; j < K; j++) { worth[j] = V[a.to[j]!]!; w[j] = 0; }
    last.throw = 0;
    last.bar.prefix = last.bar.suffix = Infinity;
    let value = 0;
    for (const { side, from, to, chance } of sides) {
      for (let j = 0; j < K; j++) ofSide[j] = 0;
      let fresh = 0;
      for (let h = from; h < to; h++) {
        const x = cards[3 * h]!;
        const y = cards[3 * h + 1]!;
        const z = cards[3 * h + 2]!;
        let best = x;
        let v = worth[x]!;
        if (worth[y]! < v || (worth[y] === v && y < best)) { best = y; v = worth[y]!; }
        if (worth[z]! < v || (worth[z] === v && z < best)) { best = z; v = worth[z]!; }
        fresh += p[h]! * v;
        if (splitTies) {
          const n = (worth[x] === v ? 1 : 0) + (worth[y] === v ? 1 : 0) + (worth[z] === v ? 1 : 0);
          if (worth[x] === v) ofSide[x]! += p[h]! / n;
          if (worth[y] === v) ofSide[y]! += p[h]! / n;
          if (worth[z] === v) ofSide[z]! += p[h]! / n;
        } else ofSide[best]! += p[h]!;
      }
      let thrown = 0;
      let bar = Infinity;
      if (a.rerollCost !== Infinity) {
        bar = fresh / chance + a.rerollCost;
        for (let j = 0; j < K; j++) if (worth[j]! > bar) thrown += ofSide[j]!;
        if (thrown > 0) last.bar[side] = bar;
      }
      if (thrown === 0) { value += fresh; for (let j = 0; j < K; j++) w[j]! += ofSide[j]!; continue; }
      last.throw += thrown;
      value += thrown * a.rerollCost;
      for (let j = 0; j < K; j++) {
        const q = (worth[j]! > bar ? 0 : ofSide[j]!) + (thrown / chance) * ofSide[j]!;
        w[j]! += q;
        if (q > 0) value += q * worth[j]!;
      }
    }
    return value;
  };
  const valueOf = (a: CompiledAction): number => {
    if (a.hands) return a.cost + keepWeights(a, scratch);
    if (a.selfProb >= 1 - 1e-12) return Infinity; // an action that only loops back can't make progress
    const { to, prob } = a;
    let s = 0;
    for (let j = 0; j < to.length; j++) s += prob[j]! * V[to[j]!]!;
    return (a.cost + s) / (1 - a.selfProb);
  };
  return { keepWeights, valueOf, scratch, last };
}
