// The true-cost solve's FORGEMARK move (Conquerors of Wraeclast reforging): mark mods, then reveal every
// mark at once into FRACTURED mods drawn from the item's normal pool. The rules are in
// docs/engineering-notes.md ("Game mechanics: Forgemarks"); the engine's exact odds are
// `forgemarkProbability`. This file adds the move to the lattice without touching any craft it cannot reach.
//
// HOW A FORGED ITEM IS MODELLED. A reveal fractures what it lands, and nothing removes a fractured mod, so
// the item afterwards is a different craft: some positions present for good (`fp`), some slots held by
// fractured junk (`fjp` / `fjs`). Each such shape — a `ForgeTag` — gets its own copy of the action space,
// built with those positions marked `fractured` (every removal already skips one), the side caps less the
// fractured junk, and an encoder that spells the tag onto every successor. A held fractured mod has always
// been modelled that way, once per solve (`resolveProblem`); here it is once per tag a reveal can reach.
// No forged state offers a Forgemark: an item with a fractured mod takes none.
//
// PRUNINGS (the maintainer's v1 rulings, 2026-12-19, to measure later):
//   • marking and revealing is ONE move — nothing is crafted between the two;
//   • present targets are never marked — only junk and blocked positions;
//   • one grade per move, and at most `FORGEMARK_MAX_MARKS` marks — but TWO junk marks on one side where the
//     essence-cycle loop can follow (`loopSides`): two fractured junk mods on a side are what sets it up.
// A marked mod's family goes back into the reveal's draw — the game's rule (the maintainer's, 2026-12-21,
// reversing 2026-12-19), so a marked junk mod or blocked position needs no special case.
// APPROXIMATION: fractured junk keeps no family out of later rolls — the lattice does not know which family
// it is, the same blindness as every junk mod (`junkFamilies`).
//
// THE DESECRATED MODIFIER takes a mark too (the maintainer, 2026-12-24, reversing 2026-12-19): it leaves with its
// mark, so the item can take a bone again. Which junk mod is marked then matters, so it is a move of its own
// (`markFlagged`) beside marking an ordinary one.
//
// A FRACTURING ORB BETWEEN THE MARKS AND THE REVEAL (2026-12-30; two players' videos). An item with a fractured modifier
// takes no Forgemark, so an orb used first ends the reforging; used on a MARKED item it does not. The orb picks among every modifier
// a bone did not place, the marked ones included (a mark "behaves like a normal modifier before it is reforged", the maintainer,
// 2026-12-28), and the reveal then fractures the marked ones as ever: up to three locked at once, one of them wanted. One move,
// `fracture` on the action (`markedOrb`), and like the reveal alone it crafts nothing in between.
// Two marks at most (`MARKED_ORB_MAX_MARKS`): a third moved no cost.
//
// THE BRICK RULE (the maintainer's, 2026-12-19). A reveal that lands a target BELOW its tier fractures it
// there for good — no route finishes the craft. Where the craft can be begun again (from white, or a
// rebuyable item) that outcome is a `BRICK` state whose one move is to start over; where it cannot (a held
// item), a reveal with any chance of it is not offered at all.

import type { ForgemarkMaterial, PatchData } from '../../engine/src/types.ts';
import type { SideLimits } from '../../engine/src/item.ts';
import { FORGEMARK_FLOOR } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { stepIsPriced } from './cost.ts';
import type { ActionDef, ActionSpaceParams, ExaltStrength, McAction } from './markovActions.ts';
import { actionCostOf, allowsAction, createActionSpace, pricedStepOf } from './markovActions.ts';
import { FRACTURE_MIN_MODS, lockable } from './markovFracture.ts';
import type { Dist, ForgeTag, McState, McTarget, SideIndex, StateKey } from './markovState.ts';
import {
  BRICK_KEY, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, addTo, bit, decodeState, encodeState, flaggedTarget, forgedKey,
  has, popcount, representative,
} from './markovState.ts';

/** At most this many marks per move: a pruning, not a rule (the game takes any number). See `loopSides`. */
export const FORGEMARK_MAX_MARKS = 1;

/** …and at most this many where a Fracturing Orb follows them, on any side: three cost the same on seven crafts (2026-12-30). */
export const MARKED_ORB_MAX_MARKS = 2;

/**
 * The sides where ONE move may mark two junk mods: where the essence-cycle loop can follow (markovActions.ts
 * `removerOutcomes`). Two fractured junk mods leave the side one loose slot, which a bone, an Alloy and a
 * Necromancy bone then cycle through — so it needs a remover for the side, a target there to hunt, and two
 * free slots there for the junk to stay in on the finished item. Everywhere else two marks moved no cost and
 * took about twice the time (docs/validation.md, 2026-12-20 and 2026-12-21).
 */
export function loopSides(
  remover: ActionSpaceParams['remover'], fullSideRules: boolean | undefined,
  spare: { readonly prefixes: number; readonly suffixes: number }, list: readonly McTarget[],
): { readonly prefix: boolean; readonly suffix: boolean } {
  const on = (sd: 'prefix' | 'suffix', free: number): boolean =>
    fullSideRules !== false && remover?.mods[sd] !== undefined && free >= 2 && list.some((t) => t.type === sd);
  return { prefix: on('prefix', spare.prefixes), suffix: on('suffix', spare.suffixes) };
}

/** The grades and the flat price key each is sold under (`pricesForBase` fills them from the base's material). */
export const FORGEMARK_GRADES: readonly { readonly strength: ExaltStrength; readonly key: string }[] = [
  { strength: 'base', key: 'forgemark' },
  { strength: 'greater', key: 'forgemark_greater' },
  { strength: 'perfect', key: 'forgemark_perfect' },
];

/** No mark on what a bone placed. */
const NO_BONE = { prefix: 0, suffix: 0 } as const;

type ForgemarkAction = Extract<McAction, { readonly currency: 'forgemark' }>;

export interface ForgemarkParams extends ActionSpaceParams {
  readonly data: PatchData;
  readonly prices: Prices;
  readonly policy?: CurrencyPolicy;
  readonly list: readonly McTarget[];
  readonly side: SideIndex;
  readonly limits: SideLimits & { readonly crafted?: number };
  /** The base's Forgemark material — named on each move, never priced from (`pricesForBase` does that). */
  readonly material: ForgemarkMaterial;
  /** Grades the sheet prices and the player has (`forgemarkGrades` in markovProblem.ts). */
  readonly grades: readonly ExaltStrength[];
  /** Sides where a move may mark two junk mods (`loopSides`). */
  readonly twoMarks: { readonly prefix: boolean; readonly suffix: boolean };
  /** Sides where junk locked in leaves no finished item: a reveal with any chance of it is not offered (`stranded`, markovLattice.ts). */
  readonly noJunkOn?: { readonly prefix: boolean; readonly suffix: boolean };
  /** A Fracturing Orb may be used on the marked item where the whole move costs less than this (`lockCeiling`). Absent ⇒ never. */
  readonly orbBelow?: number;
}

/** One forged class: its action space and what finishing in it takes. */
export interface ForgedClass {
  readonly tag: ForgeTag;
  readonly actionsOf: (s: McState) => ActionDef[];
  readonly limits: SideLimits & { readonly crafted?: number };
}

export function createForgemark(params: ForgemarkParams): {
  forgemarkActions: (s: McState) => ActionDef[];
  classOf: (tag: ForgeTag) => ForgedClass;
} {
  const { list, side, limits, twoMarks, grades, material, prices, policy, restart, orbBelow, noJunkOn, ...rest } = params;
  const n = list.length;
  // The reveal's draw is an Exalt's add, both sides, at the grade's floor — named raw, so the result can
  // be read back position by position. The canonicalising encoder may swap interchangeable positions,
  // and a forged class spells every state raw (its fractured positions are no longer interchangeable).
  // `restart` goes with it, though no move here uses it: without one, junk reads as what a held item's clean-up leaves
  // (`looped`), and every reveal from white did until 2026-12-31.
  const raw = createActionSpace({ ...rest, list, side, limits, prices, ...(policy ? { policy } : {}), ...(restart ? { restart } : {}), encode: encodeState });

  /** Blocked positions an ordinary roll occupies: a mark may take any. The bone-placed one is `markFlagged`'s. */
  const markableBlocked = (s: McState): number[] => {
    const out: number[] = [];
    const flaggedIdx = flaggedTarget(s.flagged);
    for (let i = 0; i < n; i++) {
      if (!has(s.blocked, i) || i === flaggedIdx) continue;
      if (representative(list[i]!).source !== 'normal') continue;
      out.push(i);
    }
    return out;
  };

  /**
   * Where revealing `a` junk prefixes, `b` junk suffixes and the blocked positions `marks` lands, at `floor`:
   * forged keys, and the BRICK mass. `bone`: how many of those junk marks are the bone's own modifier. Null when the reveal cannot place every mark, or may lock junk where `noJunkOn` says not to.
   */
  const reveal = (s: McState, a: number, b: number, marks: number, floor: number, bone: { readonly prefix: number; readonly suffix: number } = NO_BONE): { dist: Dist; brick: number } | null => {
    const k = a + b + popcount(marks);
    const pre: McState = { ...s, blocked: s.blocked & ~marks, jp: s.jp - a, js: s.js - b };
    let frontier: Dist = new Map([[encodeState(pre.present, pre.blocked, pre.jp, pre.js, pre.flagged, pre.rarity), 1]]);
    let brick = 0;
    for (let draw = 0; draw < k; draw++) {
      const next: Dist = new Map();
      for (const [key, p] of frontier) {
        const st = decodeState(key);
        // A marked position's family CAN come back (ruling 2026-12-21): it left the item with its mark, so
        // the draw is the plain add from the state without it — landing it at its tier is a hit, below a brick.
        const kept: [StateKey, McState, number][] = [];
        let mass = 0;
        for (const [toKey, q] of raw.addOutcomes(st, floor, {
          prefix: { marked: a - bone.prefix, landed: st.jp - pre.jp }, suffix: { marked: b - bone.suffix, landed: st.js - pre.js },
        })) {
          const to = decodeState(toKey);
          if ((noJunkOn?.prefix && to.jp > st.jp) || (noJunkOn?.suffix && to.js > st.js)) return null;
          kept.push([toKey, to, q]);
          mass += q;
        }
        if (mass <= 0) return null;
        for (const [toKey, to, q] of kept) {
          const pq = p * q / mass;
          if ((to.blocked & ~st.blocked) !== 0) brick += pq; // a position fractured below its tier, or blocked
          else addTo(next, toKey, pq);
        }
      }
      frontier = next;
    }
    const dist: Dist = new Map();
    for (const [key, p] of frontier) {
      const f = decodeState(key);
      const tag: ForgeTag = { fp: f.present & ~s.present, fjp: f.jp - pre.jp, fjs: f.js - pre.js };
      addTo(dist, forgedKey(encodeState(f.present, pre.blocked, pre.jp, pre.js, s.flagged, 'rare'), tag), p);
    }
    return { dist, brick };
  };

  const forgemarkActions = (s: McState): ActionDef[] => {
    // Rares only: the game marks a Magic item too, but no such mark was worth its price (validation.md, 2026-12-26).
    if (s.rarity !== 'rare' || s.forge !== undefined || grades.length === 0) return [];
    // Fractured already, by the essence that placed it (`Mod.fractures`): the item takes no Forgemark.
    if (list.some((t, i) => t.fractured && has(s.present, i))) return [];
    const acts = [...marking(s, false), ...(orbBelow === undefined ? [] : markedOrb(s, orbBelow))];
    const i = flaggedTarget(s.flagged);
    // What the bone placed: junk, or a wanted mod below its tier. A wanted one at its tier is never marked.
    if (s.flagged === FLAG_JUNK_PREFIX || s.flagged === FLAG_JUNK_SUFFIX || (i >= 0 && has(s.blocked, i))) {
      acts.push(...marking(s, true));
    }
    return acts;
  };

  /** Every mark-and-reveal from `s`: with the bone-placed mod among the marks (`flagged`), or never touching it. */
  const marking = (s: McState, flagged: boolean): ActionDef[] => {
    const flagJp = s.flagged === FLAG_JUNK_PREFIX ? 1 : 0;
    const flagJs = s.flagged === FLAG_JUNK_SUFFIX ? 1 : 0;
    const flagIdx = flagged && !flagJp && !flagJs ? flaggedTarget(s.flagged) : -1;
    const [minA, minB] = flagged ? [flagJp, flagJs] : [0, 0];
    const [maxA, maxB] = flagged ? [s.jp, s.js] : [s.jp - flagJp, s.js - flagJs];
    const blocked = markableBlocked(s);
    const from: McState = flagged ? { ...s, flagged: FLAG_NONE } : s;
    const acts: ActionDef[] = [];
    for (let m = 0; m < 1 << blocked.length; m++) {
      let marks = flagIdx >= 0 ? bit(flagIdx) : 0;
      blocked.forEach((i, j) => { if (m & (1 << j)) marks |= bit(i); });
      const nb = popcount(marks);
      for (let a = minA; a <= maxA; a++) {
        for (let b = minB; b <= maxB; b++) {
          const k = a + b + nb;
          const pair = nb === 0 && ((twoMarks.prefix && a === 2 && b === 0) || (twoMarks.suffix && a === 0 && b === 2));
          if (k < 1 || (k > FORGEMARK_MAX_MARKS && !pair)) continue;
          for (const strength of grades) {
            const action: ForgemarkAction = {
              currency: 'forgemark', strength, markJp: a, markJs: b, markBlocked: marks, material, ...(flagged ? { markFlagged: true } : {}),
            };
            if (!allowsAction(policy, action) || !stepIsPriced(prices, pricedStepOf(action))) continue;
            const r = reveal(from, a, b, marks, FORGEMARK_FLOOR[strength], { prefix: minA, suffix: minB });
            if (!r || r.dist.size + (r.brick > 0 ? 1 : 0) === 0) continue;
            if (r.brick > 0) {
              if (!restart) continue; // the brick rule: never risk fracturing a target below its tier
              addTo(r.dist, BRICK_KEY, r.brick);
            }
            acts.push({ action, cost: actionCostOf(prices, action), dist: r.dist });
          }
        }
      }
    }
    return acts;
  };

  /**
   * Mark, use a Fracturing Orb, reveal. The orb locks one of the modifiers no bone placed, evenly, and needs four of them. On a
   * wanted one it is kept for good; on a marked one nothing changes, since that one is revealed locked anyway; on unwanted junk
   * it stays; on what blocks a wanted one the attempt is over. The reveal's draw is the same in every case: a lock moves no slot
   * and no family.
   */
  const markedOrb = (s: McState, below: number): ActionDef[] => {
    const { present, blocked, jp, js } = lockable(s, list);
    const open = present.length + blocked.length + jp + js;
    // With nothing wanted to lock, the orb only adds a price to what the marks do alone.
    if (open < FRACTURE_MIN_MODS || present.length === 0) return [];
    const mayMark = markableBlocked(s);
    const acts: ActionDef[] = [];
    for (let m = 0; m < 1 << mayMark.length; m++) {
      const marks = mayMark.reduce((mask, i, j) => (m & (1 << j) ? mask | bit(i) : mask), 0);
      const inTheWay = blocked.length - popcount(marks);
      if (inTheWay > 0 && !restart) continue;
      for (let a = 0; a <= jp; a++) {
        for (let b = 0; b <= js; b++) {
          const k = a + b + popcount(marks);
          if (k < 1 || k > MARKED_ORB_MAX_MARKS) continue;
          for (const strength of grades) {
            const action: ForgemarkAction = {
              currency: 'forgemark', strength, markJp: a, markJs: b, markBlocked: marks, material, fracture: true,
            };
            if (!allowsAction(policy, action) || !stepIsPriced(prices, pricedStepOf(action))) continue;
            const cost = actionCostOf(prices, action);
            if (cost >= below) continue;
            const r = reveal(s, a, b, marks, FORGEMARK_FLOOR[strength]);
            if (!r || (r.brick > 0 && !restart)) continue;
            const dist: Dist = new Map();
            const locking = (p: number, fp: number, onP: number, onS: number): void => {
              if (p <= 0) return;
              for (const [key, q] of r.dist) {
                const t = decodeState(key);
                const tag = t.forge!;
                addTo(dist, forgedKey(encodeState(t.present, t.blocked, t.jp - onP, t.js - onS, t.flagged, 'rare'),
                  { fp: tag.fp | fp, fjp: tag.fjp + onP, fjs: tag.fjs + onS }), p * q);
              }
              if (r.brick > 0) addTo(dist, BRICK_KEY, p * r.brick);
            };
            for (const i of present) locking(1 / open, bit(i), 0, 0);
            locking((jp - a) / open, 0, 1, 0);
            locking((js - b) / open, 0, 0, 1);
            locking(k / open, 0, 0, 0);
            if (inTheWay > 0) addTo(dist, BRICK_KEY, inTheWay / open);
            acts.push({ action, cost, dist });
          }
        }
      }
    }
    return acts;
  };

  const classes = new Map<string, ForgedClass>();
  const classOf = (tag: ForgeTag): ForgedClass => {
    const id = `${tag.fp}.${tag.fjp}.${tag.fjs}`;
    const known = classes.get(id);
    if (known) return known;
    const classLimits = { ...limits, prefixes: limits.prefixes - tag.fjp, suffixes: limits.suffixes - tag.fjs };
    const { actionsOf } = createActionSpace({
      ...params,
      list: list.map((t, i) => (has(tag.fp, i) ? { ...t, fractured: true } : t)),
      limits: classLimits,
      fixedJunk: { prefix: tag.fjp, suffix: tag.fjs },
      encode: (present, blocked, jp, js, flagged, rarity) =>
        forgedKey(encodeState(present, blocked, jp, js, flagged, rarity), tag),
    });
    const made: ForgedClass = { tag, actionsOf, limits: classLimits };
    classes.set(id, made);
    return made;
  };

  return { forgemarkActions, classOf };
}
