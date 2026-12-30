// WHICH unwanted modifier is on the item — the average that stands in for what the lattice does not record.
//
// The lattice counts unwanted ("junk") modifiers per side, never which ones. The game takes the family of
// each one on the item out of the next roll, so a roll's odds need to know. `createJunk` answers with an
// average over the families the junk could be (TODO 23, TODO 41, and the held-item loop of 2026-12-24).

import type { ItemBase, PatchData } from '../../engine/src/types.ts';
import { carvedCounts } from '../../engine/src/bone.ts';
import { familiesOf, modTierWeight } from '../../engine/src/pool.ts';
import { carvedInReach } from '../../engine/src/probability.ts';

/** A junk family: what it weighs in an ordinary roll, and how often the junk is one of it. */
interface JunkFamily { readonly families: readonly string[]; rolls: number; drawn: number }

/** Which families a side's junk holds, and how likely that is. */
export interface JunkHeld { readonly families: ReadonlySet<string>; readonly share: number }

export interface Junk {
  /** The weight to take out of a roll's pool: see `createJunk`. */
  readonly takesOut: (roll: JunkRoll) => number;
  /** Everything `held` junk modifiers can be, for a roll one average weight cannot stand for (a bone's three offers). */
  readonly holds: (side: 'prefix' | 'suffix', floor: number, held: number, looped: boolean) => readonly JunkHeld[];
}

export interface JunkRoll {
  readonly side: 'prefix' | 'suffix';
  /** The level floor of the roll whose odds are asked. */
  readonly floor: number;
  /** How many junk modifiers the side holds. */
  readonly held: number;
  /** One of them is what a bone landed. */
  readonly carved: boolean;
  /** The whole pool the roll draws from, both sides, before this junk is taken out. */
  readonly grand: number;
  /** The item is cleaned and rolled again rather than replaced: see `createJunk`. */
  readonly looped: boolean;
  /** A Chaos Orb's add, onto what its removal left: see `createJunk`. */
  readonly refill: boolean;
  /** A catalysed Exalt: modifiers with this tag are that many times likelier in the roll (`grand` counts them so). */
  readonly boost?: { readonly tag: string; readonly times: number };
}

/**
 * What the junk on a side takes out of a roll's pool. No two junk modifiers share a family, and the odds
 * divide by what is LEFT, so what is averaged is 1 / left: the answer is the weight whose removal gives
 * those average odds. Averaging the weight itself always read the roll as slightly worse than it is
 * (2026-12-22).
 *
 * WHICH families the junk is depends on how it got there.
 *
 * FRESH junk landed one roll after the other, each drawn in proportion to its family's weight. That is an
 * item that can be started over on: a bad one is thrown away, not cleaned.
 *
 * LOOPED junk is what is left of an item that cannot be replaced. It is rolled until a second unwanted
 * modifier lands, one of the two is removed at random, and it is rolled again. The two are never of one
 * family, so a heavy family is at most half of every pair, and what is left after a removal is it less often
 * than a fresh roll would be. With weights w of total W, rolling at one and removing at two settles exactly on
 * w_a·(W − w_a) for the one left and w_a·w_b for the pair (each step balances its reverse, so nothing drifts).
 * Read as fresh, a Wand whose Increased Mana is 62% of its unwanted weight was priced 8% under what it costs
 * to play: it holds Increased Mana 42% of the time, and the loop says 40%.
 *
 * A Chaos Orb on such an item removes and adds in one go, so the number held never moves. Orb after orb, the families
 * settle on the product of their weights (each step balances its reverse again), and what a removal LEFT for the new one to
 * land beside is that product times the weight still outside it (`rest`): the `refill` case.
 *
 * `boost`: a catalysed Exalt rolls its tag at several times the weight, so a tagged family on the item takes that much more out.
 * What the junk IS stays at the plain weights: nothing records that a catalyst put it there. Until 2026-12-30 the plain average was
 * scaled up instead, and an Amulet that rolls % Mana with catalysts over and over was shown 6% over what it costs to play.
 *
 * `carved`: one of the `held` is what a bone landed, one of its three offers (bone.ts): a desecrated one as often as
 * those are offered, each as likely as the next, an ordinary one by its weight at the BONE's levels (2026-12-27: at the next
 * orb's, a Perfect Exalt read what a bone left on a Staff as Increased Mana far more often than it was, and the craft 5% low). A desecrated family takes nothing out of an ordinary roll unless the normal pool has
 * it too. Read as ordinary junk, a bone's miss made the next Exalt look better than it is, and the bone and
 * Omen of Light loop read 9% low (TODO 41). It is always read as fresh: the Omen of Light removes that one by
 * name.
 */
export function createJunk(
  data: PatchData, pools: ItemBase['pools'], level: number, positionFamilies: ReadonlySet<string>,
): Junk {
  const junkPools = new Map<string, readonly JunkFamily[]>();
  const familiesOn = (sd: 'prefix' | 'suffix', floor: number, carved: boolean, boost?: JunkRoll['boost']): readonly JunkFamily[] => {
    const key = `${sd}:${floor}:${carved}:${boost?.tag ?? ''}`;
    const cached = junkPools.get(key);
    if (cached !== undefined) return cached;
    const byFamily = new Map<string, JunkFamily>();
    const read = (ids: readonly string[], ordinary: boolean): void => {
      for (const id of ids) {
        const mod = data.mods.get(id);
        if (!mod) continue;
        const fams = [...familiesOf(mod)];
        if (fams.some((f) => positionFamilies.has(f))) continue;
        const w = modTierWeight(mod, floor, level);
        if (w <= 0) continue;
        // What a bone landed came at a bone's odds, whatever orb rolls next. A plain bone's: an ancient one's low levels are out.
        const landed = carved && ordinary ? modTierWeight(mod, 0, level) : w;
        const k = fams.sort().join('|');
        const fam = byFamily.get(k) ?? { families: fams, rolls: 0, drawn: 0 };
        if (ordinary) fam.rolls += boost !== undefined && mod.tags.includes(boost.tag) ? w * boost.times : w;
        fam.drawn += ordinary ? landed : 1;
        byFamily.set(k, fam);
      }
    };
    // The normal pool first, so an index names the same family in both lists.
    read(sd === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes, true);
    if (carved) {
      // Of three offers, how many are desecrated on average; the ordinary ones share the rest by weight.
      const ids = (sd === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes)
        .filter((id) => { const m = data.mods.get(id); return m !== undefined && carvedInReach(m, level); });
      const desecrated = carvedCounts(ids.length).reduce((n, p, k) => n + p * k, 0);
      const ordinary = [...byFamily.values()].reduce((s, f) => s + f.drawn, 0);
      if (ordinary > 0) for (const f of byFamily.values()) f.drawn *= (3 - desecrated) / ordinary;
      const before = new Map([...byFamily].map(([k, f]) => [k, f.drawn]));
      read(ids, false);
      const added = [...byFamily].reduce((s, [k, f]) => s + f.drawn - (before.get(k) ?? 0), 0);
      if (added > 0) for (const [k, f] of byFamily) f.drawn = (before.get(k) ?? 0) + ((f.drawn - (before.get(k) ?? 0)) * desecrated) / added;
    }
    const families = [...byFamily.values()];
    junkPools.set(key, families);
    return families;
  };

  const takenOut = new Map<string, number>();
  const takesOut = (roll: JunkRoll): number => {
    const { side, floor, held, carved, grand, boost } = roll;
    const looped = roll.looped && !carved;
    const refill = looped && roll.refill;
    const key = `${side}:${floor}:${held}:${carved}:${grand}:${looped}:${refill}:${boost?.tag ?? ''}`;
    const cached = takenOut.get(key);
    if (cached !== undefined) return cached;
    const ordinary = familiesOn(side, floor, false, boost);
    const first = carved ? familiesOn(side, floor, true, boost) : ordinary;
    let odds = 0;
    let seen = 0;
    const used: number[] = [];
    /** How often a looped item holds exactly the families in `used`, up to a constant. */
    const loopShare = (): number => {
      let share = 1;
      for (const i of used) share *= ordinary[i]!.drawn;
      if (used.length !== 1) return share;
      let others = 0;
      for (let i = 0; i < ordinary.length; i++) if (i !== used[0]) others += ordinary[i]!.drawn;
      return share * others;
    };
    const draw = (left: number, p: number, rest: number): void => {
      // Nothing left to draw on: this item offers no such roll, so it says nothing about the odds of one.
      if (rest <= 0) return;
      const pool = used.length === 0 ? first : ordinary;
      let sum = 0;
      if (left > 0) for (let i = 0; i < pool.length; i++) if (!used.includes(i)) sum += pool[i]!.drawn;
      if (left === 0 || sum <= 0) {
        const share = refill ? used.reduce((s, i) => s * ordinary[i]!.drawn, rest) : looped ? loopShare() : p;
        odds += share / rest;
        seen += share;
        return;
      }
      for (let i = 0; i < pool.length; i++) {
        if (used.includes(i)) continue;
        used.push(i);
        draw(left - 1, (p * pool[i]!.drawn) / sum, rest - pool[i]!.rolls);
        used.pop();
      }
    };
    draw(held, 1, grand);
    // Nothing averaged: the side has a single junk family, all of it on the item. The caller caps this at the
    // side's junk, which is that family.
    const out = odds > 0 ? grand - seen / odds : grand;
    takenOut.set(key, out);
    return out;
  };

  const holds = (side: 'prefix' | 'suffix', floor: number, held: number, looped: boolean): readonly JunkHeld[] => {
    const families = familiesOn(side, floor, false);
    const n = Math.min(held, families.length);
    const all = families.reduce((s, f) => s + f.drawn, 0);
    const found: { families: ReadonlySet<string>; share: number }[] = [];
    const pick = (from: number, on: readonly JunkFamily[]): void => {
      if (on.length < n) { for (let i = from; i < families.length; i++) pick(i + 1, [...on, families[i]!]); return; }
      // Fresh: drawn one after the other, in any order. Looped: what the clean-up settles on (see above).
      const drawn = (rest: readonly JunkFamily[], left: number): number => (rest.length === 0 ? 1
        : rest.reduce((s, f) => s + (f.drawn / left) * drawn(rest.filter((g) => g !== f), left - f.drawn), 0));
      const share = !looped ? drawn(on, all) : on.reduce((s, f) => s * f.drawn, on.length === 1 ? all - on[0]!.drawn : 1);
      found.push({ families: new Set(on.flatMap((f) => f.families)), share });
    };
    pick(0, []);
    const sum = found.reduce((s, h) => s + h.share, 0);
    // One family alone on a looped side: it is all the junk there can be.
    return found.map((h) => ({ families: h.families, share: sum > 0 ? h.share / sum : 1 / found.length }));
  };
  return { takesOut, holds };
}
