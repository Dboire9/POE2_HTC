// Where one weighted roll lands (an Exalt, the add half of a Chaos, a Transmute…), before it is written onto an item.
//
// IT IS WORKED OUT ONCE FOR ALL THE STATES ALIKE IN WHAT IT READS: which positions are taken (filled or blocked, it does
// not matter which), how much junk is beside them, and which sides have room. What a Fracturing Orb or a Forgemark locked
// is not in that list, so every forged class shares the unforged item's rolls (`ActionSpaceParams.rolls`). Adding the
// pools up again for every state was a third of the time a six-modifier craft took to build (validation.md, "Building
// the biggest crafts").

import type { ItemBase, Mod, PatchData } from '../../engine/src/types.ts';
import { excluded, modTierWeight, poolTotalWeight } from '../../engine/src/pool.ts';
import type { CatalystTag } from './markovCatalyst.ts';
import { catalystWeights } from './markovCatalyst.ts';
import type { JunkRoll } from './markovJunk.ts';
import type { McTarget } from './markovState.ts';
import { anyWeightOf, has, occupiedFamilies, representative, succWeightOf } from './markovState.ts';

/** One place a roll can land: position `i` at its tier or below it, or junk on a side (`i` is -1). */
export interface Landing {
  readonly as: 'present' | 'blocked' | 'prefix' | 'suffix';
  readonly i: number;
  readonly p: number;
}

export interface Roll {
  /** The positions whose family is on the item, at their tier or below it. */
  readonly taken: number;
  /** Junk on each side, fractured junk included. */
  readonly junk: { readonly prefix: number; readonly suffix: number };
  /** The side whose junk includes what a bone landed. */
  readonly carved: 'prefix' | 'suffix' | undefined;
  /** The item is cleaned and rolled again rather than replaced (`JunkRoll.looped`). */
  readonly looped: boolean;
  /** It is the add of a Chaos Orb (`JunkRoll.refill`). */
  readonly refill: boolean;
  /** The level floor of the currency. */
  readonly floor: number;
  /** The sides it may land on: they have room, and no omen rules them out. */
  readonly open: { readonly prefix: boolean; readonly suffix: boolean };
  /** The catalyst whose tag is made likelier (markovCatalyst.ts). */
  readonly catalyst: CatalystTag | undefined;
}

/** Where a roll lands; empty where nothing can. Shared between states: never write to it. */
export type Rolls = (roll: Roll) => readonly Landing[];

const NO_EXTRA = { succ: 0, any: 0 } as const;

export function createRolls({ data, pools, level, list, sameSide, junkTakesOut, catalysts }: {
  readonly data: PatchData;
  readonly pools: ItemBase['pools'];
  readonly level: number;
  readonly list: readonly McTarget[];
  /** Each position's same-side family siblings, which land it blocked (markovSiblings.ts). */
  readonly sameSide: readonly (readonly Mod[])[];
  /** What the junk on a side takes out of the pool, on average (markovJunk.ts); undefined leaves it all in. */
  readonly junkTakesOut: ((roll: JunkRoll) => number) | undefined;
  readonly catalysts: { readonly tags: readonly CatalystTag[]; readonly times: number } | undefined;
}): Rolls {
  const n = list.length;
  const boosts = new Map((catalysts?.tags ?? []).map((tag) => [tag, catalystWeights(data, level, tag, catalysts!.times)]));
  // Only mods in the NORMAL pool can be rolled. A desecrated target carries its own tier weight, but it is absent from
  // poolTotalWeight's denominator, so counting it would let an Exalt conjure one.
  const rollable = (t: McTarget): boolean => representative(t).source === 'normal';

  const workOut = ({ taken, junk, carved, looped, refill, floor, open, catalyst }: Roll): Landing[] => {
    const boost = catalyst === undefined ? undefined : boosts.get(catalyst);
    const occ = occupiedFamilies(taken, 0, list);
    // What each free position draws: filling it, landing in its family at any tier, and its siblings (`sib`), which an
    // Exalt can roll even where the position itself is desecrated or essence-only — and they block it all the same.
    const draws: { i: number; type: 'prefix' | 'suffix'; succ: number; any: number; sib: number }[] = [];
    // What the positions could draw on each side. The rest of the side is junk — which, with `junkTakesOut`, the junk
    // already on the item has made smaller.
    const positionWeight = { prefix: 0, suffix: 0 };
    const positionExtra = { prefix: 0, suffix: 0 };
    for (let i = 0; i < n; i++) {
      if (has(taken, i)) continue; // family already occupied
      const t = list[i]!;
      if (excluded(representative(t), occ)) continue;
      const can = rollable(t);
      const any = can ? anyWeightOf(t, floor, level) : 0;
      let sib = 0;
      for (const m of sameSide[i] ?? []) if (m.source === 'normal') sib += modTierWeight(m, floor, level);
      const more = boost && can ? boost.extraOf(t, floor) : NO_EXTRA;
      const sibExtra = boost?.extraOfSiblings(sameSide[i], floor) ?? 0;
      positionWeight[t.type] += any + sib;
      positionExtra[t.type] += more.any + sibExtra;
      draws.push({ i, type: t.type, succ: (can ? succWeightOf(t, floor, level) : 0) + more.succ, any: any + more.any, sib: sib + sibExtra });
    }
    const ids = { prefix: pools.normal.prefixes, suffix: pools.normal.suffixes };
    const whole = (sd: 'prefix' | 'suffix'): number => (open[sd] ? poolTotalWeight(data, ids[sd], floor, level, occ) : 0);
    // Never below what the positions draw on: the correction only ever shrinks the junk share.
    const withoutJunk = (sd: 'prefix' | 'suffix', total: number, other: number): number => {
      if (!junkTakesOut || junk[sd] === 0 || total === 0) return total;
      const loose = Math.max(0, total - positionWeight[sd]);
      return total - Math.min(loose, junkTakesOut({ side: sd, floor, held: junk[sd], carved: carved === sd, grand: total + other, looped, refill }));
    };
    const wholeSuffix = whole('suffix');
    const wholePrefix = whole('prefix');
    const plainPrefix = withoutJunk('prefix', wholePrefix, wholeSuffix);
    const plainSuffix = withoutJunk('suffix', wholeSuffix, plainPrefix);
    // With a catalyst: the junk on the item has taken out the same SHARE of the tagged junk as of the rest.
    const lifted = (sd: 'prefix' | 'suffix', total: number, full: number): number => {
      if (!boost || full === 0) return total;
      const loose = full - positionWeight[sd];
      const left = loose > 0 ? (total - positionWeight[sd]) / loose : 1;
      const extra = boost.extraOfPool(ids[sd], floor, occ);
      return total + positionExtra[sd] + Math.max(0, extra - positionExtra[sd]) * left;
    };
    const total = { prefix: lifted('prefix', plainPrefix, wholePrefix), suffix: lifted('suffix', plainSuffix, wholeSuffix) };
    const grand = total.prefix + total.suffix;
    const out: Landing[] = [];
    if (grand <= 0) return out;
    const claimed = { prefix: 0, suffix: 0 }; // the non-junk share of each side
    for (const { i, type, succ, any, sib } of draws) {
      if (!open[type]) continue;
      if (succ > 0) out.push({ as: 'present', i, p: succ / grand });
      const below = any - succ + sib;
      if (below > 0) out.push({ as: 'blocked', i, p: below / grand });
      claimed[type] += any + sib;
    }
    // Everything else it can land on is foreign junk on its side: a family no position is in.
    for (const sd of ['prefix', 'suffix'] as const) {
      const loose = Math.max(0, total[sd] - claimed[sd]);
      if (loose > 0) out.push({ as: sd, i: -1, p: loose / grand });
    }
    return out;
  };

  const known = new Map<string, Map<number, readonly Landing[]>>();
  return (roll) => {
    const { taken, junk, carved, looped, refill, floor, open, catalyst } = roll;
    const kind = `${floor}|${catalyst ?? ''}|${refill}`;
    let same = known.get(kind);
    if (same === undefined) known.set(kind, same = new Map<number, readonly Landing[]>());
    // A side holds at most seven mods here, so a count fits three bits. `taken` is multiplied: a shift would overflow.
    const id = taken * 2048 + (junk.prefix << 8) + (junk.suffix << 5) + ((carved === undefined ? 0 : carved === 'prefix' ? 1 : 2) << 3)
      + (looped ? 4 : 0) + (open.prefix ? 2 : 0) + (open.suffix ? 1 : 0);
    let landings = same.get(id);
    if (landings === undefined) same.set(id, landings = workOut(roll));
    return landings;
  };
}
