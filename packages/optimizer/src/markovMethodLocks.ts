// "Check my method" and the two currencies that lock a modifier for good: the Fracturing Orb (markovFracture.ts) and the
// Forgemark (markovForgemark.ts). What a rule reads of a lock, what it says to mark, and why an item cannot take one.
//
// AFTER A LOCK, SOME ITEMS CAN NO LONGER BE FINISHED: what blocks a wanted modifier is locked (the BRICK), or unwanted ones
// fill the places it needs. The solve builds one move there, starting over, so a rule has nothing to choose and the method
// starts over whatever it says (`lostFor`). The check says so once.

import { forgemarkMaterialFor } from '../../engine/src/probability.ts';
import { FORGEMARK_MAX_LEVEL } from '../../engine/src/types.ts';
import type { ExaltStrength, McAction } from './markovActions.ts';
import { actionCostOf } from './markovActions.ts';
import type { CompiledAction } from './markovCompile.ts';
import { FRACTURE_MIN_MODS, lockable } from './markovFracture.ts';
import type { McProblem } from './markovProblem.ts';
import type { McState } from './markovState.ts';
import { FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, bit, flaggedTarget, has, isBrick, popcount, representative } from './markovState.ts';

/**
 * What a Forgemark goes on: an unwanted prefix or suffix, the modifier a Desecration placed, or what blocks a slot (its number).
 * An unwanted one is never the Desecration's while there is another to mark.
 */
export type Mark = 'prefix' | 'suffix' | 'bone' | number;

export type LockSpec =
  /** A Fracturing Orb. */
  | { readonly currency: 'fracture' }
  /** Mark, then reveal — with `fracture`, a Fracturing Orb in between, and up to two marks. */
  | { readonly currency: 'forgemark'; readonly strength: ExaltStrength; readonly marks: readonly Mark[]; readonly fracture?: true };

export type LockWhy =
  /** The base takes neither currency. */
  | 'no-locks-here'
  /** A basic Forgemark above its item level. */
  | 'mark-too-low'
  /** One costs as much as starting over and finishing does, so no plan plays it (markovLockFree.ts). */
  | 'never-pays'
  /** The best plan on screen was found without it: the solve ran out of time with it. */
  | 'without-locks'
  | 'already-fractured'
  /** Fewer than four modifiers a Fracturing Orb could lock. */
  | 'needs-four'
  | 'nothing-to-mark'
  /** An orb between the marks and the reveal, with nothing wanted on the item for it to lock. */
  | 'nothing-to-lock'
  /** An item there is only one of, and the lock could ruin it. */
  | 'could-ruin-it';

export const isLock = (a: McAction): a is Extract<McAction, { readonly currency: 'fracture' | 'forgemark' }> =>
  a.currency === 'fracture' || a.currency === 'forgemark';

/** What is locked on the item: the wanted positions (a mask), and whether an unwanted modifier is. `own`: fractured by what placed them. */
export function locksOf(s: McState, own = 0): { readonly wanted: number; readonly junk: boolean } {
  if (isBrick(s)) return { wanted: 0, junk: true };
  return { wanted: (s.forge?.fp ?? 0) | (own & s.present), junk: (s.forge?.fjp ?? 0) + (s.forge?.fjs ?? 0) > 0 };
}

/** The one move of an item a lock left with no way to finish, when this is such an item. */
export const lostFor = (s: McState, acts: readonly CompiledAction[]): CompiledAction | undefined =>
  (s.forge !== undefined && acts.length === 1 && acts[0]!.def.action.currency === 'restart' ? acts[0] : undefined);

/** The move a spec names on this item, or why the item has none to name. */
export function lockAction(p: McProblem, s: McState, m: LockSpec): McAction | { readonly why: LockWhy | 'no-effect' } {
  const material = forgemarkMaterialFor(p.start.base.category);
  if (material === undefined) return { why: 'no-locks-here' };
  if (m.currency === 'fracture') return { currency: 'fracture' };
  const bone = flaggedTarget(s.flagged);
  const loose = {
    prefix: s.jp - (s.flagged === FLAG_JUNK_PREFIX ? 1 : 0), suffix: s.js - (s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0),
  };
  const n = { prefix: 0, suffix: 0 };
  let blocked = 0;
  const on = { bone: false };
  const markBone = (): boolean => {
    if (on.bone) return false;
    if (s.flagged === FLAG_JUNK_PREFIX) n.prefix++;
    else if (s.flagged === FLAG_JUNK_SUFFIX) n.suffix++;
    else if (bone >= 0 && has(s.blocked, bone)) blocked |= bit(bone);
    else return false;
    on.bone = true;
    return true;
  };
  for (const mark of m.marks) {
    if (mark === 'bone') { if (!markBone()) return { why: 'nothing-to-mark' }; continue; }
    if (mark === 'prefix' || mark === 'suffix') {
      if (loose[mark] > 0) { loose[mark]--; n[mark]++; continue; }
      if (s.flagged === (mark === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX) && markBone()) continue;
      // A sibling of a wanted modifier counts as unwanted, and the solve marks none.
      return { why: (s.present & p.siblings.obstacles[mark]) !== 0 ? 'no-effect' : 'nothing-to-mark' };
    }
    const mask = (p.slotMasks[mark] ?? 0) & s.blocked & ~blocked;
    const i = p.list.findIndex((t, k) => has(mask, k) && k !== bone && representative(t).source === 'normal');
    if (i >= 0) blocked |= bit(i);
    else if (bone < 0 || !has(mask, bone) || !markBone()) return { why: 'nothing-to-mark' };
  }
  return {
    currency: 'forgemark', strength: m.strength, markJp: n.prefix, markJs: n.suffix, markBlocked: blocked, material,
    ...(on.bone ? { markFlagged: true as const } : {}), ...(m.fracture ? { fracture: true as const } : {}),
  };
}

/** The spec that names a lock the plan plays — undefined for two marks with no orb, which no rule says. */
export function lockSpec(a: Extract<McAction, { readonly currency: 'fracture' | 'forgemark' }>, slotMasks: readonly number[]): LockSpec | undefined {
  if (a.currency === 'fracture') return { currency: 'fracture' };
  const marks: Mark[] = [];
  // The Desecration's is the one a rule names apart; it is the only mark where it is one.
  if (a.markFlagged) marks.push('bone');
  else {
    for (let k = 0; k < a.markJp; k++) marks.push('prefix');
    for (let k = 0; k < a.markJs; k++) marks.push('suffix');
    for (let i = 0; i < 32; i++) if (has(a.markBlocked, i)) marks.push(slotMasks.findIndex((m) => has(m, i)));
  }
  if (marks.length !== 1 && !a.fracture) return undefined;
  if (marks.length !== a.markJp + a.markJs + popcount(a.markBlocked) || marks.includes(-1)) return undefined;
  return { currency: 'forgemark', strength: a.strength, marks, ...(a.fracture ? { fracture: true } : {}) };
}

/** Why the item at `s` cannot take this lock. `ceiling`: what starting over and finishing costs, where the craft can. */
export function whyNoLock(p: McProblem, s: McState, a: Extract<McAction, { readonly currency: 'fracture' | 'forgemark' }>, ceiling: number | undefined): LockWhy | 'needs-rare' | 'no-effect' {
  if (a.currency === 'forgemark' && p.level > FORGEMARK_MAX_LEVEL[a.strength]) return 'mark-too-low';
  const held = [...p.start.prefixes, ...p.start.suffixes].some((m) => m.fractured);
  const orb = a.currency === 'fracture' || a.fracture === true;
  const leftOut = (orb && !p.fracturing) || (a.currency === 'forgemark' && !p.forgemarkGrades.includes(a.strength));
  if (!held) {
    if (ceiling !== undefined && actionCostOf(p.prices, a) >= ceiling) return 'never-pays';
    if (leftOut && p.lockCeiling !== undefined) return 'without-locks';
  }
  if (s.rarity !== 'rare') return 'needs-rare';
  const { wanted, junk } = locksOf(s, p.list.reduce((m, t, i) => (t.fractured ? m | bit(i) : m), 0));
  if (held || wanted !== 0 || junk) return 'already-fractured';
  const on = lockable(s, p.list);
  if (orb && on.present.length + on.blocked.length + on.jp + on.js < FRACTURE_MIN_MODS) return 'needs-four';
  if (a.currency === 'forgemark' && a.fracture && on.present.length === 0) return 'nothing-to-lock';
  return ceiling === undefined && !leftOut ? 'could-ruin-it' : 'no-effect';
}
