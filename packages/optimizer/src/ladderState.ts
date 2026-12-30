// The ladder planner, part 1: the STATE and the legality rule. No solver, no prices — docs/ladder-design.md
// sections 2.2 and 2.3 hold the reasoning.
//
// A ladder state is an MDP state that also remembers the ORDER the locked mods landed in:
//   S    — the target positions on the item at their wanted tier, oldest first (the LAST is the one a plain
//          mistake is allowed to cost; everything before it is locked);
//   B    — the blocked targets (an off-tier roll or a family sibling sits where they would go);
//   jp, js — junk per side;
//   obs  — obstacle positions on the item (markovSiblings.ts): not locked, they are junk that also blocks.
// Fractured targets are part of the base, never in S. `(mask(S) | fixed | obs, B, jp, js)` is exactly an
// MDP `McState` at Rare with no desecration flag, which is how the ladder asks the MDP's action space what
// a move does.

import type { ActionDef } from './markovActions.ts';
import type { McState, StateKey } from './markovState.ts';
import { FLAG_NONE, bit, decodeState } from './markovState.ts';

export interface LadderState {
  /** Locked target positions in the order they landed; the last element is the one a miss may take. */
  readonly stack: readonly number[];
  readonly blocked: number;
  readonly jp: number;
  readonly js: number;
  /** Obstacle positions on the item, as a mask. */
  readonly obs: number;
}

/** What never enters the stack: fractured targets (always on the item) and obstacle positions. */
export interface LadderFrame {
  readonly fixed: number;
  readonly obstacles: number;
}

export const stackMask = (stack: readonly number[]): number => stack.reduce((m, i) => m | bit(i), 0);

/** A string key refining the MDP's: nothing the MDP tells apart is merged, and the order is added. */
export const ladderKey = (s: LadderState): string => `${s.stack.join(',')}|${s.blocked}|${s.jp}|${s.js}|${s.obs}`;

/** The MDP state this ladder state is, order forgotten. */
export const projectOf = (frame: LadderFrame, s: LadderState): McState => ({
  present: stackMask(s.stack) | frame.fixed | s.obs,
  blocked: s.blocked, jp: s.jp, js: s.js, flagged: FLAG_NONE, rarity: 'rare',
});

/** One outcome of a move, read in ladder terms. */
export interface LadderOutcome {
  readonly next: LadderState;
  /** Locked positions the outcome removed (a mask) and positions it locked (a mask). */
  readonly lost: number;
  readonly gained: number;
  readonly p: number;
  readonly key: StateKey;
}

/**
 * The ladder state an MDP outcome leads to: the stack minus what was lost, plus what landed (a landing
 * pushes onto the stack — ANY target that lands, not only the one aimed at — and a loss pops). Judged on
 * the net effect, so a Chaos that removes a locked mod and re-adds it at its tier is no change at all.
 */
export function outcomeOf(frame: LadderFrame, s: LadderState, key: StateKey, p: number): LadderOutcome {
  const t: McState = decodeState(key);
  const have = stackMask(s.stack);
  const lost = have & ~t.present;
  const gained = t.present & ~have & ~frame.fixed & ~frame.obstacles;
  const stack = s.stack.filter((i) => (lost & bit(i)) === 0);
  for (let i = 0; gained >> i !== 0; i++) if ((gained >> i & 1) === 1) stack.push(i);
  return { next: { stack, blocked: t.blocked, jp: t.jp, js: t.js, obs: t.present & frame.obstacles }, lost, gained, p, key };
}

/** The positions an outcome may not lose: every locked mod but the last, in the ones it does lose. */
export const illegalLoss = (s: LadderState, lost: number): number =>
  lost & ~(s.stack.length > 0 ? bit(s.stack[s.stack.length - 1]!) : 0);

/** A move bound to a ladder state: the MDP's definition and each positive-probability outcome read as above. */
export interface LadderMove {
  readonly def: ActionDef;
  readonly outcomes: readonly LadderOutcome[];
  /** True when every outcome is legal — nothing lost, or only the last locked mod. */
  readonly legal: boolean;
  /** The positions some outcome could lose beyond the last (a mask); 0 when legal. */
  readonly risked: number;
}

/** Which currencies the ladder plays today: Exalts (any strength, side omen), Annulments (side omen), plain Chaos. */
export function ladderPlays(def: ActionDef): boolean {
  const a = def.action;
  if (a.currency === 'exalt') return true;
  if (a.currency === 'annul') return a.light !== true;
  if (a.currency === 'chaos') return a.whittling !== true && a.named === undefined && a.side === undefined;
  return false;
}

/** Every move the ladder may consider from `s`, with its legality. `defs` are the MDP's moves at the projection. */
export function movesOf(frame: LadderFrame, s: LadderState, defs: readonly ActionDef[]): LadderMove[] {
  const out: LadderMove[] = [];
  for (const def of defs) {
    if (!ladderPlays(def)) continue;
    const outcomes: LadderOutcome[] = [];
    let risked = 0;
    for (const [key, p] of def.dist) {
      if (!(p > 0)) continue;
      const o = outcomeOf(frame, s, key, p);
      risked |= illegalLoss(s, o.lost);
      outcomes.push(o);
    }
    out.push({ def, outcomes, legal: risked === 0, risked });
  }
  return out;
}
