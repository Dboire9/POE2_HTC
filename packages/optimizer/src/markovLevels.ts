// What the Omen of Whittling needs to know of an item, in as few states as possible (TODO 12b).
//
// The omen takes the modifier of the LOWEST LEVEL. A state that held every modifier's level would be one state for every
// item there is. But a plan only asks one thing of a level: is this modifier below the ones I want, among them, or above
// them? So levels are cut into BANDS at the levels of the wanted modifiers, and a state remembers the band each unwanted
// modifier is in (`SeenTag`). Between bands the omen's choice is then certain. Inside one it is not, and the plan is costed
// against the worst of what it could be (`offLowest`, and `doubts` in markovWhittled.ts): it can turn out cheaper than its
// cost, never dearer.
//
// Averaging instead fails, however little is averaged: what a whittle leaves on the item is what sits high, and a plan told
// to expect a fresh level each time counts on it going. With no levels at all it cost up to 279% more than promised
// (validation.md, 2026-11-22); averaged inside bands, up to 304% on an item there is only one of (2026-12-26).
// A wanted modifier's own band is remembered only where the tiers it is accepted at fall in several.

import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/types.ts';
import { familiesOf, floorFor } from '../../engine/src/pool.ts';
import { carvedInReach } from '../../engine/src/probability.ts';
import type { McState, McTarget, SeenTag, StateKey } from './markovState.ts';
import { bit, encodeState, flagAlloySide, flagJunkSide, flagTarget, flaggedTarget, has, markSideOf, occupiedFamilies, seenKey } from './markovState.ts';
import type { LevelDist } from './markovWhittling.ts';
import { levelDistOf, presentLevels } from './markovWhittling.ts';

/**
 * More bands tell more apart, so the cost comes out a little lower, and multiply the states. A fourth took 0.1% off a Dagger
 * and twice the time (validation.md, "The Omen of Whittling by level bands").
 */
export const MAX_BANDS = 3;
/** Counts per band are packed three bits each: a side holds at most seven modifiers. */
const COUNT = 8;

type Side = 'prefix' | 'suffix';

/** An item as this model sees it: the state, and the band of everything unwanted on it. */
export interface Banded {
  readonly present: number;
  readonly blocked: number;
  readonly flagged: number;
  readonly rarity: McState['rarity'];
  /** By position: the band of a blocked one or an obstacle, 0 elsewhere. */
  readonly at: readonly number[];
  /** Junk by band, the flagged one included. */
  readonly jp: readonly number[];
  readonly js: readonly number[];
  /** The band of the unwanted modifier a bone placed, where it is not read as a desecrated one (`BandInfo.carved`). */
  readonly boned?: number | undefined;
}

/**
 * What reading an item's bands takes, as plain data: it rides on the route table (`LocateInfo.bands`), so the plan can be
 * followed from a pasted item on the main thread, and a state's bands can be put in words.
 */
export interface BandInfo {
  /** Where the bands are cut: band `k` holds the levels from `cuts[k - 1]` up to `cuts[k]`. */
  readonly cuts: readonly number[];
  /** By position: whether the band of a PRESENT modifier is remembered. */
  readonly tracked: readonly boolean[];
  /** The band every desecrated modifier is in, by side: what a bone leaves unwanted is read there. Absent where it never offers one. */
  readonly carved: { readonly prefix?: number; readonly suffix?: number };
}

const total = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const bandIn = (cuts: readonly number[], lvl: number): number => { let k = 0; while (k < cuts.length && lvl >= cuts[k]!) k++; return k; };

/** Nothing unwanted on the item: nothing to remember, so the state is spelt without a tag. */
const plainIn = (info: BandInfo, x: Banded): boolean => x.blocked === 0 && total(x.jp) === 0 && total(x.js) === 0
  && !info.tracked.some((t, i) => t && has(x.present, i));

const tagIn = (info: BandInfo, x: Banded): SeenTag => {
  const K = info.cuts.length + 1;
  // The bone's in the last place, past those of the positions.
  let at = x.boned === undefined ? 0 : x.boned + 1;
  for (let i = x.at.length - 1; i >= 0; i--) at = at * K + x.at[i]!;
  const pack = (xs: readonly number[]): number => { let v = 0; for (let k = K - 1; k >= 1; k--) v = v * COUNT + xs[k]!; return v; };
  return { at, p: pack(x.jp), s: pack(x.js) };
};

/** Interchangeable positions in one order: `encoderFor`'s rule (markovSymmetry.ts), the bands travelling with their positions. */
export const canonBands = (x: Banded, classes: readonly (readonly number[])[]): Banded => {
  if (!classes.some((c) => c.length > 1)) return x;
  let { present, blocked, flagged } = x;
  const at = [...x.at];
  const marked = flaggedTarget(x.flagged);
  for (const cls of classes) {
    if (cls.length < 2) continue;
    const pres = cls.filter((i) => has(x.present, i)).sort((a, b) => x.at[a]! - x.at[b]! || (a === marked ? -1 : b === marked ? 1 : 0));
    const blk = cls.filter((i) => !has(x.present, i) && has(x.blocked, i)).sort((a, b) => x.at[a]! - x.at[b]! || (a === marked ? -1 : b === marked ? 1 : 0));
    for (const i of cls) { present &= ~bit(i); blocked &= ~bit(i); at[i] = 0; }
    let slot = 0;
    for (const i of pres) { const to = cls[slot++]!; present |= bit(to); at[to] = x.at[i]!; if (i === marked) flagged = flagTarget(to); }
    for (const i of blk) { const to = cls[slot++]!; blocked |= bit(to); at[to] = x.at[i]!; if (i === marked) flagged = flagTarget(to); }
  }
  return { ...x, present, blocked, flagged, at };
};

/** The band of each of a real item's modifiers, for the state the solve's own classifier made of it. Undefined: no state spells it. */
export function readBands(
  info: BandInfo, data: PatchData, s: McState, item: ItemState, idxOf: ReadonlyMap<string, number>, blocks: ReadonlyMap<string, number>,
): Banded | undefined {
  const at = info.tracked.map(() => 0);
  // An object, so the closure's write is visible below.
  const bone: { band?: number } = {};
  const place = (arr: ItemState['prefixes'], side: Side): number[] => {
    const into = [0, ...info.cuts.map(() => 0)];
    for (const p of arr) {
      const mod = data.mods.get(p.modId);
      const k = bandIn(info.cuts, mod?.tiers.find((t) => t.name === p.tierName)?.ilvl ?? mod?.tiers[0]?.ilvl ?? 0);
      const i = idxOf.get(p.modId) ?? blocks.get(p.modId);
      if (i !== undefined) { if (has(s.blocked, i) || info.tracked[i]) at[i] = k; continue; }
      if (p.fractured === true) continue;
      into[k]!++;
      if ((p.desecrated === true || mod?.source === 'desecrated') && s.flagged === flagJunkSide(side) && k !== info.carved[side]) bone.band = k;
    }
    return into;
  };
  const [jp, js] = [place(item.prefixes, 'prefix'), place(item.suffixes, 'suffix')];
  return total(jp) !== s.jp || total(js) !== s.js ? undefined
    : { present: s.present, blocked: s.blocked, flagged: s.flagged, rarity: s.rarity, at, jp, js, ...(bone.band === undefined ? {} : { boned: bone.band }) };
}

/** The name a plan that remembers bands gives a real item, or undefined where it needs none (or has none). */
export function bandedKey(
  info: BandInfo, classes: readonly (readonly number[])[], data: PatchData, s: McState, item: ItemState,
  idxOf: ReadonlyMap<string, number>, blocks: ReadonlyMap<string, number>,
): StateKey | undefined {
  if (s.forge) return undefined;
  const read = readBands(info, data, s, item, idxOf, blocks);
  if (!read || plainIn(info, read)) return undefined;
  const x = canonBands(read, classes);
  return seenKey(encodeState(x.present, x.blocked, s.jp, s.js, x.flagged, x.rarity), tagIn(info, x));
}

/** The levels a band holds, both ends included; an open end left out. */
export interface LevelRange {
  readonly count: number;
  readonly from?: number;
  readonly to?: number;
}

/** What a tagged state says of the levels on the item: junk by side, and each position's (undefined where not remembered). */
export function levelsOf(info: BandInfo, s: McState): { readonly prefix: LevelRange[]; readonly suffix: LevelRange[]; readonly at: (LevelRange | undefined)[] } | undefined {
  if (!s.seen) return undefined;
  const K = info.cuts.length + 1;
  const range = (k: number, count: number): LevelRange => ({ count, ...(k > 0 ? { from: info.cuts[k - 1]! } : {}), ...(k < K - 1 ? { to: info.cuts[k]! - 1 } : {}) });
  const side = (all: number, packed: number): LevelRange[] => {
    const counts = [0];
    for (let k = 1, v = packed; k < K; k++, v = Math.floor(v / COUNT)) counts.push(v % COUNT);
    counts[0] = all - total(counts);
    return counts.flatMap((c, k) => (c > 0 ? [range(k, c)] : []));
  };
  const at: (LevelRange | undefined)[] = [];
  for (let i = 0, v = s.seen.at; i < info.tracked.length; i++, v = Math.floor(v / K)) {
    at.push(has(s.blocked, i) || (info.tracked[i] && has(s.present, i)) ? range(v % K, 1) : undefined);
  }
  return { prefix: side(s.jp, s.seen.p), suffix: side(s.js, s.seen.s), at };
}

export interface LevelsContext {
  readonly data: PatchData;
  readonly level: number;
  readonly pools: ItemBase['pools'];
  readonly list: readonly McTarget[];
  readonly sameSide?: readonly (readonly Mod[])[];
  readonly forcedTier?: (i: number) => number | undefined;
  readonly maxBands?: number;
  /**
   * Unwanted modifiers no roll of this craft explains: the held item's own, and those a move forces (a remover's). A band's
   * levels are read off the rolls, and one of these can sit at a level of the band no roll gives.
   */
  readonly odd?: readonly { readonly on: number | Side; readonly level: number }[];
  /** What is on the held item, for the cuts (`cutsOf`). */
  readonly held?: Held;
}

/**
 * Where to cut: at the lowest level any wanted modifier is accepted at, always (below it nothing wanted is ever taken), then
 * at the highest levels a wanted modifier can sit at. Those are the ones a plan can put out of the omen's reach.
 *
 * `held`: a held item's own modifiers, fractured ones left out. Where one it should lose sits under all those it should keep,
 * the omen takes it for certain, and a cut between them is what says so. If no cut above does, the lowest level to keep
 * takes the place of the highest cut. Without it an Amulet's Cold Resistance (50) shared a band with the Critical Hit (72)
 * and Melee (75) it was to keep, and the plan annulled at random instead (2026-12-29).
 */
export function cutsOf(accepted: readonly LevelDist[], most: number, held?: Held): number[] {
  if (accepted.length === 0) return [];
  const floor = Math.min(...accepted.map((d) => d.levels[0]!));
  const rest = [...new Set(accepted.flatMap((d) => d.levels))].filter((c) => c !== floor).sort((x, y) => y - x);
  const cuts = [floor, ...rest.slice(0, Math.max(0, most - 2))].sort((x, y) => x - y);
  if (!held || held.keep.length === 0 || cuts.length < 2) return cuts;
  const lowest = Math.min(...held.keep);
  const hidden = held.lose.some((v) => v < lowest && bandIn(cuts, v) === bandIn(cuts, lowest));
  return hidden ? [...new Set([...cuts.slice(0, -1), lowest])].sort((x, y) => x - y) : cuts;
}

/** The levels of what a held item should keep, and of what it should lose. */
export interface Held {
  readonly keep: readonly number[];
  readonly lose: readonly number[];
}

/** One group of modifiers that can come off an item: how many, the levels they can have, and the item without one of them. */
export interface Removable { readonly side: Side; readonly count: number; readonly band: number; readonly dist: LevelDist; readonly left: Banded }

export function createLevels(ctx: LevelsContext) {
  const { data, level, pools, list } = ctx;
  const n = list.length;
  const accepted = list.map((t, i) => (t.obstacle || t.fractured ? undefined : presentLevels(t, level, ctx.forcedTier?.(i))));
  const cuts = cutsOf(accepted.filter((d) => d !== undefined), ctx.maxBands ?? MAX_BANDS, ctx.held);
  const K = cuts.length + 1;
  const bandOf = (lvl: number): number => bandIn(cuts, lvl);
  const targetBand = accepted.map((d) => (d ? bandOf(d.levels[0]!) : 0));
  /** Present, its band is worth remembering: an obstacle's, and a wanted modifier's accepted at levels in several bands. */
  const tracked = list.map((t, i) => t.obstacle === true || (accepted[i] !== undefined && bandOf(accepted[i].levels.at(-1)!) !== targetBand[i]));

  // ── Every rollable (level, weight) of a set of modifiers, at a currency's floor ──
  type Rollable = readonly { readonly mod: Mod; readonly from: number; readonly to: number }[];
  const pairs = (mods: Rollable, floor: number, boost?: { readonly tag: string; readonly times: number }): [number, number][] =>
    mods.flatMap(({ mod, from, to }) => {
      const min = floorFor(mod, floor, level);
      const times = boost && mod.tags.includes(boost.tag) ? boost.times : 1;
      return mod.tiers.slice(from, to).flatMap((t): [number, number][] => (t.ilvl <= level && t.ilvl >= min ? [[t.ilvl, t.weight * times]] : []));
    });
  const sharesOf = (d: LevelDist | undefined): readonly number[] => {
    const out = new Array<number>(K).fill(0);
    if (!d) { out[0] = 1; return out; }
    d.levels.forEach((v, j) => { out[bandOf(v)]! += d.probs[j]!; });
    return out;
  };
  const within = (d: LevelDist | undefined, k: number): LevelDist | undefined =>
    d && levelDistOf(d.levels.flatMap((v, j): [number, number][] => (bandOf(v) === k ? [[v, d.probs[j]!]] : [])));

  const mine = occupiedFamilies((1 << n) - 1, 0, list);
  const junkMods = (ids: readonly string[]): Rollable => ids.flatMap((id) => {
    const mod = data.mods.get(id);
    return !mod || familiesOf(mod).some((f) => mine.has(f)) ? [] : [{ mod, from: 0, to: mod.tiers.length }];
  });
  const junk = { prefix: junkMods(pools.normal.prefixes), suffix: junkMods(pools.normal.suffixes) };
  /** What blocks a position by a roll: one of its modifiers below the tier asked, or a sibling (an obstacle: any tier). */
  const blocking = list.map((t, i): Rollable => [
    ...t.mods.filter((m) => m.mod.source === 'normal').map((m) => ({ mod: m.mod, from: 0, to: m.minIndex })),
    ...(ctx.sameSide?.[i] ?? []).filter((m) => m.source === 'normal').map((mod) => ({ mod, from: 0, to: mod.tiers.length })),
  ]);
  const landing = list.map((t): Rollable => t.mods.map((m) => ({ mod: m.mod, from: m.minIndex, to: m.mod.tiers.length })));

  const shareCache = new Map<string, readonly number[]>();
  const shares = (id: string, mods: Rollable, floor: number, boost?: { readonly tag: string; readonly times: number }): readonly number[] => {
    const key = `${id}|${floor}|${boost?.tag ?? ''}`;
    let got = shareCache.get(key);
    if (!got) shareCache.set(key, got = sharesOf(levelDistOf(pairs(mods, floor, boost))));
    return got;
  };

  // At base strength, inside each band: how the omen's choice is averaged there.
  const bands = Array.from({ length: K }, (_, k) => k);
  const junkIn = { prefix: bands.map((k) => within(levelDistOf(pairs(junk.prefix, 0)), k)), suffix: bands.map((k) => within(levelDistOf(pairs(junk.suffix, 0)), k)) };
  const blockedIn = blocking.map((b) => bands.map((k) => within(levelDistOf(pairs(b, 0)), k)));
  const obstacleIn = landing.map((b) => bands.map((k) => within(levelDistOf(pairs(b, 0)) ?? levelDistOf(b.flatMap((m) => m.mod.tiers.map((t): [number, number] => [t.ilvl, 1]))), k)));
  /** Nothing known to sit in the band: it could be anywhere in it. */
  const anywhere = (k: number): LevelDist => {
    const from = k === 0 ? 1 : cuts[k - 1]!;
    const to = k < K - 1 ? cuts[k]! - 1 : Math.max(from, level);
    return from === to ? { levels: [from], probs: [1] } : { levels: [from, to], probs: [0.5, 0.5] };
  };
  // What a bone leaves unwanted is read as a desecrated modifier where its side always offers one: they share one level, and
  // a player with nothing better to keep can always keep that. Elsewhere it is an ordinary one (`boneShares`).
  const carvedLevel = Math.max(1, ...[...pools.desecrated.prefixes, ...pools.desecrated.suffixes].slice(0, 1).map((id) => data.mods.get(id)?.tiers[0]?.ilvl ?? 1));
  const carvedBand = bandOf(carvedLevel);
  const carved: LevelDist = { levels: [carvedLevel], probs: [1] };
  /** Whether a bone on that side always offers a desecrated modifier. None is a prefix on armour, none lands under its level. */
  const offersCarved = (sd: Side): boolean => pools.desecrated[sd === 'prefix' ? 'prefixes' : 'suffixes'].some((id) => {
    const mod = data.mods.get(id);
    return mod !== undefined && carvedInReach(mod, level);
  });
  const carvedOn = { prefix: offersCarved('prefix'), suffix: offersCarved('suffix') };
  /** By position: whether a desecrated modifier can block it, or be it. */
  const carvedBlocks = list.map((_, i) => (ctx.sameSide?.[i] ?? []).some((m) => m.source === 'desecrated'));
  const carvedLands = list.map((t) => t.mods.some((m) => m.mod.source === 'desecrated'));

  /** The levels a band can hold, `more` beside those rolled. Only which levels there are is read, never how likely each. */
  const widened = (d: LevelDist | undefined, k: number, more: readonly number[]): LevelDist => {
    const here = more.filter((v) => bandOf(v) === k);
    return here.length === 0 ? d ?? anywhere(k) : levelDistOf([...(d?.levels ?? []), ...here].map((v): [number, number] => [v, 1]))!;
  };
  const oddOn = (on: number | Side): number[] => (ctx.odd ?? []).filter((o) => o.on === on).map((o) => o.level);
  const junkAt = {
    prefix: bands.map((k) => widened(junkIn.prefix[k], k, oddOn('prefix'))), suffix: bands.map((k) => widened(junkIn.suffix[k], k, oddOn('suffix'))),
  };
  const blockedAt = blockedIn.map((b, i) => bands.map((k) => widened(b[k], k, oddOn(i))));
  /** …and where a bone put it there, which can be a desecrated modifier too. */
  const bonedAt = blockedIn.map((b, i) => bands.map((k) => widened(b[k], k, carvedBlocks[i] ? [...oddOn(i), carvedLevel] : oddOn(i))));

  /** Every band a bone's modifier can be in at position `i`: an ordinary one rolls its tier, a desecrated one has one level. */
  const boneBands = (i: number, as: 'present' | 'blocked', floor: number, bossOnly: boolean): readonly number[] => {
    if (as === 'present' && !tracked[i]) return [0];
    const rolled = bossOnly ? [] : pairs(as === 'present' ? landing[i]!.filter((m) => m.mod.source === 'normal') : blocking[i]!, floor).map(([v]) => bandOf(v));
    const out = [...new Set([...rolled, ...((as === 'present' ? carvedLands : carvedBlocks)[i] ? [carvedBand] : [])])].sort((x, y) => x - y);
    return out.length > 0 ? out : [carvedBand];
  };

  const plus = (xs: readonly number[], k: number, by: number): number[] => xs.map((x, j) => (j === k ? x + by : x));

  const info: BandInfo = { cuts, tracked, carved: { ...(carvedOn.prefix ? { prefix: carvedBand } : {}), ...(carvedOn.suffix ? { suffix: carvedBand } : {}) } };

  // ── Taking a modifier off ───────────────────────────────────────────────────────────────────────
  const marks = (x: Banded, sd: Side): boolean => x.flagged === flagJunkSide(sd);
  const offPosition = (x: Banded, i: number): Banded => ({
    ...x, present: x.present & ~(1 << i), blocked: x.blocked & ~(1 << i), at: x.at.map((k, j) => (j === i ? 0 : k)),
    flagged: x.flagged === 3 + i ? 0 : x.flagged,
  });
  const offJunk = (x: Banded, sd: Side, k: number, flagged: boolean): Banded => ({
    ...x, ...(sd === 'prefix' ? { jp: plus(x.jp, k, -1) } : { js: plus(x.js, k, -1) }), ...(flagged ? { flagged: 0, boned: undefined } : {}),
  });
  /** What can come off, each group with how many modifiers it holds, its levels, and the item without one of them. */
  const removable = (x: Banded, side?: Side): Removable[] => {
    const out: Removable[] = [];
    for (let i = 0; i < n; i++) {
      const t = list[i]!;
      if (side && t.type !== side) continue;
      if (has(x.blocked, i)) out.push({ side: t.type, count: 1, band: x.at[i]!, dist: (x.flagged === flagTarget(i) ? bonedAt : blockedAt)[i]![x.at[i]!]!, left: offPosition(x, i) });
      else if (has(x.present, i) && !t.fractured) {
        const k = tracked[i] ? x.at[i]! : targetBand[i]!;
        out.push({ side: t.type, count: 1, band: k, dist: (tracked[i] ? obstacleIn[i]![k] : accepted[i]) ?? anywhere(k), left: offPosition(x, i) });
      }
    }
    for (const sd of ['prefix', 'suffix'] as const) {
      if (side && sd !== side) continue;
      (sd === 'prefix' ? x.jp : x.js).forEach((count, k) => {
        const flagged = marks(x, sd) && k === (x.boned ?? carvedBand) ? 1 : 0;
        if (flagged && count > 0) out.push({ side: sd, count: 1, band: k, dist: x.boned === undefined ? carved : junkAt[sd][k]!, left: offJunk(x, sd, k, true) });
        if (count > flagged) out.push({ side: sd, count: count - flagged, band: k, dist: junkAt[sd][k]!, left: offJunk(x, sd, k, x.flagged === flagAlloySide(sd)) });
      });
    }
    return out;
  };

  return {
    info, bands: K, carvedBand,
    boneBands,
    /** The band a modifier is read in where it arrives by a move that cannot say: the lowest a wanted one can have. */
    lowestBand: (i: number): number => targetBand[i]!, bandOf, tracked,
    tagOf: (x: Banded): SeenTag => tagIn(info, x), isPlain: (x: Banded): boolean => plainIn(info, x),
    removable,
    /** Any one modifier off, each as likely, optionally from one side. `groups`: what can come off, where already known. */
    offAtRandom(x: Banded, side?: Side, groups: readonly Removable[] = removable(x, side)): { readonly left: Banded; readonly p: number }[] {
      const all = groups.reduce((a, g) => a + g.count, 0);
      return groups.map((g) => ({ left: g.left, p: g.count / all }));
    },
    /**
     * The lowest-level one off, as every way it can go for all the bands say: one way where they settle it (known levels at a
     * tie are one way too, each as likely), else one for each group that could hold the lowest. Never an average: what earlier
     * omens left on the item IS what sits high, wanted or not, and an average forgets it.
     */
    offLowest(x: Banded, groups: readonly Removable[] = removable(x)): (readonly { readonly left: Banded; readonly p: number }[])[] {
      const ceiling = Math.min(...groups.map((g) => g.dist.levels.at(-1)!));
      const could = groups.filter((g) => g.dist.levels[0]! <= ceiling);
      if (could.every((g) => g.dist.levels[0] === ceiling && g.dist.levels.length === 1)) {
        const all = could.reduce((a, g) => a + g.count, 0);
        return [could.map((g) => ({ left: g.left, p: g.count / all }))];
      }
      return could.map((g) => [{ left: g.left, p: 1 }]);
    },
    /** The Mark of the Abyssal Lord off, which sits in band `k`. */
    offMark: (x: Banded, k: number): Banded => offJunk(x, markSideOf(x)!, k, true),
    offFlagged(x: Banded): Banded | undefined {
      for (const sd of ['prefix', 'suffix'] as const) if (marks(x, sd)) return offJunk(x, sd, x.boned ?? carvedBand, true);
      return x.flagged >= 3 ? offPosition(x, x.flagged - 3) : undefined;
    },
    // ── Putting one on ──
    onPresent: (x: Banded, i: number, k = 0): Banded => ({ ...x, present: x.present | (1 << i), at: tracked[i] ? plus(x.at, i, k) : x.at }),
    onBlocked: (x: Banded, i: number, k: number): Banded => ({ ...x, blocked: x.blocked | (1 << i), at: plus(x.at, i, k) }),
    onJunk: (x: Banded, sd: Side, k: number): Banded => (sd === 'prefix' ? { ...x, jp: plus(x.jp, k, 1) } : { ...x, js: plus(x.js, k, 1) }),
    /** How the ordinary modifier a bone leaves unwanted splits over the bands; undefined where it is a desecrated one. */
    boneShares: (sd: Side, floor: number): readonly number[] | undefined => (carvedOn[sd] ? undefined : shares(sd, junk[sd], floor)),
    /** How a roll splits over the bands, by where it lands. */
    junkShares: (sd: Side, floor: number, boost?: { readonly tag: string; readonly times: number }) => shares(sd, junk[sd], floor, boost),
    blockedShares: (i: number, floor: number, boost?: { readonly tag: string; readonly times: number }) => shares(`b${i}`, blocking[i]!, floor, boost),
    obstacleShares: (i: number, floor: number, boost?: { readonly tag: string; readonly times: number }) => shares(`o${i}`, landing[i]!, floor, boost),
  };
}

export type Levels = ReturnType<typeof createLevels>;
