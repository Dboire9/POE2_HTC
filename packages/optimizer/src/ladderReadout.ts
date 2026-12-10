// The ladder planner, part 4: the READOUT. A solved policy over the lattice, read as rungs — what is locked,
// what to play, and where each outcome leads (docs/ladder-design.md section 8) — and, when there is no legal
// ladder, the witness that says why. Pure reading: nothing here solves anything.

import type { ActionDef, McAction } from './markovActions.ts';
import type { LadderLattice } from './ladderLattice.ts';
import type { McState, McTarget } from './markovState.ts';
import { bit } from './markovState.ts';
import type { LadderFrame, LadderState } from './ladderState.ts';
import { ladderKey, movesOf, projectOf, stackMask } from './ladderState.ts';

/** What one outcome of a rung's move does to the ladder. */
export type LadderOutcomeKind =
  /** Finished. */
  | 'done'
  /** A target landed that the rung was heading for: climb to the next rung. */
  | 'next'
  /** A target landed that is not the one the main line takes next: the order differs. */
  | 'other-order'
  /** Nothing locked changed (junk or an off-tier roll came or went). */
  | 'same'
  /** The last locked mod was lost: step down one rung. */
  | 'fall';

export interface LadderCase {
  /** What is on the item besides the locked mods, in words ("nothing else", "1 junk prefix", …). */
  readonly extras: string;
  readonly move: McAction;
  readonly cost: number;
  /** Expected cost to finish from here. */
  readonly value: number;
  /** Expected visits per craft under the policy. */
  readonly visitRate: number;
  readonly outcomes: readonly { readonly kind: LadderOutcomeKind; readonly p: number; readonly locked: readonly string[] }[];
}

export interface LadderRung {
  /** Locked target mods, oldest first. */
  readonly locked: readonly string[];
  /** The targets still to land, in position order. */
  readonly next: readonly string[];
  /** Expected entries into this rung per craft (any junk configuration). */
  readonly visitRate: number;
  /** The configuration with nothing else on the item, when the policy reaches it. */
  readonly clean?: LadderCase;
  /** Every other configuration the policy reaches at this stack, most visited first. */
  readonly cases: readonly LadderCase[];
}

export interface ReadCtx {
  readonly lat: LadderLattice;
  readonly frame: LadderFrame;
  readonly list: readonly McTarget[];
  readonly named: (i: number) => string;
  readonly V: Float64Array;
  /** The policy: index into `lat.compiled[i]`, or -1. */
  readonly pol: Int32Array;
  readonly startIdx: number;
}

const FIXED_POINT_SWEEPS = 200_000;

/** A currency-and-omen name for a move, as the player would say it. */
export function moveLabel(a: McAction): string {
  switch (a.currency) {
    case 'exalt': return `Exalted Orb${a.strength === 'base' ? '' : ` (${a.strength})`}${a.side ? ` + ${a.side === 'prefix' ? 'Sinistral' : 'Dextral'} Exaltation` : ''}`;
    case 'annul': return `Orb of Annulment${a.side ? ` + ${a.side === 'prefix' ? 'Sinistral' : 'Dextral'} Annulment` : ''}${a.light ? ' + Light' : ''}`;
    case 'chaos': return `Chaos Orb${a.whittling ? ' + Whittling' : ''}`;
    default: return a.currency;
  }
}

/** What is on the item beside the locked mods, in words. */
function extrasOf(s: LadderState, list: readonly McTarget[], named: (i: number) => string): string {
  const parts: string[] = [];
  for (let i = 0; i < list.length; i++) if ((s.blocked & bit(i)) !== 0) parts.push(`${named(i)} rolled below its tier`);
  for (let i = 0; i < list.length; i++) if ((s.obs & bit(i)) !== 0) parts.push(`${named(i)} (blocks a target)`);
  if (s.jp > 0) parts.push(`${s.jp} junk prefix${s.jp > 1 ? 'es' : ''}`);
  if (s.js > 0) parts.push(`${s.js} junk suffix${s.js > 1 ? 'es' : ''}`);
  return parts.length === 0 ? 'nothing else' : parts.join(', ');
}

/**
 * Follow the solved policy from the start and read the states it reaches as rungs.
 *
 * Visit rates are expected ENTRIES per craft (a self-loop is not an entry): x = e_start + Σ x_i · p(i→j) /
 * (1 − self_i), solved by sweeping — the policy's chain absorbs, so it settles.
 */
export function readRungs(c: ReadCtx): { rungs: LadderRung[]; fallsPerCraft: number } {
  const { lat, frame, list, named, V, pol, startIdx } = c;
  const move = (i: number) => (pol[i]! >= 0 ? lat.compiled[i]![pol[i]!]! : undefined);
  // The states the policy can reach, in discovery order.
  const seen = new Set<number>([startIdx]);
  const order = [startIdx];
  for (let h = 0; h < order.length; h++) {
    const a = move(order[h]!);
    if (!a) continue;
    for (const j of a.to) if (!seen.has(j)) { seen.add(j); order.push(j); }
  }
  const x = new Float64Array(lat.N);
  x[startIdx] = 1;
  for (let sweep = 0; sweep < FIXED_POINT_SWEEPS; sweep++) {
    const nx = new Float64Array(lat.N);
    nx[startIdx] = 1;
    for (const i of order) {
      const a = move(i);
      if (!a || x[i] === 0) continue;
      const w = x[i]! / (1 - a.selfProb);
      for (let k = 0; k < a.to.length; k++) nx[a.to[k]!]! += w * a.prob[k]!;
    }
    let d = 0;
    for (const i of order) d = Math.max(d, Math.abs(nx[i]! - x[i]!));
    x.set(nx);
    if (d < 1e-13) break;
  }

  const kindOf = (from: LadderState, to: LadderState, j: number, mainNext: Map<string, number>): LadderOutcomeKind => {
    if (lat.isGoalIdx[j] === 1) return 'done';
    const kept = to.stack.filter((e) => from.stack.includes(e));
    if (kept.length < from.stack.length) return 'fall';
    if (to.stack.length > from.stack.length) {
      const pushed = to.stack[to.stack.length - 1]!;
      return mainNext.get(from.stack.join(',')) === pushed ? 'next' : 'other-order';
    }
    return 'same';
  };
  // The main line: from each stack, the target the policy most often locks next.
  const pushWeight = new Map<string, Map<number, number>>();
  for (const i of order) {
    const a = move(i);
    if (!a) continue;
    const from = lat.states[i]!;
    const key = from.stack.join(',');
    for (let k = 0; k < a.to.length; k++) {
      const to = lat.states[a.to[k]!]!;
      if (to.stack.length <= from.stack.length) continue;
      const pushed = to.stack[to.stack.length - 1]!;
      const m = pushWeight.get(key) ?? new Map<number, number>();
      m.set(pushed, (m.get(pushed) ?? 0) + x[i]! * a.prob[k]! / (1 - a.selfProb));
      pushWeight.set(key, m);
    }
  }
  const mainNext = new Map<string, number>();
  for (const [key, m] of pushWeight) mainNext.set(key, [...m].sort((p, q) => q[1] - p[1])[0]![0]);

  let falls = 0;
  const byStack = new Map<string, { s: LadderState; cases: LadderCase[]; rate: number }>();
  for (const i of order) {
    const a = move(i);
    if (!a || lat.isGoalIdx[i] === 1) continue;
    const s = lat.states[i]!;
    const outcomes = [...a.to].map((j, k) => ({
      kind: kindOf(s, lat.states[j]!, j, mainNext), p: a.prob[k]! / (1 - a.selfProb),
      locked: lat.states[j]!.stack.map(named),
    }));
    for (const o of outcomes) if (o.kind === 'fall') falls += x[i]! * o.p;
    const key = s.stack.join(',');
    const e = byStack.get(key) ?? { s, cases: [], rate: 0 };
    e.rate += x[i]!;
    e.cases.push({
      extras: extrasOf(s, list, named), move: a.def.action, cost: a.cost, value: V[i]!, visitRate: x[i]!, outcomes,
    });
    byStack.set(key, e);
  }
  const rungs: LadderRung[] = [...byStack.values()].map(({ s, cases, rate }) => {
    const idx = cases.findIndex((cs) => cs.extras === 'nothing else');
    const clean = idx >= 0 ? cases[idx] : undefined;
    const have = stackMask(s.stack) | frame.fixed;
    return {
      locked: s.stack.map(named),
      next: list.map((_, i) => i).filter((i) => (have & bit(i)) === 0 && (frame.obstacles & bit(i)) === 0).map(named),
      visitRate: rate,
      ...(clean ? { clean } : {}),
      cases: cases.filter((_, k) => k !== idx).sort((p, q) => q.visitRate - p.visitRate),
    };
  }).sort((p, q) => p.locked.length - q.locked.length || q.visitRate - p.visitRate);
  return { rungs, fallsPerCraft: falls };
}

/** Why the start has no legal ladder: where it stands and each move with its reason. */
export interface LadderWitness {
  /** The start in words. */
  readonly state: string;
  readonly moves: readonly { readonly move: string; readonly why: string }[];
}

export interface ExplainCtx {
  readonly lat: LadderLattice;
  readonly frame: LadderFrame;
  readonly list: readonly McTarget[];
  readonly named: (i: number) => string;
  readonly actionsOf: (s: McState) => ActionDef[];
}

/** The start's moves, each marked illegal (it could take a locked mod that is not the last) or dead (legal, but an outcome has no legal way on). */
export function explainStart(c: ExplainCtx, startIdx: number): LadderWitness {
  const s = c.lat.states[startIdx]!;
  const locked = s.stack.map(c.named);
  const state = `${locked.length === 0 ? 'no mod locked' : `locked ${locked.join(', ')}`}; ${extrasOf(s, c.list, c.named)}`;
  const names = (mask: number): string => c.list.map((_, i) => i).filter((i) => (mask & bit(i)) !== 0).map(c.named).join(', ');
  const moves = movesOf(c.frame, s, c.actionsOf(projectOf(c.frame, s))).map((m) => {
    const label = moveLabel(m.def.action);
    if (!m.legal) {
      const last = s.stack.length > 0 ? c.named(s.stack[s.stack.length - 1]!) : undefined;
      return { move: label, why: `illegal: could remove ${names(m.risked)}${last ? ` (locked, and not the last locked, ${last})` : ' (locked)'}` };
    }
    const here = ladderKey(s);
    if (m.outcomes.every((o) => ladderKey(o.next) === here)) return { move: label, why: 'legal, but it never changes the item' };
    return { move: label, why: 'legal, but an outcome leaves an item no legal move can finish' };
  });
  return { state, moves: moves.length === 0 ? [{ move: 'none', why: 'no Exalted Orb, Annulment or Chaos Orb is priced and allowed' }] : moves };
}
