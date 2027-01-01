// "Start from the best plan" when the best plan is too intricate to write as a short list of rules
// (the maintainer's call, 2026-11-30): its FIRST MOVES only, for the player to build on — and not checked.
//
// WHY A CAP. The whole plan as shortened rules (`methodFromBest`, markovMethodPrefill.ts) is exact, but on
// a five-target T1 Wand it is 181 rules at Standard and 457 at Exhaustive — and there still only in part
// the best plan (+42%), because many of its items read alike to every rule. Nobody reads or edits that.
// So the whole plan is filled in only when it is at most `RULE_CAP` rules AND exact (`faithful`); then
// the check runs at once, as before. Otherwise this module writes its first moves.
//
// WHAT "FIRST MOVES" ARE. The start, then the items the best plan passes most often, most often first —
// its expected visits per item over a whole craft, start overs included (`markovVisits`). On a craft from a white base
// that is the base, then the Magic items one Transmutation makes, then the next — the start of the craft,
// where every attempt goes, before the Rare items any one attempt reaches. They are taken in that order
// while the rules they need, shortened, stay within `FIRST_MOVES_MAX`; the first item that would need one
// more ends the list. An item the rules already play well (or Otherwise does) costs nothing and is taken.
//
// Each such item starts as an exact rule (`exactly`), in the order the best plan first meets them, and the
// rules are shortened by the same steps as the whole plan's (`shorten`: drop a test, merge the junk counts,
// widen "= n" to "≥ n", remove a rule; then the rarity a move works on written back) — but judged on
// another question, since a partial method cannot finish: at EVERY item the best plan reaches where a
// rule applies, its move is as good as the best plan's (Q* ≤ the best move's, as the whole plan is judged),
// and every chosen item is still played well — by a rule, or by Otherwise. So a rule is never wrong on the
// plan's items, however short; items no rule reads fall to Otherwise. That judge reads bitsets over the
// plan's items, so the whole search takes milliseconds.
//
// Otherwise is the whole plan's: a start over where the craft can start over (the move the best plan
// plays at every item it gives up on, so "Magic with a junk modifier → start over" needs no rule), else
// the move the plan plays most.

import type { McAction } from './markovActions.ts';
import type { Condition, Method, MethodPlayer, MethodRule, MoveSpec } from './markovMethod.ts';
import { actionId, exactly } from './markovMethod.ts';
import {
  DROP_ORDERS, bestPlanOf, methodFromBest, rarityFor, readingOrder, shorten, testKey,
  type BestPlan, type Judge, type MethodSize, type PrefilledMethod, type PrefillOptions, type Step,
} from './markovMethodPrefill.ts';
import { ruleReader } from './markovMethodReading.ts';
import { markovVisits, type VisitTable } from './markovUses.ts';

/**
 * The most rules "Start from the best plan" fills in as the whole plan. A list a player can read and
 * edit; the five-target T1 Wand's 181 (Standard) and 457 (Exhaustive) rules were neither (2026-11-30).
 */
export const RULE_CAP = 20;

/** The most rules its first moves take, where the whole plan is too intricate. */
export const FIRST_MOVES_MAX = 6;

/** "Start from the best plan": the whole plan as rules, or only its first moves. */
export type Prefill =
  | (PrefilledMethod & { readonly kind: 'whole' })
  | {
      readonly kind: 'first-moves';
      readonly method: Method;
      /** Why not the whole plan: 'long' — over the cap; 'unnamed' — it plays a move no rule names; 'in-part' — its items read alike. */
      readonly why: 'long' | 'unnamed' | 'in-part';
      /** The whole plan as shortened rules, for the record. */
      readonly whole: MethodSize;
      /** At every item of the plan a rule applies to, it plays a move as good as the plan's. */
      readonly faithful: boolean;
      /** The plan's items (lattice indices) the first moves were written for, in the order taken. */
      readonly items: readonly number[];
    };

export interface PrefillChoice extends PrefillOptions {
  /** The cap on the whole plan (default `RULE_CAP`) — lowered by tests, never by the app. */
  readonly ruleCap?: number;
}

/** The best plan as rules a player can read: the whole plan when it is short and exact, else its first moves. */
export function prefillFromBest(pl: MethodPlayer, opts: PrefillChoice = {}): Prefill {
  const plan = bestPlanOf(pl);
  const whole = methodFromBest(pl, opts, plan);
  if (whole.faithful && whole.after.rules <= (opts.ruleCap ?? RULE_CAP)) return { kind: 'whole', ...whole };
  const first = firstMoves(pl, plan);
  const unnamed = plan.reached.some((i) => pl.craft.lattice.isGoalIdx[i] !== 1 && plan.at(i) === null);
  return { kind: 'first-moves', ...first, why: whole.faithful ? 'long' : unnamed ? 'unnamed' : 'in-part', whole: whole.after };
}

/** The best plan's expected visits per item over a whole craft, or undefined where they do not settle. */
function visitsOf(pl: MethodPlayer, plan: BestPlan): Float64Array | undefined {
  const l = pl.craft.lattice;
  const act = new Int32Array(l.N).fill(-1);
  const actions: McAction[] = [];
  const ids = new Map<string, number>();
  const outStart = new Int32Array(l.N + 1);
  const outTo: number[] = [];
  const outProb: number[] = [];
  const on = new Uint8Array(l.N);
  for (const i of plan.reached) on[i] = 1;
  for (let i = 0; i < l.N; i++) {
    outStart[i] = outTo.length;
    const b = on[i] === 1 && l.isGoalIdx[i] !== 1 ? plan.at(i) : null;
    if (!b) continue;
    const id = actionId(b.res.action);
    let a = ids.get(id);
    if (a === undefined) { a = actions.length; actions.push(b.res.action); ids.set(id, a); }
    act[i] = a;
    for (let j = 0; j < b.res.to.length; j++) { outTo.push(b.res.to[j]!); outProb.push(b.res.prob[j]!); }
  }
  outStart[l.N] = outTo.length;
  const table: VisitTable = {
    keys: l.allStates, act, actions, outStart, outTo: Int32Array.from(outTo), outProb: Float64Array.from(outProb),
    goal: l.isGoalIdx, restartIdx: pl.start,
  };
  return markovVisits(table)?.visits;
}

/** A rule and the place in the best plan's walk of the item it was first written for (rules keep that order). */
interface Placed { readonly rule: MethodRule; readonly at: number }

/** The best plan's first moves as at most `FIRST_MOVES_MAX` short rules (see the top of this file). */
export function firstMoves(pl: MethodPlayer, plan: BestPlan = bestPlanOf(pl), max = FIRST_MOVES_MAX): {
  readonly method: Method; readonly faithful: boolean; readonly items: readonly number[];
} {
  const l = pl.craft.lattice;
  const { otherwise } = plan;
  // The plan's items with a move, in the order it first meets them; one bit each.
  const items = plan.reached.filter((i) => l.isGoalIdx[i] !== 1 && plan.at(i) !== null);
  const n = items.length;
  const words = (n + 31) >>> 5;
  const read = ruleReader(pl);
  const none = (): Uint32Array => new Uint32Array(words);
  const all = none();
  for (let k = 0; k < n; k++) all[k >>> 5]! |= 1 << (k & 31);

  const tests = new Map<string, Uint32Array>();
  const holdsAt = (c: Condition): Uint32Array => {
    const key = testKey(c);
    let b = tests.get(key);
    if (b) return b;
    b = none();
    const single = [c];
    for (let k = 0; k < n; k++) if (read(single, items[k]!)) b[k >>> 5]! |= 1 << (k & 31);
    tests.set(key, b);
    return b;
  };
  /** The plan's items a rule's tests all hold at. */
  const maskOf = (when: readonly Condition[]): Uint32Array => {
    const m = Uint32Array.from(all);
    for (const c of when) { const t = holdsAt(c); for (let w = 0; w < words; w++) m[w]! &= t[w]!; }
    return m;
  };
  /**
   * Where a move is as good as the best plan's. Never a start over at the start: with a free base it ties
   * the best move on Q* and goes nowhere (as in `methodFromBest`).
   */
  const good = new Map<MoveSpec, Uint32Array>();
  const goodOf = (m: MoveSpec): Uint32Array => {
    let b = good.get(m);
    if (b) return b;
    b = none();
    for (let k = 0; k < n; k++) {
      const i = items[k]!;
      if (i === pl.start && m.currency === 'restart') continue;
      if (plan.goodHere(i, pl.play(i, m))) b[k >>> 5]! |= 1 << (k & 31);
    }
    good.set(m, b);
    return b;
  };
  // Where a chosen item's exact rule also reads an item the plan plays otherwise (two items alike to every
  // rule), that move is allowed there — no rule can do better — and the result is not faithful.
  const kept = new Map<MoveSpec, Uint32Array>();
  const allowedOf = (m: MoveSpec): Uint32Array => {
    const g = goodOf(m);
    const k = kept.get(m);
    if (!k) return g;
    const b = none();
    for (let w = 0; w < words; w++) b[w] = g[w]! | k[w]!;
    return b;
  };
  /** The chosen items: each must be played well, by a rule or by Otherwise. */
  let chosen = none();

  /** Every rule plays well wherever it applies, and every chosen item is played well. */
  const holdsUp = (rules: readonly MethodRule[], allowed: (m: MoveSpec) => Uint32Array = allowedOf): boolean => {
    const rest = Uint32Array.from(all);
    for (const r of rules) {
      const m = maskOf(r.when);
      const ok = allowed(r.move);
      for (let w = 0; w < words; w++) {
        if ((m[w]! & rest[w]! & ~ok[w]!) !== 0) return false;
        rest[w]! &= ~m[w]!;
      }
    }
    const ok = allowed(otherwise);
    for (let w = 0; w < words; w++) if ((rest[w]! & chosen[w]! & ~ok[w]!) !== 0) return false;
    return true;
  };
  /** Whether a chosen item picks rule `r` (else the rule is spare). */
  const picked = (rules: readonly MethodRule[], r: number): boolean => {
    const rest = Uint32Array.from(chosen);
    for (let q = 0; q < r; q++) { const m = maskOf(rules[q]!.when); for (let w = 0; w < words; w++) rest[w]! &= ~m[w]!; }
    const m = maskOf(rules[r]!.when);
    for (let w = 0; w < words; w++) if ((rest[w]! & m[w]!) !== 0) return true;
    return false;
  };

  /** A judge for `shorten` over `from`, which holds up. */
  const judgeOver = (from: readonly Placed[]): Judge & { readonly placed: readonly Placed[] } => {
    let placed = [...from];
    const rulesOf = (ps: readonly Placed[]): MethodRule[] => ps.map((p) => p.rule);
    const after = (step: Step): Placed[] => (step.kind === 'replace'
      ? placed.map((p, k) => (k === step.r ? { rule: { when: step.when, move: p.rule.move }, at: p.at } : p))
      : placed.filter((_, k) => k !== step.r));
    const prune = (keepBefore: number): void => {
      for (let r = placed.length - 1; r >= keepBefore; r--) {
        if (picked(rulesOf(placed), r)) continue;
        const next = placed.filter((_, k) => k !== r);
        if (holdsUp(rulesOf(next))) placed = next;
      }
    };
    return {
      get rules() { return rulesOf(placed); },
      get placed() { return placed; },
      attempt: (step, keepBefore) => {
        const next = after(step);
        if (!holdsUp(rulesOf(next))) return false;
        placed = next;
        prune(keepBefore);
        return true;
      },
      prune: () => { prune(0); },
    };
  };
  /** Shortened as the whole plan is: each drop order tried, the fewest rules (then tests) kept. */
  const shortened = (from: readonly Placed[]): Placed[] => {
    let out = [...from];
    let size = Infinity;
    for (const order of DROP_ORDERS) {
      const j = judgeOver(from);
      shorten(j, order, () => false, () => {});
      // The rarity a move works on, said on the rule (never changes what it plays: judged all the same).
      for (let r = 0; r < j.placed.length; r++) {
        const rule = j.placed[r]!.rule;
        const needs = rarityFor(rule.move);
        if (!needs || rule.when.some((c) => c.kind === 'rarity')) continue;
        j.attempt({ kind: 'replace', r, when: [{ kind: 'rarity', is: needs }, ...rule.when], wider: false }, j.placed.length);
      }
      const got = j.placed;
      const s = got.length * 1000 + got.reduce((t, p) => t + p.rule.when.length, 0);
      if (s < size) { size = s; out = [...got]; }
    }
    return out;
  };

  // The plan's items, most visited first; the walk's order where visits do not settle. The start leads
  // whatever its count (every attempt passes it, but a loop elsewhere can be passed more often).
  const visits = visitsOf(pl, plan);
  const order = [...items.keys()]
    .filter((k) => plan.at(items[k]!)!.spec !== otherwise)
    .sort((a, b) => Number(items[b] === pl.start) - Number(items[a] === pl.start)
      || (visits ? visits[items[b]!]! - visits[items[a]!]! : 0) || a - b);

  let placed: Placed[] = [];
  const taken: number[] = [];
  for (const k of order) {
    const i = items[k]!;
    const bit = 1 << (k & 31);
    // Already played well here: taken at no cost.
    const firstRule = placed.findIndex((p) => (maskOf(p.rule.when)[k >>> 5]! & bit) !== 0);
    const move = firstRule < 0 ? otherwise : placed[firstRule]!.rule.move;
    if ((allowedOf(move)[k >>> 5]! & bit) !== 0) { chosen[k >>> 5]! |= bit; taken.push(i); continue; }
    // Its exact rule, in the plan's order; the items it also reads keep its move.
    const b = plan.at(i)!;
    const rule: MethodRule = { when: exactly(pl.state(i), pl.frame, plan.bones), move: b.spec };
    const savedChosen = Uint32Array.from(chosen);
    const savedKept = kept.get(b.spec);
    const reads = maskOf(rule.when);
    const g = goodOf(b.spec);
    const extra = Uint32Array.from(savedKept ?? none());
    for (let w = 0; w < words; w++) extra[w]! |= reads[w]! & ~g[w]!;
    kept.set(b.spec, extra);
    chosen[k >>> 5]! |= bit;
    const at = placed.findIndex((p) => p.at > k);
    const next = at < 0 ? [...placed, { rule, at: k }] : [...placed.slice(0, at), { rule, at: k }, ...placed.slice(at)];
    const got = shortened(next);
    if (got.length > max) {
      chosen = savedChosen;
      if (savedKept) kept.set(b.spec, savedKept); else kept.delete(b.spec);
      break;
    }
    placed = got;
    taken.push(i);
  }

  const rules = placed.map((p) => ({ when: [...p.rule.when].sort((a, b) => readingOrder(a) - readingOrder(b)), move: p.rule.move }));
  return { method: { rules, otherwise }, faithful: holdsUp(rules, goodOf), items: taken };
}

