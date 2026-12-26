// What an action is worth against the current values `V` — the one place an OFFER (a Desecration shows
// three modifiers and you keep one, and an Omen of Abyssal Echoes may throw the three back) is priced.
// The solve's sweeps, its closed-form evaluation and the published plan all read it, so the three cannot
// disagree about what an offer is worth. Split out of markovFromItem.ts unchanged (2026-11-12).

import type { Hands } from './markovBone.ts';
import type { CompiledAction } from './markovCompile.ts';

export interface OfferValuer {
  /** Fills `w` with the chance of ending on each outcome (indexed like `a.to`); returns Σ w·V. */
  readonly keepWeights: (a: CompiledAction, w: Float64Array, fromStart?: boolean, splitTies?: boolean) => number;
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
  /** `x ** m`, but an offer is three, and Math.pow is a real cost in the hottest loop of the solve. */
  const powOffer = (x: number, m: number): number => (m === 3 ? x * x * x : x ** m);
  /** What each outcome is worth, and one side's share of `w`, while a hand is judged. */
  const worth = new Float64Array(widestOffer);
  const ofSide = new Float64Array(widestOffer);
  /**
   * `keepWeights` for a bone with no boss omen, whose three offers come as one hand (markovBone.ts): the best of each hand
   * is kept, which needs no tail sums. Ties go to the first in the list; with `splitTies` each tied offer is as likely.
   * A reroll is judged side by side: the bone settled the side, so the fresh three are of the same one.
   */
  const keepOfHands = (a: CompiledAction, { cards, p, sides }: Hands, w: Float64Array, splitTies: boolean): number => {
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
  /**
   * What the player keeps when an action shows several draws and they must take one.
   *
   * With a boss omen a Desecration offers three modifiers, taken as independent, and you choose — so its value is not `Σ p·V` over one draw
   * but `E[min over the offer]`, which depends on V and cannot be folded into the distribution ahead
   * of time. Sort the outcomes by V ascending and let `T_k` be the tail sum from k. The player keeps
   * outcome k exactly when every draw landed in `{k…K}` but not all in `{k+1…K}`, so
   *
   *     P(keep k) = T_k^m − T_(k+1)^m       (m = offers shown)
   *
   * With m = 1 this collapses to `T_k − T_(k+1) = p_k`, i.e. the ordinary expectation — the identity
   * is one formula, not a special case bolted on. O(K log K) with K ≈ 10 outcomes, and only a
   * Desecration pays it.
   *
   * With a REROLL — an Omen of Abyssal Echoes, spent only when used (confirmed 2026-09-10) — the player
   * sees the first offer and may pay the omen to throw all of it back for a fresh one, which they must
   * then keep; the fresh three may repeat mods from the first. They throw it back exactly when its best
   * is worse than the omen plus a fresh offer: c + τ, with τ = Σ P(keep k)·V_k the plain value above.
   * So outcome k is kept from the first offer when V_k ≤ c + τ, and from the second whenever the first
   * went back:
   *
   *     P'(keep k) = [V_k ≤ c + τ]·P(keep k) + P(throw)·P(keep k),   P(throw) = Σ over V_j > c + τ of P(keep j)
   *
   * The weights still sum to one; the value adds the omen's expected spend, P(throw)·c, and leaves
   * P(throw) in `last.throw` for the callers that need the spend on its own.
   *
   * Fills `w` with the probability of ending on each outcome, indexed like `a.to`, and returns Σ w·V —
   * the action's value less its cost. `offerValue`, the closed-form evaluation and the published edges
   * all read it, so the three cannot disagree about what an offer is worth.
   *
   * The sort starts from the order the last call left: V moves little from one sweep to the next, so
   * insertion sort is close to linear. The value does not depend on how outcomes tied on V are ordered;
   * their individual weights do, so a caller that PUBLISHES or FREEZES the weights passes `fromStart`,
   * and ties split by index every time rather than by the history of the solve.
   *
   * `splitTies` splits a tie's share instead in proportion to the tied outcomes' draw odds — the player
   * keeps whichever of them was drawn FIRST, which is the rule the replay plays (`offer`,
   * markovReplay.ts). The value cannot move; only which tied outcome the weights land on. That matters
   * wherever the outcomes are then followed by anything but the plan that valued them: "Check my method"
   * keeps the offer V* keeps and plays its own moves after, and ties are common, not a corner — every
   * state the best plan starts over from is worth `restartCost + V(start)` to the bit. Split by index (a
   * flagged target before any junk), a method that starts over on bone junk and carries on otherwise read
   * 12,837.6 against a replay of ~10,500 (2026-11-26).
   */
  const keepWeights = (a: CompiledAction, w: Float64Array, fromStart = false, splitTies = false): number => {
    const K = a.to.length;
    if (a.hands !== undefined) return keepOfHands(a, a.hands, w, splitTies);
    const order = a.order;
    if (fromStart) for (let j = 0; j < K; j++) order[j] = j;
    for (let j = 1; j < K; j++) { // insertion sort by V ascending; K is tiny
      const cur = order[j]!;
      const cv = V[a.to[cur]!]!;
      let q = j - 1;
      while (q >= 0 && V[a.to[order[q]!]!]! > cv) { order[q + 1] = order[q]!; q--; }
      order[q + 1] = cur;
    }
    let tail = 0;
    for (let j = 0; j < K; j++) tail += a.prob[j]!;
    let tailPow = powOffer(tail, a.offer);
    let fresh = 0; // τ: what one fresh offer is worth
    for (let j = 0; j < K; j++) {
      const idx = order[j]!;
      tail -= a.prob[idx]!;
      const nextPow = tail <= 0 ? 0 : powOffer(tail, a.offer);
      w[idx] = tailPow - nextPow;
      fresh += V[a.to[idx]!]! * w[idx];
      tailPow = nextPow;
    }
    // Outcomes tied on V share what their tie keeps in proportion to their draw odds: the first of the
    // equally good draws is kept. Linear in `w`, so the reroll below preserves it.
    if (splitTies) {
      for (let j = 0; j < K;) {
        const v = V[a.to[order[j]!]!]!;
        let e = j + 1;
        while (e < K && V[a.to[order[e]!]!]! === v) e++;
        if (e - j > 1) {
          let kept = 0;
          let drawn = 0;
          for (let q = j; q < e; q++) { kept += w[order[q]!]!; drawn += a.prob[order[q]!]!; }
          if (drawn > 0) for (let q = j; q < e; q++) w[order[q]!] = kept * (a.prob[order[q]!]! / drawn);
        }
        j = e;
      }
    }
    last.throw = 0;
    last.bar.prefix = last.bar.suffix = Infinity;
    if (a.rerollCost === Infinity) return fresh;
    const bar = fresh + a.rerollCost; // anything no worse than paying for a fresh offer is kept
    last.bar.prefix = last.bar.suffix = bar;
    let thrown = 0;
    for (let j = 0; j < K; j++) if (V[a.to[j]!]! > bar) thrown += w[j]!;
    if (thrown === 0) return fresh;
    let kept = 0;
    for (let j = 0; j < K; j++) {
      const v = V[a.to[j]!]!;
      w[j] = (v > bar ? 0 : w[j]!) + thrown * w[j]!;
      kept += w[j]! * v;
    }
    last.throw = thrown;
    return kept + thrown * a.rerollCost;
  };
  const offerValue = (a: CompiledAction): number => a.cost + keepWeights(a, scratch);
  const valueOf = (a: CompiledAction): number => {
    if (a.offer > 1) return offerValue(a);
    if (a.selfProb >= 1 - 1e-12) return Infinity; // an action that only loops back can't make progress
    let s = 0;
    for (let j = 0; j < a.to.length; j++) s += a.prob[j]! * V[a.to[j]!]!;
    return (a.cost + s) / (1 - a.selfProb);
  };
  return { keepWeights, valueOf, scratch, last };
}
