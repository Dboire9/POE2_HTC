// The from-item MDP's STATE ABSTRACTION — what a crafting state is, how it's keyed, and how a real
// item maps onto one. Split out of markovFromItem.ts so the solver there reads as orchestration.
//
// We track, per target mod, one of {absent, present, blocked}, plus how much foreign junk sits on each
// side: (which targets are PRESENT at ≥ their tier, which are BLOCKED, #junk prefixes, #junk suffixes).
// A target is BLOCKED when its family is occupied by a roll that ISN'T the target at its wanted tier —
// the mod rolled below its required tier, so the family is taken but the goal isn't met and you must
// annul the off-tier roll before re-adding. Junk (jp/js) is only ever weight in NON-target families, so
// it can never block a target — the blocked bits carry all the family collisions that matter. That
// collapses the space to 3^|target| × slots: a few thousand states, small enough to enumerate whole.

import type { ItemState, Mod, PatchData } from '../../engine/src/types.ts';
import { isAbyssalMark } from '../../engine/src/bone.ts';
import { sideLimit, type SideLimits } from '../../engine/src/item.ts';
import { familiesOf, modTierWeight } from '../../engine/src/pool.ts';
import type { Spare } from './slots.ts';
import { NO_SPARE } from './slots.ts';

/** Max prefixes (and suffixes) a Rare item can hold. */
export const MAX_PER_SIDE = 3;

/**
 * The item's rarity, which the state has to carry once a craft can START below Rare.
 *
 * It was absent while the MDP only ever modelled an item you already hold (always Rare). A from-white
 * craft begins Normal and climbs — transmute to Magic, augment within Magic, regal to Rare — and those
 * transitions are one-way, so without this axis a 2-mod Magic item and a 2-mod Rare item are the same
 * state despite one of them being unable to take an Exalt at all.
 */
export type McRarity = 'normal' | 'magic' | 'rare';

const RARITY_CODE: Record<McRarity, number> = { normal: 0, magic: 1, rare: 2 };
const RARITY_BY_CODE: readonly McRarity[] = ['normal', 'magic', 'rare'];

/**
 * How many mods a side can hold at each rarity, for an item with these limits (`limitsOf`): the engine's `sideLimit`.
 * With none given, the game's own: none on a white item, one when Magic, three when Rare.
 */
export const perSideCap = (r: McRarity, side: 'prefix' | 'suffix', limits?: SideLimits): number => sideLimit(r, side, limits);

/** One mod that can fill a target position, and the worst tier acceptable for THAT mod. */
export interface McCandidate {
  readonly mod: Mod;
  /** Worst acceptable tier index (engine indexing: higher index = better/higher-ilvl). */
  readonly minIndex: number;
}

/**
 * One POSITION on the finished item, and the interchangeable mods that fill it.
 *
 * `mods` holds exactly one entry for every craft without alternatives, and for every slot whose
 * alternatives cannot be merged — so a caller that has never heard of merging gets back precisely the
 * target it always had, at the same index, keying the same states.
 *
 * Several entries mean SAME-FAMILY alternatives. Only one of them can ever be on the item, and once any
 * of them is the whole family is excluded — so every later draw sees the identical pool and nothing
 * downstream can tell which one landed. The position therefore takes ONE bit and their weights sum on
 * arrival, which is what makes a three-way sibling slot cost what a single mod costs. See
 * markovSymmetry.ts for the merge condition and why cross-family alternatives need the opposite
 * treatment.
 *
 * Every member shares side, family set, source and lock state — that IS the merge condition — so
 * `representative` speaks for all of them.
 */
export interface McTarget {
  readonly mods: readonly McCandidate[];
  readonly type: 'prefix' | 'suffix';
  readonly fractured: boolean;
  /**
   * A position nobody asked for: a mod that shares a family with a target but cannot be modelled as
   * that target's `blocked` bit — it sits on the other side, or blocks two targets at once
   * (markovSiblings.ts). It is in no slot, so it is never needed, and `isAccepting` counts one on the
   * item as junk. Absent on every position the player named.
   */
  readonly obstacle?: true;
  /** An essence twin's position (`TierTarget.essenceTwin`): at most one is ever on the item, and never
   *  blocked — what takes its family is written on the rolled mod it stands for. Absent on every other position. */
  readonly twin?: true;
}

/** Any member: they share side, families, source and lock state, so member 0 answers for the target. */
export const representative = (t: McTarget): Mod => t.mods[0]!.mod;

/**
 * Weight of a roll that FILLS this position at `floor` — summed over its members, each judged against
 * its own tier floor.
 *
 * The summation is the whole arithmetic of a same-family group: "Fire or Cold or Lightning" is one roll
 * whose chance is their weights added, not three separate chances. With one member — every craft
 * without alternatives — it is the single term it always was.
 *
 * Defined here rather than inside the action space because the interchangeability test in
 * markovSymmetry.ts must ask the identical question: two positions are only swappable if they arrive
 * with the same weight, and a second spelling of "the same weight" is a second thing to get wrong.
 */
export const succWeightOf = (t: McTarget, floor: number, level: number): number =>
  t.mods.reduce((w, m) => w + modTierWeight(m.mod, floor, level, m.minIndex), 0);

/** Weight of a roll that OCCUPIES this position's family at `floor`, at any tier — filling or blocking. */
export const anyWeightOf = (t: McTarget, floor: number, level: number): number =>
  t.mods.reduce((w, m) => w + modTierWeight(m.mod, floor, level, 0), 0);

// ── Bit helpers (the present/blocked masks index into the resolved target list) ─────────────────

export const bit = (i: number): number => 1 << i;
export const has = (mask: number, i: number): boolean => (mask & bit(i)) !== 0;
export const popcount = (m: number): number => { let c = 0; for (let x = m; x; x >>= 1) c += x & 1; return c; };

// ── State keys ──────────────────────────────────────────────────────────────────────────────────

/**
 * WHICH mod on the item a Desecration placed, if any.
 *
 * The flag belongs to the MOD, not to the pool it came from: a bone marks whatever it applied, and an
 * ordinary mod it placed is flagged exactly as a desecrated-pool one is. That single fact is the whole
 * mechanic — an item may carry one flagged mod, a bone needs an item with none, and removing or
 * rerolling the flagged mod frees the item to be desecrated again.
 *
 * This axis replaced a narrower `desJunk: 'none' | 'prefix' | 'suffix'`, which could only describe an
 * unwanted DESECRATED-POOL mod and read a flagged target out of the present/blocked masks by checking
 * `mod.source`. That could not represent the common case at all — a bone that placed an ordinary mod —
 * and the source check was wrong besides, since the pool a mod came from stops mattering the moment it
 * is on the item.
 *
 * Junk needs only its side, because junk mods are interchangeable; a target needs its index, because
 * removing target *i* leads somewhere different from removing target *j*. Codes 0/1/2 are unchanged
 * from the old axis so the key format keeps its shape.
 */
export type FlagCode = number;

/**
 * Where the Mark of the Abyssal Lord can land, and where the modifier it replaces comes off. The game picks the Mark's side
 * FIRST, as often either way, and then removes: from that side where it is full, from anywhere (or the Crystallisation omen's
 * side) where it has room. A full side the omen does not point at is refused and picked again, so it is no way at all.
 * Sources: engineering-notes, "The Mark of the Abyssal Lord".
 */
export const markRemovals = (open: (sd: 'prefix' | 'suffix') => boolean, omen?: 'prefix' | 'suffix'): { sd: 'prefix' | 'suffix'; from: 'prefix' | 'suffix' | undefined }[] =>
  (['prefix', 'suffix'] as const).filter((sd) => open(sd) || omen === undefined || omen === sd).map((sd) => ({ sd, from: open(sd) ? omen : sd }));

export const FLAG_NONE: FlagCode = 0;
export const FLAG_JUNK_PREFIX: FlagCode = 1;
export const FLAG_JUNK_SUFFIX: FlagCode = 2;
/**
 * The Mark of the Abyssal Lord, on the prefix or the suffix side: junk there, which the next bone replaces (bone.ts). On this
 * axis because an item carrying it is only ever built with no bone-placed mod (`markOutcomes`, markovActions.ts).
 */
export const FLAG_MARK_PREFIX: FlagCode = -1;
export const FLAG_MARK_SUFFIX: FlagCode = -2;
export const flagMarkSide = (side: 'prefix' | 'suffix'): FlagCode => (side === 'prefix' ? FLAG_MARK_PREFIX : FLAG_MARK_SUFFIX);
/** Where the Mark sits, if the item carries it. */
export const markSideOf = (s: { readonly flagged: FlagCode }): 'prefix' | 'suffix' | undefined =>
  (s.flagged === FLAG_MARK_PREFIX ? 'prefix' : s.flagged === FLAG_MARK_SUFFIX ? 'suffix' : undefined);
/**
 * The modifier the essence-cycle loop's Alloy left (`removerOutcomes`), in a craft that can also buy the Mark. It is a crafted one,
 * and the game refuses an Essence of the Abyss beside it. Its side is full and it is the only loose modifier there, so it is the
 * side's one junk. A bone goes on such an item only in its place, so this never meets a bone's own flag.
 */
export const FLAG_ALLOY_PREFIX: FlagCode = -3;
export const FLAG_ALLOY_SUFFIX: FlagCode = -4;
export const flagAlloySide = (side: 'prefix' | 'suffix'): FlagCode => (side === 'prefix' ? FLAG_ALLOY_PREFIX : FLAG_ALLOY_SUFFIX);
export const holdsAlloy = (s: { readonly flagged: FlagCode }): boolean => s.flagged === FLAG_ALLOY_PREFIX || s.flagged === FLAG_ALLOY_SUFFIX;
/** A flagged TARGET is `FLAG_TARGET + its index`, so the axis is 3 + n wide at its very widest. */
export const FLAG_TARGET: FlagCode = 3;

export const flagTarget = (i: number): FlagCode => FLAG_TARGET + i;
/** The flagged target's index, or -1 when the flag is absent or sits on junk. */
export const flaggedTarget = (f: FlagCode): number => (f >= FLAG_TARGET ? f - FLAG_TARGET : -1);
export const flagJunkSide = (side: 'prefix' | 'suffix'): FlagCode =>
  (side === 'prefix' ? FLAG_JUNK_PREFIX : FLAG_JUNK_SUFFIX);

/** Nominal type for state keys: a string encoding (present:blocked:jp:js:flagged:rarity). */
export type StateKey = string & { readonly __brand: 'StateKey' };

export interface McState {
  readonly present: number;
  readonly blocked: number;
  /** Junk prefixes, INCLUDING a flagged one — the flag marks a junk mod, it does not add a slot. */
  readonly jp: number;
  readonly js: number;
  readonly flagged: FlagCode;
  readonly rarity: McRarity;
  /** What a Forgemark reveal FRACTURED on this item — absent on every item no reveal has touched. */
  readonly forge?: ForgeTag;
  /** Which level band each unwanted modifier sits in — absent where nothing is known of it (markovLevels.ts). */
  readonly seen?: SeenTag;
}

/**
 * The level BANDS of what is on the item and not wanted, for the Omen of Whittling (markovLevels.ts): `at` the bands of the
 * blocked positions and the obstacles, `p` / `s` how many junk prefixes and suffixes sit in each band. Packed as numbers;
 * only markovLevels.ts reads inside them. Spelt as a suffix on the key (`:w<at>.<p>.<s>`), only when present.
 */
export interface SeenTag {
  readonly at: number;
  readonly p: number;
  readonly s: number;
}

/** The key of `base` (an `encodeState` key) on an item whose unwanted modifiers sit in the bands of `tag`. */
export const seenKey = (base: StateKey, tag: SeenTag): StateKey => `${base}:w${tag.at}.${tag.p}.${tag.s}` as StateKey;

/**
 * The key of `base` on an item still holding some of the unwanted modifiers it came with (markovOwn.ts): a capital letter for each of
 * them, `left` having a bit for each. `decodeState` reads past them; with none left it is `base`.
 */
export const ownKey = (base: StateKey, left: number): StateKey => {
  let k: string = base;
  for (let j = 0; left >> j !== 0; j++) if ((left >> j) & 1) k += String.fromCharCode(65 + j);
  return k as StateKey;
};
/** An `ownKey` read back: the item it is, and which are left. */
export const ownIn = (key: string): { readonly base: string; readonly left: number } => {
  const letters = /[A-Z]*$/.exec(key)![0];
  return { base: key.slice(0, key.length - letters.length), left: Array.from(letters, (c) => bit(c.charCodeAt(0) - 65)).reduce((m, b) => m | b, 0) };
};

/**
 * What a Forgemark reveal left FRACTURED (markovForgemark.ts): `fp`, the positions that landed — present
 * for good, never removed — and `fjp` / `fjs`, junk it revealed on each side, locked there too.
 *
 * Fractured junk is NOT in `jp` / `js`: it can never come off, so it is part of the item's shape, the way a
 * held fractured mod is (`resolveProblem` takes its slot out of the craft). A forged state's side caps are
 * the item's less `fjp` / `fjs`, and the finished item must have free slots for them (`spare`).
 *
 * Its presence is the other half of the rule: an item with anything fractured takes no Forgemark, so a
 * forged state never offers one. Spelt as a suffix on the key (`:f<fp>.<fjp>.<fjs>`), only when present, so
 * every state of every craft no Forgemark reaches keeps its key exactly.
 */
export interface ForgeTag {
  readonly fp: number;
  readonly fjp: number;
  readonly fjs: number;
}

/** The key of `base` (an `encodeState` key) on an item a reveal forged as `tag`. */
export const forgedKey = (base: StateKey, tag: ForgeTag): StateKey =>
  `${base}:f${tag.fp}.${tag.fjp}.${tag.fjs}` as StateKey;

/**
 * The BRICK: a reveal fractured a target below its tier (or a mod that blocks one), so no route finishes the
 * craft — only starting over (markovForgemark.ts). One state, tagged `fp: -1`, which no real tag can be.
 */
export const BRICK_TAG: ForgeTag = { fp: -1, fjp: 0, fjs: 0 };
export const isBrick = (s: McState): boolean => s.forge !== undefined && s.forge.fp < 0;

/** The forge suffix a key carries, as its tag string (`f3.1.0`), or '' on an unforged key. */
export const forgeSuffixOf = (k: StateKey): string => {
  const i = k.indexOf(':f');
  return i < 0 ? '' : k.slice(i + 1);
};

// Rarity is the LAST field and defaults to 'rare', so every existing call site keeps its meaning —
// the from-item craft this model was built for is Rare throughout.
export const encodeState = (
  present: number, blocked: number, jp: number, js: number, flagged: FlagCode = FLAG_NONE,
  rarity: McRarity = 'rare',
): StateKey =>
  `${present}:${blocked}:${jp}:${js}:${flagged}:${RARITY_CODE[rarity]}` as StateKey;

/** The BRICK state's key: an empty Rare carrying `BRICK_TAG` — decodable, so nothing that walks it breaks. */
export const BRICK_KEY: StateKey = forgedKey(encodeState(0, 0, 0, 0, FLAG_NONE, 'rare'), BRICK_TAG);

/**
 * `encodeState`, or a stand-in that rewrites the state as it encodes.
 *
 * The action space builds every successor through one of these, which is what lets state
 * canonicalisation (markovSymmetry.ts) happen in a single place instead of at each of the two dozen
 * sites that name a successor.
 */
export type StateEncoder = typeof encodeState;

/** Read by hand, not with `split` and `Number`: a solve decodes millions of keys. */
export const decodeState = (k: StateKey): McState => {
  const f = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // present, blocked, jp, js, flagged, rarity; then a forge tag's fp, fjp, fjs
  let at = 0;
  let value = 0;
  let negative = false;
  let seen = false;
  for (let i = 0; i < k.length; i++) {
    const c = k.charCodeAt(i);
    if (c === 119) seen = true; // 'w'
    else if (c >= 48 && c <= 57) value = value * 10 + c - 48;
    else if (c === 45) negative = true; // '-'
    else if (c === 58 || c === 46) { f[at++] = negative ? -value : value; value = 0; negative = false; } // ':' or '.'
  }
  f[at] = negative ? -value : value;
  const base: McState = {
    present: f[0]!, blocked: f[1]!, jp: f[2]!, js: f[3]!, flagged: f[4]!, rarity: RARITY_BY_CODE[f[5]!]!,
  };
  if (seen) return { ...base, seen: { at: f[6]!, p: f[7]!, s: f[8]! } };
  return at < 6 ? base : { ...base, forge: { fp: f[6]!, fjp: f[7]!, fjs: f[8]! } };
};

/** A state's key — `encodeState` on its fields, with its forge or band suffix when it carries one. */
export const keyOf = (s: McState): StateKey => {
  const k = encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity);
  return s.seen !== undefined ? seenKey(k, s.seen) : s.forge === undefined ? k : forgedKey(k, s.forge);
};

/** Distribution over next states, keyed by state key. Probabilities sum to 1 (or the map is empty). */
export type Dist = Map<StateKey, number>;

export function addTo(d: Dist, k: StateKey, p: number): void { d.set(k, (d.get(k) ?? 0) + p); }

// ── Slot accounting ─────────────────────────────────────────────────────────────────────────────

/** How many of `sideIdx`'s targets are set in `mask`. */
export const countSide = (mask: number, sideIdx: readonly number[]): number =>
  sideIdx.filter((i) => has(mask, i)).length;

/** Which side each target sits on, as index lists into the target array (built once per solve). */
export interface SideIndex {
  readonly prefix: readonly number[];
  readonly suffix: readonly number[];
}

export function sideIndexOf(list: readonly McTarget[]): SideIndex {
  return {
    prefix: list.map((t, i) => (t.type === 'prefix' ? i : -1)).filter((i) => i >= 0),
    suffix: list.map((t, i) => (t.type === 'suffix' ? i : -1)).filter((i) => i >= 0),
  };
}

/**
 * Prefix slots in use: targets present or blocked on that side, plus its junk.
 *
 * No separate term for the flagged mod any more. It used to need one, because `desJunk` described a
 * desecrated-pool mod held OUTSIDE the jp/js counters; now the flag simply marks one of the mods
 * already counted here, so counting it again would have the item hold a phantom extra affix.
 */
export const prefUsed = (s: McState, side: SideIndex): number =>
  countSide(s.present, side.prefix) + countSide(s.blocked, side.prefix) + s.jp;

export const sufUsed = (s: McState, side: SideIndex): number =>
  countSide(s.present, side.suffix) + countSide(s.blocked, side.suffix) + s.js;

/** Target families occupied (present OR blocked) — excluded from the add denominator (family exclusion). */
export function occupiedFamilies(present: number, blocked: number, list: readonly McTarget[]): Set<string> {
  const s = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    if (has(present, i) || has(blocked, i)) for (const f of familiesOf(representative(list[i]!))) s.add(f);
  }
  return s;
}

/**
 * Every legal state of the lattice. A target is present XOR blocked (never both), and neither side can
 * hold more than MAX_PER_SIDE mods counting targets and junk together.
 *
 * `desecratable` gates the flag axis: when no desecration is in play it collapses to FLAG_NONE alone,
 * so a craft that never touches desecration keeps exactly the state space (and the solve time) it had
 * before desecration was modelled at all.
 *
 * The flag is only ever emitted where it could actually sit — junk sides that hold junk, targets that
 * are on the item. That pruning is what keeps the axis near 3x rather than the 3 + n its width
 * suggests: most states have only a handful of mods for a bone to have marked.
 */
export function enumerateStates(
  n: number, side: SideIndex, desecratable = false,
  /**
   * Which rarities the craft can occupy. Defaults to Rare alone, which is every from-item craft and
   * keeps that state space (and its solve time) exactly as it was. A from-white craft passes all
   * three: it starts Normal with nothing on it and climbs.
   */
  rarities: readonly McRarity[] = ['rare'],
  /**
   * Sets of targets that share a family, as bitmasks — at most one of each set can ever be on the item.
   *
   * Empty for every craft that predates slot alternatives, because two targets sharing a family were
   * rejected outright. A slot whose alternatives are siblings (`#% increased Fire / Cold / Lightning
   * Damage` are one family, `WeaponDamageTypePrefix`) makes them the ordinary case, and without this
   * the lattice carries a state for every combination the item could never hold: 3^3 = 27 arrangements
   * of a three-way sibling slot where only 7 are real. Those states are unreachable and would be
   * pruned later by `prob1` — but not before `actionsOf`, the dominant cost of the whole solve, had
   * been paid on every one of them.
   *
   * Sound only because family exclusion is enforced in the ACTION space too (`excluded` in pool.ts),
   * so nothing can transition into what is removed here. `markovFromItem` asserts that closure when it
   * compiles outcomes to indices.
   */
  conflicts: readonly number[] = [],
  /**
   * Which `(present, blocked)` arrangements are the CANONICAL spelling of their situation.
   *
   * A different job from `conflicts`, which deletes states the item could never hold. These states are
   * all perfectly reachable — they are the same situation written two ways. When a slot's alternatives
   * are interchangeable (`Gain % as Extra Cold` and `… Lightning` are sole members of their families
   * with identical tier tables), `(Cold present, Lightning blocked)` and `(Cold blocked, Lightning
   * present)` behave identically forever after, so only one of them is built. Supplied by
   * markovSymmetry.ts, which also builds the encoder that maps every outcome onto the survivor — one
   * definition, so the lattice and the transitions cannot disagree about which spelling won.
   *
   * Absent for every craft with nothing interchangeable, which leaves the lattice exactly as it was.
   */
  canonical?: (present: number, blocked: number, rarity: McRarity) => boolean,
  /**
   * The base's per-side limits (`limitsOf`), which a socketed rune may have raised. Defaults to the
   * game's three a side, which leaves every craft that carries no rune with exactly the state space
   * it had before.
   */
  limits?: SideLimits,
  /** The craft can put the Mark of the Abyssal Lord on a Rare: junk on either side can be it. */
  marks = false,
  /** In a craft that can also buy the Mark: the side the remover plays on, and the positions locked on (`FLAG_ALLOY_PREFIX`). */
  alloys?: { readonly on: 'prefix' | 'suffix'; readonly locked: number },
): StateKey[] {
  const out: StateKey[] = [];
  for (const rarity of rarities) {
    const capP = perSideCap(rarity, 'prefix', limits);
    const capS = perSideCap(rarity, 'suffix', limits);
    for (let present = 0; present < bit(n); present++) {
      for (let blocked = 0; blocked < bit(n); blocked++) {
        if ((present & blocked) !== 0) continue;
        // Two mods of one family cannot sit on an item together, whether either is at its tier
        // (`present`) or below it (`blocked`) — a below-tier roll occupies the family just as firmly.
        if (conflicts.length > 0) {
          const held = present | blocked;
          let clash = false;
          for (const m of conflicts) if (popcount(held & m) > 1) { clash = true; break; }
          if (clash) continue;
        }
        if (canonical && !canonical(present, blocked, rarity)) continue;
        const tp = countSide(present, side.prefix) + countSide(blocked, side.prefix);
        const ts = countSide(present, side.suffix) + countSide(blocked, side.suffix);
        if (tp > capP || ts > capS) continue;
        // Every target on the item is somewhere a bone could have left its mark.
        const onItem = present | blocked;
        for (let jp = 0; jp + tp <= capP; jp++) {
          for (let js = 0; js + ts <= capS; js++) {
            const flags: FlagCode[] = [FLAG_NONE];
            if (desecratable) {
              if (jp > 0) flags.push(FLAG_JUNK_PREFIX);
              if (js > 0) flags.push(FLAG_JUNK_SUFFIX);
              for (let i = 0; i < n; i++) if (has(onItem, i)) flags.push(flagTarget(i));
            }
            if (marks && rarity === 'rare') {
              if (jp > 0) flags.push(FLAG_MARK_PREFIX);
              if (js > 0) flags.push(FLAG_MARK_SUFFIX);
              if (alloys && (alloys.on === 'prefix' ? jp === 1 && jp + tp === capP : js === 1 && js + ts === capS)
                && countSide(blocked | (present & ~alloys.locked), side[alloys.on]) === 0) flags.push(flagAlloySide(alloys.on));
            }
            for (const flagged of flags) out.push(encodeState(present, blocked, jp, js, flagged, rarity));
          }
        }
      }
    }
  }
  return out;
}

/**
 * The MDP's ACCEPTING CONDITION: every slot filled, and nothing on the item but what you allowed.
 *
 * This replaced a precomputed set of literal goal keys built from `present === (1<<n)-1`. That form
 * could only express a CONJUNCTION — every named mod, all at once — which is exactly the assumption
 * slot alternatives break: with `slot 3 = {Cold, Lightning, Chaos}` the finished item never holds all
 * three, and under the old goal it held none of them either, because the state demanding all three at
 * once has four prefixes and `enumerateStates` (rightly) never emits it. The solve then reported the
 * goal unreachable.
 *
 * A `blocked` bit is a named mod rolled below the tier you asked for. In a slot nothing else fills, the
 * slot is unmet and the item is not finished, however many slots are free. In a slot another member DOES
 * fill it is only an extra mod, so it counts against the free slots as junk does: until 2026-12-22 it was
 * refused outright, and a Ring with Strength at tier 1 and a free suffix read as finished with nothing in
 * that suffix, with Dexterity (its alternative) at tier 1 there, and 569 ex away with Dexterity at tier 9.
 *
 * `jp`/`js` within `spare` are accepted. At the default `NO_SPARE` that is `=== 0` — the finished item
 * is exactly what was asked for, with no off-tier roll to annul and no junk riding along — so every
 * craft without free slots keeps precisely the goal set it had. Two members of one slot both being
 * present is fine and accepted — you wanted either, you got both — though on a target that fills all
 * six slots the side cap makes it unreachable anyway.
 *
 * With every slot a singleton and no free slots this is precisely the old goal set, which
 * `markovFromItem` asserts.
 */
export function isAccepting(
  s: McState, slotMasks: readonly number[], spare: Spare = NO_SPARE, obstacles: ObstacleMasks = NO_OBSTACLES,
  /** A Magic item holding every slot is finished too (`MarkovOptions.magicCounts`). */
  magicCounts = false,
): boolean {
  if ((s.rarity !== 'rare' && !(magicCounts && s.rarity === 'magic')) || isBrick(s)) return false;
  // An obstacle on the item is a mod the player did not ask for, which is what junk is — it merely
  // also happens to block a target. So it counts against the free slots exactly as junk does, and so
  // does junk a Forgemark reveal fractured (`ForgeTag`), which `jp` / `js` leave out.
  // The slot test below refuses a blocked mod whose own slot is unmet; here it only takes up room.
  const jp = s.jp + popcount(s.present & obstacles.prefix) + popcount(s.blocked & obstacles.onPrefix) + (s.forge?.fjp ?? 0);
  const js = s.js + popcount(s.present & obstacles.suffix) + popcount(s.blocked & ~obstacles.onPrefix) + (s.forge?.fjs ?? 0);
  if (jp > spare.prefixes || js > spare.suffixes) return false;
  for (const m of slotMasks) if ((s.present & m) === 0) return false;
  return true;
}

/** Which positions are obstacles (markovSiblings.ts), per side — what `isAccepting` counts as junk. */
export interface ObstacleMasks {
  readonly prefix: number;
  readonly suffix: number;
  /** EVERY position on the prefix side, wanted or not: which side a blocked one takes room on. */
  readonly onPrefix: number;
}

/** No obstacles, and no prefix position: every craft whose targets share a family with nothing on the other side. */
export const NO_OBSTACLES: ObstacleMasks = { prefix: 0, suffix: 0, onPrefix: 0 };

/**
 * How many slots this state has filled — the goal-progress count `distanceToGoal` works down from. A choice asked twice
 * (repeats.ts) is the same mask twice, and takes two of its modifiers.
 */
export function slotsFilled(present: number, slotMasks: readonly number[]): number {
  let c = 0;
  for (let s = 0; s < slotMasks.length; s++) if (popcount(present & slotMasks[s]!) > sameBefore(slotMasks, s)) c++;
  return c;
}
/** How many slots before `slot` ask the same choice. */
export function sameBefore(slotMasks: readonly number[], slot: number): number {
  let c = 0;
  for (let s = 0; s < slot; s++) if (slotMasks[s] === slotMasks[slot]) c++;
  return c;
}

/**
 * Does this state already carry a desecration-placed mod? An item holds at most one, so this is the
 * gate on desecrating again.
 *
 * One field read now. It used to also scan the masks for a target whose POOL was desecrated, which was
 * wrong twice over: it missed a bone that placed an ordinary mod (the common case, and the one that
 * actually blocks you), and it flagged a desecrated-pool target that a bone had not placed.
 */
export function hasDesecrated(s: McState): boolean {
  return s.flagged > FLAG_NONE;
}

/**
 * Classify the START item's mods into (present, blocked, junk) plus which of them a Desecration
 * placed: a target at ≥ its wanted tier is present; the same target at too low a tier is blocked (its
 * family is taken, goal unmet); a DIFFERENT mod of a target's family on its side blocks it the same way
 * (`blocks`, markovSiblings.ts); any other mod that matches no target is junk on its side.
 *
 * The flag comes from `PlacedMod.desecrated`, which the caller sets — a bone-placed ORDINARY mod is
 * indistinguishable from an exalted one by inspection, so the app has to be told. A desecrated-POOL
 * mod is taken as flagged whether or not it was marked, since a Desecration is the only way one gets
 * onto an item. An item may carry at most one; a second is treated as ordinary rather than rejected,
 * because refusing to plan is a worse answer than planning the achievable part.
 */
export function classifyStart(
  data: PatchData, item: ItemState, list: readonly McTarget[], idxOf: ReadonlyMap<string, number>,
  /** Same-side family siblings → the position each one blocks (markovSiblings.ts). */
  blocks: ReadonlyMap<string, number> = new Map(),
  /**
   * Read fractured mods as a Forgemark reveal's (`ForgeTag`) rather than as part of the base — true only
   * on a craft that began with none (the replay of a Forgemark plan). A fractured target at tier is `fp`,
   * fractured junk `fjp` / `fjs`, and a fractured roll that blocks a target is the BRICK.
   */
  forged = false,
  /** Read the Mark of the Abyssal Lord as such, in a craft that plays it; anywhere else it is plain junk. */
  marks = false,
  /** What the loop's Alloy leaves (`FLAG_ALLOY_PREFIX`), in a craft that can also buy the Mark. */
  alloys: readonly string[] = [],
): McState {
  let present = 0;
  let blocked = 0;
  let jp = 0;
  let js = 0;
  let flagged: FlagCode = FLAG_NONE;
  let fp = 0;
  let fjp = 0;
  let fjs = 0;
  let bricks = 0;
  let alloy: FlagCode = FLAG_NONE;
  const isMark = (id: string): boolean => { const m = data.mods.get(id); return m !== undefined && isAbyssalMark(m); };
  const place = (arr: ItemState['prefixes'], side: 'prefix' | 'suffix'): void => {
    for (const p of arr) {
      const fromDesecration = p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated';
      const i = idxOf.get(p.modId);
      // Not a mod its own essence fractured (`Mod.fractures`): the forged classes spell only what a reveal landed.
      const locked = forged && p.fractured === true && !(i !== undefined && list[i]!.fractured);
      if (i === undefined) {
        // A different mod of a target's family blocks that target just as its own off-tier roll does.
        const sibOf = blocks.get(p.modId);
        if (sibOf !== undefined) {
          blocked |= bit(sibOf);
          if (locked) bricks++;
          if (fromDesecration && flagged === FLAG_NONE) flagged = flagTarget(sibOf);
          continue;
        }
        if (locked) {
          if (side === 'prefix') fjp++;
          else fjs++;
          continue;
        }
        // A fractured mod nobody asked for is part of the base, not junk: the game never removes it, so
        // `markovFromItem` takes its slot and family out of the craft instead (TODO 28).
        if (p.fractured === true) continue;
        if (side === 'prefix') jp++;
        else js++;
        if (fromDesecration && flagged === FLAG_NONE) flagged = flagJunkSide(side);
        else if (marks && flagged === FLAG_NONE && isMark(p.modId)) flagged = flagMarkSide(side);
        else if (alloys.includes(p.modId)) alloy = flagAlloySide(side);
        continue;
      }
      // Judge the mod that is actually ON THE ITEM against ITS OWN floor. A merged position holds
      // several mods and the caller may ask a different tier of each, so reading the floor off the
      // target rather than the member would grade a Cold roll against the Fire member's demand.
      const member = list[i]!.mods.find((m) => m.mod.id === p.modId) ?? list[i]!.mods[0]!;
      const tierIdx = member.mod.tiers.findIndex((tt) => tt.name === p.tierName);
      // At or above the wanted tier (or an unrecognised tier — assume fine) ⇒ present; below ⇒ blocked.
      if (tierIdx < 0 || tierIdx >= member.minIndex) { present |= bit(i); if (locked) fp |= bit(i); }
      else { blocked |= bit(i); if (locked) bricks++; }
      if (fromDesecration && flagged === FLAG_NONE) flagged = flagTarget(i);
    }
  };
  place(item.prefixes, 'prefix');
  place(item.suffixes, 'suffix');
  const s: McState = { present, blocked, jp, js, flagged: flagged === FLAG_NONE ? alloy : flagged, rarity: item.rarity };
  if (bricks > 0) return decodeState(BRICK_KEY);
  return fp === 0 && fjp === 0 && fjs === 0 ? s : { ...s, forge: { fp, fjp, fjs } };
}
